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

// SQLite's timezone-less timestamps are UTC, never the browser's local zone.
export function utcTime(value) {
  if (!value) return NaN
  const text = String(value).trim().replace(' ', 'T')
  return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(text) ? text : text + (text.length === 10 ? 'T00:00:00Z' : 'Z'))
}
export function beijingDay(value = new Date()) {
  const time = value instanceof Date ? value.getTime() : utcTime(value)
  return Number.isFinite(time) ? new Date(time + 8 * 3600e3).toISOString().slice(0, 10) : ''
}
export function shiftDay(day, amount) {
  const time = Date.parse(`${day}T00:00:00Z`)
  return Number.isFinite(time) ? new Date(time + amount * DAY).toISOString().slice(0, 10) : ''
}
export function anniversaryDays(date, now = new Date()) {
  const key = String(date || '').slice(0, 10)
  const start = Date.parse(key + 'T00:00:00Z')
  return Number.isFinite(start) ? Math.floor((Date.parse(beijingDay(now) + 'T00:00:00Z') - start) / DAY) + 1 : null
}
export function dateLabel(day, now = new Date()) {
  if (!day) return '日期未记录'
  const today = beijingDay(now), parts = day.split('-').map(Number)
  const date = `${parts[1]} 月 ${parts[2]} 日`
  return day === today ? `今天 · ${date}` : day === shiftDay(today, -1) ? `昨天 · ${date}` : `${day.slice(0, 4) !== today.slice(0, 4) ? parts[0] + ' 年 ' : ''}${date}`
}
export function relativeTime(value, now = new Date()) {
  const time = utcTime(value), diff = Math.max(0, (now.getTime() - time) / 1000)
  if (!Number.isFinite(time)) return ''
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  // 上面按北京日期分组，这里也按日期算天数，不然「12 月 27 日」底下会写「1 天前」
  const days = Math.round((Date.parse(beijingDay(now) + 'T00:00:00Z') - Date.parse(beijingDay(value) + 'T00:00:00Z')) / DAY)
  if (days < 7) return `${days} 天前`
  return beijingDay(value)
}
// 标题只从原文里取：开头的【标题】、「短语：」（仅自动同步的那批）或够短的第一行；取不到就只放正文，不编。
// 自动同步的记忆开头是文件名，如【user-serena-food-prefs-1004】，那是给机器看的，显示时去掉，库里不动。
export function memoryText(content = '') {
  const original = String(content), synced = /^\s*【[a-z0-9_-]+】\s*/.exec(original)
  const text = synced ? original.slice(synced[0].length) : original
  const tagged = !synced && /^\s*【([^】\n]{1,24})】\s*/.exec(text)
  if (tagged && text.slice(tagged[0].length).trim()) return { title: tagged[1], body: text.slice(tagged[0].length).trim() }
  const lead = synced && /^([^\s：:，。；「」（）()]{3,12})[：:]\s*(?=\S)/.exec(text)
  if (lead) return { title: lead[1], body: text.slice(lead[0].length) }
  const lines = text.trim().split('\n'), first = lines[0].replace(/^\s{0,3}#{1,6}\s*/, '').replace(/\*\*|__|`/g, '').trim()
  const body = lines.slice(1).join('\n').trim()
  return first && [...first].length <= 20 && body ? { title: first, body } : { title: '', body: text }
}

// The API returns rolling 84-day Beijing buckets. A Monday-aligned page can
// overlap two API windows; fetch both and merge (not sum) date keys.
export function heatWindow(page = 0, now = new Date()) {
  const today = beijingDay(now), weekday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7
  const monday = shiftDay(today, -weekday - page * 84)
  const start = shiftDay(monday, -77)
  const end = shiftDay(monday, 6)
  const oldest = weekday + page * 84 + 77
  const newest = Math.max(0, page * 84 + weekday - 6)
  const offsets = []
  for (let offset = Math.floor(newest / 84) * 84; offset <= oldest; offset += 84) offsets.push(offset)
  return { today, start, end, offsets, days: Array.from({ length: 84 }, (_, i) => shiftDay(start, i)) }
}
export function weeklyBars(series, now = new Date()) {
  return (Array.isArray(series) ? series.slice(-12) : []).map((n, i, rows) => ({ n, date: beijingDay(new Date(now.getTime() - (rows.length - i) * 7 * DAY)) }))
}
export function chartCeiling(values) {
  const max = Math.max(1, ...values), raw = max / 4, unit = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find(n => n * unit >= raw) * unit)
  return Math.ceil(step) * 4
}

// /filter's date is UTC; a Beijing day spans two UTC dates. Keep this
// compatibility correction here, without changing the backend or 昭华.
export async function listBeijingDay(list, params, date) {
  const batches = await Promise.all([shiftDay(date, -1), date].map(day => list({ ...params, date: day, limit: 500 })))
  const rows = [...new Map(batches.flat().filter(m => beijingDay(m.created_at) === date).map(m => [m.id, m])).values()]
    .sort((a, b) => utcTime(b.created_at) - utcTime(a.created_at))
  return { rows: rows.slice(0, params.limit), truncated: batches.some(rows => rows.length >= 500) }
}
