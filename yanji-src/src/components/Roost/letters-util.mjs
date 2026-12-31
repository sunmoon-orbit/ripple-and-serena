// 衔信的纯函数：日期、分组、对方是谁、贴哪张邮票。单独放一个文件方便测。
const ME = new Set(['涟言', '阿言', 'Ripple', 'Ripple Reed'])

// 笔友邮件的 sent_at 带 Z，是 UTC；手动录入的只有日期。都换成北京那天。
export function letterDate(l) {
  const raw = String(l?.sent_at || l?.created_at || '').trim()
  if (!raw) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const iso = raw.replace(' ', 'T')
  const t = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : iso + 'Z')
  if (Number.isNaN(t)) return raw.slice(0, 10)
  return new Date(t + 8 * 3600000).toISOString().slice(0, 10)
}

export function groupByMonth(list) {
  const groups = []
  const sorted = [...list].sort((a, b) => letterDate(b).localeCompare(letterDate(a)) || b.id - a.id)
  for (const l of sorted) {
    const d = letterDate(l)
    const label = d ? `${d.slice(0, 4)} 年 ${Number(d.slice(5, 7))} 月` : '没写日期'
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] })
    groups.at(-1).items.push(l)
  }
  return groups
}

// 老数据有几封寄出的信把对方填在了寄信人那格，也认出来
export function counterpart(l) {
  const [first, second] = l?.direction === 'out' ? [l.recipient, l.sender] : [l?.sender, l?.recipient]
  for (const n of [first, second]) {
    const name = String(n || '').trim()
    if (name && !ME.has(name)) return name
  }
  return ''
}

export function whoLine(l) {
  const name = counterpart(l) || (l?.category === 'love' ? '阿颖' : '')
  if (l?.direction === 'out') return name ? `寄给 ${name}` : '寄出的信'
  return name ? `来自 ${name}` : '收到的信'
}

export function stampKind(l) {
  if (l?.category === 'love') return 'love'
  const m = Number(letterDate(l).slice(5, 7))
  if (m >= 3 && m <= 5) return 'spring'
  if (m >= 6 && m <= 8) return 'summer'
  if (m >= 9 && m <= 11) return 'autumn'
  return 'winter'
}

export function searchLetters(list, q) {
  const words = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return list
  return list.filter((l) => {
    const hay = [l.title, l.sender, l.recipient, letterDate(l), letterDate(l).replaceAll('-', '.')].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}
