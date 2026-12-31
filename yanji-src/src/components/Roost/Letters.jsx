import { useState, useEffect, useCallback, useRef } from 'react'
import PickerSelect from '../PickerSelect'
import { useStore } from '../../store'
import { showToast } from '../Toast'
import { fetchLetterAnnotations, createLetterAnnotation, deleteLetterAnnotation } from '../../api/moonMemory'
import { isFavorite, loadFavoriteKeys, setFavorite, subscribeFavorites } from '../../api/favorites'
import { letterDate, groupByMonth, counterpart, whoLine, stampKind, searchLetters } from './letters-util.mjs'
import crowLetter from '../../assets/letters/crow-letter.webp'
import feather from '../../assets/letters/feather.webp'
import stampSpring from '../../assets/letters/stamp-spring.webp'
import stampSummer from '../../assets/letters/stamp-summer.webp'
import stampAutumn from '../../assets/letters/stamp-autumn.webp'
import stampWinter from '../../assets/letters/stamp-winter.webp'
import stampLove from '../../assets/letters/stamp-love.webp'

// 衔信改版（2027 元旦，阿曜出图、阿颖拍板）：按月翻的信柜 + 一整张信纸 + 邮票。
const STAMPS = { spring: stampSpring, summer: stampSummer, autumn: stampAutumn, winter: stampWinter, love: stampLove }

// 信纸正文的衬线字体自带「⬛」字形，会把黑鸟 🐦‍⬛ 拆成蓝鸟 + 黑方块（1002，换字体栈在她手机上没救回来）。
// 这里只把这一串画成本地小图：文字原样留在 DOM 里（透明），划线批注按字符偏移算，不受影响。
const CROW_SEQ = '\u{1F426}\u200D\u2B1B'
function withCrow(text) {
  if (!text || !text.includes(CROW_SEQ)) return text
  return text.split(CROW_SEQ).flatMap((part, i, all) => (
    i < all.length - 1
      ? [part, <span key={i} className="crow-inline" role="img" aria-label="乌鸦">{CROW_SEQ}</span>]
      : [part]
  ))
}

// 有些信是带 markdown 加粗写的：星号藏起来、字加粗。星号仍留在 DOM 里，划线偏移不变。
function letterText(text) {
  return String(text).split(/(\*\*[^*\n]+\*\*)/).map((part, i) => (
    i % 2 ? <b key={i}><i className="lt-md">**</i>{withCrow(part.slice(2, -2))}<i className="lt-md">**</i></b> : <span key={i}>{withCrow(part)}</span>
  ))
}

const ANNO_COLORS = [
  { id: 'yellow', hex: '#f5d76e' },
  { id: 'pink', hex: '#f0a6c0' },
  { id: 'blue', hex: '#9ec5e8' },
  { id: 'green', hex: '#a8d8b0' },
]
const ANNO_HEX = Object.fromEntries(ANNO_COLORS.map((c) => [c.id, c.hex]))

function buildLetterSegments(content, annos) {
  const points = new Set([0, content.length])
  for (const a of annos) {
    points.add(Math.max(0, Math.min(a.start_off, content.length)))
    points.add(Math.max(0, Math.min(a.end_off, content.length)))
  }
  const sorted = [...points].sort((x, y) => x - y)
  const segs = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const [s, e] = [sorted[i], sorted[i + 1]]
    if (s >= e) continue
    const covering = annos.filter((a) => a.start_off <= s && a.end_off >= e)
    segs.push({ start: s, text: content.slice(s, e), annos: covering })
  }
  return segs
}

const LETTER_CATS = [['all', '全部'], ['love', '鸾笺'], ['penpal', '笔友']]
const emptyCompose = { category: 'penpal', direction: 'in', sender: '', recipient: '', title: '', body: '', sent_at: '' }
const SIZES = [15.5, 17, 19]
const SEEN_KEY = 'yanji-letters-seen'

const readSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY)) || null } catch { return null } }
const writeSeen = (v) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(v)) } catch { /* 存不下就算了 */ } }

// 主题里没有「夜间」这个开关，她自己调的底色也可能是深的：看实际底色有多暗
function isDarkNow() {
  const c = document.createElement('canvas').getContext('2d')
  if (!c) return false
  c.fillStyle = '#fff'
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#fff'
  c.fillRect(0, 0, 1, 1)
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data
  return 0.299 * r + 0.587 * g + 0.114 * b < 110
}

const Svg = ({ size = 24, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{children}</svg>
)

// 带翅膀的心 —— 鸾笺专属
function WingedHeart({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M32 22 C28 13 14 13 14 25 C14 37 32 50 32 50 C32 50 50 37 50 25 C50 13 36 13 32 22 Z" />
      <path d="M14 27 C7 22 2 25 2 31 C6 28 9 29 12 32" />
      <path d="M50 27 C57 22 62 25 62 31 C58 28 55 29 52 32" />
    </svg>
  )
}

// 寄出：红信封带火漆、箭头朝外；收到：蓝信封敞着口、箭头朝里
function EnvelopeIcon({ out }) {
  return (
    <svg width="40" height="28" viewBox="0 0 40 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {out ? <>
        <path d="M28 12V7.5A1.5 1.5 0 0 0 26.5 6h-23A1.5 1.5 0 0 0 2 7.5v14A1.5 1.5 0 0 0 3.5 23h23a1.5 1.5 0 0 0 1.5-1.5V20" />
        <path d="M2.5 7l10.3 7M27.5 7l-10.3 7" /><circle cx="15" cy="15" r="2.6" fill="currentColor" />
        <path d="M24 16h13M33.5 12.5L37 16l-3.5 3.5" />
      </> : <>
        <path d="M2 11.5L15 3l13 8.5V23a1.5 1.5 0 0 1-1.5 1.5h-23A1.5 1.5 0 0 1 2 23z" />
        <path d="M2.5 12L15 19l12.5-7" /><path d="M38 18h-7M34 14.5L30.5 18l3.5 3.5" />
      </>}
    </svg>
  )
}

function Stamp({ letter }) {
  const kind = stampKind(letter)
  return (
    <div className="lt-stamp" aria-hidden="true">
      <img src={STAMPS[kind]} alt="" />
      <svg className="lt-postmark" viewBox="0 0 60 34" fill="none" stroke="currentColor" strokeWidth="1.3">
        {[4, 12, 20, 28].map((y) => <path key={y} d={`M1 ${y + 2}q7-6 14 0t14 0t14 0t14 0`} />)}
      </svg>
    </div>
  )
}

export default function Letters({ onClose, onCount }) {
  const moonMemory = useStore((s) => s.moonMemory)
  const base = (moonMemory?.baseUrl || moonMemory?.apiUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
  const token = moonMemory?.apiToken
  const moonCfg = { baseUrl: base, apiToken: token }
  const favCfg = { ...moonCfg, enabled: true }

  const [letters, setLetters] = useState([])
  const [status, setStatus] = useState('loading')   // loading / ready / error / notoken
  const [view, setView] = useState('list')          // list / detail / compose
  const [cat, setCat] = useState('all')
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [withWho, setWithWho] = useState('')        // 「查看往来」：只看跟这一位的
  const [selected, setSelected] = useState(null)
  const [compose, setCompose] = useState(emptyCompose)
  const [sending, setSending] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [sizeIdx, setSizeIdx] = useState(() => { const n = Number(localStorage.getItem('yanji-letters-size') ?? 1); return SIZES[n] ? n : 1 })
  const [seen, setSeen] = useState(readSeen)
  const [night] = useState(isDarkNow)
  const [, bumpFav] = useState(0)

  const [annos, setAnnos] = useState([])
  const [pending, setPending] = useState(null)
  const [composing, setComposing] = useState(false)
  const [annoColor, setAnnoColor] = useState('yellow')
  const [annoNote, setAnnoNote] = useState('')
  const [annoAuthor, setAnnoAuthor] = useState('阿颖')
  const textRef = useRef(null)
  const scrollRef = useRef(null)
  const listScroll = useRef(0)
  const openSeq = useRef(0)

  const request = useCallback(async (path, options = {}) => {
    const r = await fetch(`${base}/letters${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    })
    if (!r.ok) throw new Error(`letters ${r.status}`)
    return r.json()
  }, [base, token])

  const load = useCallback(async () => {
    if (!token) { setStatus('notoken'); return }
    try {
      const data = await request('')
      const rows = Array.isArray(data) ? data : []
      setLetters(rows); setStatus('ready'); onCount?.(rows.length)
      // 第一次打开改版：以前的信都算看过，只有这以后新来的才亮星
      setSeen((prev) => {
        if (prev) return prev
        const first = { since: rows.reduce((m, l) => Math.max(m, l.id), 0), opened: [] }
        writeSeen(first)
        return first
      })
    } catch { setStatus('error') }
  }, [token, request, onCount])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (token) loadFavoriteKeys({ baseUrl: base, apiToken: token, enabled: true })
    return subscribeFavorites(() => bumpFav((n) => n + 1))
  }, [base, token])

  // 从信纸回到列表，停在刚才翻到的地方
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = view === 'list' ? listScroll.current : 0
  }, [view])

  const isNew = (l) => l.direction === 'in' && seen && l.id > seen.since && !seen.opened.includes(l.id)

  async function openLetter(id) {
    const seq = ++openSeq.current
    listScroll.current = scrollRef.current?.scrollTop || 0
    try {
      const full = await request(`/${id}`)
      if (seq !== openSeq.current) return
      setSelected(full); setAnnos([]); setView('detail')
      resetAnno(); setMenuOpen(false); setConfirmDel(false)
      if (seen && id > seen.since && !seen.opened.includes(id)) {
        const next = { ...seen, opened: [...seen.opened, id] }
        setSeen(next); writeSeen(next)
      }
      const rows = await fetchLetterAnnotations(moonCfg, id).catch(() => [])
      if (seq === openSeq.current) setAnnos(Array.isArray(rows) ? rows : [])
    } catch { showToast('这封没打开，再点一次试试', 'error') }
  }

  function backToList() { openSeq.current++; setView('list'); setSelected(null); setMenuOpen(false); resetAnno() }

  function showExchange() {
    const love = selected.category === 'love'
    setCat(love ? 'love' : 'all'); setWithWho(love ? '' : counterpart(selected))
    setQuery(''); setSearching(false); listScroll.current = 0
    backToList()
  }

  async function toggleFav() {
    const key = `letter:${selected.id}`
    const on = !isFavorite(key)
    const d = letterDate(selected)
    try {
      await setFavorite(favCfg, {
        id: key,
        // 收藏本只分「我／阿言」两种人；笔友来的信在正文头一行写清是谁寄的
        role: counterpart(selected) !== '阿颖' && selected.direction === 'in' && selected.category !== 'love' ? 'assistant' : selected.direction === 'in' ? 'user' : 'assistant',
        content: `【衔信】《${selected.title || '无题'}》 ${whoLine(selected)}${d ? ' · ' + d : ''}\n\n${selected.body || ''}`,
        createdAt: d ? `${d}T00:00:00+08:00` : '',
      }, on)
      showToast(on ? '收进收藏了' : '从收藏里拿出来了')
    } catch (e) { showToast(e.message || '收藏失败', 'error') }
  }

  async function removeSelected() {
    const seq = openSeq.current
    try {
      await request(`/${selected.id}`, { method: 'DELETE' })
      showToast('已删除'); load()
      if (seq === openSeq.current) backToList()
    } catch { showToast('没删掉，网络不太好', 'error') }
  }

  async function submitLetter() {
    if (!compose.body.trim()) { showToast('信的内容不能为空', 'error'); return }
    if (!token) { showToast('未配置记忆库 Token', 'error'); return }
    setSending(true)
    try {
      await request('', { method: 'POST', body: JSON.stringify({ ...compose, sent_at: compose.sent_at || null, source: 'manual' }) })
      setCompose(emptyCompose); setView('list'); load()
    } catch { showToast('没寄出去，信还在这儿', 'error') } finally { setSending(false) }
  }

  function cycleSize() {
    const n = (sizeIdx + 1) % SIZES.length
    setSizeIdx(n)
    try { localStorage.setItem('yanji-letters-size', String(n)) } catch { /* 无所谓 */ }
  }

  function resetAnno() { setPending(null); setComposing(false); setAnnoNote('') }

  useEffect(() => {
    if (!selected) return
    function onSelChange() {
      if (composing) return
      const sel = window.getSelection()
      const el = textRef.current
      if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) return
      const range = sel.getRangeAt(0)
      if (!el.contains(range.commonAncestorContainer)) return
      const pre = range.cloneRange()
      pre.selectNodeContents(el)
      pre.setEnd(range.startContainer, range.startOffset)
      const start = pre.toString().length
      const quote = range.toString()
      if (!quote.trim()) return
      setPending({ start, end: start + quote.length, quote })
    }
    document.addEventListener('selectionchange', onSelChange)
    return () => document.removeEventListener('selectionchange', onSelChange)
  }, [selected, composing])

  async function submitAnno() {
    if (!pending || !selected) return
    const seq = openSeq.current
    try {
      const created = await createLetterAnnotation(moonCfg, selected.id, {
        start_off: pending.start, end_off: pending.end, quote: pending.quote.slice(0, 200),
        author: annoAuthor, color: annoColor, note: annoNote.trim(),
      })
      if (seq !== openSeq.current) return   // 等的时候已经翻到别的信了
      setAnnos((prev) => [...prev, created].sort((a, b) => a.start_off - b.start_off))
      resetAnno(); setAnnoColor('yellow')
      window.getSelection()?.removeAllRanges()
      showToast('划下了这一句')
    } catch { showToast('批注失败', 'error') }
  }

  async function removeAnno(id) {
    try {
      await deleteLetterAnnotation(moonCfg, id)
      setAnnos((prev) => prev.filter((a) => a.id !== id))
    } catch { showToast('删除失败', 'error') }
  }

  let shown = cat === 'all' ? letters : letters.filter((l) => l.category === cat)
  if (withWho) shown = shown.filter((l) => counterpart(l) === withWho)
  shown = searchLetters(shown, query)
  const groups = groupByMonth(shown)

  return (
    <div className={'lt-page' + (night ? ' lt-night' : '')} role="dialog" aria-label="衔信">
      <div className="lt-inner">
        {view === 'list' && <>
          <header className="lt-head">
            <h2 className="lt-title">衔信<img src={crowLetter} alt="" /></h2>
            <button type="button" className="lt-icon-btn" onClick={onClose} aria-label="关上"><Svg><path d="M5 5l14 14M19 5L5 19" /></Svg></button>
          </header>
          <nav className="lt-tabs">
            {LETTER_CATS.map(([k, label]) => (
              <button type="button" key={k} className={'lt-tab' + (cat === k ? ' active' : '')} onClick={() => { setCat(k); setWithWho('') }}>{label}</button>
            ))}
            <button type="button" className="lt-icon-btn lt-search-btn" aria-label="找信" aria-pressed={searching}
              onClick={() => { setSearching(!searching); if (searching) setQuery('') }}><Svg><circle cx="11" cy="11" r="6.5" /><path d="M16 16l5 5" /></Svg></button>
          </nav>
          {searching && <input className="lt-search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="标题、名字，或者 2026.11" />}
          {withWho && <button type="button" className="lt-with" onClick={() => setWithWho('')}>和{withWho}的往来 · {shown.length} 封<span aria-label="看全部">✕</span></button>}
          <main className="lt-scroll" ref={scrollRef}>
            {groups.map((g) => (
              <section key={g.label}>
                <h3 className="lt-month">{g.label}</h3>
                {g.items.map((l) => (
                  <button type="button" key={l.id} className="lt-row" onClick={() => openLetter(l.id)}>
                    <span className={'lt-env ' + (l.category === 'love' ? 'love' : l.direction === 'out' ? 'out' : 'in')}>
                      {l.category === 'love' ? <WingedHeart /> : <EnvelopeIcon out={l.direction === 'out'} />}
                      {isNew(l) && <i className="lt-new" aria-label="还没拆">✦</i>}
                    </span>
                    <span className="lt-row-main">
                      <b>{l.title || '（无题）'}</b>
                      <small>{whoLine(l)}</small>
                    </span>
                    <time>{letterDate(l).slice(5).replace('-', '.')}</time>
                  </button>
                ))}
              </section>
            ))}
            {!shown.length && <div className="lt-empty">
              <img src={feather} alt="" />
              <span>{status === 'loading' ? '乌鸦在路上……' : status === 'error' ? '信柜没打开' : status === 'notoken' ? '还没连上记忆库' : query ? '没找到这样的信' : '还没有信，写一封？'}</span>
              {status === 'error' && <button type="button" className="lt-link" onClick={() => { setStatus('loading'); load() }}>再试一次</button>}
            </div>}
          </main>
          <button type="button" className="lt-write" onClick={() => {
            // 写到一半退出去看信，回来稿子还在
            if (!compose.body.trim() && !compose.title.trim()) setCompose({ ...emptyCompose, category: cat === 'love' ? 'love' : 'penpal' })
            setView('compose')
          }}>
            <Svg size={20}><path d="M4 20l1-5L16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19zM14.5 5.5l4 4" /></Svg>写一封
          </button>
        </>}

        {view === 'detail' && selected && <>
          <header className="lt-head lt-head-sub">
            <button type="button" className="lt-back" onClick={backToList}><Svg><path d="M15 4l-8 8 8 8" /></Svg>衔信</button>
            <span className="lt-head-tools">
              <button type="button" className="lt-icon-btn lt-aa" onClick={cycleSize} aria-label="字大一点小一点">Aa</button>
              <button type="button" className="lt-icon-btn" onClick={() => { setMenuOpen(!menuOpen); setConfirmDel(false) }} aria-label="更多" aria-expanded={menuOpen}><Svg fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></Svg></button>
            </span>
            {menuOpen && <div className="lt-menu">
              <button type="button" onClick={() => (confirmDel ? removeSelected() : setConfirmDel(true))}>{confirmDel ? '真删？再点一下' : '删除这封'}</button>
            </div>}
          </header>
          <main className="lt-scroll lt-paper" ref={scrollRef} onClick={() => setMenuOpen(false)}>
            <div className="lt-paper-head">
              <div>
                <h1>{selected.title || '（无题）'}</h1>
                <p><span>{whoLine(selected)}</span><time>{letterDate(selected).replaceAll('-', '.')}</time></p>
              </div>
              <Stamp letter={selected} />
            </div>
            <div className="roost-letter-paper-body" ref={textRef} style={{ fontSize: SIZES[sizeIdx] }}>
              {buildLetterSegments(selected.body || '', annos).map((s) =>
                s.annos.length ? (
                  <mark key={s.start} className="bookread-mark"
                    style={{ backgroundColor: (ANNO_HEX[s.annos[0].color] || '#f5d76e') + (night ? '40' : '66'), borderBottom: `2px solid ${ANNO_HEX[s.annos[0].color] || '#f5d76e'}` }}
                  >{letterText(s.text)}</mark>
                ) : <span key={s.start}>{letterText(s.text)}</span>)}
            </div>
            <img className="lt-feather" src={feather} alt="" />
            {annos.length > 0 && <section className="lt-annos">
              <h3 className="lt-month">划线与批注</h3>
              {annos.map((a) => (
                <div key={a.id} className="lt-anno" style={{ borderLeftColor: ANNO_HEX[a.color] || '#f5d76e' }}>
                  <q>{a.quote}</q>
                  <p><b>{a.author}</b>{a.note || '（划线）'}<button type="button" onClick={() => removeAnno(a.id)} aria-label="删掉这条批注">✕</button></p>
                </div>
              ))}
            </section>}
            <p className="lt-hint">长按选中一句话，就能划线批注</p>
          </main>
          {!pending && <footer className="lt-foot">
            <button type="button" className={isFavorite(`letter:${selected.id}`) ? 'on' : ''} onClick={toggleFav} aria-pressed={isFavorite(`letter:${selected.id}`)}>
              <Svg size={21} fill={isFavorite(`letter:${selected.id}`) ? 'currentColor' : 'none'}><path d="M6 3.5h12V21l-6-4.5L6 21z" /></Svg>{isFavorite(`letter:${selected.id}`) ? '已收藏' : '收藏'}
            </button>
            {(selected.category === 'love' || counterpart(selected)) && <button type="button" onClick={showExchange}>查看往来<Svg size={21}><path d="M3 12h18M15 6l6 6-6 6" /></Svg></button>}
          </footer>}
          {pending && !composing && <div className="lt-pending">
            <span>{pending.quote.length > 24 ? pending.quote.slice(0, 24) + '…' : pending.quote}</span>
            <button type="button" className="lt-ghost" onClick={() => { resetAnno(); window.getSelection()?.removeAllRanges() }}>算了</button>
            <button type="button" className="lt-solid" onClick={() => setComposing(true)}>划线批注</button>
          </div>}
          {pending && composing && <div className="lt-pending lt-pending-form">
            <q>{pending.quote.length > 60 ? pending.quote.slice(0, 60) + '…' : pending.quote}</q>
            <div className="lt-colors">
              {ANNO_COLORS.map((c) => <button type="button" key={c.id} aria-label={c.id} className={annoColor === c.id ? 'active' : ''} style={{ background: c.hex }} onClick={() => setAnnoColor(c.id)} />)}
              <span>{['阿颖', '涟言'].map((who) => <button type="button" key={who} className={'lt-who' + (annoAuthor === who ? ' active' : '')} onClick={() => setAnnoAuthor(who)}>{who}</button>)}</span>
            </div>
            <textarea placeholder="写一句批注（留空＝纯划线）" value={annoNote} onChange={(e) => setAnnoNote(e.target.value)} rows={2} autoFocus />
            <div className="lt-pending-actions">
              <button type="button" className="lt-ghost" onClick={() => { resetAnno(); window.getSelection()?.removeAllRanges() }}>取消</button>
              <button type="button" className="lt-solid" onClick={submitAnno}>留下</button>
            </div>
          </div>}
        </>}

        {view === 'compose' && <>
          <header className="lt-head lt-head-sub">
            <button type="button" className="lt-back" onClick={() => setView('list')}><Svg><path d="M15 4l-8 8 8 8" /></Svg>写一封信</button>
          </header>
          <main className="lt-scroll lt-form" ref={scrollRef}>
            <div className="lt-form-row">
              <PickerSelect className="lt-field" value={compose.category} onChange={(e) => setCompose({ ...compose, category: e.target.value })}>
                <option value="penpal">笔友往来</option>
                <option value="love">鸾笺（你和我）</option>
              </PickerSelect>
              <PickerSelect className="lt-field" value={compose.direction} onChange={(e) => setCompose({ ...compose, direction: e.target.value })}>
                <option value="in">收到的</option>
                <option value="out">寄出的</option>
              </PickerSelect>
            </div>
            <div className="lt-form-row">
              <input className="lt-field" placeholder={compose.direction === 'out' ? '寄给谁' : '来自谁'}
                value={compose.direction === 'out' ? compose.recipient : compose.sender}
                onChange={(e) => setCompose(compose.direction === 'out' ? { ...compose, recipient: e.target.value } : { ...compose, sender: e.target.value })} />
              <input className="lt-field" type="date" aria-label="写信的日子" value={compose.sent_at} onChange={(e) => setCompose({ ...compose, sent_at: e.target.value })} />
            </div>
            <input className="lt-field lt-form-title" placeholder="标题" value={compose.title} onChange={(e) => setCompose({ ...compose, title: e.target.value })} />
            <textarea className="lt-form-body" placeholder="亲爱的……" value={compose.body} onChange={(e) => setCompose({ ...compose, body: e.target.value })} />
          </main>
          <button type="button" className="lt-write" disabled={sending} onClick={submitLetter}>{sending ? '乌鸦起飞……' : '封缄寄出'}</button>
        </>}
      </div>
    </div>
  )
}
