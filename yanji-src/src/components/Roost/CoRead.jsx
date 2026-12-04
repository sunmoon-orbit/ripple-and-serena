import { useState, useEffect, useRef, useCallback } from 'react'
import { useStore } from '../../store'
import { showToast } from '../Toast'
import {
  fetchArchiveConversations, fetchArchiveConversation,
  removeArchiveConversation, restoreArchiveConversation,
  fetchAnnotations, createAnnotation, deleteAnnotation,
  fetchBookmark, saveBookmark,
} from '../../api/moonMemory'
import { useThemedConfirm } from '../ThemedConfirmDialog'
import { hideCoreadConversation, restoreCoreadConversation } from './coreadConversationList'

const COLORS = [
  { id: 'yellow', hex: '#f5d76e' },
  { id: 'pink', hex: '#f0a6c0' },
  { id: 'blue', hex: '#9ec5e8' },
  { id: 'green', hex: '#a8d8b0' },
]
const COLOR_HEX = Object.fromEntries(COLORS.map((c) => [c.id, c.hex]))

const SOURCE_LABEL = { claude_ai: 'Claude', yanji: '言叽', raven: '归巢', claude_code: 'CC', cc: '终端工作记录' }

// 标题：库里存的是「raven 2026-09-28」「cc 2026-09-28」这种机器名，两本长得太像，
// 阿颖 0928 打开 cc 那本以为对话丢了（那本按设计不存她的话，只有我干活的小结）。显示时换成人话。
function displayTitle(c) {
  const t = c?.title || ''
  const m = /^(raven|cc)\s+(\d{4}-\d{2}-\d{2})$/.exec(t)
  if (!m) return t || '（无题）'
  return (m[1] === 'raven' ? '归巢聊天 · ' : '终端工作记录 · ') + m[2]
}

// 消息正文渲染（0928）：以前直接吐原文，贴图显示成「[sticker:xxx.jpg]」、双语翻译行露出「>」。
// 只处理几种我们自己的标记，其余照原文；不引入 markdown 渲染，免得旧对话里的代码/符号被误解析。
const STICKER_BASE = 'https://memory.ravenlove.cc/raven/stickers/'
const INLINE_RE = /\[sticker:([^\]\s]+)\]|!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|\[附件:\s*([^\]]+)\]/g
// 1204 她：「放大字体这些啥的，就没有显示」——旧对话里的 **粗体** 和 # 标题露着星号井号。
// 只认这两样（成对的 ** 和行首 #），不上整套 markdown，代码和符号照旧原样。
function boldify(str, keyBase) {
  const parts = str.split(/\*\*([^*\n]+?)\*\*/g)
  if (parts.length === 1) return [str]
  return parts.map((t, j) => (j % 2 ? <strong key={keyBase + '-b' + j}>{t}</strong> : t)).filter((t) => t !== '')
}
function renderInline(line, keyBase) {
  const out = []
  let last = 0, i = 0, m
  INLINE_RE.lastIndex = 0
  while ((m = INLINE_RE.exec(line))) {
    if (m.index > last) out.push(...boldify(line.slice(last, m.index), keyBase + '-' + i))
    if (m[1] || m[2]) {
      const src = m[1] ? (/^https?:\/\//.test(m[1]) ? m[1] : STICKER_BASE + m[1]) : m[2]
      out.push(<img key={keyBase + '-i' + i++} className="coread-inline-img" src={src} alt="贴图" loading="lazy" />)
    } else {
      // 归巢的附件存的是服务器路径，言叽读不到，只标个名字
      out.push(<span key={keyBase + '-a' + i++} className="coread-attach">📎 {m[3].trim().split('/').pop()}</span>)
    }
    last = INLINE_RE.lastIndex
  }
  if (last < line.length) out.push(...boldify(line.slice(last), keyBase + '-e'))
  return out
}
function renderContent(text) {
  const raw = String(text || '')
  const voice = /\[voice\]/i.test(raw)
  const lines = raw.replace(/\[voice\]/gi, '').replace(/^\n+/, '').split('\n')
  return (
    <>
      {voice && <div className="coread-voice-tag">🔊 语音条</div>}
      {lines.map((ln, idx) => {
        const tr = /^[ \t]*>[ \t]?(.*)$/.exec(ln)
        if (tr) return <div key={idx} className="coread-translation">{renderInline(tr[1], 't' + idx)}</div>
        const h = /^[ \t]*#{1,6}[ \t]+(.*)$/.exec(ln)
        if (h) return <div key={idx} className="coread-line coread-heading"><strong>{renderInline(h[1].replace(/\*\*/g, ''), 'h' + idx)}</strong></div>
        return <div key={idx} className="coread-line">{ln ? renderInline(ln, 'l' + idx) : '\u00a0'}</div>
      })}
    </>
  )
}

// 共读视角下的称呼：human=阿颖，assistant=涟言
function roleName(role) {
  return role === 'human' || role === 'user' ? '阿颖' : '涟言'
}

export default function CoRead({ onClose }) {
  const moonMemory = useStore((s) => s.moonMemory)
  const cfg = { baseUrl: (moonMemory?.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, ''), apiToken: moonMemory?.apiToken }
  const confirmAction = useThemedConfirm()

  const [convs, setConvs] = useState(null)   // null=loading
  const [removingId, setRemovingId] = useState(null)
  const [lastRemoved, setLastRemoved] = useState(null)
  const [active, setActive] = useState(null) // 选中的对话 {id,title,...}
  const [messages, setMessages] = useState([])
  const [annos, setAnnos] = useState([])     // 当前对话的标注
  const [loadingConv, setLoadingConv] = useState(false)
  const [annoTarget, setAnnoTarget] = useState(null) // 正在标注的消息 id
  const [annoColor, setAnnoColor] = useState('yellow')
  const [annoNote, setAnnoNote] = useState('')
  // 界面前的人是阿颖，署名默认她；之前写死'涟言'把她的批注全记在我头上（2026-07-03 修）
  const [annoAuthor, setAnnoAuthor] = useState('阿颖')
  const [bookmark, setBookmark] = useState(null)
  const msgRefs = useRef({})
  const annoTargetRef = useRef(null)
  const activeIdRef = useRef(null)
  activeIdRef.current = active?.id ?? null

  function openAnnoComposer(messageId) {
    annoTargetRef.current = messageId
    setAnnoTarget(messageId)
    setAnnoNote('')
    setAnnoColor('yellow')
  }

  function closeAnnoComposer() {
    // Android Chrome can keep the textarea/IME focused briefly after React removes it.
    // Blur explicitly so the composer and keyboard both get out of the reader's way.
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    annoTargetRef.current = null
    setAnnoTarget(null)
  }

  const loadConversations = useCallback(async () => {
    if (!cfg.apiToken) {
      setConvs([])
      return []
    }
    const list = await fetchArchiveConversations(cfg)
    const next = Array.isArray(list) ? list : []
    setConvs(next)
    return next
  }, [cfg.apiToken, cfg.baseUrl])

  // 每次重新打开共读都从服务端取 active tombstone 过滤后的真实列表。
  useEffect(() => {
    loadConversations().catch(() => setConvs([]))
  }, [loadConversations])

  const openConv = useCallback(async (conv) => {
    setActive(conv)
    setLoadingConv(true)
    try {
      const [full, annoList, bm] = await Promise.all([
        fetchArchiveConversation(cfg, conv.id),
        fetchAnnotations(cfg, conv.id).catch(() => []),
        fetchBookmark(cfg, conv.id).catch(() => null),
      ])
      setMessages(full.messages || [])
      setAnnos(annoList || [])
      setBookmark(bm)
    } catch {
      showToast('加载对话失败', 'error')
    } finally {
      setLoadingConv(false)
    }
  }, [])

  // 进入对话后滚到书签位置
  useEffect(() => {
    if (!loadingConv && bookmark?.message_id && msgRefs.current[bookmark.message_id]) {
      setTimeout(() => msgRefs.current[bookmark.message_id]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200)
    }
  }, [loadingConv, bookmark])

  const annosByMsg = annos.reduce((acc, a) => {
    (acc[a.message_id] = acc[a.message_id] || []).push(a); return acc
  }, {})

  async function submitAnno() {
    if (!annoTarget) return
    const draft = {
      conversationId: active.id,
      messageId: annoTarget,
      author: annoAuthor,
      color: annoColor,
      note: annoNote,
    }

    // Do not pin the whole composer over the text while a network request is in flight.
    // The annotation is appended when the request returns; if it fails, restore this draft.
    closeAnnoComposer()
    try {
      const created = await createAnnotation(cfg, draft.conversationId, {
        message_id: draft.messageId, author: draft.author, color: draft.color, note: draft.note.trim(),
      })
      setAnnos((prev) => [...prev, created])
      setAnnoNote(''); setAnnoColor('yellow')
    } catch {
      showToast('标注失败，刚才的内容已保留', 'error')
      if (activeIdRef.current === draft.conversationId && annoTargetRef.current === null) {
        annoTargetRef.current = draft.messageId
        setAnnoTarget(draft.messageId)
        setAnnoAuthor(draft.author)
        setAnnoColor(draft.color)
        setAnnoNote(draft.note)
      }
    }
  }

  async function removeAnno(id) {
    try {
      await deleteAnnotation(cfg, id)
      setAnnos((prev) => prev.filter((a) => a.id !== id))
    } catch { showToast('删除失败', 'error') }
  }

  async function markBookmark(msgId) {
    try {
      await saveBookmark(cfg, active.id, msgId, '阿颖')
      setBookmark({ message_id: msgId, updated_by: '阿颖' })
      showToast('书签已记在这里')
    } catch { showToast('书签保存失败', 'error') }
  }

  async function removeConversation(event, conversation) {
    event.stopPropagation()
    const conversationId = Number(conversation.id)
    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
      showToast('这个窗口缺少可确认的编号，未执行移除', 'error')
      return
    }
    const accepted = await confirmAction({
      kicker: '整理共读窗口',
      title: '从共读移除此窗口？',
      description: conversation.title
        ? `“${conversation.title}”将不再出现在共读列表中。`
        : '此窗口将不再出现在共读列表中。',
      note: '原始对话、消息、批注和书签都不会删除；需要时可以恢复。',
      cancelLabel: '先保留',
      confirmLabel: '确认移除',
    })
    if (!accepted) return

    const previousIndex = Math.max(0, convs?.findIndex((item) => Number(item.id) === conversationId) ?? 0)
    setRemovingId(conversationId)
    try {
      await removeArchiveConversation(cfg, conversationId)
      setConvs((current) => hideCoreadConversation(current, conversationId))
      setLastRemoved({ conversation, index: previousIndex })
      showToast('已从共读移除，可随时恢复', 'success')
      try {
        await loadConversations()
      } catch {
        showToast('窗口已移除，列表刷新失败；重新打开共读会再次同步', 'error')
      }
    } catch (error) {
      showToast(error?.message || '移除失败，请稍后再试', 'error')
    } finally {
      setRemovingId(null)
    }
  }

  async function restoreLastRemoved() {
    if (!lastRemoved || removingId !== null) return
    const conversationId = Number(lastRemoved.conversation.id)
    setRemovingId(conversationId)
    try {
      await restoreArchiveConversation(cfg, conversationId)
      setConvs((current) => restoreCoreadConversation(current, lastRemoved.conversation, lastRemoved.index))
      setLastRemoved(null)
      showToast('此窗口已恢复到共读', 'success')
      try {
        await loadConversations()
      } catch {
        showToast('窗口已恢复，列表刷新失败；重新打开共读会再次同步', 'error')
      }
    } catch (error) {
      showToast(error?.message || '恢复失败，请稍后再试', 'error')
    } finally {
      setRemovingId(null)
    }
  }

  // ── 对话列表视图 ──
  if (!active) {
    return (
      <div className="roost-overlay" onClick={onClose}>
        <div className="roost-modal roost-modal-tall coread-modal" onClick={(e) => e.stopPropagation()}>
          <div className="roost-modal-header">
            <span>共读 · 一起翻旧时光</span>
            <button className="roost-modal-close" onClick={onClose}>✕</button>
          </div>
          <div className="roost-modal-body">
            {lastRemoved && (
              <button
                type="button"
                className="coread-restore-btn"
                onClick={restoreLastRemoved}
                disabled={removingId !== null}
                title={`恢复“${lastRemoved.conversation.title || '无题窗口'}”`}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7v5h5" />
                  <path d="M5.4 12a7 7 0 1 0 2-5" />
                </svg>
                <span>恢复刚移除的窗口</span>
              </button>
            )}
            {convs === null && <div className="roost-empty">加载中……</div>}
            {convs?.length === 0 && <div className="roost-empty">还没有可共读的对话（先导入历史记录）</div>}
            <div className="coread-conv-list">
              {convs?.map((c) => (
                <div key={c.id} className="coread-conv-item" onClick={() => openConv(c)}>
                  <div className="coread-conv-title">{displayTitle(c)}</div>
                  <div className="coread-conv-meta">
                    <span className="coread-conv-source">{SOURCE_LABEL[c.source] || c.source}</span>
                    <span className="coread-conv-date">{(c.created_at || '').slice(0, 10)}</span>
                    <button
                      type="button"
                      className="coread-remove-btn"
                      onClick={(event) => removeConversation(event, c)}
                      disabled={removingId === Number(c.id)}
                      aria-label={`从共读移除${c.title || '此窗口'}`}
                      title="从共读移除此窗口"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z" />
                        <path d="m4 4 16 16" />
                      </svg>
                      <span>{removingId === Number(c.id) ? '处理中' : '移除'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── 阅读视图 ──
  return (
    <div className="roost-overlay" onClick={onClose}>
      <div className="roost-modal roost-modal-tall coread-modal coread-reader" onClick={(e) => e.stopPropagation()}>
        <div className="roost-modal-header">
          <button className="coread-back" onClick={() => { setActive(null); setMessages([]); setAnnos([]) }}>‹ 返回</button>
          <span className="coread-reader-title">{displayTitle(active)}</span>
          <button className="roost-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="roost-modal-body coread-stream">
          {loadingConv && <div className="roost-empty">展开旧时光……</div>}
          {!loadingConv && messages.map((m) => {
            const mine = m.role !== 'human' && m.role !== 'user'
            const msgAnnos = annosByMsg[m.id] || []
            const isBookmarked = bookmark?.message_id === m.id
            return (
              <div
                key={m.id}
                ref={(el) => { msgRefs.current[m.id] = el }}
                className={'coread-msg' + (mine ? ' mine' : ' hers') + (isBookmarked ? ' bookmarked' : '')}
              >
                <div className="coread-msg-role">{roleName(m.role)}</div>
                <div
                  className="coread-bubble"
                  style={msgAnnos.length ? { boxShadow: `inset 4px 0 0 ${COLOR_HEX[msgAnnos[0].color] || '#f5d76e'}` } : undefined}
                  onClick={() => openAnnoComposer(m.id)}
                >
                  {renderContent(m.content)}
                </div>
                {msgAnnos.map((a) => (
                  <div key={a.id} className="coread-anno" style={{ borderLeftColor: COLOR_HEX[a.color] || '#f5d76e' }}>
                    <span className="coread-anno-author">{a.author}</span>
                    <span className="coread-anno-note">{a.note || '（高亮）'}</span>
                    <button className="coread-anno-del" onClick={() => removeAnno(a.id)}>✕</button>
                  </div>
                ))}
                <div className="coread-msg-tools">
                  <button onClick={() => openAnnoComposer(m.id)}>批注</button>
                  <button onClick={() => markBookmark(m.id)}>{isBookmarked ? '✓ 书签' : '夹书签'}</button>
                </div>
              </div>
            )
          })}
        </div>

        {/* 标注输入浮层 */}
        {annoTarget && (
          <div className="coread-anno-compose" onClick={(e) => e.stopPropagation()}>
            <div className="coread-color-row">
              {COLORS.map((c) => (
                <button
                  key={c.id}
                  className={'coread-color-dot' + (annoColor === c.id ? ' active' : '')}
                  style={{ background: c.hex }}
                  onClick={() => setAnnoColor(c.id)}
                />
              ))}
              <div className="bookread-author-toggle">
                {['阿颖', '涟言'].map((who) => (
                  <button key={who} className={annoAuthor === who ? 'active' : ''} onClick={() => setAnnoAuthor(who)}>{who}</button>
                ))}
              </div>
            </div>
            <textarea
              className="coread-anno-input"
              placeholder="写一句批注（留空＝纯高亮）……"
              value={annoNote}
              onChange={(e) => setAnnoNote(e.target.value)}
              rows={2}
              autoFocus
            />
            <div className="coread-anno-actions">
              <button className="roost-btn roost-btn-ghost roost-btn-sm" onClick={closeAnnoComposer}>取消</button>
              <button className="roost-btn roost-btn-sm" onClick={submitAnno}>留下</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
