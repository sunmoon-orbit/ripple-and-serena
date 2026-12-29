import { RefreshCw } from 'lucide-react'
import { useStore } from '../store'

export function PlumeArt({ name, className = '', ...props }) {
  const night = useStore(s => s.theme) === 'midnight'
  return <img src={`${import.meta.env.BASE_URL}plume/${name}${night ? '-night' : ''}.webp`} className={className} alt="" {...props} />
}
export default function PlumePage({ title, onRefresh, busy, children, className = '' }) {
  return <section className={`panel plume-page ${className}`}>
    <header className="plume-masthead"><h1><PlumeArt name="feather" className="plume-feather" />Plume</h1><button className="plume-search" aria-label={`刷新${title}`} onClick={onRefresh} disabled={busy}><RefreshCw size={25} strokeWidth={1.5} className={busy ? 'spin' : ''} /></button></header>
    <h2 className="plume-page-title">{title}</h2>{children}
  </section>
}
