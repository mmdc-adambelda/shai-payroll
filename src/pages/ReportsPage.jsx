import { useState, useEffect } from 'react'
import { format, endOfMonth, parseISO, differenceInCalendarDays } from 'date-fns'
import { FileDown } from 'lucide-react'
import { supabase, STATUS, LEAVE_TYPES } from '../lib/supabase'
import { computeLeaveBalances, LEAVE_CREDIT_TYPES } from '../lib/leaveBalance'
import EmployeePicker from '../components/reports/EmployeePicker'
import { toCsv, downloadCsv } from '../lib/csv'

const time = (iso) => iso ? format(parseISO(iso), 'HH:mm') : ''

const EMPLOYEE_COLUMNS = [
  ['Employee ID', r => r.profiles?.employee_id],
  ['Employee',    r => r.profiles?.full_name],
  ['Department',  r => r.profiles?.department],
]

// filter(query, range) narrows each report to the chosen period
const REPORTS = [
  {
    id: 'payroll', label: 'Payroll', table: 'payroll_records',
    // Payroll rows carry only month + cut-off, so narrow by month, then by overlap
    filter: (q, { start, end }) => q.gte('period_month', start.slice(0, 7)).lte('period_month', end.slice(0, 7)),
    keep: (r, range) => cutoffOverlaps(r, range),
    columns: [
      ['Period', r => r.period_label], ['Days', r => r.days_present], ['Hours', r => r.total_hours],
      ['OT Hours', r => r.overtime_hours], ['Daily Rate', r => r.daily_rate], ['Basic Pay', r => r.basic_pay],
      ['OT Pay', r => r.overtime_pay], ['Holiday Pay', r => r.holiday_pay], ['Allowances', r => r.allowances],
      ['SSS', r => r.sss], ['PhilHealth', r => r.philhealth], ['Pag-IBIG', r => r.pagibig],
      ['Tax', r => r.tax], ['Other Deductions', r => r.other_deductions], ['Net Pay', r => r.net_pay],
    ],
  },
  {
    id: 'timesheets', label: 'Timesheets', table: 'timesheets',
    filter: (q, { start, end }) => q.lte('period_start', end).gte('period_end', start),
    columns: [
      ['Period Start', r => r.period_start], ['Period End', r => r.period_end],
      ['Days Present', r => r.days_present], ['Total Hours', r => r.total_hours], ['Status', r => r.status],
    ],
  },
  {
    id: 'attendance', label: 'Attendance', table: 'attendance_records',
    filter: (q, { start, end }) => q.gte('date', start).lte('date', end),
    columns: [
      ['Date', r => r.date], ['Clock In', r => time(r.clock_in)], ['Clock Out', r => time(r.clock_out)],
      ['Hours', r => r.hours_worked], ['Status', r => r.status], ['Minutes Late', r => r.minutes_late],
      ['Notes', r => r.notes],
    ],
  },
  {
    id: 'leave', label: 'Leave', table: 'leave_requests',
    filter: (q, { start, end }) => q.lte('start_date', end).gte('end_date', start),
    columns: [
      ['Type', r => r.leave_type], ['Start', r => r.start_date], ['End', r => r.end_date],
      ['Days', r => r.days_requested], ['Status', r => r.status], ['Reason', r => r.reason],
    ],
  },
  {
    id: 'overtime', label: 'Overtime', table: 'overtime_requests',
    filter: (q, { start, end }) => q.gte('date', start).lte('date', end),
    columns: [
      ['Date', r => r.date], ['Hours', r => r.hours_requested], ['Status', r => r.status], ['Reason', r => r.reason],
    ],
  },
]

const lastDayOf = (month) => format(endOfMonth(parseISO(`${month}-01`)), 'yyyy-MM-dd')

function periodRange(month, period, custom) {
  if (period === 'custom') return custom
  return {
    start: `${month}-${period === '2' ? '16' : '01'}`,
    end: period === '1' ? `${month}-15` : lastDayOf(month),
  }
}

function cutoffOverlaps({ period_month: month, period_cutoff: cutoff }, { start, end }) {
  const first = `${month}-${cutoff === '2' ? '16' : '01'}`
  const last = cutoff === '1' ? `${month}-15` : lastDayOf(month)
  return first <= end && last >= start
}

// Supabase returns at most 1000 rows per request, which a long range can exceed
async function fetchAll(buildQuery) {
  const size = 1000
  const all = []
  for (let from = 0; ; from += size) {
    const { data, error } = await buildQuery().order('id').range(from, from + size - 1)
    if (error) throw error
    all.push(...data)
    if (data.length < size) return all
  }
}

// Approved days of a request that fall inside the range
function daysInRange(r, { start, end }) {
  if (r.start_date >= start && r.end_date <= end) return r.days_requested || 0
  const first = r.start_date > start ? r.start_date : start
  const last = r.end_date < end ? r.end_date : end
  if (first > last) return 0
  return Math.min(r.days_requested || 0, differenceInCalendarDays(parseISO(last), parseISO(first)) + 1)
}

// One row per employee and leave type. Balances are for the year the range ends in.
function usageRows(people, requests, range) {
  const year = Number(range.end.slice(0, 4))
  return people.flatMap(person => {
    const mine = requests.filter(r => r.user_id === person.id)
    const { rows, unpaidUsed } = computeLeaveBalances(mine, {
      leave_sick: person.leave_sick ?? 15,
      leave_vacation: person.leave_vacation ?? 15,
      leave_emergency: person.leave_emergency ?? 3,
      leave_maternity: person.leave_maternity ?? 60,
    }, year)

    return LEAVE_TYPES.map(type => {
      const key = LEAVE_CREDIT_TYPES.find(c => c.type === type)?.key
      const balance = rows.find(b => b.key === key)
      const usedInPeriod = mine
        .filter(r => r.leave_type === type && r.status === STATUS.APPROVED)
        .reduce((sum, r) => sum + daysInRange(r, range), 0)
      return {
        profiles: person, type, usedInPeriod, year,
        allotted: balance?.allotted,
        used: balance ? balance.used : unpaidUsed,
        pending: balance?.pending,
        remaining: balance?.remaining,
      }
    })
  })
}

const USAGE_COLUMNS = [
  ['Leave Type', r => r.type], ['Days Used In Period', r => r.usedInPeriod], ['Balance Year', r => r.year],
  ['Yearly Credits', r => r.allotted], ['Used This Year', r => r.used], ['Pending This Year', r => r.pending],
  ['Remaining', r => r.remaining],
]

export default function ReportsPage() {
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [period, setPeriod] = useState('all')
  const [custom, setCustom] = useState({
    start: format(new Date(), 'yyyy-MM-01'),
    end: format(new Date(), 'yyyy-MM-dd'),
  })
  const [selected, setSelected] = useState([])
  const [employees, setEmployees] = useState([])
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    supabase.from('profiles')
      .select('id, full_name, department, employee_id, leave_sick, leave_vacation, leave_emergency, leave_maternity')
      .order('full_name')
      .then(({ data }) => setEmployees(data || []))
  }, [])

  const range = periodRange(month, period, custom)
  const rangeError = !range.start || !range.end ? 'Choose both a From and a To date.'
    : range.start > range.end ? 'The From date is after the To date.'
    : ''

  function buildQuery(table) {
    const query = supabase.from(table).select('*, profiles:user_id(full_name, department, employee_id)')
    return selected.length ? query.in('user_id', selected) : query
  }

  const byName = (a, b) => (a.profiles?.full_name || '').localeCompare(b.profiles?.full_name || '')

  function save(id, columns, rows) {
    const suffix = period === 'custom' ? `${range.start}_to_${range.end}`
      : period === 'all' ? month : `${month}_cutoff${period}`
    downloadCsv(`${id}_${suffix}.csv`, toCsv([...EMPLOYEE_COLUMNS, ...columns], rows))
  }

  async function run(id, label, work) {
    setBusy(id)
    setMessage('')
    try {
      await work()
    } catch (error) {
      setMessage(`Could not export ${label}: ${error.message}`)
    }
    setBusy('')
  }

  const exportReport = (report) => run(report.id, report.label, async () => {
    let rows = await fetchAll(() => report.filter(buildQuery(report.table), range))
    if (report.keep) rows = rows.filter(r => report.keep(r, range))
    if (!rows.length) return setMessage(`No ${report.label.toLowerCase()} records for that period.`)
    save(report.id, report.columns, rows.sort(byName))
  })

  const exportUsage = () => run('usage', 'Leave Usage', async () => {
    const people = employees.filter(e => !selected.length || selected.includes(e.id))
    if (!people.length) return setMessage('No employees to report on.')
    const requests = await fetchAll(() => buildQuery('leave_requests'))
    save('leave_usage', USAGE_COLUMNS, usageRows(people, requests, range))
  })

  const cards = [
    ...REPORTS.map(r => ({ id: r.id, label: r.label, onExport: () => exportReport(r) })),
    { id: 'usage', label: 'Leave Usage', onExport: exportUsage },
  ]

  return (
    <div className="space-y-6 animate-in">
      <div>
        <h1 className="section-title">Reports</h1>
        <p className="text-slate-400 text-sm mt-0.5">Export records as CSV files that open in Excel</p>
      </div>

      <div className="card p-4 flex flex-wrap items-center gap-3">
        <select className="input py-2 text-sm w-auto" aria-label="Period" value={period}
          onChange={e => setPeriod(e.target.value)}>
          <option value="all">Whole month</option>
          <option value="1">1st Cut-off (1–15)</option>
          <option value="2">2nd Cut-off (16–End)</option>
          <option value="custom">Custom date range</option>
        </select>
        {period === 'custom' ? (
          ['start', 'end'].map(key => (
            <label key={key} className="flex items-center gap-2 text-sm text-slate-400">
              {key === 'start' ? 'From' : 'To'}
              <input type="date" className="input py-2 text-sm w-auto" value={custom[key]}
                onChange={e => setCustom({ ...custom, [key]: e.target.value })} />
            </label>
          ))
        ) : (
          <input type="month" className="input py-2 text-sm w-auto" aria-label="Month" value={month}
            onChange={e => e.target.value && setMonth(e.target.value)} />
        )}
        <EmployeePicker employees={employees} selected={selected} onChange={setSelected} />
      </div>

      <p className="text-xs text-slate-500">
        Payroll and timesheets include every cut-off that touches the dates, with that cut-off's full totals.
        Leave Usage shows days used in the dates, plus the balance for the year of the end date.
      </p>

      {rangeError && <div className="p-3 rounded-xl bg-red-900/20 border border-red-800/30 text-sm text-red-300">{rangeError}</div>}
      {message && <div className="p-3 rounded-xl bg-amber-900/20 border border-amber-800/30 text-sm text-amber-300">{message}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map(report => (
          <button key={report.id} onClick={report.onExport} disabled={!!busy || !!rangeError}
            className="card p-5 flex items-center justify-between text-left hover:bg-slate-800/30 transition-colors disabled:opacity-50">
            <span className="font-display font-bold text-white">{report.label}</span>
            <span className="text-xs text-brand-300 flex items-center gap-1.5">
              <FileDown className="w-4 h-4" /> {busy === report.id ? 'Exporting...' : 'Export CSV'}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
