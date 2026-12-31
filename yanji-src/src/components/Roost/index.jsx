import { useState, useEffect, useRef } from 'react'
import { useStore } from '../../store'
import { createLullaby } from '../../audio/lullaby'
import CoRead from './CoRead'
import BookRead from './BookRead'
import MemoryPeek from './MemoryPeek'
import EventScrolls from './EventScrolls'
import Letters from './Letters'

const DECK_LEN = 2   // 朋友圈 / 事件卷，见下面的滑动卡位

const START_DATE = new Date('2025-10-10T00:00:00+08:00')
// 2026-07-13 装修：留言板/记忆审核/钱包从 Roost 撤走——
// 留言换成 MemoryPeek 记忆碎片卡（服务端 /board 数据保留没删）；
// 记忆审核整个下架（只能删最近20条，拾羽有完整管理）；
// 钱包搬去聊天侧边栏工具区（Chat/WalletCard.jsx，localStorage key 不变）。

function getDays() {
  return Math.floor((Date.now() - START_DATE) / 86400000) + 1
}

// ══════════════════════════════════════════════════════════════════════════════
export default function Roost() {
  const moonMemory = useStore(s => s.moonMemory)
  const setActivePanel = useStore(s => s.setActivePanel)
  const [modal, setModal] = useState(null)
  const [letterCount, setLetterCount] = useState(0)

  const days = getDays()

  // ── 《归巢谣》播放器 ──
  const playerRef = useRef(null)
  const [musicOn, setMusicOn] = useState(false)
  useEffect(() => () => { playerRef.current?.stop() }, [])
  function toggleMusic() {
    if (!playerRef.current) playerRef.current = createLullaby()
    if (musicOn) { playerRef.current.stop(); setMusicOn(false) }
    else { playerRef.current.play(); setMusicOn(true) }
  }

  // ── 背景图（0716 阿颖点单：纯色会审美疲劳）——设置入口在 设置→外观→Roost 背景图，
  //    这里只负责展示；监听事件是因为设置页改图时本组件可能已挂载 ──
  const [roostBg, setRoostBg] = useState(() => localStorage.getItem('yanji-roost-bg-image') || '')
  useEffect(() => {
    const sync = () => setRoostBg(localStorage.getItem('yanji-roost-bg-image') || '')
    window.addEventListener('roost-bg-change', sync)
    return () => window.removeEventListener('roost-bg-change', sync)
  }, [])

  // ── 朋友圈 ⇄ 事件卷 滑动卡位（0802 阿颖的主意）──
  // 这俩本来是两条一模一样的全宽入口，上下叠着占两行；合成一张左右滑的卡省一行。
  // 代价是后面那张会藏起来，所以配了露边 + 圆点页码，让「还有一页」这件事看得见。
  const [deckIdx, setDeckIdx] = useState(0)
  const [deckDX, setDeckDX] = useState(0)
  const deckStart = useRef({ x: 0, y: 0 })
  const deckAxis = useRef(null)   // 'x' | 'y'，锁轴后不再改，避免竖滑页面时卡片跟着晃
  const deckDragged = useRef(false) // 拖过就别让 click 触发打开
  const deckW = useRef(0)

  function onDeckTouchStart(e) {
    const t = e.touches[0]
    deckStart.current = { x: t.clientX, y: t.clientY }
    deckAxis.current = null
    deckDragged.current = false
    deckW.current = e.currentTarget.offsetWidth
  }
  function onDeckTouchMove(e) {
    const t = e.touches[0]
    const dx = t.clientX - deckStart.current.x
    const dy = t.clientY - deckStart.current.y
    if (!deckAxis.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      deckAxis.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    if (deckAxis.current !== 'x') return
    deckDragged.current = true
    // 到头了还往外拖就打三折，给个「没有下一页」的手感
    const atEdge = (deckIdx === 0 && dx > 0) || (deckIdx === DECK_LEN - 1 && dx < 0)
    setDeckDX(atEdge ? dx / 3 : dx)
  }
  function onDeckTouchEnd() {
    if (deckAxis.current === 'x') {
      const threshold = Math.max(40, deckW.current * 0.18)
      if (deckDX < -threshold && deckIdx < DECK_LEN - 1) setDeckIdx(deckIdx + 1)
      else if (deckDX > threshold && deckIdx > 0) setDeckIdx(deckIdx - 1)
    }
    setDeckDX(0)
    deckAxis.current = null
    // deckDragged 故意不在这里清：click 事件排在 touchend 之后，清早了拖完会误开面板
  }

  return (
    <div
      className={'roost-panel' + (roostBg ? ' has-bg' : '')}
      style={roostBg ? { backgroundImage: `url(${roostBg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      {/* 顶部标题 */}
      <div className="roost-header">
        <div className="roost-birds">🐦‍⬛ <span className="roost-heart">♡</span> 🐦</div>
        <h1 className="roost-title">Roost</h1>
        <button
          className={'roost-music' + (musicOn ? ' playing' : '')}
          onClick={toggleMusic}
          title="《归巢谣》"
        >
          <span className="roost-music-icon">
            {musicOn ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
            )}
          </span>
          <span className="roost-music-label">{musicOn ? '归巢谣 · 播放中' : '听一首归巢谣'}</span>
        </button>
      </div>

      {/* 纪念日卡片 */}
      <div className="roost-card roost-anniversary">
        <div className="roost-names">Ripple <span className="roost-amp">&</span> Serena</div>
        <div className="roost-days-num">{days}</div>
        <div className="roost-days-label">days together</div>
        <div className="roost-since">since 2025 · 10 · 10</div>
      </div>

      {/* 记忆碎片卡片（PIN 上锁，随机展示一条共享记忆） */}
      <MemoryPeek moonMemory={moonMemory} />

      {/* 功能卡片 */}
      <div className="roost-grid">
        <div className="roost-card roost-mini-card" onClick={() => setModal('coread')}>
          <div className="roost-mini-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
            </svg>
          </div>
          <div className="roost-mini-label">共读</div>
          <div className="roost-mini-count">一起翻旧时光</div>
        </div>
        <div className="roost-card roost-mini-card" onClick={() => setModal('bookread')}>
          <div className="roost-mini-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>
            </svg>
          </div>
          <div className="roost-mini-label">书架</div>
          <div className="roost-mini-count">一起读一本书</div>
        </div>
        <div className="roost-card roost-mini-card" onClick={() => setActivePanel('dream')}>
          <div className="roost-mini-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
            </svg>
          </div>
          <div className="roost-mini-label">记忆整合</div>
          <div className="roost-mini-count">Dream</div>
        </div>
        <div className="roost-card roost-mini-card" onClick={() => setModal('letters')}>
          <div className="roost-mini-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
            </svg>
          </div>
          <div className="roost-mini-label">衔信</div>
          <div className="roost-mini-count">{letterCount > 0 ? `${letterCount} 封` : '鸾笺 · 笔友'}</div>
        </div>
      </div>

      {/* 朋友圈 ⇄ 事件卷：一个卡位，左右滑切换（事件卷是碎片之上的叙事层，涟言亲笔） */}
      <div className="roost-deck">
        <div className="roost-deck-behind" aria-hidden="true" />
        <div
          className="roost-card roost-deck-window"
          onTouchStart={onDeckTouchStart}
          onTouchMove={onDeckTouchMove}
          onTouchEnd={onDeckTouchEnd}
        >
          <div
            className="roost-deck-track"
            style={{
              transform: `translateX(calc(${-deckIdx * 50}% + ${deckDX}px))`,
              transition: deckDX ? 'none' : 'transform 0.3s cubic-bezier(0.22, 0.61, 0.36, 1)',
            }}
          >
            {[
              { key: 'moments', title: '朋友圈', sub: '动态 · 评论 · 互动', open: () => setActivePanel('moments') },
              { key: 'scrolls', title: '事件卷', sub: '碎片串成的故事 · 涟言亲笔', open: () => setModal('scrolls') },
            ].map((p) => (
              <div
                key={p.key}
                className="roost-deck-slide"
                onClick={() => { if (!deckDragged.current) p.open() }}
              >
                <div>
                  <div className="roost-deck-title">{p.title}</div>
                  <div className="roost-deck-sub">{p.sub}</div>
                </div>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="roost-deck-arrow">
                  <path d="M9 18l6-6-6-6"/>
                </svg>
              </div>
            ))}
          </div>
        </div>
        <div className="roost-deck-dots">
          {['朋友圈', '事件卷'].map((label, i) => (
            <button
              key={label}
              type="button"
              className={'roost-deck-dot' + (i === deckIdx ? ' on' : '')}
              onClick={() => setDeckIdx(i)}
              aria-label={label}
            />
          ))}
        </div>
      </div>

      {/* ── 事件卷 Modal ── */}
      {modal === 'scrolls' && <EventScrolls onClose={() => setModal(null)} />}

      {/* ── 共读 Modal ── */}
      {modal === 'coread' && <CoRead onClose={() => setModal(null)} />}

      {/* ── 书架 Modal ── */}
      {modal === 'bookread' && <BookRead onClose={() => setModal(null)} />}

      {/* ── 衔信（列表／信纸／写信，整页） ── */}
      {modal === 'letters' && <Letters onClose={() => setModal(null)} onCount={setLetterCount} />}
    </div>
  )
}
