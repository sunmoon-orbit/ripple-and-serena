const DAY = 86400000
export function together(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = type => Number(parts.find(part => part.type === type).value)
  const y = get('year'), m = get('month'), d = get('day')
  const days = Math.max(1, Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(2025, 9, 10)) / DAY) + 1)
  const year = Math.max(1, y - 2025 + (m > 10 || (m === 10 && d >= 10) ? 1 : 0))
  return { days, volume: String(year).padStart(2, '0') }
}
export function count(n) {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n.toLocaleString('en-US') : '—'
}

// 库里存的是 UTC（有的带 Z 有的不带），给她看北京时间的几点几分
export function clock(at) {
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)/.exec(at || '')
  if (!m) return ''
  return new Date(new Date(`${m[1]}T${m[2]}Z`).getTime() + 8 * 3600e3).toISOString().slice(11, 16)
}
