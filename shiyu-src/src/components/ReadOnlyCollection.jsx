import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../api'

export default function ReadOnlyCollection({ kind, title, onBack }) {
  const [items, setItems] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [letter, setLetter] = useState(null), [retry, setRetry] = useState(0)
  const [reading, setReading] = useState(false), [detailError, setDetailError] = useState('')
  const serial = useRef(0)
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    api[kind]().then(data => { if (live) setItems(kind === 'cards' ? data.cards || [] : data) })
      .catch(() => { if (live) setError('暂时读不到，请稍后重试。') }).finally(() => { if (live) setLoading(false) })
    return () => { live = false; serial.current++ }
  }, [kind, retry])
  async function readLetter(item) {
    const request = ++serial.current
    setReading(true); setDetailError(''); setLetter(item)
    try { const detail = await api.letter(item.id); if (serial.current === request) setLetter(detail) }
    catch { if (serial.current === request) setDetailError('信的正文暂时读不到。') }
    finally { if (serial.current === request) setReading(false) }
  }
  const back = () => { serial.current++; if (letter) { setLetter(null); setReading(false) } else onBack() }
  return <section className="plume-collection">
    <header className="plume-collection-header"><button onClick={back}><ChevronLeft size={18} />{letter ? '信件' : '馆藏目录'}</button><h1>{letter ? letter.title || '一封信' : title}</h1></header>
    <p className="plume-readonly">只读 · 不修改内容或已读状态</p>
    {letter ? <article className="plume-reading"><p className="plume-meta">{letter.sender} · {letter.sent_at || letter.created_at}</p>{reading ? <p role="status">读取正文…</p> : detailError ? <p role="alert">{detailError}<button onClick={() => readLetter(letter)}>重试</button></p> : <p className="plume-prose">{letter.body}</p>}</article> : <>
      {loading && <p role="status">正在翻阅…</p>}
      {error && <p role="alert">{error}<button className="btn btn-ghost" onClick={() => setRetry(n => n + 1)}>重试</button></p>}
      {!loading && !error && !items.length && <p className="empty">这里还没有{title}。</p>}
      {items.map(item => kind === 'letters' ? <button className="plume-letter-row" key={item.id} onClick={() => readLetter(item)}><span>{item.title || '一封信'}<small>{item.sender} · {item.sent_at || item.created_at}</small></span><ChevronRight size={18} /></button> : <article className="plume-reading" key={item.id}><p className="plume-meta">{item.author} · {item.created_at}</p><p className="plume-prose">{kind === 'board' ? item.text : item.message}</p></article>)}
      {!loading && !error && items.length > 0 && kind !== 'letters' && <p className="plume-readonly">本页显示最近 {items.length} 条{kind === 'board' ? '，最多 500 条' : '，最多 200 条'}。</p>}
    </>}
  </section>
}
