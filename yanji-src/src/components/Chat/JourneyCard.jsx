// 旅程卡（1203，跟归巢同一份数据）：[journey:id|标题|副标题] 画成封面卡，点开全屏左右滑看每一站。
// 数据和照片在桥上（/raven/journeys、/raven/uploads/journey-*.jpg），言叽拿记忆库的钥匙去取，桥那边认它。
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../../store'

const CSS = `
.jy-card{display:block;position:relative;width:100%;max-width:240px;box-sizing:border-box;aspect-ratio:3/4;border-radius:14px;overflow:hidden;margin:6px 0;background:#222;color:#f2ede4;border:0;padding:0;cursor:pointer;text-align:left}
.jy-card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.jy-cap{position:absolute;left:0;right:0;bottom:0;padding:40px 14px 12px;background:linear-gradient(180deg,transparent,rgba(0,0,0,.75));display:flex;flex-direction:column;gap:3px}
.jy-k{font-size:11px;letter-spacing:.15em;opacity:.75}.jy-t{font-size:17px;font-weight:600}.jy-s{font-size:12px;opacity:.8}
.jy-full{position:fixed;inset:0;z-index:9999;background:#0e0e12;color:#f2ede4}
.jy-track{display:flex;height:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}
.jy-track::-webkit-scrollbar{display:none}
.jy-slide{position:relative;flex:none;width:100vw;height:100%;scroll-snap-align:center;overflow:hidden}
.jy-slide img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.jy-shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.35) 0%,rgba(0,0,0,0) 30%,rgba(0,0,0,0) 45%,rgba(0,0,0,.78) 100%)}
.jy-text-wrap{position:absolute;left:0;right:0;bottom:0;padding:20px 22px max(28px,env(safe-area-inset-bottom))}
.jy-n{font-size:12px;letter-spacing:.2em;color:#d9a86b}.jy-place{font-size:24px;font-weight:600;margin:6px 0 10px}
.jy-text{white-space:pre-wrap;font-size:15px;line-height:1.75;max-height:5.25em;overflow:hidden;transition:max-height .3s;cursor:pointer}
.jy-text.open{max-height:60vh;overflow-y:auto}.jy-credit{margin-top:10px;font-size:10.5px;opacity:.6}
.jy-cover .jy-text-wrap{bottom:auto;top:0;padding-top:max(60px,env(safe-area-inset-top))}
.jy-cover h1{font-size:28px;margin:10px 0 6px}.jy-intro{margin-top:16px;font-size:15px;line-height:1.8}
.jy-dots{position:fixed;top:max(14px,env(safe-area-inset-top));left:16px;right:16px;display:flex;gap:4px;z-index:2}
.jy-dots i{flex:1;height:2px;border-radius:1px;background:rgba(255,255,255,.28)}.jy-dots i.on{background:#f2ede4}
.jy-close{position:fixed;top:max(24px,calc(env(safe-area-inset-top) + 10px));right:14px;z-index:3;border:0;background:rgba(0,0,0,.35);color:#f2ede4;border-radius:99px;padding:6px 12px;font-size:13px}
`
let cssIn = false

function useBase() {
  const mm = useStore((s) => s.moonMemory) || {}
  const base = (mm.baseUrl || 'https://memory.ravenlove.cc').replace(/\/+$/, '')
  return { base, token: mm.apiToken || '' }
}

export default function JourneyCard({ id, title, sub }) {
  const { base, token } = useBase()
  const [open, setOpen] = useState(false)
  if (!cssIn && typeof document !== 'undefined') { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); cssIn = true }
  const img = (f) => `${base}/raven/uploads/${encodeURIComponent(f)}?token=${encodeURIComponent(token)}`
  return (
    <>
      <button type="button" className="jy-card" onClick={() => setOpen(true)}>
        <img src={img(`journey-${id}-1.jpg`)} alt="" loading="lazy" />
        <span className="jy-cap"><span className="jy-k">旅程 · 点开看</span><span className="jy-t">{title}</span>{sub ? <span className="jy-s">{sub}</span> : null}</span>
      </button>
      {open ? createPortal(<JourneyViewer id={id} base={base} token={token} img={img} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  )
}

function JourneyViewer({ id, base, token, img, onClose }) {
  const [j, setJ] = useState(null)
  const [err, setErr] = useState('')
  const [k, setK] = useState(0)
  const track = useRef(null)
  useEffect(() => {
    fetch(`${base}/raven/journeys/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then(setJ).catch(() => setErr('这趟旅程没打开'))
  }, [base, id, token])
  const onScroll = () => { const t = track.current; if (t) setK(Math.round(t.scrollLeft / t.clientWidth)) }
  const n = j ? j.stops.length + 1 : 0
  return (
    <div className="jy-full">
      <button type="button" className="jy-close" onClick={onClose}>关闭</button>
      {err ? <div style={{ display: 'grid', placeItems: 'center', height: '100%', opacity: 0.7 }}>{err}</div> : null}
      {j ? (
        <>
          <div className="jy-dots">{Array.from({ length: n }, (_, i) => <i key={i} className={i <= k ? 'on' : ''} />)}</div>
          <div className="jy-track" ref={track} onScroll={onScroll}>
            <section className="jy-slide jy-cover">
              {j.stops[0] ? <img src={img(j.stops[0].img)} alt="" /> : null}
              <div className="jy-shade" />
              <div className="jy-text-wrap">
                <div className="jy-n">JOURNEY</div><h1>{j.title}</h1>
                <div style={{ fontSize: 13, opacity: 0.65 }}>{j.place}　{j.date}　{j.stops.length} 站</div>
                {j.intro ? <div className="jy-intro">{j.intro}</div> : null}
              </div>
            </section>
            {j.stops.map((s, i) => <Stop key={i} s={s} i={i} img={img} />)}
          </div>
        </>
      ) : null}
    </div>
  )
}

function Stop({ s, i, img }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="jy-slide">
      <img src={img(s.img)} alt="" loading={i < 2 ? 'eager' : 'lazy'} />
      <div className="jy-shade" />
      <div className="jy-text-wrap">
        <div className="jy-n">第 {i + 1} 站</div>
        <div className="jy-place">{s.place}</div>
        <div className={`jy-text${open ? ' open' : ''}`} onClick={() => setOpen((v) => !v)}>{s.text}</div>
        {s.credit ? <div className="jy-credit">照片：{s.credit}</div> : null}
      </div>
    </section>
  )
}
