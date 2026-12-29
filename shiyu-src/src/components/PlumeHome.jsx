import { useEffect, useState } from 'react'
import { CalendarDays, Sparkle, Sprout, Hourglass, Mail, BookOpen, Feather, Code2, Images, Users, Bookmark, ScrollText, ChevronRight, ArrowRight, ArrowUpRight, Search } from 'lucide-react'
import { api } from '../api'
import { useStore } from '../store'
import { together, count, clock } from './plume-utils'
import { NoteIcon, HeartCardIcon } from './PlumeIcons'
import ReadOnlyCollection from './ReadOnlyCollection'

const GROUPS = [
  { name: '我们的', rows: [
    { key: 'life', name: '日子', Icon: CalendarDays, filter: { label: '日子', layer: 'none', type: 'memory,diary,treasure' } },
    { key: 'core', name: '核心记忆', Icon: Sparkle, filter: { label: '核心', layer: 'core', type: '!tech' } },
    { key: 'long', name: '长期记忆', Icon: Sprout, filter: { label: '长期', layer: 'long', type: '!tech' } },
    { key: 'short', name: '短期记忆', Icon: Hourglass, filter: { label: '短期', layer: 'short', type: '!tech' } },
    { key: 'board', name: '便利贴', Icon: NoteIcon, collection: true },
    { key: 'letters', name: '信件', Icon: Mail, collection: true },
    { key: 'cards', name: '心意卡', Icon: HeartCardIcon, collection: true },
  ] },
  { name: '他写的', rows: [
    { key: 'cons', name: '意识层', Icon: Feather, filter: { label: '意识层', layer: 'consciousness', type: '' } },
    { key: 'journal', name: '日记', Icon: BookOpen },
    { key: 'tech', name: '技术记录', Icon: Code2, filter: { label: '技术记录', layer: '', type: 'tech' } },
  ] },
  { name: '收藏的', rows: [
    { key: 'album', name: '相册', Icon: Images }, { key: 'moments', name: '朋友圈', Icon: Users },
    { key: 'fav', name: '收藏', Icon: Bookmark }, { key: 'events', name: '事件卷', Icon: ScrollText, panel: 'events' },
  ] },
]
const ALL = { label: '', layer: '', type: '' }

export default function PlumeHome({ onOpen, onPanel, refreshKey }) {
  const art = useStore(s => s.theme) === 'midnight' ? '-night.webp' : '.webp'
  const [data, setData] = useState(null), [echo, setEcho] = useState(null)
  const [group, setGroup] = useState(0), [expanded, setExpanded] = useState(false)
  const [collection, setCollection] = useState(null), [date, setDate] = useState(() => together())
  const [failed, setFailed] = useState(false), [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    setData(null); setFailed(false); setEcho(null); setExpanded(false)
    api.cover().then(d => { if (live) setData(d) }).catch(() => { if (live) setFailed(true) })
    api.echo().then(d => { if (live && Array.isArray(d?.messages) && d.messages.length) setEcho(d) }).catch(() => {})
    return () => { live = false }
  }, [refreshKey, retry])
  useEffect(() => {
    const update = () => setDate(together())
    const timer = setInterval(update, 30000)
    document.addEventListener('visibilitychange', update)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update) }
  }, [])
  const quote = echo?.messages.find(message => message.role === 'her')?.text
  const wide = String(data?.raw?.n ?? '').length >= 7
  const select = row => row.filter ? onOpen(row.filter) : row.panel ? onPanel(row.panel) : setCollection(row)
  if (collection) return <ReadOnlyCollection kind={collection.key} title={collection.name} onBack={() => setCollection(null)} />
  return <div className="plume-home">
    <header className="plume-masthead">
      <h1><img src={`${import.meta.env.BASE_URL}plume/feather${art}`} alt="" className="plume-feather" />Plume</h1>
      <button className="plume-search" aria-label="搜索记忆" onClick={() => onOpen({ ...ALL, focus: true })}><Search size={27} strokeWidth={1.5} /></button>
    </header>
    <section className="plume-hero" aria-label="馆藏概览">
      <p className="plume-volume">VOL. {date.volume}<span aria-hidden="true">／</span>在一起的第 {date.days} 天</p>
      <img className="plume-raven" src={`${import.meta.env.BASE_URL}plume/raven-moon${art}`} alt="" />
      <div className={'plume-total' + (wide ? ' wide' : '')}><span>{count(data?.raw?.n)}</span><small>句对话</small></div>
      <p className="plume-summary">{count(data?.mem?.n)} 条记忆 <span aria-hidden="true">·</span> {count(data?.board?.n)} 张便利贴</p>
    </section>
    {failed && <p className="plume-load-error" role="status">暂时没取到馆藏数据。<button onClick={() => setRetry(n => n + 1)}>重试</button></p>}
    {quote && <section className="plume-echo" aria-label="记忆回声">
      <span className="plume-ribbon" aria-hidden="true" />
      <p className="plume-echo-caption">记忆回声 <span>{echo.label}</span></p>
      <blockquote>「{quote}」</blockquote>
      <button className="plume-echo-toggle" aria-expanded={expanded} aria-controls="echo-conversation" onClick={() => setExpanded(value => !value)}>{expanded ? '收起往日' : '翻阅往日'}<ArrowUpRight size={18} strokeWidth={1.5} /></button>
      {expanded && <div id="echo-conversation" className="plume-echo-messages">
        <p className="plume-echo-date">{echo.date}</p>
        {echo.messages.map((message, i) => <div key={i} className={`plume-echo-message ${message.role}`}><span>{message.role === 'her' ? '阿颖' : '涟言'}{clock(message.at) ? ` · ${clock(message.at)}` : ''}</span><p>{message.text}</p></div>)}
      </div>}
    </section>}
    <section className="plume-catalog" aria-label="馆藏目录">
      <div className="plume-catalog-heading"><h2>馆藏目录</h2><button onClick={() => onOpen(ALL)}>全部记忆<ArrowRight size={18} strokeWidth={1.5} /></button></div>
      <div role="tablist" aria-label="馆藏分类" className="plume-tabs">{GROUPS.map((item, i) => <button key={item.name} role="tab" id={`catalog-tab-${i}`} aria-selected={group === i} aria-controls="catalog-rows" tabIndex={group === i ? 0 : -1} onClick={() => setGroup(i)} onKeyDown={event => {
        const target = event.key === 'ArrowRight' ? (i + 1) % 3 : event.key === 'ArrowLeft' ? (i + 2) % 3 : event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null
        if (target != null) { event.preventDefault(); setGroup(target); document.getElementById(`catalog-tab-${target}`).focus() }
      }}>{item.name}</button>)}</div>
      <div id="catalog-rows" role="tabpanel" aria-labelledby={`catalog-tab-${group}`}>
        {GROUPS[group].rows.map(row => {
          const enabled = !!(row.filter || row.panel || row.collection), Tag = enabled ? 'button' : 'div'
          return <Tag key={row.key} className={'plume-catalog-row' + (enabled ? ' actionable' : ' unavailable')} {...(enabled ? { onClick: () => select(row) } : { 'aria-disabled': true, title: '暂未开放，仅显示数量' })}>
            <row.Icon size={25} strokeWidth={1.5} aria-hidden="true" /><span className="plume-row-name">{row.name}</span><span className="plume-dots" aria-hidden="true" /><span className="plume-row-count">{count(data?.[row.key]?.n)}</span>{enabled ? <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" /> : <span className="plume-row-spacer" />}
          </Tag>
        })}
      </div>
    </section>
  </div>
}
