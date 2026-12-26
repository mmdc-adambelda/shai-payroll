import { useState, useEffect } from 'react'
import { format, parseISO } from 'date-fns'
import { supabase, STATUS } from '../../lib/supabase'
import { computeLeaveBalances, leaveYear } from '../../lib/leaveBalance'

const STATUS_BADGES = {
  [STATUS.PENDING]:  <span className="badge-pending">Pending</span>,
  [STATUS.APPROVED]: <span className="badge-approved">Approved</span>,
  [STATUS.REJECTED]: <span className="badge-rejected">Rejected</span>,
}

// Live leave balance and history for one employee.
// `credits` is the (possibly unsaved) allotment from the edit form.
export default function EmployeeLeavePanel({ userId, credits }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [year, setYear] = useState(new Date().getFullYear())

  useEffect(() => {
    let active = true

    async function fetchRequests() {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('*')
        .eq('user_id', userId)
        .order('start_date', { ascending: false })
      if (!active) return
      if (error) setError(error.message)
      else {
        setRequests(data || [])
        setError('')
      }
      setLoading(false)
    }

    fetchRequests()

    // Realtime needs leave_requests in the supabase_realtime publication
    // (supabase_schema_v4.sql). Refetching on focus covers it otherwise.
    const channel = supabase
      .channel(`leave_${userId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'leave_requests', filter: `user_id=eq.${userId}` },
        fetchRequests)
      .subscribe()
    window.addEventListener('focus', fetchRequests)

    return () => {
      active = false
      window.removeEventListener('focus', fetchRequests)
      supabase.removeChannel(channel)
    }
  }, [userId])

  if (loading) return <div className="py-6 text-center text-sm text-slate-500">Loading leave records...</div>
  if (error) return <div className="p-3 rounded-xl bg-red-900/30 border border-red-800/40 text-red-300 text-sm">Could not load leave records: {error}</div>

  const years = [...new Set([new Date().getFullYear(), ...requests.map(leaveYear)])].sort((a, b) => b - a)
  const { rows, unpaidUsed } = computeLeaveBalances(requests, credits, year)
  const history = requests.filter(r => leaveYear(r) === year)
  const total = (field) => rows.reduce((s, r) => s + r[field], 0)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-white">Balance &amp; usage</h4>
        <select className="input w-28 py-1 text-xs" aria-label="Leave year"
          value={year} onChange={e => setYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800/40">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500">
              <th className="text-left font-medium pb-1">Type</th>
              <th className="text-right font-medium pb-1">Credits</th>
              <th className="text-right font-medium pb-1">Used</th>
              <th className="text-right font-medium pb-1">Pending</th>
              <th className="text-right font-medium pb-1">Remaining</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map(r => (
              <tr key={r.key}>
                <td className="font-sans text-slate-400 py-0.5">{r.label}</td>
                <td className="text-right text-slate-300">{r.allotted}</td>
                <td className="text-right text-slate-300">{r.used}</td>
                <td className="text-right text-amber-400">{r.pending}</td>
                <td className={`text-right font-bold ${r.remaining < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{r.remaining}</td>
              </tr>
            ))}
            <tr className="border-t border-slate-800/60">
              <td className="font-sans text-slate-300 font-medium pt-1">Total</td>
              <td className="text-right text-white pt-1">{total('allotted')}</td>
              <td className="text-right text-white pt-1">{total('used')}</td>
              <td className="text-right text-amber-400 pt-1">{total('pending')}</td>
              <td className="text-right text-brand-400 font-bold pt-1">{total('remaining')}</td>
            </tr>
          </tbody>
        </table>
        {unpaidUsed > 0 && (
          <div className="text-xs text-slate-500 mt-2">Unpaid leave taken: {unpaidUsed} day{unpaidUsed > 1 ? 's' : ''}</div>
        )}
      </div>

      <h4 className="text-sm font-medium text-white">Leave history ({history.length})</h4>
      {history.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">No leave requests in {year}.</div>
      ) : (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800/40 divide-y divide-slate-800/60">
          {history.map(r => (
            <div key={r.id} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-white">{r.leave_type}</span>
                {STATUS_BADGES[r.status]}
              </div>
              <div className="text-xs text-slate-400 font-mono">
                {format(parseISO(r.start_date), 'MMM d')} → {format(parseISO(r.end_date), 'MMM d, yyyy')}
                <span className="ml-2 text-brand-400">{r.days_requested} day{r.days_requested > 1 ? 's' : ''}</span>
              </div>
              <div className="text-xs text-slate-500 truncate">{r.reason}</div>
              {r.rejection_reason && <div className="text-xs text-red-400">Rejected: {r.rejection_reason}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
