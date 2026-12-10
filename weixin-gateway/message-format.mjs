const STICKER_ORIGIN = 'https://memory.ravenlove.cc'
const STICKER_PREFIX = '/raven/stickers/'

export function stickerFilename(rawUrl) {
  try {
    const url = new URL(rawUrl)
    if (url.origin !== STICKER_ORIGIN || !url.pathname.startsWith(STICKER_PREFIX)) return ''
    const file = decodeURIComponent(url.pathname.slice(STICKER_PREFIX.length))
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file) || file.includes('..')) return ''
    return file
  } catch { return '' }
}

export function splitReply(text, allowedStickers) {
  const cleaned = String(text || '').replace(/\[(?:breath|laughter|sigh|laugh)\]/gi, '').trim()
  let parts = cleaned.split(/\s*\[MSG\]\s*/).map((x) => x.trim()).filter(Boolean)
  if (!parts.length) parts = [cleaned || '…']
  if (parts.length > 3) parts = [parts[0], parts[1], parts.slice(2).join('\n')]

  const events = []
  const imageRe = /!\[([^\]]*)\]\(([^)]+)\)/g
  for (const part of parts) {
    let cursor = 0
    for (const match of part.matchAll(imageRe)) {
      const before = part.slice(cursor, match.index).trim()
      if (before) events.push({ type: 'text', text: before })
      const file = stickerFilename(match[2].trim())
      if (file && allowedStickers.has(file)) events.push({ type: 'sticker', file, alt: match[1].trim() })
      else if (match[1].trim()) events.push({ type: 'text', text: match[1].trim() })
      cursor = match.index + match[0].length
    }
    const after = part.slice(cursor).trim()
    if (after) events.push({ type: 'text', text: after })
  }
  return events.length ? events : [{ type: 'text', text: '…' }]
}
