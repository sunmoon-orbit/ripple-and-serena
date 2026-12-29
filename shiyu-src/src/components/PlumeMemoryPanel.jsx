import { useEffect, useRef, useState } from 'react'
import { Search, Sparkles, X, Link, MoreHorizontal, Pencil, Trash2, UserRound, ArrowUpRight } from 'lucide-react'
import { api } from '../api'
import { useStore } from '../store'
import { Editor, SCOPES, LAYERS } from './MemoryPanel'
import PlumeHome from './PlumeHome'
import PlumePage, { PlumeArt } from './PlumePage'
import { showToast } from './Toast'
import { beijingDay, dateLabel, relativeTime, utcTime, memoryText, listBeijingDay } from './plume-utils'

const TABS = [
  ['全部', '', ''], ['共享', 'shared', ''], ['技术', '', 'tech'], ['交接信', '', 'handoff'], ['窗口', '', 'window'],
  ['书单', '', 'book'], ['日记', '', 'diary'], ['阿颖私密', 'private_阿颖', ''], ['阿言私密', 'private_阿言', ''], ['已了结', '', ''],
]
const COLORS = { core: '#D4807A', long: '#D4A070', short: '#C4B070', consciousness: '#A080C0' }
const TYPES = { memory: '日子', diary: '日记', treasure: '宝藏', tech: '技术', handoff: '交接信', window: '窗口', book: '书单', anchor: '锚点', dream: '梦境', deep: '深层' }
const META = new Set(['core', 'long', 'short', 'consciousness', 'shared', 'private_阿颖', 'private_阿言', '阿言', '阿颖'])
const initialFilter = () => ({ tab: 0, layer: '', type: '', preset: '', date: '', query: '', mode: 'keyword', limit: 200 })

function TimelineEntry({ m, onEdit, onTrash, onChanged }) {
  const [expanded, setExpanded] = useState(false), [relatedOpen, setRelatedOpen] = useState(false), [related, setRelated] = useState(null)
  const [relError, setRelError] = useState(false), [returning, setReturning] = useState(false)
  const menu = useRef(null), text = memoryText(m.content), long = text.body.length > 110 || text.body.split('\n').length > 3
  const tags = (m.tags || '').split(',').map(s => s.trim()).filter(s => s && !META.has(s))
  useEffect(() => {
    function close(event) { if (menu.current && !menu.current.contains(event.target)) menu.current.open = false }
    function escape(event) { if (event.key === 'Escape' && menu.current) menu.current.open = false }
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
  }, [])
  useEffect(() => {
    if (!relatedOpen) return
    let live = true; setRelated(null); setRelError(false)
    api.related(m.id).then(rows => { if (live) setRelated(rows) }).catch(() => { if (live) setRelError(true) })
    return () => { live = false }
  }, [relatedOpen, m.id])
  return <article className="plume-entry" data-memory-id={m.id}>
    <div className="plume-entry-meta"><div>
      {LAYERS[m.layer] ? <span className="badge-layer-dot"><span className="layer-dot" style={{ background: COLORS[m.layer] }} />{LAYERS[m.layer]}{m.layer === 'consciousness' ? '' : '记忆'}</span>
        : TYPES[m.type] && <span className="badge-layer-dot"><span className="layer-dot" style={{ background: 'var(--ink-faint)' }} />{TYPES[m.type]}</span>}
      {m.scope && m.scope !== 'shared' && <span className="badge badge-scope">{SCOPES[m.scope] || m.scope}</span>}
      {m.importance >= 7 && <span className="imp-text">{m.importance >= 9 ? '珍藏' : '重要'}</span>}
      {!!m.resolved && <button className="badge badge-resolved" disabled={returning} onClick={async () => {
        setReturning(true)
        try { await api.update(m.id, { resolved: false }); showToast('拉回来了，不再沉底', 'success'); onChanged() }
        catch (e) { showToast(e.message, 'error') } finally { setReturning(false) }
      }}>已了结 ↩</button>}
    </div><time dateTime={m.created_at}>{relativeTime(m.created_at)}</time></div>
    {text.title && <h3>{text.title}</h3>}
    <p className={'plume-entry-body' + (long && !expanded ? ' clipped' : '')}>{text.body}</p>
    {long && <button className="plume-expand" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? '收起' : '展开全文'}<ArrowUpRight size={15} /></button>}
    {!!tags.length && <div className="tags">{tags.map((tag, i) => <span className="tag" key={i}>{tag}</span>)}</div>}
    <footer className="plume-entry-footer"><span><UserRound size={17} strokeWidth={1.5} />{m.agent || '未署名'}</span><div>
      <button aria-label="相关记忆" title="相关记忆" aria-expanded={relatedOpen} onClick={() => setRelatedOpen(v => !v)}><Link size={19} strokeWidth={1.5} /></button>
      <details className="plume-entry-menu" ref={menu}><summary aria-label="更多记忆操作"><MoreHorizontal size={22} /></summary><div>
        <button onClick={() => { menu.current.open = false; onEdit(m) }}><Pencil size={15} />编辑</button>
        <button className="danger" onClick={() => { menu.current.open = false; onTrash(m) }}><Trash2 size={15} />移入回收站</button>
      </div></details>
    </div></footer>
    {relatedOpen && <div className="related-section">{relError ? <p>暂时读不到相关记忆，请收起后重试。</p> : related == null ? <p role="status">加载中…</p> : related.length ? related.map(r => <div className="related-item" key={r.id}><p>{r.content}</p><small>{relativeTime(r.created_at)}{r.similarity != null ? ` · ${Math.round(r.similarity * 100)}%` : ''}</small></div>) : <p>暂无关联记忆</p>}</div>}
  </article>
}

export default function PlumeMemoryPanel({ request, onViewChange, refreshKey = 0 }) {
  const [view, setView] = useState(request?.view || 'cover'), [filter, setFilter] = useState(initialFilter)
  const [draft, setDraft] = useState(''), [sort, setSort] = useState('date:desc'), [retry, setRetry] = useState(0)
  const [rows, setRows] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState(''), [truncated, setTruncated] = useState(false)
  const [editor, setEditor] = useState(null), [focus, setFocus] = useState(false), [today, setToday] = useState(() => beijingDay())
  const input = useRef(null), setPanel = useStore(s => s.setPanel)
  useEffect(() => { const timer = setInterval(() => setToday(beijingDay()), 30000); return () => clearInterval(timer) }, [])
  useEffect(() => {
    if (!request) return
    setView(request.view); setFilter({ ...initialFilter(), date: request.date || '' }); setDraft(''); setSort('date:desc'); setFocus(!!request.focus)
  }, [request])
  useEffect(() => { onViewChange?.(view) }, [view, onViewChange])
  useEffect(() => { if (focus && view === 'list') { input.current?.focus(); setFocus(false) } }, [focus, view])
  useEffect(() => {
    if (view !== 'list') return
    let live = true
    setLoading(true); setError(''); setRows([]); setTruncated(false)
    const params = { q: filter.query, scope: TABS[filter.tab][1], type: filter.type, layer: filter.layer, limit: filter.limit, ...(filter.tab === 9 ? { resolved: '1' } : {}) }
    const task = filter.mode === 'semantic' ? api.semantic(filter.query).then(rows => ({ rows })) : filter.date ? listBeijingDay(api.list, params, filter.date) : api.list(params).then(rows => ({ rows }))
    task.then(result => { if (live) { setRows(result.rows); setTruncated(!!result.truncated) } }).catch(e => { if (live) setError(e.message) }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [filter, view, refreshKey, retry])
  function openList({ label = '', layer = '', type = '', focus = false }) {
    setFilter({ ...initialFilter(), preset: label, layer, type, tab: type === 'tech' ? 2 : 0 }); setDraft(''); setSort('date:desc'); setView('list'); setFocus(focus); window.scrollTo(0, 0)
  }
  function search(mode) {
    if (mode === 'semantic' && !draft.trim()) return showToast('请先输入搜索词', 'error')
    setFilter(mode === 'semantic' ? { ...initialFilter(), mode, query: draft.trim() } : { ...filter, mode, query: draft.trim(), limit: 200 })
  }
  async function trash(m) {
    if (!confirm('移入回收站？')) return
    try { await api.moveToTrash(m.id); showToast('已移入回收站'); setRetry(n => n + 1) } catch (e) { showToast(e.message, 'error') }
  }
  const [sortBy, direction] = sort.split(':'), grouped = sortBy === 'date' && filter.mode !== 'semantic'
  const sorted = filter.mode === 'semantic' ? rows : [...rows].sort((a, b) => {
    const diff = sortBy === 'date' ? (utcTime(b.created_at) || 0) - (utcTime(a.created_at) || 0) : (b[sortBy] ?? 0) - (a[sortBy] ?? 0)
    return direction === 'desc' ? diff : -diff
  })
  const groups = []
  for (const m of sorted) { const key = grouped ? beijingDay(m.created_at) : 'all'; if (groups.at(-1)?.key !== key) groups.push({ key, rows: [] }); groups.at(-1).rows.push(m) }
  const preset = ['核心', '长期', '短期'].includes(filter.preset) ? filter.preset + '记忆' : filter.preset
  if (view === 'cover') return <div className="panel plume-cover-panel"><PlumeHome onOpen={openList} onPanel={setPanel} refreshKey={refreshKey} /></div>
  return <PlumePage title="时间轴" onRefresh={() => setRetry(n => n + 1)} busy={loading} className="plume-timeline">
    {(preset || filter.date || filter.mode === 'semantic') && <div className="plume-filter-summary"><span>{preset || (filter.date ? filter.date.slice(5) : '语义搜索')} · {loading || error ? '—' : (truncated ? '≥ ' : '') + rows.length} 条</span><button aria-label="清除筛选" onClick={() => { setFilter(initialFilter()); setDraft('') }}><X size={17} /></button></div>}
    <form className="plume-timeline-search" onSubmit={e => { e.preventDefault(); search('keyword') }}><label className="search-box"><Search size={19} strokeWidth={1.5} /><input ref={input} value={draft} placeholder="搜索记忆…" aria-label="搜索记忆" onChange={e => setDraft(e.target.value)} /></label><button type="button" className="plume-semantic" title="语义搜索" aria-label="语义搜索" disabled={loading} onClick={() => search('semantic')}><Sparkles size={22} strokeWidth={1.5} /></button></form>
    <div className="plume-timeline-tabs" role="group" aria-label="记忆分类">{TABS.map(([label, scope, type], i) => <button key={label} aria-pressed={filter.tab === i} onClick={() => setFilter(f => ({ ...f, tab: i, type, preset: '', mode: 'keyword', limit: 200 }))}>{label}</button>)}</div>
    <div className="plume-selects"><select aria-label="记忆层级" value={filter.layer} onChange={e => setFilter(f => ({ ...f, layer: e.target.value, preset: '', limit: 200, mode: 'keyword' }))}><option value="">全部层级</option>{filter.layer === 'none' && <option value="none">无层级</option>}{Object.entries(LAYERS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select><select aria-label="记忆排序" value={sort} disabled={filter.mode === 'semantic'} onChange={e => setSort(e.target.value)}>{[['date', '时间'], ['importance', '重要性'], ['arousal', '情绪强度']].flatMap(([value, label]) => ['desc', 'asc'].map(dir => <option key={value + dir} value={`${value}:${dir}`}>{label} {dir === 'desc' ? '↓' : '↑'}</option>))}</select></div>
    {loading && <p className="plume-loading" role="status">正在翻阅…</p>}
    {error && <p className="plume-load-error" role="alert">暂时没取到记忆。<button onClick={() => setRetry(n => n + 1)}>重试列表</button></p>}
    {!loading && !error && <><div className={'mem-list plume-timeline-list' + (grouped ? ' grouped' : '')}>{groups.map(group => <section key={group.key} className="plume-date-group">{grouped && <h3 className="plume-date-heading">{dateLabel(group.key, new Date(today + 'T12:00:00+08:00'))}</h3>}{group.rows.map(m => <TimelineEntry key={m.id} m={m} onEdit={setEditor} onTrash={trash} onChanged={() => setRetry(n => n + 1)} />)}</section>)}</div>
    {!rows.length && <p className="empty">暂无记忆</p>}
    {filter.mode !== 'semantic' ? rows.length >= filter.limit && filter.limit < 500 ? <button className="plume-load-more" onClick={() => setFilter(f => ({ ...f, limit: 500 }))}>再往前翻</button> : <div className="plume-timeline-end"><PlumeArt name="lamp" /><p>{truncated ? '当天记录较多，部分尚未取全；请用关键词缩小范围' : rows.length >= 500 ? '这里最多翻 500 条，更早的用搜索找' : '翻到头了，灯还亮着'}</p></div> : <p className="plume-chart-note">按语义相关性排列 · 最多显示 20 条</p>}
    </>}
    {editor && <Editor initial={editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setRetry(n => n + 1) }} />}
  </PlumePage>
}
