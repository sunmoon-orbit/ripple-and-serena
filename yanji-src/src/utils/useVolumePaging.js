import { useEffect, useRef, useState } from 'react'
import { supportsVolumePaging, loadVolumePaging, saveVolumePaging, takeVolumeKeys } from './volumePaging'

export function useVolumePaging(reading, onTurn) {
  const [on, setOn] = useState(loadVolumePaging)
  const turnRef = useRef(onTurn)
  turnRef.current = onTurn   // 每次都用最新的页码，别翻到旧的那页去
  const active = on && reading
  useEffect(() => (active ? takeVolumeKeys((d) => turnRef.current(d)) : undefined), [active])
  return { supported: supportsVolumePaging(), on, toggle: () => setOn((v) => { saveVolumePaging(!v); return !v }) }
}
