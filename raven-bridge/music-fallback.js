// 自己的音乐源（1219）：GD Studio 公共接口 521 趴了，她「要，你有空就搭」。
// 一台海外闲置机（新加坡）上跑 guohuiyuan/go-music-dl 的 web 模式，地址在仓库外 ~/.music-dl-base，
// 只对 tailscale0 开放。新加坡拿不到网易云整曲，JOOX（东南亚）和酷狗能拿到，所以退路只问这两家。
// GD 请求失败时，/raven/gd 改问这里，再把结果翻成 GD 的格式，页面不用改：
//   search → [{id,name,artist[],album,pic_id,url_id,lyric_id,source}]，三个 id 都是同一个令牌
//   url    → {url:'/raven/gd-stream?t=…&s=…'}，桥从 qizhi 转流（带 Range），签名六小时有效
//   pic    → {url: 封面}
//   lyric  → {lyric: LRC 文本}
// 令牌 = 'mdl.' + base64url(JSON{s,i,e,n,a,c})，s 源、i id、e extra、n 歌名、a 歌手、c 封面。

const crypto = require('crypto')
const http = require('http')

const fs = require('fs'), os = require('os'), path = require('path')
const BASE = process.env.MUSIC_DL_BASE || (() => { try { return fs.readFileSync(path.join(os.homedir(), '.music-dl-base'), 'utf8').trim() } catch { return '' } })()
const SOURCES = ['joox', 'kugou']
const SECRET = crypto.randomBytes(24)        // 桥重启后旧的播放链接作废，页面会重新要
const STREAM_TTL = 6 * 3600e3

const unesc = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const b64u = s => Buffer.from(s).toString('base64url')
const isToken = id => typeof id === 'string' && id.startsWith('mdl.')
function readToken(id) { try { return JSON.parse(Buffer.from(String(id).slice(4), 'base64url').toString()) } catch { return null } }

async function get(p, params, as = 'text') {
  if (!BASE) throw new Error('没配 ~/.music-dl-base')
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) (Array.isArray(v) ? v : [v]).forEach(x => q.append(k, x))
  const r = await fetch(`${BASE}${p}?${q}`, { signal: AbortSignal.timeout(25000) })
  if (!r.ok) throw new Error('music-dl ' + r.status)
  return as === 'json' ? r.json() : r.text()
}

// 搜索页是渲染好的 HTML，每首歌一个带 data-id/data-source/... 的元素，逐个抠出来
function parseSongs(html) {
  const out = []
  const re = /<[a-z]+\b[^>]*\bdata-id="([^"]*)"[^>]*>/gi
  let m
  while ((m = re.exec(html))) {
    const tag = m[0]
    const attr = k => { const x = tag.match(new RegExp(`\\bdata-${k}=(?:"([^"]*)"|'([^']*)')`)); return x ? unesc(x[1] ?? x[2]) : '' }
    const source = attr('source'), name = attr('name')
    if (!source || !name) continue
    let extra = {}; try { extra = JSON.parse(attr('extra') || '{}') } catch {}
    out.push({ source, id: unesc(m[1]), name, artist: attr('artist'), album: attr('album'), cover: attr('cover'), duration: +attr('duration') || 0, extra })
  }
  return out
}

async function search(keyword, count = 3) {
  const html = await get('/search', { q: keyword, type: 'song', sources: SOURCES })
  const songs = parseSongs(html).filter(s => s.duration === 0 || s.duration >= 60)   // 60 秒以下多半是试听片段
  songs.sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source))
  return songs.slice(0, Math.max(1, Math.min(+count || 3, 20))).map(s => {
    const tok = 'mdl.' + b64u(JSON.stringify({ s: s.source, i: s.id, e: s.extra, n: s.name, a: s.artist, c: s.cover }))
    return { id: tok, url_id: tok, pic_id: tok, lyric_id: tok, name: s.name, artist: s.artist ? s.artist.split(/\s*[\/、,&]\s*/) : [], album: s.album, source: 'mdl' }
  })
}

const sign = (t, exp) => crypto.createHmac('sha256', SECRET).update(`${t}|${exp}`).digest('base64url')

async function url(tok) {
  const t = readToken(tok); if (!t) return { url: '' }
  const r = await get('/inspect', { id: t.i, source: t.s, extra: JSON.stringify(t.e || {}) }, 'json').catch(() => null)
  if (!r || !r.valid) return { url: '' }
  const exp = Date.now() + STREAM_TTL
  return { url: `/raven/gd-stream?t=${encodeURIComponent(tok)}&x=${exp}&s=${sign(tok, exp)}`, br: 320, size: r.size || '' }
}

function pic(tok) { const t = readToken(tok); return { url: (t && t.c) || '' } }

async function lyric(tok) {
  const t = readToken(tok); if (!t) return { lyric: '' }
  const txt = await get('/lyric', { id: t.i, source: t.s, extra: JSON.stringify(t.e || {}), name: t.n, artist: t.a, format: 'lrc' }).catch(() => '')
  return { lyric: txt }
}

// GD 那套参数进来，翻成上面几个；返回 JSON 字符串，没有就 null
async function handle(q) {
  const types = q.get('types'), id = q.get('id') || ''
  if (types === 'search') return JSON.stringify(await search(q.get('name') || '', q.get('count')))
  if (!isToken(id)) return null
  if (types === 'url') return JSON.stringify(await url(id))
  if (types === 'pic') return JSON.stringify(pic(id))
  if (types === 'lyric') return JSON.stringify(await lyric(id))
  return null
}

// /raven/gd-stream：验签，然后从 qizhi 转音频流，Range 原样带过去（拖进度条要用）
function stream(req, res, url) {
  const tok = url.searchParams.get('t') || '', exp = +url.searchParams.get('x') || 0, s = url.searchParams.get('s') || ''
  const want = sign(tok, exp)
  if (!isToken(tok) || exp < Date.now() || s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) {
    res.writeHead(403); res.end(); return
  }
  const t = readToken(tok)
  const q = new URLSearchParams({ id: t.i, source: t.s, extra: JSON.stringify(t.e || {}), name: t.n || '', artist: t.a || '', stream: '1' })
  const headers = {}; if (req.headers.range) headers.range = req.headers.range
  const up = http.get(`${BASE}/download?${q}`, { headers, timeout: 30000 }, r => {
    const h = { 'Cache-Control': 'no-store' }
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[k]) h[k] = r.headers[k]
    res.writeHead(r.statusCode || 502, h)
    r.pipe(res)
  })
  up.on('timeout', () => up.destroy(new Error('timeout')))
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
  req.on('close', () => up.destroy())
}

module.exports = { handle, stream, isToken, parseSongs }
