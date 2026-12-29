import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../api'
import { heatWindow, weeklyBars, chartCeiling } from './plume-utils'

export function emotionColor({ valence: v = 0, arousal: a = .3 }) {
  const alpha = Math.max(.3, .2 + a * .8)
  if (v > .2) return `rgba(${Math.round(200 + v * 55)},${Math.round(120 - v * 60)},60,${alpha})`
  if (v < -.2) return `rgba(${Math.round(80 - Math.abs(v) * 40)},100,${Math.round(180 + Math.abs(v) * 60)},${alpha})`
  return `rgba(150,150,150,${Math.max(.3, .15 + a * .3)})`
}
export default function MemoryActivity({ onDate, weeks, snapshot, today, refreshKey }) {
  const [page, setPage] = useState(0), [type, setType] = useState('count'), [retry, setRetry] = useState(0)
  const [data, setData] = useState(null), [error, setError] = useState(false)
  const window = heatWindow(page, new Date(today + 'T12:00:00+08:00'))
  useEffect(() => {
    let live = true
    setData(null); setError(false)
    const fetch = type === 'count' ? api.heatmap : api.emotionHeatmap
    Promise.all(window.offsets.map(offset => fetch({ offset }))).then(results => {
      if (live) setData(Object.assign({}, ...results))
    }).catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [page, type, retry, today, refreshKey])
  const bars = weeklyBars(weeks, snapshot), ceiling = chartCeiling(bars.map(b => b.n))
  return <section className="plume-activity" aria-label="记忆热力图和每周走势">
    <div className="plume-section-heading"><h3>每周记忆活动</h3><div className="heatmap-pager"><button aria-label="往前十二周" onClick={() => setPage(n => n + 1)}><ChevronLeft size={15} /></button><span>{page ? `第 ${page + 1} 期` : '最近 12 周'}</span><button aria-label="往后十二周" disabled={!page} onClick={() => setPage(n => n - 1)}><ChevronRight size={15} /></button></div></div>
    <div className="plume-heat-legend" aria-label="热力图图例">{['count', 'emotion'].map((value, i) => <button key={value} aria-pressed={type === value} onClick={() => setType(value)}>{i === 0 ? '记忆数' : '情绪'}<span className="heat-swatches" aria-hidden="true">{[0, 1, 2, 3, 4].map(n => <i key={n} style={{ background: value === 'count' ? 'var(--plume-plus)' : emotionColor({ valence: (n - 2) / 2, arousal: .7 }), opacity: value === 'count' ? .18 + n * .19 : 1 }} />)}</span></button>)}</div>
    {error && <p role="status" className="plume-load-error">热力图暂时读不到。<button onClick={() => setRetry(n => n + 1)}>重试热力图</button></p>}
    {!data && !error && <p role="status" className="plume-loading">读取热力图…</p>}
    <div className="plume-heatmap" aria-label={`${window.start} 至 ${window.end}，${type === 'count' ? '记忆数' : '情绪'}`} aria-busy={!data && !error}>
      {['一', '二', '三', '四', '五', '六', '日'].map((label, row) => <div className="plume-heat-row" key={label}><span>周{label}</span>{Array.from({ length: 12 }, (_, col) => {
        const day = window.days[col * 7 + row], future = day > window.today, d = data?.[day], n = type === 'count' ? (d || 0) : (d?.n || 0)
        const title = `${day}: ${!data ? '—' : type === 'count' ? `${n} 条` : n ? `情绪 ${Number(d.valence).toFixed(2)} · 强度 ${Number(d.arousal).toFixed(2)}` : '无记录'}`
        return future ? <span className="heat-future" key={day} aria-label={`${day} 尚未到来`} /> : <button key={day} className="heatmap-cell" title={title} aria-label={title} disabled={!data || !n} onClick={() => onDate(day)} style={n ? { background: type === 'count' ? `color-mix(in srgb,var(--plume-plus) ${Math.min(25 + n / 6 * 75, 100)}%,var(--bg))` : emotionColor(d) } : {}} />
      })}</div>)}
    </div>
    <p className="heatmap-legend">{type === 'count' ? '颜色越深，记下的越多；点格子翻阅当天' : '冷色消极 · 暖色积极 · 深浅表示强度'} · 北京时间</p>
    <div className="plume-weekly"><h3>每周写下的记忆</h3>{bars.length ? <svg viewBox="0 0 360 115" role="img" aria-label={`最近 ${bars.length} 个七天区间的记忆走势`}>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><text x="18" y={91 - i * 20} textAnchor="end">{Number((ceiling * i / 4).toFixed(1))}</text><line x1="24" x2="356" y1={88 - i * 20} y2={88 - i * 20} /></g>)}
      {bars.map((bar, i) => { const w = 330 / bars.length, h = bar.n / ceiling * 80; return <g key={bar.date}><rect x={27 + i * w} y={88 - h} width={Math.max(2, w * .55)} height={h} rx="1"><title>{bar.date} 起七天：{bar.n} 条</title></rect><text x={27 + i * w + w * .275} y="103" textAnchor="middle">{bar.date.slice(5).replace('-', '/')}</text></g> })}
    </svg> : <p className="plume-load-error">{weeks == null ? '走势暂时读不到 —' : '暂无走势'}</p>}
    <p className="plume-chart-note">每格为滚动七天，横轴为区间起始日期</p></div>
  </section>
}
