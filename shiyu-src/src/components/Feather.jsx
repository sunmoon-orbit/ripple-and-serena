// 一根羽毛（开屏和密码门共用同一根——开屏飘落的就是门口躺着的这根）
// 1222 21:06 换成阿曜第二版（她找了参考图，柔软、蓬松、偏手绘，第一版太写实）。
// 1222：她说代码拼的那根「还是有一点点纸片的感觉」「主体还是感觉有点偏奇怪」，换成阿曜画的一根真乌鸦羽毛（透明底 PNG，public/feather.png）。
// 以前那版 SVG 在 git 历史里（84ccb63）。
export default function Feather({ className }) {
  return <img className={className} src={`${import.meta.env.BASE_URL}feather.png?v=2`} alt="" aria-hidden="true" draggable="false" />
}
