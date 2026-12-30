function cell(value) {
  if (value === null || value === undefined) return ''
  let s = String(value)
  // Stop spreadsheet apps from running user-typed text as a formula
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// columns: [[header, row => value], ...]
export function toCsv(columns, rows) {
  return [
    columns.map(([header]) => cell(header)).join(','),
    ...rows.map(row => columns.map(([, get]) => cell(get(row))).join(',')),
  ].join('\r\n')
}

export function downloadCsv(filename, csv) {
  // The BOM makes Excel read the file as UTF-8
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
