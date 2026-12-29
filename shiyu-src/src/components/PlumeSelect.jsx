import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { IS_ZHAOHUA } from '../config'

// 手机系统自带的下拉是一整块白框，不跟主题走（12-29 她截图），所以自己画。昭华那边照旧用原生的。
// options: [[值, 显示的字], …]
export default function PlumeSelect({ label, value, options, onChange, disabled, className = '', style }) {
  const [open, setOpen] = useState(false), [box, setBox] = useState(null)
  const button = useRef(null), list = useRef(null), id = useId()
  const current = options.find(([v]) => v === value)
  function place() {
    const r = button.current.getBoundingClientRect(), wanted = options.length * 44 + 10
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12, up = below < wanted && above > below
    setBox({ left: r.left, width: r.width, maxHeight: Math.min(wanted, up ? above : below), ...(up ? { bottom: window.innerHeight - r.top + 5 } : { top: r.bottom + 5 }) })
  }
  function close(refocus = true) { setOpen(false); if (refocus) button.current?.focus({ preventScroll: true }) }
  function pick(v) { close(); if (v !== value) onChange(v) }
  useLayoutEffect(() => { if (open) (list.current?.querySelector('[aria-selected="true"]') || list.current?.firstElementChild)?.focus({ preventScroll: true }) }, [open])
  useEffect(() => {
    if (!open) return
    const hide = () => setOpen(false)
    window.addEventListener('resize', hide)
    return () => window.removeEventListener('resize', hide)
  }, [open])
  function keys(event) {
    const items = [...list.current.children], at = items.indexOf(document.activeElement)
    const next = { ArrowDown: Math.min(at + 1, items.length - 1), ArrowUp: Math.max(at - 1, 0), Home: 0, End: items.length - 1 }[event.key]
    if (next != null) { event.preventDefault(); items[next].focus() }
    else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); close() }
  }
  if (IS_ZHAOHUA) return <select className={className} style={style} aria-label={label} value={value} disabled={disabled}
    onChange={e => onChange(options.find(([v]) => String(v) === e.target.value)[0])}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  return <>
    <button type="button" ref={button} className={`plume-select ${className}`} style={style} disabled={disabled} aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { place(); setOpen(true) }}><span>{current?.[1] ?? '—'}</span><ChevronDown size={16} strokeWidth={1.5} /></button>
    {open && box && createPortal(<div className="plume-select-layer" onClick={() => close()}>
      <div className="plume-select-list" id={id} ref={list} role="listbox" aria-label={label} style={box} onKeyDown={keys} onClick={e => e.stopPropagation()}>
        {options.map(([v, l]) => <button type="button" role="option" aria-selected={v === value} key={v} onClick={() => pick(v)}><span>{l}</span>{v === value && <Check size={16} strokeWidth={1.75} />}</button>)}
      </div></div>, document.querySelector('.plume-app') || document.body)}
  </>
}
