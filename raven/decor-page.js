(() => {
 'use strict'
 const $ = id => document.getElementById(id)
 let scope = new URLSearchParams(location.search).get('scope') === 'roundtable' ? 'roundtable' : 'chat', person = 'lianyan', uploadType = 'bubble'
 let data, kind = 'bubble', chosen = RavenDecor.selection(scope, person), previewReady = false, revision = 0, long = false
 const saved = () => RavenDecor.selection(scope, person)
 async function preview() {
  const n = ++revision; $('use').disabled = true; previewReady = false
  const results = await Promise.all([...$('preview').querySelectorAll('.msg-wrap')].map(wrap => {
   wrap.hidden = scope === 'chat' && wrap.dataset.person === 'yao'
   wrap.dataset.selected = String(wrap.dataset.person === person)
   return RavenDecor.apply(wrap, wrap.dataset.person === person ? chosen : RavenDecor.selection(scope,wrap.dataset.person))
  }))
  const ok = results.every(Boolean)
  if (n !== revision) return
  previewReady = ok; $('use').disabled = !ok; $('clear').disabled = false
  $('status').textContent = ok ? (chosen[kind] === saved()[kind] ? '当前使用的装扮。' : '正在预览，尚未使用。') : '素材没加载好，暂时显示默认样式。请点重试。'
  $('retry').hidden = ok
 }
 function options() {
  $('choices').replaceChildren()
  $('delete-local').hidden = !chosen[kind]?.startsWith('local-')
  const list = kind === 'bubble' ? data.bubbles : data.pendants
  for (const item of [{id:'',name:'默认',description:'回到原本的模样。'}, ...list]) {
   const b = document.createElement('button'); b.className = 'choice'; b.type = 'button'
   b.setAttribute('aria-pressed', String(item.id === chosen[kind]))
   if (item.id) { const img = document.createElement('img'); img.alt = ''; img.src = item.image || item.assistant.frame; b.append(img) }
   else { const icon = document.createElement('span'); icon.textContent = '○'; icon.style.fontSize = '36px'; icon.setAttribute('aria-hidden', 'true'); b.append(icon) }
   const text = document.createElement('span'), name = document.createElement('strong'), desc = document.createElement('small')
   name.textContent = item.name; desc.textContent = item.description; text.append(name,desc); b.append(text)
   b.onclick = () => { chosen[kind] = item.id; options(); preview() }
   $('choices').append(b)
  }
 }
 function tab(next) {
  kind = next
  for (const k of ['bubble','pendant']) $('tab-'+k).setAttribute('aria-selected', String(k === kind))
  $('wardrobe').setAttribute('aria-labelledby', 'tab-'+kind)
  chosen = saved(); options(); preview()
 }
 const wraps = $('preview').querySelectorAll('.msg-wrap')
 wraps[0].dataset.person = 'lianyan'; wraps[1].dataset.person = 'aying'
 const yao = wraps[0].cloneNode(true); yao.dataset.person = 'yao'
 yao.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'))
 yao.querySelector('.msg-body p').textContent = '我的装扮可以单独选择。'; yao.querySelector('img').alt = '林曜的头像'
 $('preview').append(yao)
 function target() {
  document.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.scope === scope)))
  document.querySelectorAll('#person-picker button').forEach(b => { b.hidden = scope === 'chat' && b.dataset.person === 'yao'; b.setAttribute('aria-pressed',String(b.dataset.person === person)) })
  $('editing-note').textContent = '正在为' + (scope === 'chat' ? '归巢' : '圆桌') + '里的' + ({aying:'阿颖',lianyan:'涟言',yao:'林曜'}[person]) + '设置，仅影响这个人。'
  chosen = saved(); if(data) { options(); preview() }
 }
 document.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => {scope=b.dataset.scope;if(scope==='chat' && person==='yao') person='lianyan';target()})
 document.querySelectorAll('#person-picker button').forEach(b => b.onclick = () => {person=b.dataset.person;target()})
 document.querySelectorAll('[data-type]').forEach(b => b.onclick = () => {uploadType=b.dataset.type;document.querySelectorAll('[data-type]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))})
 target()
 $('tab-bubble').onclick = () => data && tab('bubble')
 $('tab-pendant').onclick = () => data && tab('pendant')
 $('use').onclick = () => {
  if (!previewReady) return
  try { RavenDecor.save(kind, chosen[kind], scope, person); $('status').textContent = '已使用，回到聊天就能看到。' }
  catch { $('status').textContent = '保存失败，浏览器可能不允许本地存储。' }
 }
 $('clear').onclick = () => {
  try { RavenDecor.save(kind, '', scope, person); chosen[kind] = ''; options(); preview() }
  catch { $('status').textContent = '没有取消成功，请检查浏览器存储权限。' }
 }
 $('sample').onclick = () => {
  long = !long; $('sample').textContent = long ? '看看短消息' : '看看长消息'
  $('sample-ai').textContent = long ? '窗边有一点风，羽毛轻轻晃着。消息长一些也没关系，边框会跟着文字伸展，星星和月亮仍留在角落。' : '小乌鸦在这里，等你说话。'
  $('sample-user').textContent = long ? '喜欢这套蜡笔画。希望每次打开聊天，都能看见熟悉的小装饰，也能把每句话看清楚。' : '那就把星星也带上。'
 }
 async function init() {
  try {
   data = await RavenDecor.catalog()
   for (const [id,key] of [['avatar-ai','raven-avatar'],['avatar-user','serena-avatar']]) {
    try { const src = localStorage.getItem(key); if (src) $(id).src = src } catch {}
    $(id).onerror = () => { $(id).onerror = null; $(id).src = id === 'avatar-ai' ? 'avatar-ripple.svg' : 'avatar-serena.svg' }
   }
   options(); await preview()
  } catch { $('status').textContent = '装扮盒暂时没打开，请重试。'; $('retry').hidden = false }
 }
 $('upload').onchange = async () => {
  const file = $('upload').files[0]; if (!file) return
  $('upload').disabled = true; $('upload-status').textContent = '正在保存到本机…'
  try {
   const type = uploadType, id = await RavenDecor.upload(file, type)
   data = await RavenDecor.catalog(); tab(type === 'pendant' ? 'pendant' : 'bubble')
   chosen[kind] = id; options(); await preview()
   $('upload-status').textContent = '已保存到本机，预览后点「使用」。角饰请用透明背景；挂件中心也必须透明，否则会遮住头像。'
  } catch (e) { $('upload-status').textContent = e.message || '上传失败，请换一张图片重试。' }
  finally { $('upload').disabled = false; $('upload').value = '' }
 }
 $('delete-local').onclick = async () => {
  const id = chosen[kind]; if (!id?.startsWith('local-')) return
  const users = RavenDecor.usageOf([id])
  if (!confirm('删除这张本机图片？' + (users.length ? '\n正在使用它的：' + users.join('、') + '，会恢复默认。' : ''))) return
  try { await RavenDecor.removeLocal(id); chosen = saved(); data = await RavenDecor.catalog(); options(); await preview() }
  catch { $('status').textContent = '删除未完成，请检查本地存储权限后重试。' }
 }
 const typeName = { bubble:'气泡', corner:'角饰', pendant:'挂件' }
 async function manage() {
  const rows = await RavenDecor.localList(), box = $('m-list'); box.replaceChildren()
  const sync = () => { $('m-del').disabled = !box.querySelector('input[type=checkbox]:checked') }
  if (!rows.length) { box.textContent = '还没有上传过图片。'; sync(); return }
  for (const row of rows) {
   const line = document.createElement('div'); line.className = 'm-row'; line.dataset.id = row.id; line.dataset.sig = [row.type,row.width,row.height,row.blob.size].join('|')
   const cb = document.createElement('input'); cb.type = 'checkbox'; cb.setAttribute('aria-label','选择 ' + row.name); cb.onchange = sync
   const img = document.createElement('img'); img.alt = ''; img.src = row.image
   const name = document.createElement('input'); name.type = 'text'; name.maxLength = 40; name.value = row.name; name.setAttribute('aria-label','图片名字')
   const desc = document.createElement('input'); desc.type = 'text'; desc.maxLength = 80; desc.placeholder = '描述（可不写）'; desc.value = row.desc || ''; desc.setAttribute('aria-label','图片描述')
   name.onchange = desc.onchange = async () => { try { await RavenDecor.renameLocal(row.id, name.value, desc.value); $('upload-status').textContent = '已改名。'; data = await RavenDecor.catalog(); options() } catch (e) { name.value = row.name; $('upload-status').textContent = e.message } }
   const meta = document.createElement('small'); meta.textContent = typeName[row.type] + ' ' + row.width + '×' + row.height
   const fields = document.createElement('div'); fields.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;gap:4px'; fields.append(name, desc)
   line.append(cb, img, fields, meta); box.append(line)
  }
  sync()
 }
 const checks = () => [...$('m-list').querySelectorAll('input[type=checkbox]')]
 $('manage-toggle').onclick = async () => { const open = $('manage').hidden; $('manage').hidden = !open; $('manage-toggle').setAttribute('aria-expanded', String(open)); if (open) await manage() }
 $('m-all').onclick = () => { checks().forEach(c => c.checked = true); $('m-del').disabled = !checks().length }
 $('m-none').onclick = () => { checks().forEach(c => c.checked = false); $('m-del').disabled = true }
 $('m-dups').onclick = async () => {
  $('upload-status').textContent = '正在比对图片内容…'
  const rows = new Map((await RavenDecor.localList()).map(r => [r.id, r])), seen = new Set(); let n = 0
  for (const line of $('m-list').querySelectorAll('.m-row')) {
   const c = line.querySelector('input[type=checkbox]'), row = rows.get(line.dataset.id)
   if (!row) { c.checked = false; continue }
   const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await row.blob.arrayBuffer())), x => x.toString(16).padStart(2,'0')).join('')
   const sig = row.type + '|' + hash; c.checked = seen.has(sig); if (c.checked) n++; seen.add(sig)
  }
  $('m-del').disabled = !n; $('upload-status').textContent = n ? '选中了 ' + n + ' 张重复的，确认后点「删除选中」。' : '没有发现内容完全相同的重复图。'
 }
 $('m-del').onclick = async () => {
  const ids = checks().filter(c => c.checked).map(c => c.closest('.m-row').dataset.id); if (!ids.length) return
  const users = RavenDecor.usageOf(ids)
  if (!confirm('删除选中的 ' + ids.length + ' 张本机图片？' + (users.length ? '\n正在使用它们的：' + users.join('、') + '，会恢复默认。' : ''))) return
  try { await RavenDecor.removeLocalMany(ids); chosen = saved(); data = await RavenDecor.catalog(); options(); await preview(); await manage(); $('upload-status').textContent = '已删除 ' + ids.length + ' 张。' }
  catch { $('upload-status').textContent = '删除未完成，请检查本地存储权限后重试。' }
 }
 $('retry').onclick = init
 window.addEventListener('storage', e => { if (data && (!e.key || e.key.startsWith('raven-decor-'))) init().then(() => tab(kind)) })
 init()
})()
