import { useEffect, useRef } from 'react'
import { takeVolumeKeys } from './volumePaging'

// 和滑动翻页并存，不设开关（0102 她说按钮摆在书顶上突兀，当默认就好）
export function useVolumePaging(reading, onTurn) {
  const turnRef = useRef(onTurn)
  turnRef.current = onTurn   // 每次都用最新的页码，别翻到旧的那页去
  useEffect(() => (reading ? takeVolumeKeys((d) => turnRef.current(d)) : undefined), [reading])
}
