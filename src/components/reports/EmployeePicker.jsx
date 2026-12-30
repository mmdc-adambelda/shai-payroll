import { useState, useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'

// Multi-select of employees. An empty selection means everyone.
export default function EmployeePicker({ employees, selected, onChange }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const shown = employees.filter(e => e.full_name?.toLowerCase().includes(search.toLowerCase()))
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id])

  const label = selected.length === 0 ? 'All employees'
    : selected.length === 1 ? employees.find(e => e.id === selected[0])?.full_name
    : `${selected.length} employees`

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="input py-2 text-sm w-56 flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <ChevronDown className="w-4 h-4 flex-shrink-0 text-slate-500" />
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-72 rounded-xl bg-slate-900 border border-slate-700/60 shadow-xl p-2">
          <input className="input py-1.5 text-sm w-full" placeholder="Search employees..." autoFocus
            value={search} onChange={e => setSearch(e.target.value)} />
          <div className="flex justify-between px-1 py-2 text-xs">
            <button type="button" className="text-brand-300 hover:underline"
              onClick={() => onChange([...new Set([...selected, ...shown.map(e => e.id)])])}>
              Select {search ? 'matches' : 'all'}
            </button>
            <button type="button" className="text-slate-400 hover:underline" onClick={() => onChange([])}>
              Clear (all employees)
            </button>
          </div>
          <div className="max-h-60 overflow-y-auto">
            {shown.map(e => (
              <label key={e.id} className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-slate-300 hover:bg-slate-800 cursor-pointer">
                <input type="checkbox" checked={selected.includes(e.id)} onChange={() => toggle(e.id)} />
                {e.full_name}
              </label>
            ))}
            {shown.length === 0 && <div className="px-2 py-3 text-xs text-slate-500">No matches.</div>}
          </div>
        </div>
      )}
    </div>
  )
}
