import { useState, useEffect } from 'react'
import { format, endOfMonth, parseISO } from 'date-fns'
import { FileDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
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
    filter: (q, { month, cutoffs }) => q.eq('period_month', month).in('period_cutoff', cutoffs),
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
    filter: (q, { month, cutoffs }) => q.eq('period_month', month).in('period_cutoff', cutoffs),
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

function periodRange(month, cutoff) {
  const [y, m] = month.split('-').map(Number)
  const lastDay = format(endOfMonth(new Date(y, m - 1, 1)), 'yyyy-MM-dd')
  return {
    month,
    cutoffs: cutoff === 'all' ? ['1', '2'] : [cutoff],
    start: `${month}-${cutoff === '2' ? '16' : '01'}`,
    end: cutoff === '1' ? `${month}-15` : lastDay,
  }
}

export default function ReportsPage() {
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [cutoff, setCutoff] = useState('all')
  const [employeeId, setEmployeeId] = useState('')
  const [employees, setEmployees] = useState([])
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    supabase.from('profiles').select('id, full_name').order('full_name')
      .then(({ data }) => setEmployees(data || []))
  }, [])

  async function exportReport(report) {
    setBusy(report.id)
    setMessage('')
    const range = periodRange(month, cutoff)
    let query = report.filter(
      supabase.from(report.table).select('*, profiles:user_id(full_name, department, employee_id)'),
      range,
    )
    if (employeeId) query = query.eq('user_id', employeeId)

    const { data, error } = await query
    setBusy('')
    if (error) return setMessage(`Could not export ${report.label}: ${error.message}`)
    if (!data?.length) return setMessage(`No ${report.label.toLowerCase()} records for that period.`)

    const rows = [...data].sort((a, b) =>
      (a.profiles?.full_name || '').localeCompare(b.profiles?.full_name || ''))
    const suffix = cutoff === 'all' ? '' : `_cutoff${cutoff}`
    downloadCsv(`${report.id}_${month}${suffix}.csv`, toCsv([...EMPLOYEE_COLUMNS, ...report.columns], rows))
  }

  return (
    <div className="space-y-6 animate-in">
      <div>
        <h1 className="section-title">Reports</h1>
        <p className="text-slate-400 text-sm mt-0.5">Export records as CSV files that open in Excel</p>
      </div>

      <div className="card p-4 flex flex-wrap gap-3">
        <input type="month" className="input py-2 text-sm w-auto" aria-label="Month" value={month}
          onChange={e => e.target.value && setMonth(e.target.value)} />
        <select className="input py-2 text-sm w-auto" aria-label="Cut-off" value={cutoff}
          onChange={e => setCutoff(e.target.value)}>
          <option value="all">Whole month</option>
          <option value="1">1st Cut-off (1–15)</option>
          <option value="2">2nd Cut-off (16–End)</option>
        </select>
        <select className="input py-2 text-sm w-auto" aria-label="Employee" value={employeeId}
          onChange={e => setEmployeeId(e.target.value)}>
          <option value="">All employees</option>
          {employees.map(e => <option key={e.id} value={e.id}>{e.full_name}</option>)}
        </select>
      </div>

      {message && <div className="p-3 rounded-xl bg-amber-900/20 border border-amber-800/30 text-sm text-amber-300">{message}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORTS.map(report => (
          <button key={report.id} onClick={() => exportReport(report)} disabled={!!busy}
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
