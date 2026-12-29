import { useEffect, useState } from 'react'
import { api } from '../api'
import PlumePage from './PlumePage'
import MemoryActivity from './MemoryActivity'
import { SCOPES, LAYERS } from './MemoryPanel'
import { anniversaryDays, beijingDay, count } from './plume-utils'

const TYPES = { memory: '记忆', tech: '技术', dream: '梦境', deep: '深层', handoff: '交接信', diary: '日记', window: '窗口', anchor: '锚点', treasure: '宝藏', boot: '开窗', craft: '手作', book: '书单' }
export default function PlumeStatsPanel({ onDate }) {
  const [anniv, setAnniv] = useState(null), [mems, setMems] = useState(null), [cover, setCover] = useState(null)
  const [refresh, setRefresh] = useState(0), [error, setError] = useState(false), [loading, setLoading] = useState(false)
  const [dimension, setDimension] = useState('scope'), [today, setToday] = useState(() => beijingDay()), [snapshot, setSnapshot] = useState(() => new Date())
  useEffect(() => { const timer = setInterval(() => setToday(beijingDay()), 30000); return () => clearInterval(timer) }, [])
  useEffect(() => {
    let live = true
    setLoading(true); setError(false); setAnniv(null); setMems(null); setCover(null)
    Promise.allSettled([api.anniversaries(), api.list({ limit: 500 }), api.cover()]).then(results => {
      if (!live) return
      if (results[0].status === 'fulfilled') setAnniv(results[0].value)
      if (results[1].status === 'fulfilled') setMems(results[1].value)
      if (results[2].status === 'fulfilled') { setCover(results[2].value); setSnapshot(new Date()) }
      setError(results.some(r => r.status === 'rejected')); setLoading(false)
    })
    return () => { live = false }
  }, [refresh, today])
  const dist = {}
  for (const m of mems || []) { const key = m[dimension] || 'none'; dist[key] = (dist[key] || 0) + 1 }
  const labels = dimension === 'scope' ? SCOPES : dimension === 'layer' ? { ...LAYERS, none: '无层级' } : TYPES
  const max = Math.max(1, ...Object.values(dist))
  return <PlumePage title="纪念与统计" onRefresh={() => setRefresh(n => n + 1)} busy={loading} className="plume-stats">
    <section className="plume-anniversaries" aria-label="纪念日"><span className="plume-ribbon" aria-hidden="true" />
      {anniv?.length ? anniv.map(a => <div key={a.id}><h3>{a.title}</h3><p><strong>{count(anniversaryDays(a.anniversary_date))}</strong> 天</p><time>{String(a.anniversary_date).slice(0, 10).replace(/-/g, ' / ')}</time></div>) : <p className="plume-anniv-empty">{anniv == null ? '纪念日 —' : '还没有纪念日'}</p>}
    </section>
    <div className="plume-totals"><span>活跃记忆 <strong>{count(cover?.mem?.n)}</strong></span><i aria-hidden="true">／</i><span>核心记忆 <strong>{count(cover?.core?.n)}</strong></span></div>
    {error && <p role="status" className="plume-load-error">部分统计暂时读不到。<button onClick={() => setRefresh(n => n + 1)}>重试统计</button></p>}
    <MemoryActivity onDate={onDate} weeks={cover?.mem?.s} snapshot={snapshot} today={today} refreshKey={refresh} />
    <section className="plume-distribution" aria-label="馆藏分布"><div className="plume-section-heading"><h3>馆藏分布</h3><span>最近 {count(mems?.length)} 条</span></div>
      <div className="plume-dist-tabs" role="group" aria-label="分布维度">{[['scope', '范围'], ['type', '类型'], ['layer', '层级']].map(([key, label]) => <button key={key} aria-pressed={dimension === key} onClick={() => setDimension(key)}>{label}</button>)}</div>
      {Object.entries(dist).sort((a, b) => b[1] - a[1]).map(([key, value]) => <div className="bar-row" key={key}><span className="bar-label">{labels[key] || (key === 'none' ? '未分类' : key)}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${value / max * 100}%` }} /></div><span className="bar-val">{value}</span></div>)}
      {!mems?.length && <p className="plume-load-error">{mems == null ? '分布暂时读不到 —' : '暂无数据'}</p>}
    </section>
  </PlumePage>
}
