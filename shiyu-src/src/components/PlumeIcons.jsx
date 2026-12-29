// 设计图里 lucide 没有的三个：夹着的便签、开口贺卡、三连环时间轴。画法跟 lucide 一致（24 格、圆头描边）
const base = (size, strokeWidth, rest) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', ...rest })

export const NoteIcon = ({ size = 24, strokeWidth = 1.5, ...rest }) => <svg {...base(size, strokeWidth, rest)}>
  <path d="M9.5 5.5 4 5 2.8 19.8l14.7 1.2L18.7 6.2l-5.7-.4" /><path d="M9.5 3h3.5v5H9.5z" /><path d="m18.7 6.2 2 .2.3 14.2-3.5.4" />
</svg>
export const HeartCardIcon = ({ size = 24, strokeWidth = 1.5, ...rest }) => <svg {...base(size, strokeWidth, rest)}>
  <path d="M3 6h16.5v15H3z" /><path d="M3 6 19.5 2.8V6" /><path d="M11.2 17.2c-2-1.4-3.3-2.5-3.3-4a1.75 1.75 0 0 1 3.3-.8 1.75 1.75 0 0 1 3.3.8c0 1.5-1.3 2.6-3.3 4z" />
</svg>
export const TimelineIcon = ({ size = 24, strokeWidth = 1.5, ...rest }) => <svg {...base(size, strokeWidth, { ...rest, width: size * 1.35, viewBox: '0 0 32 24' })}>
  <circle cx="4.5" cy="12" r="3" /><circle cx="16" cy="12" r="3" /><circle cx="27.5" cy="12" r="3" /><path d="M7.5 12H13M19 12h5.5" />
</svg>
