import { useState, useRef, useEffect, useCallback } from 'react'
import { useStore } from '../../store'
import { showToast } from '../Toast'
import { transcribeAudio, fetchArchiveContext, removeArchiveConversation, restoreArchiveConversation } from '../../api/moonMemory'
import { useThemedConfirm } from '../ThemedConfirmDialog'
import PinyinKeyboard from './PinyinKeyboard'
import { isRunnableHtmlMessage } from '../../utils/runnableCode'

import { StickerPicker } from './StickerPicker'
import { AttachmentPicker } from './AttachmentPicker'

// 「点到面板外就收起」：别用 contains(e.target)。点 L0 搜索结果时面板内容会整块换掉，
// 被点的那个节点在冒泡到 document 之前就已经脱离页面，contains 返回 false，
// 面板被误判成点在外面而收起（1001 阿颖：点详情、点返回结果都会弹回输入栏）。
// composedPath() 记的是点下那一刻的祖先链，节点后来被移除也不影响。
function clickedInside(e, el) {
  if (!el) return false
  const path = typeof e.composedPath === 'function' ? e.composedPath() : []
  return path.length ? path.includes(el) : el.contains(e.target)
}

export default function ChatInput({ onSend, disabled, onImageAdd, images, onImageRemove, moonMemory, quoted, onClearQuote }) {
  const customStickers = useStore((s) => s.customStickers) || []
  const activeChatId = useStore((s) => s.activeChatId)
  const text = useStore((s) => s.draftsByChatId?.[s.activeChatId] || '')
  const setChatDraft = useStore((s) => s.setChatDraft)
  const flushChatDrafts = useStore((s) => s.flushChatDrafts)
  const clearChatDraft = useStore((s) => s.clearChatDraft)
  const customKeyboardEnabled = useStore((s) => s.customKeyboardEnabled === true)
  const setText = useCallback((value) => setChatDraft(activeChatId, value), [activeChatId, setChatDraft])
  const [stickerOpen, setStickerOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyQ, setHistoryQ] = useState('')
  const [historyResults, setHistoryResults] = useState([])
  const [historyTotal, setHistoryTotal] = useState(null)
  const [historySort, setHistorySort] = useState('recent')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyPreview, setHistoryPreview] = useState(null)
  const [historyPreviewLoading, setHistoryPreviewLoading] = useState(false)
  const historyPreviewRequestRef = useRef(0)
  const [historyRemovingId, setHistoryRemovingId] = useState(null)
  const [lastRemovedConversation, setLastRemovedConversation] = useState(null)
  const [attachedTexts, setAttachedTexts] = useState([])
  const [listening, setListening] = useState(false)     // 录音中
  const [transcribing, setTranscribing] = useState(false) // 转写中
  const [customKeyboardOpen, setCustomKeyboardOpen] = useState(false)
  const [systemKeyboardMode, setSystemKeyboardMode] = useState(false)
  const textareaRef = useRef(null)
  const fileRef = useRef(null)
  const imgPickRef = useRef(null)
  const pickerRef = useRef(null)
  const historyRef = useRef(null)
  const mediaRecRef = useRef(null)
  const audioChunksRef = useRef([])
  const pendingVoiceRef = useRef(null) // 这条待发消息来自语音：{ duration }
  const confirmAction = useThemedConfirm()

  // 草稿在 store 内按对话隔离；落盘做防抖，切对话/切页面卸载时立即补写最后一版。
  useEffect(() => {
    if (!activeChatId) return
    const timer = setTimeout(flushChatDrafts, 300)
    return () => clearTimeout(timer)
  }, [activeChatId, text, flushChatDrafts])

  useEffect(() => {
    if (!activeChatId) return
    return () => flushChatDrafts()
  }, [activeChatId, flushChatDrafts])

  useEffect(() => {
    if (customKeyboardEnabled) return
    setCustomKeyboardOpen(false)
    setSystemKeyboardMode(false)
  }, [customKeyboardEnabled])

  useEffect(() => {
    if (!stickerOpen) return
    const close = (e) => { if (!clickedInside(e, pickerRef.current)) setStickerOpen(false) }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [stickerOpen])

  useEffect(() => {
    if (!historyOpen) return
    const close = (e) => { if (!clickedInside(e, historyRef.current)) setHistoryOpen(false) }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [historyOpen])

  // 系统分享进来的文字填进输入框（不直接发——她可能还想在前面补一句）。
  // 输入框草稿由这个组件按当前对话维护，只能从这儿开一个口子；
  // 和 player.js 的 window.__yanjiMediaAction 是同一种写法。
  useEffect(() => {
    window.__yanjiFillInput = (t) => {
      if (!t) return
      setText((prev) => (prev ? prev + '\n' + t : t))
      textareaRef.current?.focus()
    }
    return () => { delete window.__yanjiFillInput }
  }, [setText])

  const searchHistory = useCallback(async (q) => {
    if (!q.trim() || !moonMemory?.enabled || !moonMemory?.apiToken) return
    setHistoryLoading(true)
    setHistoryResults([])
    setHistoryTotal(null)
    setHistoryPreview(null)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const resp = await fetch(`${base}/archive/search?q=${encodeURIComponent(q)}&limit=100`, {
        headers: { Authorization: `Bearer ${moonMemory.apiToken}` }
      })
      if (resp.ok) {
        const data = await resp.json()
        const resultItems = Array.isArray(data) ? data : (data?.items || data?.results)
        const items = Array.isArray(resultItems) ? resultItems : []
        setHistoryResults(items)
        setHistoryTotal(Number.isFinite(data?.total) ? data.total : (items.length >= 100 ? '100+' : items.length))
      }
    } catch {}
    setHistoryLoading(false)
  }, [moonMemory])

  async function removeHistoryConversation(event, item) {
    event.stopPropagation()
    const conversationId = Number(item.conversation_id)
    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
      showToast('这个存档缺少可确认的窗口编号，未执行移除', 'error')
      return
    }
    const accepted = await confirmAction({
      kicker: '整理原文存档',
      title: '从 L0 搜索中移除这个窗口？',
      description: item.title
        ? `“${item.title}”中的所有消息将不再出现在原文搜索结果里。`
        : '这个窗口中的所有消息将不再出现在原文搜索结果里。',
      note: '原始对话不会被删除，也不会因重新同步而出现；需要时可以恢复。',
      cancelLabel: '先保留',
      confirmLabel: '确认移除',
    })
    if (!accepted) return

    setHistoryRemovingId(conversationId)
    try {
      await removeArchiveConversation(moonMemory, conversationId)
      setLastRemovedConversation({ id: conversationId, title: item.title || '未命名存档' })
      await searchHistory(historyQ)
      showToast('已从 L0 搜索中移除，可随时恢复', 'success')
    } catch (error) {
      showToast(error?.message || '移除失败，请稍后再试', 'error')
    } finally {
      setHistoryRemovingId(null)
    }
  }

  async function restoreLastRemovedConversation() {
    if (!lastRemovedConversation || historyRemovingId !== null) return
    setHistoryRemovingId(lastRemovedConversation.id)
    try {
      await restoreArchiveConversation(moonMemory, lastRemovedConversation.id)
      setLastRemovedConversation(null)
      await searchHistory(historyQ)
      showToast('这个窗口已经恢复到 L0 搜索', 'success')
    } catch (error) {
      showToast(error?.message || '恢复失败，请稍后再试', 'error')
    } finally {
      setHistoryRemovingId(null)
    }
  }

  function attachHistory(item) {
    const label = `历史对话（${item.title || '存档'}）`
    const content = `[${item.role === 'human' ? '阿颖' : '阿言'}] ${item.content}`
    setAttachedTexts((prev) => [...prev, { name: label, content }])
    setHistoryOpen(false)
  }

  async function previewHistory(item) {
    const requestId = ++historyPreviewRequestRef.current
    const conversationId = Number(item.conversation_id)
    setHistoryPreview({ item, messages: [item], hitId: item.message_id ?? item.id, partial: true })
    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) return
    setHistoryPreviewLoading(true)
    try {
      const hitId = item.message_id ?? item.id
      const ctx = await fetchArchiveContext(moonMemory, conversationId, hitId, 4)
      if (requestId !== historyPreviewRequestRef.current) return
      setHistoryPreview({
        item: { ...item, title: item.title || ctx?.conversation?.title },
        messages: Array.isArray(ctx?.messages) && ctx.messages.length ? ctx.messages : [item],
        hitId: ctx?.hit_id ?? hitId,
        partial: false,
      })
    } catch {
      if (requestId !== historyPreviewRequestRef.current) return
      setHistoryPreview((current) => current ? { ...current, error: '前后文没有加载出来，先显示命中的这一条。' } : current)
    } finally {
      if (requestId === historyPreviewRequestRef.current) setHistoryPreviewLoading(false)
    }
  }

  function historyDate(value) {
    const date = new Date(value || '')
    if (!Number.isFinite(date.getTime())) return '日期不详'
    return date.toLocaleString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      submit()
    }
  }

  // 录音 → 上传服务端 SiliconFlow 转写。安卓 Chrome 的 Web Speech API 不可用，改用这条路。
  // 点一下开始录音，再点一下停止并转写——阿颖手动控制说完没说完。
  async function toggleVoice() {
    if (transcribing) return
    if (listening) { // 停止录音 → 触发 onstop 转写
      try { mediaRecRef.current?.stop() } catch {}
      return
    }
    if (!moonMemory?.apiToken) { showToast('语音转文字需要先在设置里连接记忆库', 'error'); return }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      showToast('当前浏览器不支持录音', 'error'); return
    }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    } catch (e) {
      showToast('麦克风打不开：' + (e.message || e.name), 'error', 5000); return
    }
    const mr = new MediaRecorder(stream)
    audioChunksRef.current = []
    const recStart = Date.now()
    mr.ondataavailable = (e) => { if (e.data && e.data.size) audioChunksRef.current.push(e.data) }
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      setListening(false)
      const dur = Math.round((Date.now() - recStart) / 1000)
      const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || 'audio/webm' })
      if (blob.size < 1200) { showToast('录音太短了，再说一次', 'info'); return }
      setTranscribing(true)
      try {
        const r = await transcribeAudio({ baseUrl: moonMemory.baseUrl, apiToken: moonMemory.apiToken }, blob)
        const t = r?.text || ''
        if (t) {
          setText((prev) => prev ? prev + t : t)
          // 标记这条来自语音，发送时做成语音条；tone=SenseVoice 听出的语气，随消息给模型
          pendingVoiceRef.current = { duration: dur, tone: r.tone || null }
          textareaRef.current?.focus()
        }
        else showToast('没识别到内容，再说一次', 'info')
      } catch (e) {
        showToast(e.message || '转写失败', 'error', 5000)
      } finally {
        setTranscribing(false)
      }
    }
    mediaRecRef.current = mr
    mr.start()
    setListening(true)
  }

  function sendSticker(name) {
    setStickerOpen(false)
    const tag = `[sticker:${name}]`
    const el = textareaRef.current
    if (!el) return
    const pos = el.selectionStart ?? el.value.length
    const next = el.value.slice(0, pos) + tag + el.value.slice(pos)
    setText(next)
    setTimeout(() => { el.focus(); el.setSelectionRange(pos + tag.length, pos + tag.length) }, 0)
  }

  function submit() {
    if (disabled || (!text.trim() && !images?.length && !attachedTexts.length)) return
    let finalText = text.trim()
    if (attachedTexts.length) {
      const blocks = attachedTexts.map((f) => `--- 文件：${f.name} ---\n${f.content}`).join('\n\n')
      finalText = finalText ? `${finalText}\n\n${blocks}` : blocks
    }
    const vopts = pendingVoiceRef.current ? { voice: true, voiceDuration: pendingVoiceRef.current.duration, voiceTone: pendingVoiceRef.current.tone || undefined } : {}
    if (quoted) vopts.quote = quoted
    // 分段发送：空行隔开的段落拆成多条气泡依次发出（语音/带附件时不拆）
    if (!pendingVoiceRef.current && !attachedTexts.length && !isRunnableHtmlMessage(finalText)) {
      const segs = finalText.split(/\n[ \t]*\n/).map((s) => s.trim()).filter(Boolean)
      if (segs.length > 1) vopts.segments = segs
    }
    onSend(finalText, images || [], vopts)
    pendingVoiceRef.current = null
    onClearQuote?.()
    clearChatDraft(activeChatId)
    setAttachedTexts([])
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }

  function handleInput(e) {
    setText(e.target.value)
    if (!e.target.value) pendingVoiceRef.current = null // 清空了就不算语音条
    const el = e.target
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }

  const insertAtCursor = useCallback((inserted) => {
    const el = textareaRef.current
    const current = el?.value ?? text
    const start = el?.selectionStart ?? current.length
    const end = el?.selectionEnd ?? start
    const next = current.slice(0, start) + inserted + current.slice(end)
    const cursor = start + inserted.length
    setText(next)
    requestAnimationFrame(() => {
      const target = textareaRef.current
      if (!target) return
      target.focus({ preventScroll: true })
      target.setSelectionRange(cursor, cursor)
      target.style.height = 'auto'
      target.style.height = Math.min(target.scrollHeight, 160) + 'px'
    })
  }, [setText, text])

  const deleteAtCursor = useCallback(() => {
    const el = textareaRef.current
    const current = el?.value ?? text
    const start = el?.selectionStart ?? current.length
    const end = el?.selectionEnd ?? start
    if (start === 0 && end === 0) return
    let deleteStart = start
    if (start === end) {
      deleteStart = start - 1
      const last = current.charCodeAt(start - 1)
      const previous = current.charCodeAt(start - 2)
      if (last >= 0xDC00 && last <= 0xDFFF && previous >= 0xD800 && previous <= 0xDBFF) deleteStart = start - 2
    }
    const next = current.slice(0, deleteStart) + current.slice(end)
    setText(next)
    requestAnimationFrame(() => {
      const target = textareaRef.current
      target?.focus({ preventScroll: true })
      target?.setSelectionRange(deleteStart, deleteStart)
    })
  }, [setText, text])

  function useSystemKeyboard() {
    setCustomKeyboardOpen(false)
    setSystemKeyboardMode(true)
    const el = textareaRef.current
    el?.blur()
    setTimeout(() => el?.focus(), 60)
  }

  function useYanjiKeyboard() {
    setSystemKeyboardMode(false)
    setCustomKeyboardOpen(true)
    textareaRef.current?.blur()
    setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 60)
  }

  // 点：相册多选图片；长按：原来的文件选择（能选 txt/md 等文本附件）
  // 1204 她：「言叽那边没办法发文件了？……难的是应该把那个发文件的位置塞在哪里」
  // → 回形针点开一个小菜单：相册（只选图、可多选）／文件（txt、md 等，也能选图）
  const [attachMenu, setAttachMenu] = useState(false)
  useEffect(() => {
    if (!attachMenu) return
    const close = () => setAttachMenu(false)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [attachMenu])
  function handleImageClick(e) {
    e?.stopPropagation?.()
    setAttachMenu((v) => !v)
  }

  // 压缩到 1280px JPEG：手机原图几 MB 的 base64 会撑爆 localStorage（~5MB 配额），
  // 也会让 API 请求体积和 token 成本暴涨


  const canSearchHistory = moonMemory?.enabled && moonMemory?.apiToken
  const sortedHistoryResults = [...historyResults].sort((a, b) => {
    const aTime = Date.parse(a.created_at || a.conv_date || '')
    const bTime = Date.parse(b.created_at || b.conv_date || '')
    if (!Number.isFinite(aTime) && !Number.isFinite(bTime)) return 0
    if (!Number.isFinite(aTime)) return 1
    if (!Number.isFinite(bTime)) return -1
    return historySort === 'recent' ? bTime - aTime : aTime - bTime
  })

  return (
    <div className="chat-input-area">
      {stickerOpen && <StickerPicker customStickers={customStickers} onSelect={sendSticker} pickerRef={pickerRef} />}
      {historyOpen && canSearchHistory && (
        <div className="history-panel" ref={historyRef}>
          <div className="history-search-row">
            <input
              className="history-search-input"
              placeholder="搜索历史对话..."
              value={historyQ}
              onChange={(e) => setHistoryQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && searchHistory(historyQ)}
              autoFocus
            />
            <button className="history-search-btn" onClick={() => searchHistory(historyQ)} disabled={historyLoading}>
              {historyLoading ? '…' : '搜'}
            </button>
          </div>
          {historyTotal !== null && !historyLoading && (
            <div className="history-result-tools">
              <div className="history-result-count">共 {historyTotal} 条</div>
              <button
                type="button"
                className="history-sort-btn"
                onClick={() => setHistorySort((sort) => sort === 'recent' ? 'oldest' : 'recent')}
                aria-label={historySort === 'recent' ? '切换为久远优先' : '切换为近期优先'}
                title={historySort === 'recent' ? '点击切换为久远优先' : '点击切换为近期优先'}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3" />
                </svg>
                <span>{historySort === 'recent' ? '近期优先' : '久远优先'}</span>
              </button>
              {lastRemovedConversation && (
                <button
                  type="button"
                  className="history-restore-btn"
                  onClick={restoreLastRemovedConversation}
                  disabled={historyRemovingId !== null}
                  title={`恢复“${lastRemovedConversation.title}”`}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 7v5h5" />
                    <path d="M5.4 12a7 7 0 1 0 2-5" />
                  </svg>
                  <span>恢复刚移除的窗口</span>
                </button>
              )}
            </div>
          )}
          {historyPreview ? (
            <div className="history-preview">
              <div className="history-preview-head">
                <button type="button" className="history-preview-back" onClick={() => { historyPreviewRequestRef.current++; setHistoryPreview(null) }} aria-label="返回搜索结果">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                </button>
                <div>
                  <div className="history-preview-title">{historyPreview.item.title || '未命名窗口'}</div>
                  <div className="history-preview-date">{historyDate(historyPreview.item.created_at || historyPreview.item.conv_date)}</div>
                </div>
              </div>
              {historyPreviewLoading && <div className="history-preview-loading">正在找这句话前后的内容…</div>}
              {historyPreview.error && <div className="history-preview-error">{historyPreview.error}</div>}
              <div className="history-preview-messages">
                {historyPreview.messages.map((message, index) => {
                  const highlighted = String(message.id) === String(historyPreview.hitId)
                    || (historyPreview.partial && index === 0)
                  return (
                    <div key={message.id || index} className={'history-preview-message' + (highlighted ? ' hit' : '')}>
                      <div className="history-preview-message-meta">
                        <span>{message.role === 'human' || message.role === 'user' ? '阿颖' : '阿言'}</span>
                        <span>{historyDate(message.created_at || message.timestamp || message.ts)}</span>
                      </div>
                      <div>{message.content || ''}</div>
                    </div>
                  )
                })}
              </div>
              <div className="history-preview-actions">
                <button type="button" className="btn-sm btn-ghost" onClick={() => setHistoryPreview(null)}>返回结果</button>
                <button type="button" className="btn-sm btn-primary" onClick={() => attachHistory(historyPreview.item)}>带入对话</button>
              </div>
            </div>
          ) : <div className="history-results">
            {historyResults.length === 0 && !historyLoading && (
              <div className="history-empty">{historyTotal === 0 ? '没有找到相关对话' : '输入关键词后按搜索'}</div>
            )}
            {sortedHistoryResults.map((item) => {
              const conversationId = Number(item.conversation_id)
              const canRemove = Number.isSafeInteger(conversationId) && conversationId > 0
              return (
                <div key={item.id} className="history-item" onClick={() => previewHistory(item)}>
                  <div className="history-item-meta">
                    <span className="history-item-role">{item.role === 'human' ? '阿颖' : '阿言'}</span>
                    <span className="history-item-title">{item.title || '存档'}</span>
                    <button
                      type="button"
                      className="history-remove-btn"
                      onClick={(event) => removeHistoryConversation(event, item)}
                      disabled={!canRemove || historyRemovingId === conversationId}
                      aria-label={canRemove ? `从 L0 移除${item.title || '这个窗口'}` : '无法移除：缺少窗口编号'}
                      title={canRemove ? '从 L0 搜索中移除整个窗口' : '这个结果缺少窗口编号'}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z" />
                        <path d="m4 4 16 16" />
                      </svg>
                      <span>{historyRemovingId === conversationId ? '处理中' : '移除'}</span>
                    </button>
                  </div>
                  <div className="history-item-content">{(item.content || '').slice(0, 120)}{(item.content || '').length > 120 ? '…' : ''}</div>
                </div>
              )
            })}
          </div>}
        </div>
      )}
      {images?.length > 0 && (
        <div className="input-image-preview">
          {images.map((src, i) => (
            <div key={i} className="input-img-thumb">
              <img src={src} alt="" />
              <button className="input-img-remove" onClick={() => onImageRemove?.(i)}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
      {attachedTexts.length > 0 && (
        <div className="input-text-files">
          {attachedTexts.map((f, i) => (
            <div key={i} className="input-text-chip">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
              </svg>
              <span>{f.name}</span>
              <button onClick={() => setAttachedTexts((prev) => prev.filter((_, idx) => idx !== i))}>×</button>
            </div>
          ))}
        </div>
      )}
      {quoted && (
        <div className="input-quote-bar">
          <div className="input-quote-body">
            <span className="input-quote-who">引用{quoted.role === 'user' ? '我' : '涟言'}</span>
            <span className="input-quote-text">{quoted.content}</span>
          </div>
          <button className="input-quote-close" onClick={onClearQuote} title="取消引用">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}
      <div className="chat-input-row">
        <div className="chat-input-actions-left">
          <div className="attach-menu-wrap">
            <button className={'input-action-btn' + (attachMenu ? ' active' : '')} title="发图片或文件" onClick={handleImageClick}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
            {attachMenu && (
              <div className="attach-menu" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => { setAttachMenu(false); imgPickRef.current?.click() }}>相册<small>可多选</small></button>
                <button onClick={() => { setAttachMenu(false); fileRef.current?.click() }}>文件<small>txt、md 等</small></button>
              </div>
            )}
          </div>
          <button
            className={'input-action-btn' + (stickerOpen ? ' active' : '')}
            title="贴图"
            onClick={(e) => { e.stopPropagation(); setStickerOpen((v) => !v); setHistoryOpen(false) }}
          >🐦</button>
          <button
            className={'input-action-btn' + (listening ? ' recording' : '') + (transcribing ? ' active' : '')}
            title={transcribing ? '转写中…' : listening ? '点一下结束并转文字' : '语音输入（点一下开始录音）'}
            onClick={toggleVoice}
            disabled={transcribing}
          >
            {transcribing ? (
              <svg className="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
                <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                <line x1="12" y1="19" x2="12" y2="23"/>
                <line x1="8" y1="23" x2="16" y2="23"/>
              </svg>
            )}
          </button>
          {canSearchHistory && (
            <button
              className={'input-action-btn' + (historyOpen ? ' active' : '')}
              title="搜历史对话"
              onClick={(e) => { e.stopPropagation(); setHistoryOpen((v) => !v); setStickerOpen(false) }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                <line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>
              </svg>
            </button>
          )}
          {customKeyboardEnabled && (
            <button
              className={'input-action-btn' + (customKeyboardOpen ? ' active' : '')}
              title={customKeyboardOpen ? '收起言叽键盘' : '使用言叽拼音键盘'}
              onClick={() => customKeyboardOpen ? setCustomKeyboardOpen(false) : useYanjiKeyboard()}
            >拼</button>
          )}
        </div>
        <textarea
          ref={textareaRef}
          className="chat-input-textarea"
          placeholder="输入消息…"
          value={text}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (customKeyboardEnabled && !systemKeyboardMode) setCustomKeyboardOpen(true)
          }}
          onPointerDown={() => {
            if (customKeyboardEnabled && !systemKeyboardMode) setCustomKeyboardOpen(true)
          }}
          inputMode={customKeyboardEnabled && !systemKeyboardMode ? 'none' : 'text'}
          disabled={disabled}
          rows={1}
        />
        <button
          className={'chat-send-btn' + (disabled ? ' disabled' : '')}
          onClick={submit}
          disabled={disabled}
          title="发送"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </div>
      {customKeyboardEnabled && customKeyboardOpen && (
        <PinyinKeyboard
          onInsert={insertAtCursor}
          onDeleteBackward={deleteAtCursor}
          onUseSystem={useSystemKeyboard}
          onClose={() => setCustomKeyboardOpen(false)}
        />
      )}
      <AttachmentPicker ref={fileRef} onAttachment={file => file.kind === 'image' ? onImageAdd?.(file.dataUrl) : setAttachedTexts(prev => [...prev, { name: file.name, content: file.content }])} onError={message => showToast(message, 'error')} />
      <AttachmentPicker imagesOnly ref={imgPickRef} onAttachment={file => file.kind === 'image' ? onImageAdd?.(file.dataUrl) : null} onError={message => showToast(message, 'error')} />
    </div>
  )
}
