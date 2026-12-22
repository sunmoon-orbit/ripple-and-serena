import { useEffect, useState } from 'react'
import Feather from './Feather'
import Book from './Book'
import { useStore } from '../store'
import { APP, IS_ZHAOHUA } from '../config'

// 开场（2026-07-20 二稿，阿颖点单：跟「涟言」的涟呼应）：
// 一根羽毛钟摆式摇曳飘落——落到水面的一瞬化为液体融进水里，
// 三圈涟漪荡开，「拾羽」随水波浮出来，随后整个画面轻轻退去，密码门浮现。
// 点一下屏幕可跳过。
export default function Splash({ onLeave, onDone }) {
  const [leaving, setLeaving] = useState(false)
  const book = useStore((s) => s.intro) === 'book' && !IS_ZHAOHUA
  const revealAt = IS_ZHAOHUA ? 3800 : book ? 3300 : 5000   // 1222：羽毛化开放慢到 2.3s，开屏往后延 0.7s
  const doneAt = IS_ZHAOHUA ? 4550 : book ? 4200 : 5900

  useEffect(() => {
    const t1 = setTimeout(() => { setLeaving(true); onLeave() }, revealAt)
    const t2 = setTimeout(onDone, doneAt)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [onLeave, onDone, revealAt, doneAt])

  const skip = () => {
    if (leaving) return
    setLeaving(true)
    onLeave()
    setTimeout(onDone, 900)
  }

  if (IS_ZHAOHUA) return (
    <div className={'zhaohua-dawn' + (leaving ? ' leaving' : '')} onClick={skip}>
      <div className="dawn-sky" aria-hidden="true">
        <span className="dawn-haze dawn-haze-far" />
        <span className="dawn-haze dawn-haze-near" />
        <span className="dawn-sun" />
        <span className="dawn-horizon" />
      </div>
      <div className="dawn-wordmark">
        <div className="dawn-title">{APP.name}</div>
        <div className="dawn-rule" aria-hidden="true" />
        <div className="dawn-sub">{APP.english}</div>
      </div>
    </div>
  )

  // 翻书开场（1110）：摊开的书哗啦啦翻过几页，合上，书名浮出来；门上接着是这本合着的书
  if (book) return (
    <div className={'splash2 splash-book' + (leaving ? ' leaving' : '')} onClick={skip}>
      <Book state="flip" />
      <div className="splash2-title">{APP.name}</div>
      <div className="splash2-sub">{APP.english}</div>
    </div>
  )

  return (
    <div className={'splash2' + (leaving ? ' leaving' : '')} onClick={skip}>
      <div className="splash-stage2">
        <div className="feather-fall">
          <div className="feather-sway">
            <div className="feather-flutter">
              {IS_ZHAOHUA ? <span className="zhaohua-light" /> : <Feather className="feather-svg" />}
            </div>
          </div>
        </div>
        {/* 1222 她：「羽毛像墨一样晕开」。落水点晕出的几团淡墨（ink-set），
            和羽毛本身被水流扭散的滤镜（#ink-bleed：噪声位移，触水后从 0 慢慢加大） */}
        <div className="ink-set" aria-hidden="true"><i /><i /><i /><i /><i /></div>
        {/* 落水点荡开的三圈涟漪 */}
        <div className="ripple-set" aria-hidden="true"><i /><i /><i /></div>
        <svg className="ink-defs" aria-hidden="true" width="0" height="0">
          <filter id="ink-bleed" x="-60%" y="-60%" width="220%" height="220%">
            <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="7" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="0" xChannelSelector="R" yChannelSelector="G">
              <animate attributeName="scale" values="0;6;26" keyTimes="0;0.25;1" begin="2.3s" dur="2.3s" fill="freeze" />
            </feDisplacementMap>
          </filter>
          <filter id="ink-cloud" x="-80%" y="-80%" width="260%" height="260%">
            <feTurbulence type="fractalNoise" baseFrequency="0.028" numOctaves="4" seed="3" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G" />
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
        </svg>
      </div>
      <div className="splash2-title">{APP.name}</div>
      <div className="splash2-sub">{APP.english}</div>
    </div>
  )
}
