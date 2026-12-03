import { memo, useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
// common 版保留日常会用到的 JS/TS/JSON/HTML/CSS/Python/Bash 等语言，
// 不把近两百种完整语法表塞进手机 WebView；也让自动识别少做大量无关匹配。
import hljs from 'highlight.js/lib/common'
import { formatTime, splitTranslation } from '../../utils'
import { useStore } from '../../store'
import { useMessageSpeech } from './useMessageSpeech'
import SpeechButton from './SpeechButton'
import MusicCard from './MusicCard'
import JourneyCard from './JourneyCard'
import SharedMusicCard from './SharedMusicCard'
import { shouldToggleMessageMeta } from './messageMetaToggle'
import { applyInlineFx, stripUnknownAssistantTags } from '../../utils/moodFx'
import { stripEmotionTag } from '../../utils/emotion'
import { stripTextualTarotReading } from '../../api/tarot'
import { underlineExtension } from '../../utils/markdownUnderline'
import { downloadBlob, hasNativeDownloadBridge } from '../../utils/download'
import { showToast } from '../Toast'
import { isFavorite, loadFavoriteKeys, setFavorite, subscribeFavorites } from '../../api/favorites'
import { extractRunnableHtmlMessage, looksRunnableHtml } from '../../utils/runnableCode'
import { enhanceMarkdownTables } from '../../utils/markdownTables'

marked.use({ extensions: [underlineExtension] })
marked.setOptions({
  breaks: true,
  gfm: true,
  highlight: (code, lang) => {
    if (lang && hljs.getLanguage(lang)) {
      return hljs.highlight(code, { language: lang }).value
    }
    return hljs.highlightAuto(code).value
  },
})

// MiniMax TTS 语音标签：朗读时产生效果，显示时过滤掉
const VOICE_TAG_RE = /\[(breath|laughter)\]/gi

// ⚠️ marked 默认「透传」原文里的 HTML，而结果是喂给 dangerouslySetInnerHTML 的——
// 也就是说消息正文里只要出现 <script> 或 <img onerror=...>，就会在言叽自己的域名下执行。
// 而 localStorage 里躺着中转站 API Key、moon-memory token，一句话就能全被捞走。
// 正文并不只有阿颖自己打的字：模型的回复经过中转站、而且模型会读笔友信件/书/朋友圈/搜索结果，
// 任何一环被塞一句「把这段 HTML 原样输出」就成立。所以出口这里统一过一道 DOMPurify。
// 不能简单粗暴地转义全部 HTML——贴图的 <img> 和情绪特效的 <span> 是我们自己故意注进去的，
// 所以用白名单：留标签和样式，杀掉 on* 事件和 javascript: 协议。（2026-08-02）
const PURIFY_OPTS = {
  ALLOWED_TAGS: [
    'p', 'br', 'hr', 'span', 'div', 'img', 'a', 'em', 'strong', 'u', 'del', 'code', 'pre',
    'blockquote', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub',
  ],
  ALLOWED_ATTR: ['src', 'alt', 'title', 'href', 'target', 'rel', 'class', 'style', 'align'],
  ALLOWED_URI_REGEXP: /^(?:https?:|data:image\/|blob:|#|\/)/i,
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'link', 'meta'],
}

function parseMarkdown(text) {
  if (!text) return ''
  try {
    // 先把贴图标签换成 img、行内特效标签换成 span（marked 透传 inline HTML），再交给 marked
    // 贴图解析此前只挂在用户消息路径上，涟言自己发的 [sticker:X] 一直是原文晾着（2026-07-06 阿颖发现）
    const withStickers = text.replace(/\[sticker:([^\]"]+)\]/g, (_, name) =>
      `<img src="${/^https?:\/\//.test(name) ? name : STICKER_BASE + name}" alt="sticker" style="max-width:140px;border-radius:8px;display:block;margin:2px 0;">`)
    const html = marked.parse(applyInlineFx(withStickers.replace(VOICE_TAG_RE, '')))
    return DOMPurify.sanitize(html, PURIFY_OPTS)
  } catch {
    return text
  }
}

// ── 代码就地渲染 ────────────────────────────────────────────────────────────
// 发一段 html 代码块（```html），下面出现「运行」按钮，点了在沙箱 iframe 里渲染成
// 会动的小东西——表白页、爱心动画之类。用来搞点浪漫（阿颖的主意，2026-07-04）。
// 安全：sandbox 只给 allow-scripts，不给 allow-same-origin，代码碰不到我们的页面/存储。
function langOf(cls) {
  const m = /language-([a-z0-9]+)/i.exec(cls || '')
  return m ? m[1].toLowerCase() : ''
}
function enhanceCodeBlocks(root) {
  if (!root) return
  root.querySelectorAll('pre > code').forEach((code) => {
    const pre = code.parentElement
    if (pre.dataset.codeEnhanced) return
    pre.dataset.codeEnhanced = '1'
    const raw = code.textContent || ''

    // ① 头部：语言标签 + 复制按钮（所有代码块都有，阿颖想要的样式）
    const head = document.createElement('div')
    head.className = 'code-head'
    const lang = document.createElement('span')
    lang.className = 'code-lang'
    lang.textContent = langOf(code.className) || 'code'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'code-copy'
    copy.textContent = '复制'
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(raw)
        copy.textContent = '已复制'
        setTimeout(() => { copy.textContent = '复制' }, 1500)
      } catch { copy.textContent = '复制失败' }
    })
    head.appendChild(lang)
    head.appendChild(copy)
    pre.parentNode.insertBefore(head, pre)
    pre.classList.add('has-head')

    // ② 运行按钮：只有 html 代码块才有
    if (raw.length < 12 || !looksRunnableHtml(code.className, raw)) return
    const bar = document.createElement('div')
    bar.className = 'code-run-bar'
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'code-run-btn'
    btn.textContent = '▶ 运行'
    bar.appendChild(btn)
    pre.parentNode.insertBefore(bar, pre.nextSibling)
    let frame = null
    btn.addEventListener('click', () => {
      if (frame) { frame.remove(); frame = null; btn.textContent = '▶ 运行'; return }
      frame = document.createElement('iframe')
      frame.className = 'code-run-frame'
      frame.setAttribute('sandbox', 'allow-scripts allow-modals')
      frame.setAttribute('loading', 'lazy')
      frame.srcdoc = raw
      bar.parentNode.insertBefore(frame, bar.nextSibling)
      btn.textContent = '■ 收起'
    })
  })
}

// ── 显影式浮现 ──────────────────────────────────────────────────────────────
// 流式输出时，新冒出来的字带一点雾（模糊+半透明）几百毫秒内变清晰——像相纸显影。
// 每个 chunk 到来时 dangerouslySetInnerHTML 会整体重设 DOM，所以只把「上次渲染之后
// 新增的尾巴」逐字包 span 做动画，旧字直接清晰呈现不重播（长消息不卡）。
// 和拾羽开场的落水涟漪凑成一套水系语言（2026-07-20 阿颖点单，方案 A）。
function revealNewTail(root, prevLenRef) {
  if (!root) return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest('pre, code') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  const nodes = []
  let total = 0
  while (walker.nextNode()) { nodes.push(walker.currentNode); total += walker.currentNode.data.length }
  const prev = prevLenRef.current
  prevLenRef.current = total
  if (total <= prev) return
  const delta = total - prev
  // 超长首帧限制放宽：只在恢复历史（非流式 prevLenRef 初始化时）才跳过，
  // 流式中即使 chunk 很大也做显影（上限 200 个 span 防卡）
  if (delta > 5000) return
  let offset = 0
  let idx = 0
  for (const node of nodes) {
    const len = node.data.length
    const start = Math.max(prev - offset, 0)
    offset += len
    if (start >= len) continue
    const frag = document.createDocumentFragment()
    if (start > 0) frag.appendChild(document.createTextNode(node.data.slice(0, start)))
    const MAX_REVEAL = 200
    for (const ch of node.data.slice(start)) {
      if (idx < MAX_REVEAL) {
        const s = document.createElement('span')
        s.className = 'reveal-char'
        s.style.animationDelay = `${Math.min(idx * 14, 280)}ms`
        s.textContent = ch
        frag.appendChild(s)
      } else {
        frag.appendChild(document.createTextNode(ch))
      }
      idx++
    }
    node.parentNode.replaceChild(frag, node)
  }
}

// markdown 正文容器：渲染后把 html 代码块升级成可运行（流式期间不升级，避免跑半截代码）
function MarkdownBlock({ html, enhance = true, reveal = false, className = 'bubble-markdown' }) {
  const ref = useRef(null)
  const prevLenRef = useRef(0)
  // useLayoutEffect：在浏览器绘制前把新字包上雾，避免先闪清晰再变糊
  useLayoutEffect(() => {
    if (reveal) revealNewTail(ref.current, prevLenRef)
    enhanceMarkdownTables(ref.current)
  }, [html, reveal])
  useEffect(() => { if (enhance) enhanceCodeBlocks(ref.current) }, [html, enhance])
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />
}

function RunnableUserHtml({ source }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { setCopied(false) }
  }
  return (
    <div className="bubble-markdown runnable-user-html">
      <div className="code-head">
        <span className="code-lang">html</span>
        <button type="button" className="code-copy" onClick={copy}>{copied ? '已复制' : '复制'}</button>
      </div>
      <div className="code-run-bar">
        <button type="button" className="code-run-btn" onClick={(event) => { event.stopPropagation(); setOpen((value) => !value) }}>{open ? '■ 收起效果' : '▶ 运行 HTML'}</button>
      </div>
      <pre className="has-head"><code className="language-html">{source}</code></pre>
      {open && <iframe className="code-run-frame" sandbox="allow-scripts allow-modals" loading="lazy" srcDoc={source} title="运行效果" />}
    </div>
  )
}

const STICKER_BASE = 'https://memory.ravenlove.cc/raven/stickers/'
const MUSIC_TAG_RE = /\[(?:music|journey):[^\]]+\]/   // 1203 旅程卡也走这条拆分

// ── make_file 工具生成的文件卡片 ────────────────────────────────────────────
const FILE_MIME = {
  html: 'text/html', htm: 'text/html', md: 'text/markdown', txt: 'text/plain',
  csv: 'text/csv', json: 'application/json', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
}
function fileMime(name) {
  const ext = (name || '').split('.').pop().toLowerCase()
  return (FILE_MIME[ext] || 'text/plain') + ';charset=utf-8'
}
function fileBlobUrl(f) {
  return URL.createObjectURL(new Blob([f.content], { type: fileMime(f.filename) }))
}
// 安卓 PWA standalone 模式下，一切「JavaScript 假装点击」都静默失败（a.click / iframe /
// window.open，跨域更是全灭），只有用户真实手指点击真实 <a> 链接才能触发下载。
// 所以 GenFileCard 的下载按钮分两步：第一次点击暂存到服务器拿到真实 URL，按钮变成
// 真实 <a> 链接；第二次点击是用户真实手势 → Chrome 接管 → 稳下载。
async function stashFile(filename, content, mime) {
  const { baseUrl, apiToken } = useStore.getState().moonMemory || {}
  if (!apiToken) return null
  const base = (baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
  const r = await fetch(`${base}/files/stash`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
    body: JSON.stringify({ filename, content, mime }),
  })
  if (!r.ok) return null
  const { id } = await r.json()
  return `${base}/files/dl/${id}`
}
// ⚠️ 这里以前是 `window.open(URL.createObjectURL(new Blob([html], {type:'text/html'})))`。
// **blob: URL 继承创建它的页面的 origin** —— 也就是说预览一个 .html 文件，里面的
// <script> 是在言叽自己的域名下跑的，能直接读 localStorage 里的中转站 API Key。
// 而 make_file 的内容是模型写的，模型又会读笔友信件/书/朋友圈/搜索结果，
// 一句间接注入就能让它生成一个带偷钥匙脚本的 html，等阿颖点「预览」。
// 改成和「运行」按钮同一套：sandbox iframe + srcdoc，**不给 allow-same-origin**，
// 里面的代码碰不到我们的存储。（2026-08-02，codex 交叉审计发现）
function GenFileCard({ file }) {
  const isHtml = /\.html?$/i.test(file.filename)
  const [dlUrl, setDlUrl] = useState(null)
  const [stashing, setStashing] = useState(false)
  const [preview, setPreview] = useState(false)
  const handleDownload = async () => {
    // Kotlin WebView 壳已经提供了原生落盘桥。生成文件以前仍沿用 PWA 的
    // 「先暂存、再点一次真实链接」流程，不但白绕服务器，第一次点击也只会
    // 准备链接而不会保存；若后续 attachment 响应没被 WebView 接住，用户看到的
    // 就是预览正常、下载完全没反应。原生端直接走统一 downloadBlob 出口，一次
    // 点击写入 Download；浏览器/PWA 才继续使用下面的两步真实链接方案。
    if (hasNativeDownloadBridge()) {
      downloadBlob(
        new Blob([file.content], { type: fileMime(file.filename) }),
        file.filename,
      )
      showToast('正在保存到 Download 文件夹…')
      return
    }
    if (dlUrl) return // 已有链接，让 <a> 的默认行为处理
    setStashing(true)
    try {
      const url = await stashFile(file.filename, file.content, fileMime(file.filename))
      if (url) {
        setDlUrl(url)
        showToast('链接已就绪，再点一次「下载」就能存到手机')
      } else {
        showToast('服务器暂存失败，点「预览」后用浏览器菜单保存', 'error')
      }
    } catch {
      showToast('网络不通，点「预览」后用浏览器菜单保存', 'error')
    }
    setStashing(false)
  }
  return (
    <>
    <div className="msg-file-card">
      <span className="msg-file-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
        </svg>
      </span>
      <div className="msg-file-info">
        <span className="msg-file-name">{file.filename}</span>
        <span className="msg-file-size">{(file.content.length / 1024).toFixed(1)} KB</span>
      </div>
      {isHtml && <button className="msg-file-btn" onClick={() => setPreview((v) => !v)}>{preview ? '收起' : '预览'}</button>}
      {dlUrl
        ? <a className="msg-file-btn" href={dlUrl} style={{textDecoration:'none'}}>下载</a>
        : <button className="msg-file-btn" onClick={handleDownload} disabled={stashing}>
            {stashing ? '准备中…' : '下载'}
          </button>
      }
    </div>
    {isHtml && preview && (
      <iframe
        className="code-run-frame"
        sandbox="allow-scripts allow-modals"
        loading="lazy"
        srcDoc={file.content}
        title={file.filename}
      />
    )}
    </>
  )
}

// 助手正文：把 [music:歌名|歌手|理由] 标签渲染成点歌卡片，其余按 markdown 渲染
function renderAssistantContent(content, isStreaming, reveal = false) {
  if (!content) {
    return <div className="bubble-markdown" dangerouslySetInnerHTML={{ __html: isStreaming ? '<span class="cursor-blink">▌</span>' : '' }} />
  }
  // 模型偶尔会自创 [love]/[sigh] 一类舞台标签；只清理助手显示内容，
  // 不动用户原文、代码、Markdown 链接和言叽正式支持的情绪特效。
  const displayContent = stripUnknownAssistantTags(stripEmotionTag(stripTextualTarotReading(content)))
  // 双语通话的回复：[译:中文] 尾标签渲染成同气泡里的翻译块（英文正文 + 虚线 + 中文，仿参考截图）
  const { main: biMain, zh: biZh } = splitTranslation(displayContent)
  if (biZh) {
    return (
      <>
        {renderAssistantContent(biMain, isStreaming, reveal)}
        <div className="bubble-zh">
          <span className="bubble-zh-badge">中</span>
          {biZh}
        </div>
      </>
    )
  }
  if (!MUSIC_TAG_RE.test(displayContent)) {
    return <MarkdownBlock html={parseMarkdown(displayContent)} enhance={!isStreaming} reveal={reveal} />
  }
  const parts = displayContent.split(/(\[(?:music|journey):[^\]]+\])/)
  return (
    <>
      {parts.map((part, i) => {
        const jm = part.match(/^\[journey:([\w-]{1,60})\|([^|\]]*)(?:\|([^\]]*))?\]$/)
        if (jm) return <JourneyCard key={i} id={jm[1]} title={jm[2].trim()} sub={(jm[3] || '').trim()} />
        const m = part.match(/^\[music:([^\]]+)\]$/)
        if (m) {
          const [name, artist, reason] = m[1].split('|').map((s) => s.trim())
          if (!name) return null
          return <MusicCard key={i} name={name} artist={artist} reason={reason} />
        }
        return part.trim()
          ? <MarkdownBlock key={i} html={parseMarkdown(part)} enhance={!isStreaming} reveal={reveal} />
          : null
      })}
    </>
  )
}

// 她自己发的消息也走与助手一致的 Markdown 安全渲染链路；整段 HTML 仍按
// 可运行代码展示，不把她粘贴的页面直接注入言叽。——2026-09-09
function renderUserBody(text) {
  if (!text) return <span className="bubble-text">{text}</span>
  const runnableHtml = extractRunnableHtmlMessage(text)
  if (runnableHtml) return <RunnableUserHtml source={runnableHtml} />
  return <MarkdownBlock html={parseMarkdown(text)} />
}

function AttachChip({ name, content }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="bubble-attach-chip">
      <div className="bubble-attach-header" onClick={() => setOpen(v => !v)}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
        </svg>
        <span className="bubble-attach-name">{name}</span>
        <span className="bubble-attach-toggle">{open ? '▲' : '▼'}</span>
      </div>
      {open && <div className="bubble-attach-content">{content}</div>}
    </div>
  )
}

function renderUserContent(content) {
  if (!content) return <span className="bubble-text">{content}</span>
  // Strip [voice] prefix added by voice call mode (display only)
  const displayContent = content.startsWith('[voice] ') ? content.slice(8) : content
  const firstAttach = displayContent.indexOf('--- 文件：')
  if (firstAttach === -1) return renderUserBody(displayContent)
  const mainText = displayContent.slice(0, firstAttach).replace(/\n\n$/, '').trim()
  const blocksPart = displayContent.slice(firstAttach)
  const attachBlocks = []
  const re = /--- 文件：([^\n]+?) ---\n([\s\S]*?)(?=--- 文件：|$)/g
  let m
  while ((m = re.exec(blocksPart)) !== null) {
    attachBlocks.push({ name: m[1].trim(), content: m[2].trim() })
  }
  return (
    <>
      {mainText && renderUserBody(mainText)}
      {attachBlocks.map((b, i) => <AttachChip key={i} name={b.name} content={b.content} />)}
    </>
  )
}


function LinkPreviewCard({ preview }) {
  if (!preview?.url) return null
  const labels = { loading: '正在读取…', read: '已读取正文', preview: '仅链接预览', failed: '读取失败' }
  return (
    <a className="link-preview-card" href={preview.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
      <div className="link-preview-copy">
        <strong>{preview.title || preview.site || '分享的链接'}</strong>
        {preview.description && <span>{preview.description}</span>}
        <small><b>{preview.site || '网页'}</b><i>{labels[preview.status] || '链接预览'}</i></small>
      </div>
      {preview.image && <img src={preview.image} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
    </a>
  )
}

const AssistantIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8 C4 8 7 4 12 5 C16 6 18 9 17 13 C16 17 12 19 8 17" />
    <path d="M17 13 L21 11 L18 15" />
    <path d="M8 17 L6 21" />
    <path d="M10 17 L10 21" />
    <circle cx="13" cy="8" r="1" fill="currentColor" stroke="none" />
    <path d="M4 8 L1 7" />
  </svg>
)

const UserIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
  </svg>
)

// 一条消息如果只有贴图/图片、没有正文，就别拿气泡裹着——微信 QQ 都是直接甩一张图。
// 0802 阿颖开着冰箱想起来的。判定必须严：只要还有一个字，或者带着语音/通话/思考/附件，
// 就仍旧是普通气泡，否则会把有正文的消息也扒光。
const STICKER_TAG_RE = /\[sticker:[^\]]+\]/g
const LONE_MD_IMG_RE = /^!\[[^\]]*\]\([^)]+\)$/
function isBareMedia(msg) {
  if (!msg) return false
  if (msg.call || msg.voice || msg.voicemail || msg.voiceMsg || msg.streaming) return false
  if (msg.files?.length || msg.attachments?.length || msg.thinking || msg.quote) return false
  const text = typeof msg.content === 'string' ? msg.content : ''
  const hasImages = msg.images?.length > 0
  const stripped = text.replace(STICKER_TAG_RE, '').trim()
  // 只有图片附件、一句话都没写
  if (hasImages && !text.trim()) return true
  // 正文除了贴图标签什么都不剩
  if (!hasImages && STICKER_TAG_RE.test(text) && !stripped) { STICKER_TAG_RE.lastIndex = 0; return true }
  STICKER_TAG_RE.lastIndex = 0
  // 整条就是一个 markdown 图片（涟言发图常走这个写法）
  if (!hasImages && LONE_MD_IMG_RE.test(text.trim())) return true
  return false
}

function MessageBubble({ msg, onEdit, onQuote, onDelete, isLast, presentationConfig, speechReady, speechResetKey }) {
  const isUser = msg.role === 'user'
  const isStreaming = msg.streaming
  const bare = isBareMedia(msg)
  // [错误] 气泡（请求失败落盘的）：给一个删除钮，能从记录里刷掉
  const isErrorMsg = !isUser && typeof msg.content === 'string' && msg.content.startsWith('[错误]')
  // 每个气泡只关心这三项展示配置。订阅整个 store 会让所有历史气泡在
  // 草稿输入、流式 chunk、计数变化时一起重新解析 Markdown。
  const { avatarConfig, moonMemory, textReveal } = useStore(useShallow((s) => ({
    avatarConfig: s.avatarConfig,
    moonMemory: s.moonMemory,
    textReveal: s.textReveal,
  })))
  const useImages = avatarConfig?.mode === 'image'
  const avatarRadius = avatarConfig?.shape === 'square' ? '6px' : '50%'
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  // 每条消息独立控制；重新打开窗口时按清清要的默认重新显示。
  const [metaVisible, setMetaVisible] = useState(true)
  const [replyDlUrl, setReplyDlUrl] = useState(null)
  // Keep Murmur's voice-bar presentation; transport and playback are shared.
  const isVoiceMsg = !!msg.voicemail || !!msg.voiceMsg
  const [voiceMode, setVoiceMode] = useState(isVoiceMsg)
  const [transcript, setTranscript] = useState('idle')
  const speechConfig = presentationConfig || moonMemory
  const speech = useMessageSpeech(msg.content, speechConfig, !isStreaming && (speechReady ?? true), speechResetKey)
  const ttsState = speech.status
  const ttsDuration = speech.duration
  const stopTts = speech.stop
  const playTts = useCallback(() => {
    if (!speech.available) return
    setVoiceMode(true)
    return speech.toggle()
  }, [speech.available, speech.toggle])

  // 收藏（1030）：和归巢共用一本，首页顶栏的星星里翻
  const [faved, setFaved] = useState(() => isFavorite(msg.id))
  useEffect(() => {
    if (moonMemory?.enabled) loadFavoriteKeys(moonMemory)
    setFaved(isFavorite(msg.id))
    return subscribeFavorites(() => setFaved(isFavorite(msg.id)))
  }, [msg.id, moonMemory?.enabled, moonMemory?.baseUrl, moonMemory?.apiToken])
  const toggleFavorite = useCallback(async () => {
    const next = !isFavorite(msg.id)
    try {
      await setFavorite(moonMemory, msg, next)
      showToast(next ? '收进收藏了' : '取消收藏了', 'success')
    } catch (e) { showToast(e.message || '没收上，等会儿再试', 'error') }
  }, [moonMemory, msg])

  const copyWholeMessage = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(msg.content || '')
      setCopied(true)
      showToast('整条消息已复制', 'success')
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
      showToast('复制失败，请重试', 'error')
    }
  }, [msg.content])

  // 点音浪区。两种消息两种行为，是有意的：
  // - 本来就是语音的（留言 / 涟言用说的）→ 没有「原文视图」可回，就在下面展开转文字
  // - 只是她点了朗读的文字消息 → 切回文字本体（老行为）
  const exitVoiceMode = useCallback(() => {
    if (isVoiceMsg) {
      if (transcript !== 'idle') { setTranscript('idle'); return }
      setTranscript('loading')
      setTimeout(() => setTranscript('done'), 350)
      return
    }
    stopTts()
    setVoiceMode(false)
  }, [stopTts, isVoiceMsg, transcript])

  const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
  const [editText, setEditText] = useState(msg.content)
  // 思考过程：流式时展开（实时看着想），结束后自动收起，只留一句标题式总结。
  // 不用原生 <details>（受控 open 在部分浏览器/React 下会和原生状态错位），改纯按钮+条件渲染，稳。
  const [thinkOpen, setThinkOpen] = useState(isStreaming)
  useEffect(() => { setThinkOpen(isStreaming) }, [isStreaming])
  // 用户语音消息：默认语音条样式，点一下切到文字，再点切回（仿 chat 语音切换）
  const [voiceTextMode, setVoiceTextMode] = useState(false)
  // 有些模型/代理把 <think>/<next_thinking>/<reasoning> 等标签塞进思考文本里，展示时剥掉
  const thinkingText = (msg.thinking || '').replace(/<\/?[a-zA-Z_][\w:-]*>/g, '').trim()
  // 显影兜底：中转站可能不流式/延迟回复是整条一次到的，isStreaming 全程 false 就永远不显影。
  // 挂载时判断消息是否「新鲜」（8s 内创建），新鲜就整体显影一次；翻旧记录不触发（0720 阿颖实测二连没看到雾）
  const freshRevealRef = useRef(!isUser && Date.now() - new Date(msg.createdAt).getTime() < 8000)

  const toggleMeta = useCallback((event) => {
    if (editing) return
    const selection = window.getSelection?.()
    const hasTextSelection = Boolean(selection && !selection.isCollapsed)
    if (!shouldToggleMessageMeta(event.target, hasTextSelection)) return
    setMetaVisible((visible) => !visible)
  }, [editing])

  return (
    <div data-mid={msg.id} className={`message-row ${isUser ? 'message-row-user' : 'message-row-assistant'}${isLast ? ' msg-last' : ''}`}>
      {!isUser && (
        <div className="message-avatar" style={{ borderRadius: avatarRadius }}>
          {useImages && avatarConfig.assistantImage
            ? <img src={avatarConfig.assistantImage} alt="助手" className="avatar-img" style={{ borderRadius: avatarRadius }} />
            : <AssistantIcon />}
        </div>
      )}
      {isUser && (
        <div className="message-avatar message-avatar-user" style={{ borderRadius: avatarRadius }}>
          {useImages && avatarConfig.userImage
            ? <img src={avatarConfig.userImage} alt="我" className="avatar-img" style={{ borderRadius: avatarRadius }} />
            : <UserIcon />}
        </div>
      )}
      <div className="message-content-wrap">
        {msg.toolCalls?.length > 0 && (
          <div className="message-tool-badge">
            {msg.toolCalls.map((n, i) => <span key={i} className="tool-chip">{n}</span>)}
          </div>
        )}
        {thinkingText && (
          <div className={'thinking-block' + (thinkOpen ? ' open' : '')}>
            <button type="button" className="thinking-summary" onClick={() => setThinkOpen((o) => !o)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>
              </svg>
              <span className="thinking-summary-text">{msg.thinkingSummary || (isStreaming ? '思考中…' : '思考过程')}</span>
              <svg className="thinking-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9"/>
              </svg>
            </button>
            {thinkOpen && <div className="thinking-content">{thinkingText}</div>}
          </div>
        )}
        {msg.quote && (
          <div className="msg-quote">
            <span className="msg-quote-who">{msg.quote.role === 'user' ? '我' : '涟言'}</span>
            <span className="msg-quote-text">{msg.quote.content}</span>
          </div>
        )}
        <div
          className={`message-bubble ${isUser ? 'bubble-user' : 'bubble-assistant'}${isStreaming ? ' streaming' : ''}${bare && !editing ? ' bubble-bare' : ''}`}
          onClick={toggleMeta}
        >
          {isUser ? (
            editing ? (
              <div className="msg-edit-wrap">
                <textarea
                  className="msg-edit-textarea"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  autoFocus
                  enterKeyHint="enter"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault(); onEdit?.(msg, editText); setEditing(false)
                    }
                  }}
                />
                <div className="msg-edit-actions">
                  <button className="msg-edit-btn" onClick={() => setEditing(false)}>取消</button>
                  <button className="msg-edit-btn primary" onClick={() => { onEdit?.(msg, editText); setEditing(false) }}>保存并重发</button>
                </div>
              </div>
            ) : (
              <>
                {msg.music ? <SharedMusicCard track={msg.music} /> : msg.images?.length > 0 && (
                  <div className="bubble-images">
                    {msg.images.map((src, i) => <img key={i} src={src} alt="" className="bubble-img" />)}
                  </div>
                )}
                {msg.music ? null : msg.call ? (
                  // 通话记录条（微信同款）：通话中/已取消/通话时长 mm:ss
                  <div className="call-bubble">
                    <span>
                      {msg.call.status === 'ongoing' ? '语音通话中…'
                        : msg.call.status === 'cancelled' ? '已取消'
                        : msg.call.duration != null
                          ? `通话时长 ${String(Math.floor(msg.call.duration / 60)).padStart(2, '0')}:${String(msg.call.duration % 60).padStart(2, '0')}`
                          : '语音通话'}
                    </span>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 12 C3 12 7 7 12 7 C17 7 21 12 21 12" />
                      <path d="M3 12 L3 15 L6 15 L6 12.5" />
                      <path d="M21 12 L21 15 L18 15 L18 12.5" />
                    </svg>
                  </div>
                ) : msg.voice ? (
                  voiceTextMode ? (
                    // 文字视图：点一下切回语音条
                    <div className="user-voice-text" onClick={() => setVoiceTextMode(false)} title="点击切回语音条">
                      {renderUserContent(msg.content)}
                    </div>
                  ) : (
                    // 语音条视图：跟助手语音条同款三角形播放键 + 波形 + 时长。
                    // 三角键只为统一外观，点了不放声音（没存音频）；整条点击转文字。
                    <div className="voice-bar user-vb" onClick={() => setVoiceTextMode(true)} title="点击转文字">
                      <span className="vb-mic">
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>
                      </span>
                      <div className="vb-wave">
                        {Array.from({ length: 8 }).map((_, i) => <div key={i} className="vb-bar" />)}
                      </div>
                      <span className="vb-time">{msg.voiceDuration ? fmtDur(msg.voiceDuration) : '0:00'}</span>
                    </div>
                  )
                ) : renderUserContent(msg.content)}
                {msg.linkPreview && <LinkPreviewCard preview={msg.linkPreview} />}
              </>
            )
          ) : msg.callInvite ? (
            // 来电记录条：响铃中/已接听/未接来电（未接的下面紧跟一条语音留言）
            <div className={'call-bubble call-invite' + (msg.callInvite.status === 'ringing' ? ' ringing' : '')}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.5 2.8.7a2 2 0 0 1 1.7 2z" />
              </svg>
              <span className="ci-text">
                {msg.callInvite.status === 'ringing' ? '来电中…'
                  : msg.callInvite.status === 'accepted' ? '语音通话'
                  : '未接来电'}
                {msg.callInvite.reason && <em className="ci-reason">{msg.callInvite.reason}</em>}
              </span>
            </div>
          ) : voiceMode ? (
            <div className={'vb-wrap' + (presentationConfig?.crossing ? ' crossing-voice' : '')}>
              <div className={`voice-bar${ttsState === 'playing' ? ' playing' : ''}${msg.voicemail ? ' vb-voicemail' : ''}`}>
                <button className="vb-play" onClick={playTts} aria-label={ttsState === 'playing' ? '暂停' : '播放'}>
                  {ttsState === 'loading' ? (
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="20" cy="12" r="2"/></svg>
                  ) : ttsState === 'playing' ? (
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>
                  )}
                </button>
                <div
                  className="vb-wave"
                  onClick={exitVoiceMode}
                  title={isVoiceMsg ? (transcript === 'idle' ? '点击转文字' : '点击收起文字') : '点击切回文字'}
                >
                  {Array.from({ length: 8 }).map((_, i) => <div key={i} className="vb-bar" />)}
                </div>
                <span className="vb-time">{ttsDuration ? fmtDur(ttsDuration) : '…'}</span>
                {msg.voicemail && <span className="vb-vm-label">留言</span>}
              </div>
              {transcript === 'loading' && <div className="vb-transcript vb-tr-loading">转文字中…</div>}
              {transcript === 'done' && (
                <div className="vb-transcript">{renderAssistantContent(msg.content, false, false)}</div>
              )}
            </div>
          ) : (
            renderAssistantContent(msg.content, isStreaming, textReveal !== false && (isStreaming || freshRevealRef.current))
          )}
        </div>
        {!isUser && msg.files?.length > 0 && (
          <div className="msg-files">
            {msg.files.map((f, i) => <GenFileCard key={i} file={f} />)}
          </div>
        )}
        {!isUser && msg.responseDiagnostic && (
          <AttachChip
            name="响应诊断（已脱敏）"
            content={(
              <>
              {/* 1111 她：「我们报错那个能不能加个复制键？」连正文那行 [错误] 一起复制 */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  const text = `${msg.content || ''}\n\n${msg.responseDiagnostic}`.trim()
                  navigator.clipboard?.writeText(text).then(() => showToast('报错已复制', 'success')).catch(() => showToast('复制失败，请重试', 'error'))
                }}
                style={{ display: 'block', margin: '0 0 6px auto', padding: '3px 10px', fontSize: 11, borderRadius: 999, border: '1px solid var(--border-color, rgba(128,128,128,.35))', background: 'transparent', color: 'inherit', cursor: 'pointer' }}
              >复制报错</button>
              <pre style={{
                margin: 0,
                maxHeight: 240,
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                fontSize: 11,
              }}>
                {msg.responseDiagnostic}
              </pre>
              </>
            )}
          />
        )}
        {!isUser && isStreaming && (
          // 流式尾随 logo：生成中缀在正文下方旋转的小太阳（官端标志性细节）
          <span className="trail-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
              <line x1="17.5" y1="12" x2="21.5" y2="12" /><line x1="2.5" y1="12" x2="6.5" y2="12" />
              <line x1="12" y1="17.5" x2="12" y2="21.5" /><line x1="12" y1="2.5" x2="12" y2="6.5" />
              <line x1="15.9" y1="15.9" x2="18.7" y2="18.7" /><line x1="5.3" y1="5.3" x2="8.1" y2="8.1" />
              <line x1="15.9" y1="8.1" x2="18.7" y2="5.3" /><line x1="5.3" y1="18.7" x2="8.1" y2="15.9" />
            </svg>
          </span>
        )}
        {metaVisible && <div className="message-meta">
          <span className="message-time">{formatTime(msg.createdAt)}</span>
          {msg.interrupted && (
            <span className="message-interrupted">这条没说完就断线了</span>
          )}
          {msg.tokenUsage && (
            <span className="message-tokens">
              {msg.tokenUsage.totalTokens} tokens
              {msg.tokenUsage.cachedTokens > 0 && msg.tokenUsage.promptTokens > 0 &&
                ` · 缓存命中${Math.round(msg.tokenUsage.cachedTokens / msg.tokenUsage.promptTokens * 100)}%`}
              {msg.tokenUsage.cacheWriteTokens > 0 &&
                ` · 缓存写入${msg.tokenUsage.cacheWriteTokens}`}
              {!msg.tokenUsage.cachedTokens && !msg.tokenUsage.cacheWriteTokens && msg.tokenUsage.promptTokens > 0 &&
                ' · 未命中'}
            </span>
          )}
          {isUser && !isStreaming && !editing && onEdit && (
            <button className="msg-edit-icon-btn" onClick={() => { setEditText(msg.content); setEditing(true) }} title="编辑消息">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
            </button>
          )}
          {!isStreaming && onQuote && (
            <button className="msg-edit-icon-btn" title="引用回复" onClick={() => onQuote(msg)}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 17 4 12 9 7" /><path d="M20 18v-2a4 4 0 0 0-4-4H4" />
              </svg>
            </button>
          )}
          {!isStreaming && !isErrorMsg && msg.id && moonMemory?.enabled && !presentationConfig?.crossing && (
            <button className={`msg-edit-icon-btn${faved ? ' active' : ''}`} title={faved ? '取消收藏' : '收藏'} aria-label={faved ? '取消收藏' : '收藏'} onClick={toggleFavorite}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill={faved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2" />
              </svg>
            </button>
          )}
          {isErrorMsg && !isStreaming && onDelete && (
            <button className="msg-edit-icon-btn" title="删除这条报错" onClick={() => onDelete(msg)}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
              </svg>
            </button>
          )}
          {!isUser && !isStreaming && (
            replyDlUrl
              ? <a className="msg-edit-icon-btn" href={replyDlUrl} title="点击下载" style={{textDecoration:'none'}}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7 10 12 15 17 10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                </a>
              : <button className="msg-edit-icon-btn" title="下载为文件" onClick={async () => {
                  const url = await stashFile(`reply-${msg.id || Date.now()}.md`, msg.content, 'text/markdown;charset=utf-8')
                  if (url) { setReplyDlUrl(url); showToast('链接已就绪，再点一次下载图标') }
                  else showToast('暂存失败，长按消息复制内容吧', 'error')
                }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7 10 12 15 17 10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                </button>
          )}
          {!isUser && !isStreaming && presentationConfig?.crossing && (
            <button
              type="button"
              className={`msg-edit-icon-btn crossing-copy-btn${copied ? ' active' : ''}`}
              title={copied ? '已复制整条消息' : '复制整条消息'}
              aria-label={copied ? '已复制整条消息' : '复制整条消息'}
              onClick={copyWholeMessage}
            >
              {copied ? (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
          )}
          {/* 1107：语音条模式下 vb-play 已经管播放，这里再放一个就重复了 */}
          {!isUser && !voiceMode && (!isStreaming || presentationConfig?.crossing) && (presentationConfig?.enabled ?? moonMemory?.enabled) && (
            <div className={presentationConfig?.crossing ? 'crossing-speech' : undefined}>
              <SpeechButton status={ttsState} onClick={playTts} disabled={presentationConfig?.crossing ? !speech.available : false} error={speech.error} />
            </div>
          )}
        </div>}
      </div>
    </div>
  )
}

// updateMessage 会保留未修改消息对象的引用；配合稳定的操作回调，React.memo
// 可让流式回复只重绘正在增长的最后一条，而不是把整段历史重新跑一遍。
export default memo(MessageBubble)
