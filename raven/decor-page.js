(() => {
 'use strict'
 const $ = id => document.getElementById(id)
 let data, kind = 'bubble', chosen = RavenDecor.selection(), previewReady = false, revision = 0, long = false
 const saved = () => RavenDecor.selection()
 async function preview() {
  const n = ++revision; $('use').disabled = true; previewReady = false
  const ok = await RavenDecor.apply($('preview'), chosen)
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
 $('tab-bubble').onclick = () => data && tab('bubble')
 $('tab-pendant').onclick = () => data && tab('pendant')
 $('use').onclick = () => {
  if (!previewReady) return
  try { RavenDecor.save(kind, chosen[kind]); $('status').textContent = '已使用，回到聊天就能看到。' }
  catch { $('status').textContent = '保存失败，浏览器可能不允许本地存储。' }
 }
 $('clear').onclick = () => {
  try { RavenDecor.save(kind, ''); chosen[kind] = ''; options(); preview() }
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
   const type = $('upload-type').value, id = await RavenDecor.upload(file, type)
   data = await RavenDecor.catalog(); tab(type === 'pendant' ? 'pendant' : 'bubble')
   chosen[kind] = id; options(); await preview()
   $('upload-status').textContent = '已保存到本机，预览后点「使用」。角饰请用透明背景；挂件中心也必须透明，否则会遮住头像。'
  } catch (e) { $('upload-status').textContent = e.message || '上传失败，请换一张图片重试。' }
  finally { $('upload').disabled = false; $('upload').value = '' }
 }
 $('delete-local').onclick = async () => {
  const id = chosen[kind]; if (!id?.startsWith('local-')) return
  if (!confirm('删除这张本机图片？正在使用它的装扮会恢复默认。')) return
  try { await RavenDecor.removeLocal(id); chosen = saved(); data = await RavenDecor.catalog(); options(); await preview() }
  catch { $('status').textContent = '删除未完成，请检查本地存储权限后重试。' }
 }
 $('retry').onclick = init
 window.addEventListener('storage', e => { if (data && (!e.key || e.key.startsWith('raven-decor-'))) init().then(() => tab(kind)) })
 init()
})()
