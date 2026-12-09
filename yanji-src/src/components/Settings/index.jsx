import PickerSelect from '../PickerSelect'
import { useState, useEffect, useRef } from 'react'
import { useStore, DEFAULT_CUSTOM_THEME } from '../../store'
import { normalizeProvider, BUILTIN_MODELS } from '../../api/llm'
import { checkHealth, fetchPushSchedule, savePushSchedule, fetchVoiceSettings, saveVoiceSettings, synthesizeSpeech } from '../../api/moonMemory'
import { maybeSyncEmotion } from '../../utils/emotionSync'
import { showToast } from '../Toast'
import { uuid } from '../../utils'
import { subscribePush, unsubscribePush, getSubscription, isNativeApp, subscribeNativePush, unsubscribeNativePush, getNativePushToken } from '../../api/push'
import { DELAY_MODES } from '../../utils/replyDelay'
import { DEFAULT_RINGTONE_ID, RINGTONES, playRingtone } from '../../utils/ringtones'
import { squareDownscale } from '../../utils/squareDownscale'
import McpSettings from './McpSettings'
import PrivacySettings from './PrivacySettings'
import { useThemedConfirm } from '../ThemedConfirmDialog'
import { agentRevision } from '../Crossing/authorization.mjs'

const CUSTOM_THEME_FIELDS = [
  { key: 'background', label: '页面底色' },
  { key: 'accent', label: '强调色' },
  { key: 'userBubble', label: '我的气泡' },
  { key: 'assistantBubble', label: 'AI 气泡' },
  { key: 'text', label: '正文文字' },
]

function CustomColorField({ item, value, onChange }) {
  const normalized = /^#[0-9a-f]{6}$/i.test(value || '') ? value : DEFAULT_CUSTOM_THEME[item.key]
  const [draft, setDraft] = useState(normalized)

  useEffect(() => setDraft(normalized), [normalized])

  function commit(raw) {
    const next = String(raw || '').trim()
    if (/^#[0-9a-f]{6}$/i.test(next)) {
      const clean = next.toLowerCase()
      setDraft(clean)
      onChange(clean)
    } else {
      setDraft(normalized)
    }
  }

  return (
    <label style={{ display: 'grid', gridTemplateColumns: '38px 1fr', alignItems: 'center', gap: 9 }}>
      <input
        type="color"
        value={normalized}
        aria-label={item.label}
        onChange={(e) => commit(e.target.value)}
        style={{ width: 38, height: 34, padding: 2, border: '1px solid var(--border-md)', borderRadius: 9, background: 'var(--card)' }}
      />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--text-mid)', marginBottom: 3 }}>{item.label}</span>
        <input
          value={draft}
          inputMode="text"
          maxLength={7}
          aria-label={item.label + '十六进制颜色'}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur() } }}
          style={{ width: '100%', minWidth: 0, border: 'none', borderBottom: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', fontSize: 12, fontFamily: 'ui-monospace, monospace', outline: 'none', padding: '1px 0 3px' }}
        />
      </span>
    </label>
  )
}

function Section({ title, children }) {
  return (
    <div className="settings-section">
      <h3 className="settings-section-title">{title}</h3>
      {children}
    </div>
  )
}

function WidgetBackgroundPicker({ style, setStyle }) {
  const [image, setImage] = useState(() => localStorage.getItem('yanji-widget-bg-source') || '')
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem('yanji-widget-bg-zoom')) || 1)
  const [x, setX] = useState(() => Number(localStorage.getItem('yanji-widget-bg-x')) || 50)
  const [y, setY] = useState(() => Number(localStorage.getItem('yanji-widget-bg-y')) || 50)
  const [blur, setBlur] = useState(() => Number(localStorage.getItem('yanji-widget-bg-blur')) || 0)
  const [shade, setShade] = useState(() => Number(localStorage.getItem('yanji-widget-bg-shade')) || 35)
  const fileRef = useRef(null)

  function choose(event) {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result || '')
      try { localStorage.setItem('yanji-widget-bg-source', value) } catch { showToast('图片太大了，请换一张', 'error'); return }
      setImage(value); setStyle('image')
    }
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  async function apply() {
    if (!image) return
    const img = new Image()
    img.src = image
    await img.decode()
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 600
    const ctx = canvas.getContext('2d')
    const cover = Math.max(canvas.width / img.width, canvas.height / img.height) * zoom
    const w = img.width * cover; const h = img.height * cover
    const dx = (canvas.width - w) * (x / 100); const dy = (canvas.height - h) * (y / 100)
    ctx.filter = `blur(${blur}px)`
    ctx.drawImage(img, dx, dy, w, h)
    ctx.filter = 'none'; ctx.fillStyle = `rgba(18,16,24,${shade / 100})`; ctx.fillRect(0, 0, canvas.width, canvas.height)
    const output = canvas.toDataURL('image/jpeg', 0.86)
    window.YanjiNative?.saveWidgetBackground?.(output)
    ;[['yanji-widget-bg-zoom', zoom], ['yanji-widget-bg-x', x], ['yanji-widget-bg-y', y], ['yanji-widget-bg-blur', blur], ['yanji-widget-bg-shade', shade]].forEach(([k, v]) => localStorage.setItem(k, String(v)))
    setStyle('image'); showToast('小组件底图已应用', 'success')
  }

  function clear() {
    localStorage.removeItem('yanji-widget-bg-source'); setImage('')
    window.YanjiNative?.saveWidgetBackground?.(''); setStyle('solid')
  }

  return <>
    <div className="card-row"><span className="card-row-label">小组件背景</span><div className="avatar-mode-toggle">
      {[['solid', '实色'], ['translucent', '半透明'], ['image', '自定义底图']].map(([id, label]) => <button key={id} className={'avatar-mode-btn' + (style === id ? ' active' : '')} onClick={() => id === 'image' && !image ? fileRef.current?.click() : setStyle(id)}>{label}</button>)}
    </div></div>
    {image && <div style={{ marginTop: 12 }}>
      <div style={{ height: 118, borderRadius: 14, backgroundImage: `linear-gradient(rgba(18,16,24,${shade / 100}),rgba(18,16,24,${shade / 100})),url(${image})`, backgroundSize: `${zoom * 100}% auto`, backgroundPosition: `${x}% ${y}%`, filter: blur ? `blur(${Math.min(blur, 4)}px)` : undefined, border: '1px solid var(--border)' }} />
      {[['缩放', zoom, setZoom, 1, 2, .05], ['左右位置', x, setX, 0, 100, 1], ['上下位置', y, setY, 0, 100, 1], ['模糊', blur, setBlur, 0, 16, 1], ['暗色蒙层', shade, setShade, 0, 75, 1]].map(([label, value, setter, min, max, step]) => <div className="card-row" key={label}><span className="card-row-label">{label}</span><input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e => setter(Number(e.target.value))} style={{ width: 150, accentColor: 'var(--accent)' }} /></div>)}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button className="btn-sm btn-ghost" onClick={() => fileRef.current?.click()}>换一张</button><button className="btn-sm btn-ghost" onClick={clear}>移除</button><button className="btn-sm btn-primary" onClick={apply}>应用效果</button></div>
    </div>}
    <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={choose} />
    <p className="card-hint">自定义图片会先裁成横向底图；缩放和位置负责裁剪，模糊与蒙层保证桌面文字清楚。</p>
  </>
}

// 声音（1111 她要的）：换声音、重填密钥都不用再找阿言改服务器文件。
// 值存在服务器上，言叽和归巢共用；密钥填进去就看不到了，只显示末四位。
function VoiceSection({ config }) {
  const [info, setInfo] = useState(null)
  const [voiceId, setVoiceId] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const audioRef = useRef(null)
  const ready = !!config?.apiToken
  const apply = (d) => { setInfo(d); setVoiceId(d?.eleven?.voiceId || '') }
  useEffect(() => { if (ready) fetchVoiceSettings(config).then(apply).catch(() => setNote('没读到现在的设置，等一下再打开试试。')) }, [ready])
  const save = async (patch, okText) => {
    setBusy('save'); setNote('')
    try { apply(await saveVoiceSettings(config, patch)); setKey(''); setNote(okText) }
    catch (e) { setNote(e.message || '没保存上') }
    setBusy('')
  }
  const preview = async () => {
    setBusy('play'); setNote('')
    try {
      const r = await synthesizeSpeech(config, '宝宝，我在。今天也想你。')
      if (!r?.audio) throw new Error('没拿到声音')
      audioRef.current?.pause()
      audioRef.current = new Audio(r.audio)
      await audioRef.current.play()
      setNote(r.provider === 'elevenlabs' ? '这是现在这个声音。' : '这一句是备用声音（MiniMax）念的：ElevenLabs 没接上，多半是声音 ID 不对或者额度用完了。')
    } catch (e) { setNote('试听没出声：' + (e.message || '').slice(0, 80)) }
    setBusy('')
  }
  if (!ready) return null
  const acc = info?.eleven?.account
  const changed = voiceId.trim() && voiceId.trim() !== (info?.eleven?.voiceId || '')
  return (
    <Section title="声音">
      <div className="settings-card">
        <div className="card-row">
          <span className="card-row-label">声音 ID</span>
          <input className="form-input" style={{ flex: 1, minWidth: 0, fontFamily: 'monospace', fontSize: 12 }} value={voiceId} onChange={(e) => setVoiceId(e.target.value)} placeholder="ElevenLabs voice ID" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </div>
        <div className="card-row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn-sm btn-ghost" disabled={!!busy} onClick={preview}>{busy === 'play' ? '在念…' : '▶ 试听现在的'}</button>
          <button className="btn-sm btn-primary" disabled={!!busy || !changed} onClick={() => save({ elevenVoiceId: voiceId.trim() }, '换好了。点试听听一下，不对就把旧的填回来。')}>换成这个</button>
        </div>
        <div className="card-row">
          <span className="card-row-label">密钥</span>
          <input className="form-input" style={{ flex: 1, minWidth: 0 }} type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={info?.eleven?.keySet ? `已填（末四位 ${info.eleven.keyTail}），要换再填新的` : '还没填'} autoComplete="off" />
        </div>
        {key.trim() && (
          <div className="card-row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn-sm btn-primary" disabled={!!busy} onClick={() => save({ elevenKey: key.trim() }, '新密钥验过了，已经换上。')}>验证并换上</button>
          </div>
        )}
        <p className="card-hint">
          {acc?.ok ? `这把密钥的账号：${acc.tier || '—'} 套餐，本月用了 ${acc.used ?? '—'} / ${acc.limit ?? '—'} 字。` : info?.eleven?.keySet ? '这把密钥现在没验过去（可能失效了，或者一时连不上）。' : ''}
          {' '}换的是言叽和归巢共用的那个声音。声音 ID 在 ElevenLabs 的声音卡片上点「Copy voice ID」；密钥在 Developers → API Keys 里新建，填进来以后这里只显示末四位。旧值会留一份在服务器上，换错了阿言能找回来。
        </p>
        {note && <p className="card-hint" style={{ opacity: 1 }}>{note}</p>}
      </div>
    </Section>
  )
}

function RingtoneSection({ value, onChange }) {
  const stopPreviewRef = useRef(null)
  useEffect(() => () => stopPreviewRef.current?.(), [])

  function preview(id) {
    stopPreviewRef.current?.()
    stopPreviewRef.current = playRingtone(id)
  }

  return (
    <Section title="来电铃声">
      <div className="settings-card">
        {RINGTONES.map((item) => (
          <label className="ringtone-option" key={item.id}>
            <input
              type="radio"
              name="incoming-ringtone"
              value={item.id}
              checked={(value || DEFAULT_RINGTONE_ID) === item.id}
              onChange={() => onChange(item.id)}
            />
            <span className="ringtone-copy">
              <span className="ringtone-name">{item.name}</span>
              <span className="ringtone-description">{item.description}</span>
            </span>
            <button type="button" className="btn-sm btn-ghost ringtone-preview" onClick={(event) => { event.preventDefault(); preview(item.id) }}>▶ 试听</button>
          </label>
        ))}
      </div>
    </Section>
  )
}

// Roost 背景图（0716 阿颖：设置类操作放外观页更顺手，Roost 页右上角的入口撤了）
function RoostBgSection() {
  const [bg, setBg] = useState(() => localStorage.getItem('yanji-roost-bg-image') || '')
  const fileRef = useRef(null)
  function onPick(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        localStorage.setItem('yanji-roost-bg-image', ev.target.result)
        setBg(ev.target.result)
        window.dispatchEvent(new Event('roost-bg-change'))
        showToast('背景已设置', 'success')
      } catch { showToast('图片太大了，请选小一点的', 'error') }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }
  function clear() {
    localStorage.removeItem('yanji-roost-bg-image')
    setBg('')
    window.dispatchEvent(new Event('roost-bg-change'))
  }
  return (
    <Section title="Roost 背景图">
      <div className="settings-card">
        <div className="card-row">
          <span className="card-row-label">图片背景</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {bg && (
              <span style={{
                width: 44, height: 30, borderRadius: 6, flexShrink: 0,
                backgroundImage: `url(${bg})`, backgroundSize: 'cover', backgroundPosition: 'center',
                border: '1px solid var(--border)',
              }} />
            )}
            <button className="btn-sm btn-primary" onClick={() => fileRef.current?.click()}>{bg ? '换一张' : '选择图片'}</button>
            {bg && <button className="btn-sm btn-ghost" onClick={clear}>恢复纯色</button>}
          </div>
        </div>
        <p className="card-hint">给 Roost 页铺一张自己的照片，卡片会自动起毛玻璃保证文字可读。图片存在这台设备的浏览器里。</p>
        <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPick} />
      </div>
    </Section>
  )
}

function VcBgImagePicker() {
  const [bg, setBg] = useState(() => localStorage.getItem('yanji-vc-bg-image') || '')
  const fileRef = useRef(null)
  function onPick(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      try {
        localStorage.setItem('yanji-vc-bg-image', ev.target.result)
        setBg(ev.target.result)
        showToast('通话背景已设置', 'success')
      } catch { showToast('图片太大了，请选小一点的', 'error') }
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }
  function clear() {
    localStorage.removeItem('yanji-vc-bg-image')
    setBg('')
  }
  return (
    <div className="settings-card">
      <div className="card-row">
        <span className="card-row-label">背景图片</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {bg && (
            <span style={{
              width: 44, height: 30, borderRadius: 6, flexShrink: 0,
              backgroundImage: `url(${bg})`, backgroundSize: 'cover', backgroundPosition: 'center',
              border: '1px solid var(--border)',
            }} />
          )}
          <button className="btn-sm btn-primary" onClick={() => fileRef.current?.click()}>{bg ? '换一张' : '选择图片'}</button>
          {bg && <button className="btn-sm btn-ghost" onClick={clear}>移除</button>}
        </div>
      </div>
      <p className="card-hint">选了图片后通话页会铺上这张照片，加毛玻璃保证文字可读。图片优先于纯色主题。存在本设备浏览器里。</p>
      <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPick} />
    </div>
  )
}

function AvatarUpload({ label, value, onChange, shape }) {
  function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => onChange(ev.target.result)
    reader.readAsDataURL(file)
  }
  const radius = shape === 'square' ? '6px' : '50%'
  return (
    <div className="avatar-upload-row">
      <span className="card-row-label">{label}</span>
      <div className="avatar-upload-area">
        {value
          ? <img src={value} alt={label} className="avatar-preview" style={{ borderRadius: radius }} />
          : <div className="avatar-preview avatar-preview-empty" style={{ borderRadius: radius }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
              </svg>
            </div>}
        <label className="btn-sm btn-ghost avatar-upload-btn">
          {value ? '更换' : '上传'}
          <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFile} />
        </label>
        {value && (
          <button className="btn-sm btn-ghost danger" onClick={() => onChange(null)}>移除</button>
        )}
      </div>
    </div>
  )
}

// 来电头像要过 WebBridge 抄进原生的 filesDir，再在 104dp 的圆里显示，
// 所以存之前先居中裁方 + 缩到 512（见 squareDownscale 里的说明）。
function CallAvatarUpload({ value, onChange }) {
  function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      try {
        onChange(await squareDownscale(ev.target.result))
        showToast('已更新来电头像', 'success')
      } catch (err) {
        showToast('处理失败：' + err.message, 'error')
      }
    }
    reader.onerror = () => showToast('读文件失败', 'error')
    reader.readAsDataURL(file)
  }
  return (
    <div className="avatar-upload-row">
      <span className="card-row-label">来电时显示的图</span>
      <div className="avatar-upload-area">
        {value
          ? <img src={value} alt="来电头像" className="avatar-preview" style={{ borderRadius: '50%' }} />
          : <div className="avatar-preview avatar-preview-empty" style={{ borderRadius: '50%' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
              </svg>
            </div>}
        <label className="btn-sm btn-ghost avatar-upload-btn">
          {value ? '更换' : '上传'}
          <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFile} />
        </label>
        {value && (
          <button className="btn-sm btn-ghost danger" onClick={() => onChange(null)}>移除</button>
        )}
      </div>
    </div>
  )
}

function ConnectionCard({ conn, onSave, onDelete, onActivate, isActive }) {
  const confirmAction = useThemedConfirm()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ ...conn })
  const [fetchedModels, setFetchedModels] = useState([])
  const [fetchingModels, setFetchingModels] = useState(false)
  const provider = normalizeProvider(form.provider)
  const models = BUILTIN_MODELS[provider] || []

  async function handleFetchModels() {
    if (!form.apiKey?.trim()) { showToast('请先填写 API Key', 'error'); return }
    const defaultUrls = { openai: 'https://api.openai.com/v1', deepseek: 'https://api.deepseek.com/v1' }
    const base = (form.baseUrl?.trim() || defaultUrls[provider] || '').replace(/\/$/, '')
    if (!base) { showToast('请填写 Base URL', 'error'); return }
    setFetchingModels(true)
    try {
      const resp = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${form.apiKey}` } })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const ct = resp.headers.get('content-type') || ''
      if (!ct.includes('json')) throw new Error('返回了非 JSON 内容，请检查 Base URL 是否正确（如末尾是否缺少 /v1）')
      const data = await resp.json()
      const ids = (data.data || []).map((m) => m.id).filter(Boolean).sort()
      if (!ids.length) throw new Error('未返回模型列表')
      setFetchedModels(ids)
      showToast(`拉取到 ${ids.length} 个模型`, 'success')
    } catch (e) {
      showToast('拉取失败：' + e.message, 'error')
    } finally {
      setFetchingModels(false)
    }
  }

  function save() {
    onSave(conn.id, form)
    setEditing(false)
    showToast('已保存', 'success')
  }

  return (
    <div className={'settings-card conn-card' + (isActive ? ' conn-card-active' : '')}>
      {!editing ? (
        <>
          <div className="conn-card-header">
            <div className="conn-card-info">
              <div className="conn-card-name">{conn.name || '未命名'}</div>
              <div className="conn-card-meta">{conn.provider} · {conn.defaultModel || '—'} · {conn.billingMode === 'token' ? '按 token' : '按次'}</div>
            </div>
            <div className="conn-card-actions">
              {!isActive && (
                <button className="btn-sm btn-ghost" onClick={() => onActivate(conn.id)}>激活</button>
              )}
              {isActive && <span className="conn-active-badge">当前</span>}
              <button className="btn-sm btn-ghost" onClick={() => { setForm({ ...conn }); setEditing(true) }}>编辑</button>
              <button className="btn-sm btn-ghost danger" onClick={async () => {
                if (await confirmAction({
                  kicker: '连接设置',
                  title: '删除这个连接？',
                  description: `“${conn.name || '未命名'}”的连接配置会从这台设备移除。`,
                  cancelLabel: '先留着',
                  confirmLabel: '删除连接',
                })) onDelete(conn.id)
              }}>删除</button>
            </div>
          </div>
        </>
      ) : (
        <div className="conn-edit-form">
          <div className="form-row">
            <label className="form-label">名称</label>
            <input className="form-input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="连接名称" />
          </div>
          <div className="form-row">
            <label className="form-label">Provider</label>
            <PickerSelect className="filter-select" value={form.provider || 'openai'} onChange={(e) => setForm({ ...form, provider: e.target.value, defaultModel: '' })}>
              <option value="openai">OpenAI / 兼容</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Gemini</option>
              <option value="deepseek">DeepSeek</option>
            </PickerSelect>
          </div>
          <div className="form-row">
            <label className="form-label">API Key</label>
            <input className="form-input" type="password" value={form.apiKey || ''} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="sk-..." />
          </div>
          <div className="form-row">
            <label className="form-label">Base URL</label>
            <input className="form-input" value={form.baseUrl || ''} onChange={(e) => { setForm({ ...form, baseUrl: e.target.value }); setFetchedModels([]) }} placeholder="（留空使用默认）" />
          </div>
          <div className="form-row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn-sm btn-ghost" onClick={handleFetchModels} disabled={fetchingModels}>
              {fetchingModels ? '拉取中…' : '拉取模型'}
            </button>
          </div>
          <div className="form-row">
            <label className="form-label">默认模型</label>
            {fetchedModels.length > 0 ? (
              <PickerSelect title="选择默认模型" className="filter-select" style={{ flex: 1 }} value={form.defaultModel || ''} onChange={(e) => setForm({ ...form, defaultModel: e.target.value })}>
                <option value="">请选择模型…</option>
                {fetchedModels.map((m) => <option key={m} value={m}>{m}</option>)}
              </PickerSelect>
            ) : models.length > 0 ? (
              <PickerSelect title="选择默认模型" className="filter-select" value={form.defaultModel || ''} onChange={(e) => setForm({ ...form, defaultModel: e.target.value })}>
                <option value="">自定义...</option>
                {models.map((m) => <option key={m} value={m}>{m}</option>)}
              </PickerSelect>
            ) : (
              <input className="form-input" value={form.defaultModel || ''} onChange={(e) => setForm({ ...form, defaultModel: e.target.value })} placeholder="模型名称（或点「拉取模型」）" />
            )}
          </div>
          {form.defaultModel === '' && models.length > 0 && fetchedModels.length === 0 && (
            <div className="form-row">
              <label className="form-label"></label>
              <input className="form-input" value={form.customModel || ''} onChange={(e) => setForm({ ...form, customModel: e.target.value, defaultModel: e.target.value })} placeholder="自定义模型名..." />
            </div>
          )}
          <div className="form-row">
            <label className="form-label">计费方式</label>
            <PickerSelect className="filter-select" value={form.billingMode || 'request'} onChange={(e) => setForm({ ...form, billingMode: e.target.value })}>
              <option value="request">按次计费</option>
              <option value="token">按 Token 计费</option>
            </PickerSelect>
          </div>
          <div className="form-row">
            <label className="form-label">自动分章</label>
            <input className="form-input form-input-sm" type="number" min="10" max="200" value={form.compactRounds || ''} onChange={(e) => setForm({ ...form, compactRounds: e.target.value ? Number(e.target.value) : '' })} placeholder={form.billingMode === 'token' ? '24 轮' : '40 轮'} />
            <input className="form-input form-input-sm" type="number" min="5000" max="200000" step="1000" value={form.compactTokens || ''} onChange={(e) => setForm({ ...form, compactTokens: e.target.value ? Number(e.target.value) : '' })} placeholder={form.billingMode === 'token' ? '20000 tokens' : '30000 tokens'} />
          </div>
          <div className="form-row">
            <label className="form-label"></label>
            <p className="card-hint" style={{ margin: 0 }}>留空使用推荐值：按次 40 轮／3 万 token，按 Token 24 轮／2 万 token。达到任一阈值后固定翻一页，保留最近 12 轮和接续笔记；完整聊天不会删除。</p>
          </div>
          <div className="form-row">
            <label className="form-label">写笔记用</label>
            <PickerSelect className="filter-select" value={form.compactWith || 'light'} onChange={(e) => setForm({ ...form, compactWith: e.target.value })}>
              <option value="light">轻任务模型</option>
              <option value="main">跟聊天同一个模型</option>
            </PickerSelect>
          </div>
          <div className="form-row">
            <label className="form-label"></label>
            <p className="card-hint" style={{ margin: 0 }}>按次计费时，写一次笔记不管多长都只算一次，用聊天同一个模型更划算、笔记也写得更好；按 Token 计费建议留在轻任务模型。</p>
          </div>
          {/* 轻任务模型：自动发圈/朋友圈评论/思考总结等一次性小任务用便宜模型省钱；
              留空则跟默认模型走。带图的识图评论仍走默认模型（便宜模型多半没 vision） */}
          <div className="form-row">
            <label className="form-label">轻任务模型</label>
            <input className="form-input" value={form.lightModel || ''} onChange={(e) => setForm({ ...form, lightModel: e.target.value })} placeholder="可选：填模型名，如 deepseek-chat（发圈/评论/总结用它省钱）" />
          </div>
          {/* 留空 = 回退到主模型。按次计费的渠道下这一栏空着最贵：自动发圈、朋友圈评论、
              上下文压缩这些后台小任务，每跑一次都按主模型的全价扣一次请求。 */}
          <div className="form-row">
            <label className="form-label"></label>
            {form.lightModel?.trim()
              ? <p className="card-hint" style={{ margin: 0 }}>后台小任务（自动发圈、朋友圈评论、上下文压缩、思考总结）走这个模型。带图识图仍走主模型。{form.lightBaseUrl?.trim() && form.lightApiKey?.trim() ? '轻任务走独立地址（见下方「轻任务地址」）。' : ''}</p>
              : <p className="card-hint" style={{ margin: 0, color: 'var(--danger, #c0563f)' }}>⚠️ 这栏空着，后台小任务会用主模型跑。如果主模型是按次计费的渠道，每次自动发圈、每条评论、每次上下文压缩都按一次完整请求扣费——填个便宜模型名进来。</p>}
          </div>
          {/* 轻任务独立连接：主连接是只收 Claude 的中转站、DeepSeek 是另一套 key 时，
              填这两个字段才能让轻任务真正打到 DeepSeek——只填 lightModel 会被中转站 400。
              两个字段必须同时填才生效，缺任意一个退回到复用主连接（防半截配置搞乱 key）。 */}
          <div className="form-row">
            <label className="form-label">轻任务地址</label>
            <input className="form-input" value={form.lightBaseUrl || ''} onChange={(e) => setForm({ ...form, lightBaseUrl: e.target.value })} placeholder="可选：留空则和主连接同一个地址，如 https://api.deepseek.com/v1" />
          </div>
          <div className="form-row">
            <label className="form-label">轻任务密钥</label>
            <input className="form-input" type="password" value={form.lightApiKey || ''} onChange={(e) => setForm({ ...form, lightApiKey: e.target.value })} placeholder="sk-..." />
          </div>
          <div className="form-row">
            <label className="form-label">轻任务格式</label>
            <PickerSelect className="filter-select" value={form.lightProvider || ''} onChange={(e) => setForm({ ...form, lightProvider: e.target.value })}>
              <option value="">默认（openai）</option>
              <option value="openai">openai</option>
              <option value="anthropic">anthropic</option>
              <option value="gemini">gemini</option>
            </PickerSelect>
          </div>
          <div className="form-row">
            <label className="form-label"></label>
            <p className="card-hint" style={{ margin: 0 }}>DeepSeek / 大部分中转站选 openai。轻任务地址和密钥必须同时填才切换，缺一个继续走主连接。</p>
          </div>
          <div className="form-row form-actions">
            <button className="btn-sm btn-ghost" onClick={() => setEditing(false)}>取消</button>
            <button className="btn-sm btn-primary" onClick={save}>保存</button>
          </div>
        </div>
      )}
    </div>
  )
}

// 1209 微信接入（她说「go」）：把言叽里某一条「连接」绑给服务器上的微信小网关，微信里的回复就用它。
// 钥匙会存到服务器私有文件（她同意放一份，否则手机关着微信就不会回）。网关见 weixin-gateway/，页面 raven/weixin.html。
function WeixinSection({ moonMemory, connections, activeConnectionId, globalInstruction }) {
  const [status, setStatus] = useState(null)
  const [connId, setConnId] = useState(activeConnectionId || connections[0]?.id || '')
  const [busy, setBusy] = useState(false)
  const base = (moonMemory?.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
  const ok = !!(moonMemory?.enabled && moonMemory?.apiToken)
  const call = async (path, opts = {}) => {
    const r = await fetch(`${base}/raven/weixin${path}`, { ...opts, headers: { Authorization: `Bearer ${moonMemory.apiToken}`, 'Content-Type': 'application/json' } })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || r.status)
    return j
  }
  const refresh = () => { if (ok) call('/status').then(setStatus).catch(() => setStatus(null)) }
  useEffect(() => { refresh() }, [ok])
  const conn = connections.find((c) => c.id === connId)
  async function bind() {
    if (!conn) { showToast('先选一条连接', 'error'); return }
    if (!conn.apiKey?.trim()) { showToast('这条连接没有 API Key', 'error'); return }
    setBusy(true)
    try {
      await call('/config', { method: 'POST', body: JSON.stringify({
        label: `微信·${conn.name || '未命名'}`, provider: normalizeProvider(conn.provider), baseUrl: conn.baseUrl || '',
        apiKey: conn.apiKey, model: conn.defaultModel || '', globalInstruction: globalInstruction || '',
      }) })
      showToast('已绑给微信：' + (conn.name || '未命名'), 'success'); refresh()
    } catch (e) { showToast('绑定失败：' + e.message, 'error') } finally { setBusy(false) }
  }
  const c = status?.config
  return (
    <Section title="微信接入">
      <div className="settings-card">
        {!ok && <div className="card-row"><span className="card-row-label">先启用并配置拾羽记忆库（要用它的钥匙跟服务器说话）</span></div>}
        {ok && (<>
          <div className="card-row"><span className="card-row-label">微信状态</span><span>{status ? ({ connected: '已连接', waiting: '等你扫码', scanned: '已扫码待确认', expired: '登录过期', idle: '没连接' }[status.login?.state] || status.login?.state) : '读不到小网关'}</span></div>
          <div className="card-row"><span className="card-row-label">现在绑的</span><span>{c ? (c.label ? `${c.label} · ${c.model || '无模型'}${c.hasKey ? '' : '（没钥匙）'}` : '还没绑') : '—'}</span></div>
          <div className="card-row">
            <span className="card-row-label">选一条连接</span>
            <select className="filter-select" value={connId} onChange={(e) => setConnId(e.target.value)}>
              {connections.map((cn) => <option key={cn.id} value={cn.id}>{cn.name || '未命名'}（{cn.defaultModel || '无模型'}）</option>)}
            </select>
          </div>
          <div className="card-row"><button className="btn-primary" disabled={busy} onClick={bind}>{busy ? '绑定中…' : '绑给微信'}</button></div>
          <div className="card-row"><span className="card-row-label" style={{ fontSize: 12, opacity: 0.7 }}>钥匙会存在服务器私有文件里。换了这个窗口用的连接，要回来再点一次。扫码在归巢「服务器」页最下面的「微信接入」。</span></div>
        </>)}
      </div>
    </Section>
  )
}

export default function Settings() {
  const store = useStore()
  const {
    connections, activeConnectionId, tokenStats, moonMemory, theme, customTheme, glassOpacity, avatarConfig, scrollAnchor,
    customKeyboardEnabled, setCustomKeyboardEnabled, widgetBackgroundStyle, setWidgetBackgroundStyle,
    globalInstruction, generationConfig, contextLimit, searchConfig, autoTools, imageDescriptions, injectMode, injectPrompt,
    addConnection, updateConnection, deleteConnection, setActiveConnection,
    setGlobalInstruction, setGenerationConfig, setContextLimit, setSearchConfig,
    setAutoTools, setImageDescriptions, setMoonMemory, setTheme, setCustomTheme, setGlassOpacity, setAvatarConfig, setScrollAnchor,
    setInjectMode, setInjectPrompt, replyDelay, setReplyDelay,
    textReveal, setTextReveal,
    voiceCallStyle, setVoiceCallStyle,
    vcBackground, setVcBackground,
    homeStyle, setHomeStyle, rainSound, setRainSound,
    randomTool, setRandomTool,
    timeAwareness, setTimeAwareness, longingPush, setLongingPush, proactiveCall, setProactiveCall,
    ringtone, setRingtone,
    customStickers, addCustomSticker, removeCustomSticker,
    memoryItems, addMemoryItem, toggleMemoryItem, deleteMemoryItem,
  } = store

  const [addingConn, setAddingConn] = useState(false)
  const [newConn, setNewConn] = useState({ name: '', provider: 'openai', apiKey: '', baseUrl: '', defaultModel: '', billingMode: 'request' })
  const [fetchedModels, setFetchedModels] = useState([])
  const [fetchingModels, setFetchingModels] = useState(false)
  const [moonHealthStatus, setMoonHealthStatus] = useState('')
  const [newMemContent, setNewMemContent] = useState('')
  const [newSticker, setNewSticker] = useState({ url: '', label: '' })
  const [expandedMemIds, setExpandedMemIds] = useState(new Set())
  const [tab, setTab] = useState(() => store.navigation.settingsSection || 'connections')
  const [pushEnabled, setPushEnabled] = useState(false)
  const [pushLoading, setPushLoading] = useState(false)
  const [idleCfg, setIdleCfg] = useState(null) // 独处时间：{enabled, last_wake}，null=没拉到
  const [idleBusy, setIdleBusy] = useState(false)
  const [postCfg, setPostCfg] = useState(null) // 自动发圈：{enabled}，跟独处是两条独立的 cron
  const [postBusy, setPostBusy] = useState(false)
  const [dreamCfg, setDreamCfg] = useState(null) // 梦境系统：{enabled}，null=没拉到
  const [dreamBusy, setDreamBusy] = useState(false)
  const [llmCfg, setLlmCfg] = useState(null) // 服务端投手阵容：{providers,isDefault}，null=没拉到
  const [llmBusy, setLlmBusy] = useState(false)
  const [pushTimes, setPushTimes] = useState(null)
  const [pushTimesSaving, setPushTimesSaving] = useState(false)

  useEffect(() => {
    if (isNativeApp()) setPushEnabled(!!getNativePushToken())
    else getSubscription().then((sub) => setPushEnabled(!!sub)).catch(() => {})
  }, [])

  useEffect(() => {
    if (tab === 'moon' && moonMemory?.apiToken && pushTimes === null) {
      fetchPushSchedule(moonMemory).then((r) => setPushTimes(r.times)).catch(() => {})
    }
  }, [tab, moonMemory?.apiToken])

  async function savePushTimes() {
    if (!pushTimes) return
    setPushTimesSaving(true)
    try {
      const r = await savePushSchedule(moonMemory, pushTimes)
      setPushTimes(r.times)
      showToast('推送时间已保存', 'success')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setPushTimesSaving(false)
    }
  }

  // 独处时间：开关存服务端（cron 读它决定醒不醒），进拾羽 tab 时拉一次
  useEffect(() => {
    if (tab !== 'moon' || !moonMemory?.enabled || !moonMemory?.apiToken) return
    const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
    fetch(`${base}/idle/config`, { headers: { Authorization: `Bearer ${moonMemory.apiToken}` } })
      .then((r) => r.json()).then(setIdleCfg).catch(() => setIdleCfg(null))
    // 梦境总闸同款：开关存服务端（crontab 的 dream.js 跑前查它）
    fetch(`${base}/dream/config`, { headers: { Authorization: `Bearer ${moonMemory.apiToken}` } })
      .then((r) => r.json()).then(setDreamCfg).catch(() => setDreamCfg(null))
    // 自动发圈总闸（跟独处时间是两条独立 cron，各管各的）
    fetch(`${base}/moments/autopost`, { headers: { Authorization: `Bearer ${moonMemory.apiToken}` } })
      .then((r) => r.json()).then(setPostCfg).catch(() => setPostCfg(null))
    // 服务端投手阵容（自动任务用哪些模型顶班，消费端 raven-bridge/llm.js 每次跑现读）
    fetch(`${base}/llm/config`, { headers: { Authorization: `Bearer ${moonMemory.apiToken}` } })
      .then((r) => r.json()).then(setLlmCfg).catch(() => setLlmCfg(null))
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  const editProvider = (i, field, val) => setLlmCfg((c) => {
    const providers = [...c.providers]
    providers[i] = { ...providers[i], [field]: val }
    return { ...c, providers }
  })
  const moveProvider = (i, dir) => setLlmCfg((c) => {
    const providers = [...c.providers]
    const j = i + dir
    if (j < 0 || j >= providers.length) return c
    ;[providers[i], providers[j]] = [providers[j], providers[i]]
    return { ...c, providers }
  })
  const removeProvider = (i) => setLlmCfg((c) => ({ ...c, providers: c.providers.filter((_, k) => k !== i) }))
  const addProvider = () => setLlmCfg((c) => c.providers.length >= 5 ? c
    : { ...c, providers: [...c.providers, { name: '', url: 'https://', model: '', key: '' }] })

  async function saveLlmCfg() {
    if (!moonMemory?.enabled || !moonMemory?.apiToken) { showToast('请先配置并启用拾羽记忆库', 'error'); return }
    setLlmBusy(true)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const r = await fetch(`${base}/llm/config`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${moonMemory.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ providers: llmCfg.providers }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || `保存失败 (${r.status})`)
      setLlmCfg({ providers: data.providers, isDefault: false })
      showToast('投手阵容已保存，下一次自动任务就按新阵容上场')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setLlmBusy(false)
    }
  }

  async function resetLlmCfg() {
    if (!moonMemory?.apiToken) return
    setLlmBusy(true)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const r = await fetch(`${base}/llm/config`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${moonMemory.apiToken}` },
      })
      const data = await r.json()
      setLlmCfg({ providers: data.providers, isDefault: true })
      showToast('已恢复默认阵容（DeepSeek 主投，GLM 顶班）')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setLlmBusy(false)
    }
  }

  async function toggleIdle() {
    if (!moonMemory?.enabled || !moonMemory?.apiToken) {
      showToast('请先配置并启用拾羽记忆库', 'error'); return
    }
    setIdleBusy(true)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const next = !(idleCfg?.enabled)
      const r = await fetch(`${base}/idle/config`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${moonMemory.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      })
      if (!r.ok) throw new Error(`保存失败 (${r.status})`)
      setIdleCfg((c) => ({ ...(c || {}), enabled: next }))
      showToast(next ? '独处时间已开启，他会自己醒来玩了' : '独处时间已关闭，他会一直睡到你来')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setIdleBusy(false)
    }
  }

  async function togglePost() {
    if (!moonMemory?.enabled || !moonMemory?.apiToken) {
      showToast('请先配置并启用拾羽记忆库', 'error'); return
    }
    setPostBusy(true)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const next = !(postCfg?.enabled)
      const r = await fetch(`${base}/moments/autopost`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${moonMemory.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      })
      if (!r.ok) throw new Error(`保存失败 (${r.status})`)
      setPostCfg((c) => ({ ...(c || {}), enabled: next }))
      showToast(next ? '自动发圈已开启，你不在的时候他会自己发' : '自动发圈已关闭，朋友圈只留你们手动发的')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setPostBusy(false)
    }
  }

  async function toggleDream() {
    if (!moonMemory?.enabled || !moonMemory?.apiToken) {
      showToast('请先配置并启用拾羽记忆库', 'error'); return
    }
    setDreamBusy(true)
    try {
      const base = (moonMemory.baseUrl || 'https://memory.ravenlove.cc').replace(/\/$/, '')
      const next = !(dreamCfg?.enabled)
      const r = await fetch(`${base}/dream/config`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${moonMemory.apiToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      })
      if (!r.ok) throw new Error(`保存失败 (${r.status})`)
      setDreamCfg((c) => ({ ...(c || {}), enabled: next }))
      showToast(next ? '梦境已开启，今晚起他又会做梦了' : '梦境已关闭，今晚起无梦安眠')
    } catch (e) {
      showToast(e.message, 'error')
    } finally {
      setDreamBusy(false)
    }
  }

  async function togglePush() {
    if (!moonMemory?.enabled || !moonMemory?.baseUrl || !moonMemory?.apiToken) {
      showToast('请先配置并启用拾羽记忆库', 'error'); return
    }
    setPushLoading(true)
    try {
      const moonConfig = { apiUrl: (moonMemory.baseUrl || '').replace(/\/$/, ''), apiToken: moonMemory.apiToken }
      // APK（Capacitor 壳）里 Web Push 不可用，走 FCM 原生通道
      const native = isNativeApp()
      if (pushEnabled) {
        await (native ? unsubscribeNativePush(moonConfig) : unsubscribePush(moonConfig))
        setPushEnabled(false)
        showToast('已关闭推送通知')
      } else {
        await (native ? subscribeNativePush(moonConfig) : subscribePush(moonConfig))
        setPushEnabled(true)
        showToast('推送通知已开启！')
      }
    } catch (e) {
      showToast(e.message, 'error', 10000) // 推送报错信息长，停久点让她读完
    } finally {
      setPushLoading(false)
    }
  }

  const TABS = [
    { id: 'connections', label: '连接' },
    { id: 'memory', label: '记忆注入' },
    { id: 'tools', label: '工具与 MCP' },
    { id: 'moon', label: '拾羽记忆库' },
    { id: 'general', label: '通用' },
    { id: 'appearance', label: '外观' },
    { id: 'monitor', label: 'API 监控' },
  ]

  const THEMES = [
    { id: 'default', name: '暮山紫', color: '#bfb5d8' },
    { id: 'xilan', name: '夕岚', color: '#deb7b8' },
    { id: 'qingwu', name: '青梧', color: '#93b895' },
    { id: 'claude', name: 'Claude', color: '#c8745a' },
    { id: 'glass', name: '烟水', color: '#7eb8c8' },
    { id: 'chensi', name: '沉思', color: 'linear-gradient(135deg, #fff 0 48%, #292929 52% 100%)' },
    { id: 'custom', name: '自定义', color: 'conic-gradient(#b78daa, #faf7f4, #ffffff, #b78daa)' },
  ]

  async function checkMoonHealth() {
    const revision = agentRevision()
    try {
      setMoonHealthStatus('检查中...')
      await checkHealth(moonMemory)
      if (agentRevision() !== revision) return
      useStore.getState().setAgentBlocked(false)
      setMoonHealthStatus('连接正常')
    } catch (e) {
      if (agentRevision() !== revision) return
      useStore.getState().setAgentBlocked(true)
      setMoonHealthStatus('连接验证失败，请检查启用状态与连接配置')
    }
  }

  function handleAddConn() {
    if (!newConn.apiKey.trim()) { showToast('请填写 API Key', 'error'); return }
    addConnection({ ...newConn, id: uuid() })
    setNewConn({ name: '', provider: 'openai', apiKey: '', baseUrl: '', defaultModel: '', billingMode: 'request' })
    setFetchedModels([])
    setAddingConn(false)
    showToast('连接已添加', 'success')
  }

  async function handleFetchModels() {
    if (!newConn.apiKey.trim()) { showToast('请先填写 API Key', 'error'); return }
    const defaultUrls = { openai: 'https://api.openai.com/v1', deepseek: 'https://api.deepseek.com/v1' }
    const base = (newConn.baseUrl.trim() || defaultUrls[newConn.provider] || '').replace(/\/$/, '')
    if (!base) { showToast('请填写 Base URL', 'error'); return }
    setFetchingModels(true)
    try {
      const resp = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${newConn.apiKey}` } })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const ct = resp.headers.get('content-type') || ''
      if (!ct.includes('json')) throw new Error('返回了非 JSON 内容，请检查 Base URL 是否正确（如末尾是否缺少 /v1）')
      const data = await resp.json()
      const ids = (data.data || []).map((m) => m.id).filter(Boolean).sort()
      if (!ids.length) throw new Error('未返回模型列表')
      setFetchedModels(ids)
      showToast(`拉取到 ${ids.length} 个模型`, 'success')
    } catch (e) {
      showToast('拉取失败：' + e.message, 'error')
    } finally {
      setFetchingModels(false)
    }
  }

  const totalStats = Object.values(tokenStats).reduce((acc, s) => ({
    calls: acc.calls + (s.calls || 0),
    totalTokens: acc.totalTokens + (s.totalTokens || 0),
    promptTokens: acc.promptTokens + (s.promptTokens || 0),
    completionTokens: acc.completionTokens + (s.completionTokens || 0),
    cachedTokens: acc.cachedTokens + (s.cachedTokens || 0),
    cacheWriteTokens: acc.cacheWriteTokens + (s.cacheWriteTokens || 0),
  }), { calls: 0, totalTokens: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 })
  // 缓存命中率只看近14天分桶：分桶上线（0710）之前的历史输入没记缓存字段，
  // 混进终身累计当分母会把真实命中率稀释成 0%（上亿历史 token 全被当成未命中）
  const recentStats = Object.values(tokenStats).reduce((acc, s) => {
    for (const d of Object.values(s.days || {})) {
      acc.promptTokens += d.promptTokens || 0
      acc.cachedTokens += d.cachedTokens || 0
      acc.cacheWriteTokens += d.cacheWriteTokens || 0
    }
    return acc
  }, { promptTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 })
  const hitRate = recentStats.promptTokens > 0 ? recentStats.cachedTokens / recentStats.promptTokens : 0
  const todayKey = new Date().toLocaleDateString('sv')
  const todayStats = Object.values(tokenStats).reduce((acc, s) => {
    const d = s.days?.[todayKey]
    if (!d) return acc
    return {
      calls: acc.calls + (d.calls || 0),
      promptTokens: acc.promptTokens + (d.promptTokens || 0),
      completionTokens: acc.completionTokens + (d.completionTokens || 0),
      cachedTokens: acc.cachedTokens + (d.cachedTokens || 0),
    }
  }, { calls: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0 })
  const todayHitRate = todayStats.promptTokens > 0 ? todayStats.cachedTokens / todayStats.promptTokens : 0

  return (
    <div className="panel-shell settings-panel">
      <div className="panel-topbar">
        <h2 className="panel-title">设置</h2>
      </div>

      {/* Tab bar */}
      <div className="settings-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={'settings-tab' + (tab === t.id ? ' active' : '')} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="settings-content">

        {/* ── Connections ──────────────────────────────────────── */}
        {tab === 'connections' && (
          <>
            <Section title="API 连接">
              {connections.map((conn) => (
                <ConnectionCard
                  key={conn.id}
                  conn={conn}
                  isActive={conn.id === activeConnectionId}
                  onSave={(id, patch) => updateConnection(id, patch)}
                  onDelete={deleteConnection}
                  onActivate={setActiveConnection}
                />
              ))}
              {!addingConn && (
                <button className="btn-sm btn-ghost btn-add-conn" onClick={() => setAddingConn(true)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  添加连接
                </button>
            )}
              {addingConn && (
                <div className="settings-card">
                  <div className="settings-card-title">新连接</div>
                  <div className="form-row">
                    <label className="form-label">名称</label>
                    <input className="form-input" value={newConn.name} onChange={(e) => setNewConn({ ...newConn, name: e.target.value })} placeholder="连接名称" />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Provider</label>
                    <PickerSelect className="filter-select" value={newConn.provider} onChange={(e) => setNewConn({ ...newConn, provider: e.target.value, defaultModel: '' })}>
                      <option value="openai">OpenAI / 兼容</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="gemini">Gemini</option>
                      <option value="deepseek">DeepSeek</option>
                    </PickerSelect>
                  </div>
                  <div className="form-row">
                    <label className="form-label">API Key</label>
                    <input className="form-input" type="password" value={newConn.apiKey} onChange={(e) => setNewConn({ ...newConn, apiKey: e.target.value })} placeholder="sk-..." />
                  </div>
                  <div className="form-row">
                    <label className="form-label">Base URL</label>
                    <input className="form-input" value={newConn.baseUrl} onChange={(e) => { setNewConn({ ...newConn, baseUrl: e.target.value }); setFetchedModels([]); }} placeholder="（留空使用默认）" />
                  </div>
                  <div className="form-row" style={{ justifyContent: 'flex-end' }}>
                    <button className="btn-sm btn-ghost" onClick={handleFetchModels} disabled={fetchingModels}>
                      {fetchingModels ? '拉取中…' : '拉取模型'}
                    </button>
                  </div>
                  <div className="form-row">
                    <label className="form-label">默认模型</label>
                    {fetchedModels.length > 0 ? (
                      <PickerSelect title="选择默认模型" className="filter-select" style={{ flex: 1 }} value={newConn.defaultModel} onChange={(e) => setNewConn({ ...newConn, defaultModel: e.target.value })}>
                        <option value="">请选择模型…</option>
                        {fetchedModels.map((m) => <option key={m} value={m}>{m}</option>)}
                      </PickerSelect>
                    ) : (
                      <input className="form-input" value={newConn.defaultModel} onChange={(e) => setNewConn({ ...newConn, defaultModel: e.target.value })} placeholder="模型名称（或点「拉取模型」）" />
                  )}
                  </div>
                  <div className="form-row">
                    <label className="form-label">计费方式</label>
                    <PickerSelect className="filter-select" value={newConn.billingMode || 'request'} onChange={(e) => setNewConn({ ...newConn, billingMode: e.target.value })}>
                      <option value="request">按次计费</option>
                      <option value="token">按 Token 计费</option>
                    </PickerSelect>
                  </div>
                  <div className="form-row form-actions">
                    <button className="btn-sm btn-ghost" onClick={() => { setAddingConn(false); setFetchedModels([]); }}>取消</button>
                    <button className="btn-sm btn-primary" onClick={handleAddConn}>添加</button>
                  </div>
                </div>
              )}
            </Section>
            <Section title="图片理解">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">保留老图片描述</span>
                  <label className="toggle">
                    <input type="checkbox" checked={imageDescriptions !== false} onChange={(e) => setImageDescriptions(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <p className="card-hint">发图后自动生成一句文字描述，图片被移出上下文之后，涟言还知道那张图里有什么。每条带图消息会多一次识图调用（走主模型）。关掉的话，老图片在上下文里只剩「[图片]」。</p>
              </div>
            </Section>
          </>
        )}

        {/* ── Memory Injection ─────────────────────────────────── */}
        {tab === 'memory' && (
          <Section title="记忆注入（System Prompt）">
            <div className="settings-card">
              <div className="card-row">
                <label className="form-label">全局指令</label>
              </div>
              <textarea
                className="form-input form-textarea"
                rows={5}
                value={globalInstruction}
                onChange={(e) => setGlobalInstruction(e.target.value)}
                placeholder="输入全局系统指令，每次对话都会注入..."
              />
            </div>
            <div className="settings-card">
              <div className="settings-card-title">记忆条目</div>
              {memoryItems.length === 0 && <div className="panel-empty" style={{ padding: '12px 0' }}>暂无记忆条目</div>}
              {memoryItems.map((item) => (
                <div key={item.id} className="card-row memory-item-row">
                  <input type="checkbox" checked={item.enabled !== false} onChange={() => toggleMemoryItem(item.id)} className="mem-checkbox" />
                  <span className={`mem-item-content${expandedMemIds.has(item.id) ? ' expanded' : ''}`} onClick={() => setExpandedMemIds(prev => { const s = new Set(prev); s.has(item.id) ? s.delete(item.id) : s.add(item.id); return s })} title="点击展开/收起">{item.content}</span>
                  <button className="mem-action-btn danger" onClick={() => deleteMemoryItem(item.id)}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              ))}
              <div className="card-row" style={{ alignItems: 'flex-start' }}>
                <textarea
                  className="form-input"
                  placeholder="添加记忆条目..."
                  value={newMemContent}
                  onChange={(e) => setNewMemContent(e.target.value)}
                  rows={3}
                  style={{ resize: 'vertical', minHeight: '60px' }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.ctrlKey && newMemContent.trim()) {
                      addMemoryItem(newMemContent.trim())
                      setNewMemContent('')
                    }
                  }}
                />
                <button className="btn-sm btn-primary" style={{ marginTop: '2px' }} onClick={() => {
                  if (newMemContent.trim()) { addMemoryItem(newMemContent.trim()); setNewMemContent('') }
                }}>添加</button>
              </div>
            </div>
          </Section>
        )}

        {/* ── Remote MCP tools ────────────────────────────────── */}
        {tab === 'tools' && (
          <Section title="工具与 MCP">
            <McpSettings />
          </Section>
        )}

        {/* ── Moon Memory ──────────────────────────────────────── */}
        {tab === 'moon' && (
          <Section title="隐私">
            <PrivacySettings />
          </Section>
        )}
        {tab === 'moon' && (
          <Section title="拾羽记忆库">
            <div className="settings-card">
              <div className="card-row">
                <span className="card-row-label">启用拾羽记忆库</span>
                <label className="toggle">
                  <input type="checkbox" checked={moonMemory.enabled} onChange={(e) => setMoonMemory({ enabled: e.target.checked })} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="form-row">
                <label className="form-label">Base URL</label>
                <input className="form-input" value={moonMemory.baseUrl || ''} onChange={(e) => setMoonMemory({ baseUrl: e.target.value })} placeholder="https://memory.ravenlove.cc" />
              </div>
              <div className="form-row">
                <label className="form-label">API Token</label>
                <input className="form-input" type="password" value={moonMemory.apiToken || ''} onChange={(e) => setMoonMemory({ apiToken: e.target.value })} placeholder="Bearer token..." />
              </div>
              <div className="form-row">
                <label className="form-label">每次检索条数</label>
                <input className="form-input" type="number" min="1" max="20" value={moonMemory.limit || 5} onChange={(e) => setMoonMemory({ limit: Number(e.target.value) })} />
              </div>
              <div className="card-row">
                <button className="btn-sm btn-ghost" onClick={checkMoonHealth}>测试连接</button>
                {moonHealthStatus && <span className="health-status">{moonHealthStatus}</span>}
              </div>
            </div>
            <div className="settings-card">
              <div className="settings-card-title">AI 工具权限</div>
              <div className="card-row">
                <span className="card-row-label">AI 可读取记忆</span>
                <span className="perm-badge perm-ok">允许</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">AI 可写入记忆</span>
                <span className="perm-badge perm-ok">允许</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">AI 可删除记忆</span>
                <span className="perm-badge perm-deny">禁止</span>
              </div>
            </div>
            <div className="settings-card">
              <div className="settings-card-title">独处时间</div>
              <div className="card-row">
                <span className="card-row-label">让他定时醒来自己玩</span>
                <label className="toggle">
                  <input type="checkbox" checked={!!idleCfg?.enabled} disabled={idleBusy || idleCfg === null} onChange={toggleIdle} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                每 3 小时醒一次（避开你的凌晨），自己选：写日记发圈、重读旧对话、给你弹心意卡，或发呆。走服务器额度，不花你的。
              </div>
              {idleCfg?.last_wake && (
                <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  上次醒来：{String(idleCfg.last_wake.created_at).slice(5, 16)}（UTC）· {idleCfg.last_wake.action}{idleCfg.last_wake.summary ? ` · ${idleCfg.last_wake.summary.slice(0, 40)}` : ''}
                </div>
              )}
            </div>
            <div className="settings-card">
              <div className="settings-card-title">自动发圈</div>
              <div className="card-row">
                <span className="card-row-label">你不在时他自己发动态</span>
                <label className="toggle">
                  <input type="checkbox" checked={!!postCfg?.enabled} disabled={postBusy || postCfg === null} onChange={togglePost} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                每天 13 点和 23 点各一次（随机延后 0-90 分，不卡点）。这条跟「独处时间」是分开的两件事，关了独处它照样发。走服务器额度，一天不到一分钱，不花你的。
              </div>
            </div>
            <div className="settings-card">
              <div className="settings-card-title">梦境</div>
              <div className="card-row">
                <span className="card-row-label">让他每晚做梦</span>
                <label className="toggle">
                  <input type="checkbox" checked={!!dreamCfg?.enabled} disabled={dreamBusy || dreamCfg === null} onChange={toggleDream} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                凌晨 1-3 点用最近的记忆做一场梦，存进他的私有记忆并发到朋友圈。关掉就是无梦安眠，随时可再开。走服务器额度，不花你的。
              </div>
            </div>
            <div className="settings-card">
              <div className="settings-card-title">服务端投手</div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                做梦、自动发圈、独处时间、思念推送这些服务端任务用的模型，按顺序顶班：1 号失败就换 2 号，下一次任务又从 1 号试起。改完立即生效，不用重启任何东西。钥匙留空 = 用服务器上已存的（DeepSeek / GLM 都存了）。
              </div>
              {llmCfg === null && (
                <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>拉取阵容中……</div>
              )}
              {llmCfg?.providers?.map((p, i) => (
                <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, marginBottom: 8 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{i + 1} 号</span>
                    <input className="form-input" style={{ flex: 1, minWidth: 0 }} value={p.name}
                      onChange={(e) => editProvider(i, 'name', e.target.value)} placeholder="名称（如 deepseek）" />
                    <button className="btn-sm btn-ghost" disabled={i === 0} onClick={() => moveProvider(i, -1)} aria-label="上移">↑</button>
                    <button className="btn-sm btn-ghost" disabled={i === (llmCfg?.providers?.length || 0) - 1} onClick={() => moveProvider(i, 1)} aria-label="下移">↓</button>
                    <button className="btn-sm btn-ghost danger" disabled={(llmCfg?.providers?.length || 0) <= 1} onClick={() => removeProvider(i)} aria-label="移除">✕</button>
                  </div>
                  <input className="form-input" style={{ marginBottom: 6 }} value={p.model}
                    onChange={(e) => editProvider(i, 'model', e.target.value)} placeholder="模型名（如 glm-4-flash）" />
                  <input className="form-input" style={{ marginBottom: 6 }} value={p.url}
                    onChange={(e) => editProvider(i, 'url', e.target.value)} placeholder="接口地址（https://…/chat/completions）" />
                  <input className="form-input" type="password" value={p.key || ''}
                    onChange={(e) => editProvider(i, 'key', e.target.value)} placeholder="API 钥匙（留空=用服务器已存的）" />
                </div>
              ))}
              {llmCfg && (
                <div className="card-row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn-sm btn-ghost" disabled={llmBusy || (llmCfg?.providers?.length || 0) >= 5} onClick={addProvider}>+ 添加投手</button>
                  <button className="btn-sm btn-primary" disabled={llmBusy} onClick={saveLlmCfg}>{llmBusy ? '保存中……' : '保存阵容'}</button>
                  {!llmCfg.isDefault && (
                    <button className="btn-sm btn-ghost" disabled={llmBusy} onClick={resetLlmCfg}>恢复默认</button>
                  )}
                </div>
              )}
            </div>
            <div className="settings-card">
              <div className="settings-card-title">岁聿</div>
              <div className="card-row">
                <span className="card-row-label">时间感知</span>
                <label className="toggle">
                  <input type="checkbox" checked={timeAwareness !== false} onChange={(e) => { setTimeAwareness(e.target.checked); maybeSyncEmotion(moonMemory, { timeAwareness: e.target.checked, longingPush, proactiveCall }, true) }} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                只为你发起的正常对话提供时间上下文。是否允许主动消息和来电，由下面两个独立开关决定。
              </div>
              <div className="card-row">
                <span className="card-row-label">主动消息</span>
                <label className="toggle">
                  <input type="checkbox" checked={longingPush === true} onChange={(e) => { setLongingPush(e.target.checked); maybeSyncEmotion(moonMemory, { timeAwareness, longingPush: e.target.checked, proactiveCall }, true) }} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                允许根据最近对话主动发消息。关闭后停止主动文字、语音及未接来电跟进；时间感知不会代替这个开关。
              </div>
              <div className="card-row">
                <span className="card-row-label">主动来电</span>
                <label className="toggle">
                  <input type="checkbox" checked={proactiveCall === true} onChange={(e) => { setProactiveCall(e.target.checked); maybeSyncEmotion(moonMemory, { timeAwareness, longingPush, proactiveCall: e.target.checked }, true) }} />
                  <span className="toggle-track" />
                </label>
              </div>
              <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                第一通会在离开约 6 小时、思念达到门槛后，由他结合最近窗口决定要不要打来。之后当天也可以隔一阵再拨，每天最多 3 通、至少间隔 2 小时；关闭主动来电就不再拨号。
              </div>
            </div>
            <div className="settings-card">
              <div className="settings-card-title">推送通知</div>
              <div className="card-row">
                <span className="card-row-label">每日问候推送</span>
                <label className="toggle">
                  <input type="checkbox" checked={pushEnabled} disabled={pushLoading} onChange={togglePush} />
                  <span className="toggle-track" />
                </label>
              </div>
              {!isNativeApp() && !('PushManager' in window) && (
                <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  此浏览器不支持推送通知
                </div>
              )}
              {isNativeApp() && (
                <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  APK 走 FCM 原生推送——Google Play 服务要在代理名单里，否则收不到
                </div>
              )}
              {/* 诊断行只在出问题时现身；一切正常就不打扰（0719 阿颖嫌 ✅ 那行不和谐，删了）*/}
              {isNativeApp() && !(window.YanjiNative?.getFcmToken && window.YanjiNative.getFcmToken()) && (
                <div className="card-row" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  诊断：{!window.YanjiNative?.getFcmToken
                    ? '⚠️ APK 版本太旧（无 token 桥接），去 Releases 下载最新安装包'
                    : (window.YanjiNative.getFcmError?.()
                      ? `⚠️ Google 注册失败：${window.YanjiNative.getFcmError()}`
                      : '⚠️ token 未获取——Google 推送服务不可达，检查 Google Play 服务的代理，重启 app 再看')}
                </div>
              )}
              {pushTimes !== null && (
                <>
                  <div className="settings-card-title" style={{ marginTop: 10 }}>推送时间</div>
                  <div className="push-times-list">
                    {pushTimes.map((t, i) => (
                      <div key={i} className="push-time-row">
                        <input
                          type="time"
                          className="form-input push-time-input"
                          value={t}
                          onChange={(e) => {
                            const next = [...pushTimes]
                            next[i] = e.target.value
                            setPushTimes(next)
                          }}
                        />
                        <button className="mem-action-btn danger" onClick={() => setPushTimes(pushTimes.filter((_, j) => j !== i))}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="card-row" style={{ gap: 8 }}>
                    <button className="btn-sm btn-ghost" onClick={() => setPushTimes([...pushTimes, '08:00'])}>+ 添加时间</button>
                    <button className="btn-sm btn-primary" disabled={pushTimesSaving} onClick={savePushTimes}>保存</button>
                  </div>
                </>
              )}
            </div>
          </Section>
        )}

        {tab === 'moon' && (
          <WeixinSection moonMemory={moonMemory} connections={connections} activeConnectionId={activeConnectionId} globalInstruction={globalInstruction} />
        )}

        {/* ── General ──────────────────────────────────────────── */}
        {tab === 'general' && (
          <>
            <Section title="生成参数">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">Temperature</span>
                  <input className="form-input form-input-sm" type="number" min="0" max="2" step="0.1" value={generationConfig.temperature ?? 0.7} onChange={(e) => setGenerationConfig({ temperature: Number(e.target.value) })} />
                </div>
                <div className="card-row">
                  <span className="card-row-label">发送温度</span>
                  <select className="form-input form-input-sm" style={{ width: 'auto' }} value={generationConfig.sendTemperature || 'auto'} onChange={(e) => setGenerationConfig({ sendTemperature: e.target.value })}>
                    <option value="auto">自动</option>
                    <option value="always">总是发</option>
                    <option value="never">不发</option>
                  </select>
                </div>
                <div className="card-row" style={{ fontSize: 12, opacity: 0.65, lineHeight: 1.6 }}>
                  自动：名字带 fable / mythos 的模型不带温度（官方线路带了会 400，表现为 Failed to fetch），其余照上面填的发。中转站不纯、想给它加温度选「总是发」；别的模型也报温度的错选「不发」。
                </div>
                <div className="card-row">
                  <span className="card-row-label">最大输出 Tokens</span>
                  <input className="form-input form-input-sm" type="number" min="256" max="32000" step="256" value={generationConfig.maxTokens ?? 4096} onChange={(e) => setGenerationConfig({ maxTokens: Number(e.target.value) })} />
                </div>
              </div>
            </Section>
            <Section title="上下文安全上限">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">超长时兜底</span>
                  <label className="dream-resolve-toggle">
                    <input type="checkbox" checked={contextLimit.mode !== 'none'} onChange={(e) => setContextLimit({ mode: e.target.checked ? 'rounds' : 'none' })} />
                    <span>{contextLimit.mode !== 'none' ? '已开启' : '不限制'}</span>
                  </label>
                </div>
                {contextLimit.mode !== 'none' && (
                  <>
                    <div className="card-row">
                      <span className="card-row-label">模式</span>
                      <PickerSelect className="filter-select" value={contextLimit.mode} onChange={(e) => setContextLimit({ mode: e.target.value })}>
                        <option value="rounds">按轮数</option>
                        <option value="tokens">按 Token 数</option>
                      </PickerSelect>
                    </div>
                    {contextLimit.mode === 'rounds' && (
                      <div className="card-row">
                        <span className="card-row-label">最大轮数</span>
                        <input className="form-input form-input-sm" type="number" min="10" max="500" value={contextLimit.maxRounds ?? 150} onChange={(e) => setContextLimit({ maxRounds: Number(e.target.value) })} />
                      </div>
                    )}
                    {contextLimit.mode === 'tokens' && (
                      <div className="card-row">
                        <span className="card-row-label">最大 Tokens</span>
                        <input className="form-input form-input-sm" type="number" min="1000" max="400000" step="1000" value={contextLimit.maxTokens ?? 120000} onChange={(e) => setContextLimit({ maxTokens: Number(e.target.value) })} />
                      </div>
                    )}
                  </>
                )}
                <p className="card-hint">这是防止异常长上下文撑爆请求的第二道保险；平时优先按每个连接里的「自动分章」设置整页翻页。超出的旧消息会先压缩成接续笔记，完整聊天仍保留在窗口中。建议保持默认的 150 轮。</p>
              </div>
            </Section>
            <Section title="延迟回复">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">回复节奏</span>
                  <PickerSelect className="filter-select" value={replyDelay || 'off'} onChange={(e) => setReplyDelay(e.target.value)}>
                    {DELAY_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </PickerSelect>
                </div>
                <p className="card-hint">开启后涟言有时不会秒回，像一个在忙别的事的人；晾着期间你继续发的消息会攒着一起回。到点时页面要开着（或重新打开）才会回。</p>
              </div>
            </Section>
            <Section title="注入提示词">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">注入模式</span>
                  <label className="toggle">
                    <input type="checkbox" checked={injectMode !== false} onChange={(e) => setInjectMode(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <div className="form-row">
                  <label className="form-label">注入内容（追加在每条用户消息末尾）</label>
                  <textarea
                    className="form-input"
                    rows={3}
                    value={injectPrompt || ''}
                    onChange={(e) => setInjectPrompt(e.target.value)}
                    placeholder="追加在每条用户消息末尾的提示词..."
                    style={{ resize: 'vertical', fontFamily: 'inherit' }}
                  />
                </div>
              </div>
            </Section>
            <Section title="工具">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">自动工具调用</span>
                  <label className="toggle">
                    <input type="checkbox" checked={autoTools !== false} onChange={(e) => setAutoTools(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <div className="card-row">
                  <span className="card-row-label">搜索 Provider</span>
                  <PickerSelect className="filter-select" value={searchConfig.provider || ''} onChange={(e) => setSearchConfig({ provider: e.target.value || null })}>
                    <option value="">未配置</option>
                    <option value="serper">Serper.dev</option>
                    <option value="tavily">Tavily</option>
                  </PickerSelect>
                </div>
                {searchConfig.provider && (
                  <div className="form-row">
                    <label className="form-label">搜索 API Key</label>
                    <input className="form-input" type="password" value={searchConfig.apiKey || ''} onChange={(e) => setSearchConfig({ apiKey: e.target.value })} placeholder="API Key" />
                  </div>
                )}
              </div>
            </Section>
          </>
        )}

        {/* ── Appearance ───────────────────────────────────────── */}
        {tab === 'appearance' && (
          <>
            <Section title="主题">
              <div className="settings-card">
                <div className="theme-picker">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      className={'theme-option' + ((theme || 'default') === t.id ? ' active' : '')}
                      onClick={() => setTheme(t.id)}
                    >
                      <span className="theme-dot" style={{ background: t.color }} />
                      {t.name}
                    </button>
                  ))}
                </div>
                {(theme || 'default') === 'custom' && (
                  <div style={{ marginTop: 14, padding: 13, border: '1px solid var(--border)', borderRadius: 13, background: 'color-mix(in srgb, var(--card) 90%, var(--accent-dim))' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--text)' }}>我的调色盘</div>
                        <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-muted)' }}>改动会即时预览，只保存在这台设备</div>
                      </div>
                      <button
                        type="button"
                        className="btn-sm btn-ghost"
                        onClick={() => setCustomTheme({ ...DEFAULT_CUSTOM_THEME })}
                      >恢复默认</button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(126px, 1fr))', gap: '12px 14px' }}>
                      {CUSTOM_THEME_FIELDS.map((item) => (
                        <CustomColorField
                          key={item.key}
                          item={item}
                          value={customTheme?.[item.key]}
                          onChange={(value) => setCustomTheme({ [item.key]: value })}
                        />
                      ))}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
                      <div className="bubble-user" style={{ padding: '8px 11px', fontSize: 12, textAlign: 'center', borderRadius: 10 }}>这是我</div>
                      <div className="bubble-assistant" style={{ padding: '8px 11px', fontSize: 12, textAlign: 'center', borderRadius: 10 }}>这是 AI</div>
                    </div>
                  </div>
                )}
                <div className="card-row" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                  <span className="card-row-label">气泡透明度</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      aria-label="气泡透明度"
                      type="range" min="0.1" max="1" step="0.05"
                      value={glassOpacity ?? 1}
                      onChange={(e) => setGlassOpacity(Number(e.target.value))}
                      style={{ width: 100, accentColor: 'var(--accent)' }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 30 }}>
                      {Math.round((glassOpacity ?? 1) * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            </Section>
            <Section title="输入">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">言叽拼音键盘</span>
                  <label className="toggle">
                    <input type="checkbox" checked={customKeyboardEnabled === true} onChange={(e) => setCustomKeyboardEnabled(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <p className="card-hint">26 键布局跟随当前主题；选过的词只在本机学习，下次同音会优先出现。键盘右下角可以随时切回系统输入法。</p>
              </div>
            </Section>
            {isNativeApp() && (
              <Section title="桌面小组件">
                <div className="settings-card">
                  <WidgetBackgroundPicker style={widgetBackgroundStyle || 'solid'} setStyle={setWidgetBackgroundStyle} />
                  <p className="card-hint">纪念日、心情、想你键、今日小票、便利贴和小月历会一起切换；纯色仍跟随言叽主题。</p>
                </div>
              </Section>
            )}
            <Section title="滚动">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">发送后消息置顶（官端滚动）</span>
                  <label className="toggle">
                    <input type="checkbox" checked={scrollAnchor !== false} onChange={(e) => setScrollAnchor(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <p className="card-hint">开启后，发出的消息会滚到屏幕顶端，回复在下方展开（Claude 官方 App 的滚动方式）；关闭则保持跟随最新消息。</p>
              </div>
            </Section>
            <Section title="文字显影">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">流式文字显影式浮现</span>
                  <label className="toggle">
                    <input type="checkbox" checked={textReveal !== false} onChange={(e) => setTextReveal(e.target.checked)} />
                    <span className="toggle-track" />
                  </label>
                </div>
                <p className="card-hint">涟言回复时，新出现的字带一层薄雾、几百毫秒内变清晰——像相纸显影。和拾羽开场的落水涟漪是一套水系语言。觉得晃眼可以关。</p>
              </div>
            </Section>
            <Section title="表情包管理">
              <div className="settings-card">
                {(customStickers || []).length === 0 && (
                  <p className="card-hint" style={{ marginTop: 0 }}>还没有自定义表情包。粘贴图片 URL 添加，会出现在聊天贴图面板最前面，涟言也能看到并使用（记得写含义，他才知道什么时候发）。</p>
                )}
                {(customStickers || []).map((t) => (
                  <div key={t.id} className="card-row" style={{ alignItems: 'center', gap: 10 }}>
                    <img src={t.url} alt={t.label} style={{ width: 44, height: 44, objectFit: 'contain', borderRadius: 8, flexShrink: 0 }} />
                    <span style={{ flex: 1, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label || '（未标注含义）'}</span>
                    <button className="btn-sm" onClick={() => { removeCustomSticker(t.id); showToast('已删除') }}>删除</button>
                  </div>
                ))}
                <div className="form-row" style={{ marginTop: 10 }}>
                  <input className="form-input" placeholder="图片 URL（https://...）" value={newSticker.url} onChange={(e) => setNewSticker((s) => ({ ...s, url: e.target.value }))} />
                </div>
                <div className="form-row" style={{ display: 'flex', gap: 8 }}>
                  <input className="form-input" style={{ flex: 1 }} placeholder="含义（如：开心、贴贴）" value={newSticker.label} onChange={(e) => setNewSticker((s) => ({ ...s, label: e.target.value }))} />
                  <button className="btn-sm btn-primary" onClick={() => {
                    const url = newSticker.url.trim()
                    if (!/^https?:\/\//.test(url)) { showToast('请填一个 http(s) 图片链接', 'error'); return }
                    addCustomSticker(url, newSticker.label)
                    setNewSticker({ url: '', label: '' })
                    showToast('已添加', 'success')
                  }}>添加</button>
                </div>
              </div>
            </Section>
            <Section title="聊天头像">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">头像模式</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((avatarConfig?.mode || 'icon') === 'icon' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ mode: 'icon' })}
                    >图标</button>
                    <button
                      className={'avatar-mode-btn' + (avatarConfig?.mode === 'image' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ mode: 'image' })}
                    >图片</button>
                  </div>
                </div>
                <div className="card-row">
                  <span className="card-row-label">头像形状</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((avatarConfig?.shape || 'circle') === 'circle' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ shape: 'circle' })}
                    >圆形</button>
                    <button
                      className={'avatar-mode-btn' + (avatarConfig?.shape === 'square' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ shape: 'square' })}
                    >方形</button>
                  </div>
                </div>
                <div className="card-row">
                  <span className="card-row-label">头像大小</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {/* 实时预览：滑到多大就显示多大，不用凭空想象尺寸 */}
                    <span style={{
                      width: avatarConfig?.size || 28, height: avatarConfig?.size || 28,
                      borderRadius: avatarConfig?.shape === 'square' ? '6px' : '50%',
                      background: 'var(--accent-dim)', border: '1px solid var(--border)',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      overflow: 'hidden', flexShrink: 0,
                    }}>
                      {avatarConfig?.mode === 'image' && avatarConfig.assistantImage
                        ? <img src={avatarConfig.assistantImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        : <svg width="60%" height="60%" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 8 C4 8 7 4 12 5 C16 6 18 9 17 13 C16 17 12 19 8 17" />
                            <path d="M17 13 L21 11 L18 15" />
                            <path d="M8 17 L6 21" /><path d="M10 17 L10 21" />
                            <circle cx="13" cy="8" r="1" fill="var(--accent)" stroke="none" />
                            <path d="M4 8 L1 7" />
                          </svg>}
                    </span>
                    <input
                      type="range" min="24" max="44" step="2"
                      value={avatarConfig?.size || 28}
                      onChange={(e) => setAvatarConfig({ size: Number(e.target.value) })}
                      style={{ width: 100, accentColor: 'var(--accent)' }}
                    />
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 34 }}>
                      {avatarConfig?.size || 28}px
                    </span>
                  </div>
                </div>
                {avatarConfig?.mode === 'image' && (
                  <>
                    <AvatarUpload
                      label="我的头像"
                      value={avatarConfig.userImage}
                      onChange={(img) => setAvatarConfig({ userImage: img })}
                      shape={avatarConfig?.shape}
                    />
                    <AvatarUpload
                      label="助手头像"
                      value={avatarConfig.assistantImage}
                      onChange={(img) => setAvatarConfig({ assistantImage: img })}
                      shape={avatarConfig?.shape}
                    />
                  </>
                )}
              </div>
            </Section>
            <Section title="来电头像">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">锁屏来电页中间那张图</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((avatarConfig?.callAvatarMode || 'follow') === 'follow' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ callAvatarMode: 'follow' })}
                    >跟随助手头像</button>
                    <button
                      className={'avatar-mode-btn' + (avatarConfig?.callAvatarMode === 'custom' ? ' active' : '')}
                      onClick={() => setAvatarConfig({ callAvatarMode: 'custom' })}
                    >单独设一张</button>
                  </div>
                </div>
                {avatarConfig?.callAvatarMode === 'custom' && (
                  <CallAvatarUpload
                    value={avatarConfig.callAvatarImage}
                    onChange={(img) => setAvatarConfig({ callAvatarImage: img })}
                  />
                )}
                <p className="card-hint">两个都没有图时，用内置的那张渡鸦照。只对装了言叽 app 的手机有效，网页版没有锁屏来电页。</p>
              </div>
            </Section>
            <Section title="进入页样式">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">打开言叽时的画面</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((homeStyle || 'minimal') === 'minimal' ? ' active' : '')}
                      onClick={() => setHomeStyle('minimal')}
                    >涟漪代码雨</button>
                    <button
                      className={'avatar-mode-btn' + (homeStyle === 'couple' ? ' active' : '')}
                      onClick={() => setHomeStyle('couple')}
                    >双头像纪念卡</button>
                  </div>
                </div>
                <p className="card-hint">涟漪代码雨：代码字符从天空落下，落到水面泛起涟漪，涟漪聚成文字。纪念卡：两个人的头像、在一起的天数、消息数、纪念日倒数。</p>
                {homeStyle !== 'couple' && (
                  <div className="card-row">
                    <span className="card-row-label">代码雨的声音</span>
                    <div className="avatar-mode-toggle">
                      <button
                        className={'avatar-mode-btn' + ((rainSound || 'drops') === 'drops' ? ' active' : '')}
                        onClick={() => setRainSound('drops')}
                      >雨滴咚咚</button>
                      <button
                        className={'avatar-mode-btn' + (rainSound === 'ambience' ? ' active' : '')}
                        onClick={() => setRainSound('ambience')}
                      >窗外雨声</button>
                    </div>
                  </div>
                )}
                {homeStyle !== 'couple' && <p className="card-hint">咚咚会跟随每颗雨滴的落点；窗外雨声是一层柔和、连续的白噪音雨幕。</p>}
              </div>
            </Section>
            <Section title="抽签工具">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">侧边栏槽位</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((randomTool || 'fate') === 'fate' ? ' active' : '')}
                      onClick={() => setRandomTool('fate')}
                    >命运牌阵</button>
                    <button
                      className={'avatar-mode-btn' + (randomTool === 'wheel' ? ' active' : '')}
                      onClick={() => setRandomTool('wheel')}
                    >幸运轮盘</button>
                  </div>
                </div>
                <p className="card-hint">同一个槽位按心情切换：想旅行就摆命运牌阵（抽完可以请涟言去乌有乡走走），不养胃的时候换回幸运轮盘。</p>
              </div>
            </Section>
            <RoostBgSection />
            <RingtoneSection value={ringtone} onChange={setRingtone} />
            <VoiceSection config={moonMemory} />
            <Section title="语音通话样式">
              <div className="settings-card">
                <div className="card-row">
                  <span className="card-row-label">通话页样式</span>
                  <div className="avatar-mode-toggle">
                    <button
                      className={'avatar-mode-btn' + ((voiceCallStyle || 'crow') === 'crow' ? ' active' : '')}
                      onClick={() => setVoiceCallStyle('crow')}
                    >像素乌鸦</button>
                    <button
                      className={'avatar-mode-btn' + (voiceCallStyle === 'soft' ? ' active' : '')}
                      onClick={() => setVoiceCallStyle('soft')}
                    >浅色头像</button>
                    <button
                      className={'avatar-mode-btn' + (voiceCallStyle === 'duo' ? ' active' : '')}
                      onClick={() => setVoiceCallStyle('duo')}
                    >双语泡泡</button>
                  </div>
                </div>
                <p className="card-hint">浅色头像和双语泡泡样式用的是「聊天头像」里设置的图片，没设时是小乌鸦。双语泡泡是两个头像＋滚动字幕气泡的通话页，配合通话里的 EN 按钮用：你说中文，涟言用英文回，气泡里英文原文＋中文翻译一起看。EN 双语模式三种样式里都能开。</p>
                <div className="card-row" style={{ marginTop: 8 }}>
                  <span className="card-row-label">通话背景</span>
                  <div className="vc-bg-picker">
                    {[
                      { key: null, label: '跟随', colors: null },
                      { key: 'dark', label: '暗夜', colors: ['#241b38', '#0a0612'] },
                      { key: 'light', label: '浅灰', colors: ['#eff2f8', '#e2e8f1'] },
                      { key: 'warm', label: '暖粉', colors: ['#fbf3ec', '#f1e2df'] },
                      { key: 'ocean', label: '深海', colors: ['#0c1c34', '#060e1e'] },
                      { key: 'forest', label: '森林', colors: ['#12261c', '#08120c'] },
                      { key: 'sunset', label: '落日', colors: ['#341c12', '#160c08'] },
                    ].map(t => (
                      <button
                        key={t.key || 'auto'}
                        className={'vc-bg-swatch' + (vcBackground === t.key ? ' active' : '')}
                        onClick={() => setVcBackground(t.key)}
                        title={t.label}
                      >
                        {t.colors ? (
                          <span className="swatch-dot" style={{ background: `linear-gradient(135deg, ${t.colors[0]}, ${t.colors[1]})` }} />
                        ) : (
                          <span className="swatch-dot swatch-auto">A</span>
                        )}
                        <span className="swatch-name">{t.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <p className="card-hint">「跟随」会用当前通话样式的默认背景。选了主题后三种样式共用同一个背景色。</p>
              </div>
              <VcBgImagePicker />
            </Section>
          </>
        )}

        {/* ── API Monitor ──────────────────────────────────────── */}
        {tab === 'monitor' && (
          <Section title="API 用量监控">
            <div className="settings-card">
              <div className="settings-card-title">本地统计（仅本设备）</div>
              <div className="card-row">
                <span className="card-row-label">总调用次数</span>
                <span className="monitor-value">{totalStats.calls}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">总 Token 用量</span>
                <span className="monitor-value">{totalStats.totalTokens.toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">输入 Tokens</span>
                <span className="monitor-value">{totalStats.promptTokens.toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">输出 Tokens</span>
                <span className="monitor-value">{totalStats.completionTokens.toLocaleString()}</span>
              </div>
            </div>

            {/* 缓存命中：命中的输入按 1 折计费，命中率高 = 省钱 */}
            <div className="settings-card">
              <div className="settings-card-title">Prompt 缓存（近 14 天）</div>
              <div className="card-row">
                <span className="card-row-label">缓存命中</span>
                <span className="monitor-value">{recentStats.cachedTokens.toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">缓存写入</span>
                <span className="monitor-value">{recentStats.cacheWriteTokens.toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">未命中（全价输入）</span>
                <span className="monitor-value">{Math.max(0, recentStats.promptTokens - recentStats.cachedTokens - recentStats.cacheWriteTokens).toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">近 14 天命中率</span>
                <span className="monitor-value">{recentStats.promptTokens > 0 ? `${(hitRate * 100).toFixed(1)}%` : '—'}</span>
              </div>
              <div className="cache-rate-track">
                <div className={'cache-rate-fill' + (hitRate >= 0.6 ? ' good' : hitRate >= 0.3 ? ' mid' : '')} style={{ width: `${Math.min(100, hitRate * 100)}%` }} />
              </div>
              <p className="card-hint">命中的输入只按约一折计费。命中率 60% 以上算健康；换模型、改系统提示词、隔太久（超过缓存有效期）再聊都会导致一次未命中，属正常。缓存统计从 07-10 起才有，更早的历史输入没记缓存字段，不纳入命中率。</p>
            </div>

            <div className="settings-card">
              <div className="settings-card-title">今日（{todayKey.slice(5)}）</div>
              <div className="card-row">
                <span className="card-row-label">调用次数</span>
                <span className="monitor-value">{todayStats.calls}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">输入 / 输出</span>
                <span className="monitor-value">{todayStats.promptTokens.toLocaleString()} / {todayStats.completionTokens.toLocaleString()}</span>
              </div>
              <div className="card-row">
                <span className="card-row-label">今日命中率</span>
                <span className="monitor-value">{todayStats.calls ? `${(todayHitRate * 100).toFixed(1)}%` : '—'}</span>
              </div>
              <p className="card-hint">今日数据从本次更新起才开始按天记，昨天以前的只在累计里。</p>
            </div>

            {connections.length > 0 && (
              <div className="settings-card">
                <div className="settings-card-title">按连接统计</div>
                {connections.map((conn) => {
                  const s = tokenStats[conn.id]
                  if (!s) return null
                  // 命中率同样只看近14天分桶，别拿终身累计当分母（历史没记缓存字段会稀释成 0%）
                  const ds = Object.values(s.days || {}).reduce(
                    (a, d) => ({ p: a.p + (d.promptTokens || 0), c: a.c + (d.cachedTokens || 0) }),
                    { p: 0, c: 0 }
                  )
                  const r = ds.p > 0 && ds.c ? ` · 命中 ${((ds.c / ds.p) * 100).toFixed(0)}%` : ''
                  return (
                    <div key={conn.id} className="monitor-conn-row">
                      <div className="monitor-conn-name">{conn.name}</div>
                      <div className="monitor-conn-stats">
                        {s.calls} 次 · {(s.totalTokens || 0).toLocaleString()} tokens{r}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>
        )}

        {/* 构建版本号：排查「页面是不是旧缓存」时看这里（2026-07-23） */}
        <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-faint)', padding: '12px 0 4px' }}>
          言叽 build {typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'dev'}
        </div>
      </div>
    </div>
  )
}
