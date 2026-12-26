import { STATUS } from './supabase'

// Leave types that draw from a credit column on profiles. Unpaid Leave has none.
export const LEAVE_CREDIT_TYPES = [
  { type: 'Sick Leave',                key: 'leave_sick',      label: 'Sick Leave' },
  { type: 'Vacation Leave',            key: 'leave_vacation',  label: 'Vacation Leave' },
  { type: 'Emergency Leave',           key: 'leave_emergency', label: 'Emergency Leave' },
  { type: 'Maternity/Paternity Leave', key: 'leave_maternity', label: 'Maternity/Paternity' },
]

// A request counts toward the year it starts in.
export const leaveYear = (request) => Number(request.start_date.slice(0, 4))

// Credits are a yearly allotment: remaining = allotment - approved days that year.
export function computeLeaveBalances(requests, credits, year) {
  const inYear = requests.filter(r => leaveYear(r) === year)
  const sumDays = (type, status) => inYear
    .filter(r => r.leave_type === type && r.status === status)
    .reduce((s, r) => s + (r.days_requested || 0), 0)

  const rows = LEAVE_CREDIT_TYPES.map(({ type, key, label }) => {
    const allotted = credits[key] || 0
    const used = sumDays(type, STATUS.APPROVED)
    return { key, label, allotted, used, pending: sumDays(type, STATUS.PENDING), remaining: allotted - used }
  })

  return {
    rows,
    unpaidUsed: sumDays('Unpaid Leave', STATUS.APPROVED),
  }
}
