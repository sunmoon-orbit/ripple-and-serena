import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../api'
import { Heatmap, EmotionHeatmap } from './MemoryPanel'

export default function MemoryActivity({ onDate }) {
  const [page, setPage] = useState(0), [type, setType] = useState('count')
  const [heat, setHeat] = useState({}), [emotion, setEmotion] = useState({}), [weeks, setWeeks] = useState([])
  const [error, setError] = useState(false), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0)
  useEffect(() => {
    let live = true
    setLoading(true); setError(false); setHeat({}); setEmotion({}); setWeeks([])
    Promise.allSettled([api.heatmap({ offset: page * 84 }), api.emotionHeatmap({ offset: page * 84 }), api.cover()]).then(results => {
      if (!live) return
      if (results[0].status === 'fulfilled') setHeat(results[0].value)
      if (results[1].status === 'fulfilled') setEmotion(results[1].value)
      if (results[2].status === 'fulfilled') setWeeks(results[2].value?.mem?.s || [])
      setError(results.some(result => result.status === 'rejected')); setLoading(false)
    })
    return () => { live = false }
  }, [page, retry])
  const max = Math.max(1, ...weeks)
  return <section className="plume-activity" aria-label="记忆热力图和每周走势">
    <div className="heatmap-nav"><div className="heatmap-switch">
      {['count', 'emotion'].map(value => <button key={value} className={'heatmap-switch-btn' + (type === value ? ' active' : '')} aria-pressed={type === value} onClick={() => setType(value)}>{value === 'count' ? '记忆数' : '情绪'}</button>)}
    </div><div className="heatmap-pager"><button className="heatmap-pager-btn" aria-label="往前十二周" onClick={() => setPage(n => n + 1)}><ChevronLeft size={16} /></button><span className="heatmap-pager-label">{page ? `第 ${page + 1} 期` : '最近 12 周'}</span><button className="heatmap-pager-btn" aria-label="往后十二周" disabled={!page} onClick={() => setPage(n => n - 1)}><ChevronRight size={16} /></button></div></div>
    {loading ? <p role="status">读取热力图…</p> : type === 'count' ? <Heatmap data={heat} onSelectDate={onDate} offset={page * 84} /> : <EmotionHeatmap data={emotion} onSelectDate={onDate} offset={page * 84} />}
    <p className="heatmap-legend">{type === 'count' ? '点有记录的日期，翻阅当天记忆' : '情绪分布 · 暖色积极，冷色消极，深色强烈'}</p>
    {error && <p role="status" className="plume-load-error">部分统计暂时读不到。<button onClick={() => setRetry(n => n + 1)}>重试</button></p>}
    <div className="cover-card cover-weeks"><div className="cover-weeks-head"><span>每周写下的记忆</span><span>最多一周 {weeks.length ? max : '—'}</span></div>
      <svg viewBox="0 0 320 64" role="img" aria-label={`最近 ${weeks.length} 周的记忆走势`}>
        {weeks.map((n, i) => { const width = 320 / weeks.length, height = Math.max(1.5, n / max * 60); return <rect key={i} x={i * width} y={64 - height} width={Math.max(1, width - 3)} height={height} rx="1" fill="var(--olive-active)" opacity={n ? .55 + n / max * .45 : .15}><title>第 {i + 1} 周：{n} 条</title></rect> })}
      </svg><div className="cover-weeks-head"><span>{weeks.length ? `${weeks.length} 周前` : '暂无走势'}</span><span>这周</span></div>
    </div>
  </section>
}
