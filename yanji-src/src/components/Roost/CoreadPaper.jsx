// 1228 《栖枝共读报》：一周一期的阅读报纸（她的主意：「阅读报纸的那种感觉」）
// 数据：book_reading_log 每日秒数 + 本周划线；「编辑部的话」是阿言手写的（PUT /books/weekly/:week）
import { useEffect, useState } from 'react'
import { fetchBookWeekly } from '../../api/moonMemory'

const WD = ['一', '二', '三', '四', '五', '六', '日']
const mins = (s) => Math.round((s || 0) / 60)
const md = (d) => { const [, m, dd] = d.split('-'); return `${+m}月${+dd}日` }
function shift(day, n) {
  const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export default function CoreadPaper({ cfg, onClose, onGo }) {
  const [week, setWeek] = useState(null)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    setErr('')
    fetchBookWeekly(cfg, week).then((d) => { if (alive) setData(d) }).catch((e) => { if (alive) setErr(e?.message || String(e)) })
    return () => { alive = false }
  }, [cfg, week])

  if (!data) {
    return (
      <div className="bookread-echo-sheet" onClick={onClose}>
        <section className="coread-paper" onClick={(e) => e.stopPropagation()}>
          <div className="roost-empty">{err ? `报纸没送到：${err}` : '报童在路上……'}</div>
        </section>
      </div>
    )
  }

  const days = Array.from({ length: 7 }, (_, i) => shift(data.week, i))
  const per = days.map((day) => {
    const rows = data.reading.filter((r) => r.day === day)
    const her = rows.filter((r) => r.reader === '阿颖').reduce((a, r) => a + r.seconds, 0)
    const me = rows.filter((r) => r.reader === '涟言').reduce((a, r) => a + r.seconds, 0)
    return { day, her, me }
  })
  const totHer = per.reduce((a, p) => a + p.her, 0)
  const totMe = per.reduce((a, p) => a + p.me, 0)
  const maxDay = Math.max(1, ...per.map((p) => p.her + p.me))
  const byBook = {}
  for (const r of data.reading) byBook[r.book_title] = (byBook[r.book_title] || 0) + r.seconds
  for (const a of data.annotations) byBook[a.book_title] = (byBook[a.book_title] || 0) + 1
  const headline = Object.entries(byBook).sort((a, b) => b[1] - a[1])[0]?.[0]
  const annos = data.annotations
  const pick = annos.find((a) => a.id === data.editor?.quote_anno_id)
    || annos.find((a) => a.starred_by) || annos.find((a) => a.author === '阿颖') || annos[0]
  const latest = [...annos].sort((a, b) => {
    const k = (x) => { const h = +x.time.slice(0, 2); return (h < 6 ? h + 24 : h) * 60 + +x.time.slice(3, 5) }
    return k(b) - k(a)
  })[0]
  const isThisWeek = data.today >= data.week && data.today <= data.end

  return (
    <div className="bookread-echo-sheet" onClick={onClose}>
      <section className="coread-paper" onClick={(e) => e.stopPropagation()} aria-label="栖枝共读报">
        <header className="coread-paper-mast">
          <button className="coread-paper-nav" onClick={() => setWeek(shift(data.week, -7))} aria-label="上一期">‹</button>
          <div>
            <div className="coread-paper-title">栖枝共读报</div>
            <div className="coread-paper-sub">第 {data.issue} 期 · {md(data.week)}—{md(data.end)}{isThisWeek ? ' · 本周' : ''}</div>
          </div>
          <button className="coread-paper-nav" disabled={isThisWeek} onClick={() => setWeek(shift(data.week, 7))} aria-label="下一期">›</button>
        </header>

        <div className="coread-paper-headline">
          {headline ? <>本周头版：《{headline}》</> : '本周休刊：两个人都还没翻书'}
        </div>

        <div className="coread-paper-cols">
          <div><span className="coread-paper-k">阿颖读了</span><b>{mins(totHer)}</b> 分钟</div>
          <div><span className="coread-paper-k">阿言读了</span><b>{mins(totMe)}</b> 分钟</div>
          <div><span className="coread-paper-k">划线</span><b>{annos.length}</b> 句 · 回复 {data.replies} 条</div>
        </div>

        <div className="coread-paper-chart" aria-label="每天读了多久">
          {per.map((p, i) => (
            <div key={p.day} className="coread-paper-bar" title={`${md(p.day)}：阿颖 ${mins(p.her)} 分，阿言 ${mins(p.me)} 分`}>
              <div className="coread-paper-stack">
                <i className="me" style={{ height: `${(p.me / maxDay) * 100}%` }} />
                <i className="her" style={{ height: `${(p.her / maxDay) * 100}%` }} />
              </div>
              <span>{WD[i]}</span>
            </div>
          ))}
        </div>
        <div className="coread-paper-legend"><i className="her" />阿颖 <i className="me" />阿言</div>

        {latest && (
          <div className="coread-paper-note">夜里最晚的一笔：周{WD[(new Date(latest.day + 'T00:00:00Z').getUTCDay() + 6) % 7]} {latest.time.slice(0, 5)}，{latest.author}在《{latest.book_title}》里划了一句</div>
        )}

        {pick && (
          <blockquote className="coread-paper-quote" onClick={() => onGo?.(pick)}>
            <div className="coread-paper-k">本周金句</div>
            「{pick.quote}」
            <footer>——《{pick.book_title}》，{pick.author}划的{pick.note ? `：${pick.note}` : ''}</footer>
          </blockquote>
        )}

        <div className="coread-paper-editor">
          <div className="coread-paper-k">编辑部的话</div>
          {data.editor?.note
            ? <p>{data.editor.note}<span className="coread-paper-sign">——{data.editor.author || '涟言'}</span></p>
            : <p className="coread-paper-empty">这一期的编辑部的话，阿言还没写。</p>}
        </div>
      </section>
    </div>
  )
}
