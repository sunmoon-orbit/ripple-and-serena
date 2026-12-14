(() => {
  'use strict'
  const base = new URL('.', document.currentScript.src)
  const keys = { bubble: 'raven-decor-bubble', pendant: 'raven-decor-pendant' }
  const localURLs = new Set()
  let dbPromise
  function database() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('raven-decor-images', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(new Error('无法打开本地图片库'))
      request.onblocked = () => reject(new Error('请关闭其他装扮页后重试'))
    }).catch(e => { dbPromise = null; throw e })
    return dbPromise
  }
  async function localStore(mode, action) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('images', mode), request = action(tx.objectStore('images'))
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = tx.onabort = () => reject(new Error('本地保存失败，可能空间不足'))
    })
  }
  const urls = new Map()
  async function localItems() {
    const rows = await localStore('readonly', store => store.getAll())
    return rows.map(row => {
      if (!urls.has(row.id)) { const url = URL.createObjectURL(row.blob); urls.set(row.id, url); localURLs.add(url) }
      return { ...row, image: urls.get(row.id) }
    })
  }
  async function upload(file, type) {
    if (!file || !['bubble','corner','pendant'].includes(type)) throw new Error('请选择图片类型')
    if (!['image/png','image/webp'].includes(file.type) || !/\.(png|webp)$/i.test(file.name)) throw new Error('只支持 PNG / WebP 图片')
    if (!file.size || file.size > 2 * 1024 * 1024) throw new Error('单张图片不能超过 2MB')
    const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer())
    const png = [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)
    const webp = String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP'
    if (!(file.type === 'image/png' ? png : webp)) throw new Error('图片格式与文件内容不符')
    const url = URL.createObjectURL(file)
    let width, height
    try {
      const img = new Image(); img.src = url; await img.decode()
      width = img.naturalWidth; height = img.naturalHeight
      if (width > 4096 || height > 4096) throw new Error('图片边长请控制在 4096 像素以内')
    } finally { URL.revokeObjectURL(url) }
    const row = { id: 'local-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join(''), name: file.name.slice(0,80), type, width, height, blob: file }
    await localStore('readwrite', store => store.put(row))
    return row.id
  }
  async function removeLocalMany(ids) {
    ids = [...new Set(ids)].filter(id => typeof id === 'string' && id.startsWith('local-'))
    if (!ids.length) return
    await localStore('readwrite', store => { for (const id of ids) store.delete(id); return store.count() })
    const gone = new Set(ids)
    for (const [kind,key] of Object.entries(keys)) if (gone.has(localStorage.getItem(key))) save(kind, '')
    for (const scope of ['chat','roundtable']) for (const person of ['aying','lianyan','yao']) for (const kind of Object.keys(keys)) {
      const key = profileKey(scope,person,kind)
      if (gone.has(localStorage.getItem(key))) localStorage.setItem(key, '')
    }
    for (const id of ids) if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); localURLs.delete(urls.get(id)); urls.delete(id) }
    // Other tabs refresh on focus; this signal also updates an open chat immediately.
    localStorage.setItem('raven-decor-library', String(Date.now()))
    window.dispatchEvent(new Event('raven-decor-change'))
  }
  const removeLocal = id => removeLocalMany([id])
  async function renameLocal(id, name, desc) {
    name = String(name || '').trim().slice(0, 40); desc = String(desc || '').trim().slice(0, 80)
    if (!name || !id?.startsWith('local-')) throw new Error('名字不能为空')
    const db = await database()
    await new Promise((resolve, reject) => {
      const tx = db.transaction('images', 'readwrite'), store = tx.objectStore('images'), get = store.get(id)
      get.onsuccess = () => { if (get.result) store.put({ ...get.result, name, desc }) }
      tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(new Error('改名失败'))
    })
    localStorage.setItem('raven-decor-library', String(Date.now()))
    window.dispatchEvent(new Event('raven-decor-change'))
  }
  const localList = () => localItems()
  function usageOf(ids) {
    const set = new Set(ids), names = { aying:'阿颖', lianyan:'涟言', yao:'林曜' }, out = []
    for (const scope of ['chat','roundtable']) for (const person of Object.keys(names)) {
      if (scope === 'chat' && person === 'yao') continue // 林曜 has no chat outfit
      const sel = selection(scope, person) // effective result, includes the legacy global choice in chat
      if (Object.values(sel).some(id => set.has(id))) out.push((scope === 'chat' ? '归巢' : '圆桌') + '·' + names[person])
    }
    return out
  }
  let catalogPromise
  const imageCache = new Map()
  const states = new WeakMap()
  function asset(path) {
    if (localURLs.has(path)) return path
    const url = new URL(path, base)
    if (url.origin !== location.origin || !url.pathname.startsWith(base.pathname + 'decor/')) throw new Error('invalid decor asset')
    return url.href
  }
  function catalog() {
    if (!catalogPromise) catalogPromise = fetch(new URL('decor.json', base), { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error('decor catalog unavailable')
      return r.json()
    }).then(data => {
      if (!Array.isArray(data.bubbles) || !Array.isArray(data.pendants)) throw new Error('invalid decor catalog')
      return data
    }).catch(e => { catalogPromise = null; throw e })
    return catalogPromise.then(async data => {
      const merged = { bubbles: [...data.bubbles], pendants: [...data.pendants] }
      let rows = []; try { rows = await localItems() } catch {} // Builtins remain usable without IndexedDB.
      for (const row of rows) {
        const common = { id: row.id, name: row.name, local: true, description: row.desc || (row.type === 'corner' ? '自定义角饰 · 搭配素雅底框' : '本机自定义图片') }
        if (row.type === 'pendant') merged.pendants.push({ ...common, image: row.image, scale: 1.5, left: -.25, top: -.25 })
        else {
          const frame = row.type === 'bubble'
          // Long bar frames (e.g. the stretched deer): slice at the body edges and scale the border so text sits inside the body.
          const long = frame && row.width / row.height > 2.2
          // Cut through the middle of the body so only a 5px strip stretches: tall bubbles keep round ends instead of pillars.
          const lk = .09, lt = Math.round(row.height * .55), lb = row.height - lt - 5, ls = Math.round(row.width * .09), ll = Math.round(row.width * .19)
          const bwv = [lt, ls, lb, ll].map(n => Math.round(n * lk))
          const padv = [Math.round(row.height * .345 * lk) + 5, Math.round(row.width * .06 * lk) + 8, Math.round(row.height * .11 * lk) + 5, Math.round(row.width * .06 * lk) + 8]
          const side = role => ({ frame: frame ? row.image : data.bubbles[0][role].frame, slice: long ? [lt, ls, lb, ll].join(' ') : frame ? String(Math.round(Math.min(row.width,row.height)*.22)) : data.bubbles[0][role].slice,
            bw: long ? bwv.map(n => n + 'px').join(' ') : '', pad: long ? padv.map(n => n + 'px').join(' ') : '', minh: long ? (bwv[0] + bwv[2]) + 'px' : '',
            corners: frame ? [] : [{ src: row.image, position: 'tl', size: 48 }] })
          merged.bubbles.push({ ...common, image: row.image, assistant: side('assistant'), user: side('user') })
        }
      }
      return merged
    })
  }
  function loadImage(path) {
    const url = asset(path)
    if (!imageCache.has(url)) imageCache.set(url, new Promise((resolve, reject) => {
      const img = new Image()
      const timer = setTimeout(() => reject(new Error('image timeout')), 10000)
      img.onload = () => { clearTimeout(timer); resolve(url) }
      img.onerror = () => { clearTimeout(timer); reject(new Error('image unavailable')) }
      img.src = url
    }).catch(e => { imageCache.delete(url); throw e }))
    return imageCache.get(url)
  }
  function profileKey(scope, person, kind) {
    if (!['chat','roundtable'].includes(scope) || !['aying','lianyan','yao'].includes(person) || !keys[kind]) throw new Error('invalid profile')
    return 'raven-decor-person-' + scope + '-' + person + '-' + kind
  }
  function selection(scope, person) {
    if (scope && person) {
      const result = {}
      try { for (const kind of Object.keys(keys)) result[kind] = localStorage.getItem(profileKey(scope,person,kind)) ?? (scope === 'chat' ? localStorage.getItem(keys[kind]) || '' : '') } catch {}
      return result
    }
    try { return { bubble: localStorage.getItem(keys.bubble) || '', pendant: localStorage.getItem(keys.pendant) || '' } }
    catch { return { bubble: '', pendant: '' } }
  }
  function reset(root) {
    delete root.dataset.decorBubble; delete root.dataset.decorPendant
    root.querySelectorAll('.decor-corner').forEach(el => el.remove())
  }
  function decorateMessage(msg, bubble) {
    if (!msg.matches('.msg.user, .msg.assistant, .decor-message')) return
    if (!bubble || msg.classList.contains('sticker-msg')) {
      msg.querySelectorAll(':scope > .decor-corner').forEach(el => el.remove()); delete msg.dataset.decorApplied; return
    }
    if (msg.dataset.decorApplied === bubble.id && msg.querySelector(':scope > .decor-corner')) return
    msg.querySelectorAll(':scope > .decor-corner').forEach(el => el.remove())
    const side = (msg.classList.contains('user') || msg.closest('[data-from]')?.dataset.from === 'aying') ? bubble.user : bubble.assistant
    for (const corner of side.corners || []) {
      const img = document.createElement('img'); img.className = 'decor-corner'; img.alt = ''; img.setAttribute('aria-hidden', 'true')
      img.dataset.corner = corner.position; img.style.setProperty('--corner-size', corner.size + 'px'); img.src = asset(corner.src)
      if (corner.dx || corner.dy) img.style.translate = (corner.dx || 0) + 'px ' + (corner.dy || 0) + 'px'
      msg.appendChild(img)
    }
    msg.dataset.decorApplied = bubble.id
  }
  function refresh(root) {
    const bubble = states.get(root)?.bubble
    root.querySelectorAll('.msg-wrap > label, .decor-avatar').forEach(el => el.classList.add('decor-avatar'))
    root.querySelectorAll('.msg.user, .msg.assistant, .decor-message').forEach(el => decorateMessage(el, bubble))
  }
  async function apply(root, chosen = selection()) {
    root.classList.add('raven-decor-scope')
    const state = { bubble: null, chosen }; states.set(root, state); reset(root)
    try {
      const data = await catalog()
      const bubble = data.bubbles.find(b => b.id === chosen.bubble)
      const pendant = data.pendants.find(p => p.id === chosen.pendant)
      const results = await Promise.allSettled([
        bubble ? Promise.all([bubble.assistant, bubble.user].flatMap(side => [loadImage(side.frame), ...(side.corners || []).map(c => loadImage(c.src))])) : Promise.resolve(),
        pendant ? loadImage(pendant.image) : Promise.resolve()
      ])
      if (states.get(root) !== state) return false
      if (bubble && results[0].status === 'fulfilled') {
        for (const role of ['assistant', 'user']) {
          root.style.setProperty('--decor-' + role + '-frame', 'url("' + asset(bubble[role].frame) + '")')
          root.style.setProperty('--decor-' + role + '-slice', bubble[role].slice)
          for (const k of ['bw', 'pad', 'minh']) { if (bubble[role][k]) root.style.setProperty('--decor-' + role + '-' + k, bubble[role][k]); else root.style.removeProperty('--decor-' + role + '-' + k) }
        }
        state.bubble = bubble; root.dataset.decorBubble = bubble.id
      }
      if (pendant && results[1].status === 'fulfilled') {
        root.dataset.decorPendant = pendant.id
        root.style.setProperty('--pendant-image', 'url("' + asset(pendant.image) + '")')
        for (const key of ['scale', 'left', 'top']) root.style.setProperty('--pendant-' + key, pendant[key])
      }
      refresh(root)
      return (!chosen.bubble || !!root.dataset.decorBubble) && (!chosen.pendant || !!root.dataset.decorPendant)
    } catch { if (states.get(root) === state) { reset(root); refresh(root) }; return false }
  }
  function save(kind, id, scope, person) {
    if (scope && person) { localStorage.setItem(profileKey(scope,person,kind), id || ''); window.dispatchEvent(new Event('raven-decor-change')); return }
    // Fail visibly on storage errors; never claim a choice was saved when it was not.
    if (!keys[kind]) throw new Error('invalid decor category')
    if (id) localStorage.setItem(keys[kind], id); else localStorage.removeItem(keys[kind])
    window.dispatchEvent(new Event('raven-decor-change'))
  }
  window.RavenDecor = { catalog, selection, apply, save, refresh, upload, removeLocal, removeLocalMany, renameLocal, localList, usageOf }
  const chat = document.getElementById('chat-messages'), table = document.getElementById('list')
  const host = chat || table
  if (host) {
    const scope = chat ? 'chat' : 'roundtable'
    function update(wrap) {
      const person = chat ? (wrap.querySelector('.msg.user') ? 'aying' : 'lianyan') : wrap.dataset.from
      if (!['aying','lianyan','yao'].includes(person)) return
      if (table) { wrap.querySelector('.body')?.classList.add('decor-message'); wrap.querySelector('.who')?.classList.add('decor-avatar') }
      apply(wrap, selection(scope, person))
    }
    const selector = chat ? '.msg-wrap' : '.msg[data-from]'
    const reload = () => host.querySelectorAll(selector).forEach(update)
    reload()
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || node.classList.contains('decor-corner')) continue
        if (node.matches(selector)) update(node)
        else node.querySelectorAll(selector).forEach(update)
      }
    }).observe(host, { childList: true, subtree: true })
    window.addEventListener('storage', e => { if (!e.key || e.key.startsWith('raven-decor-')) reload() })
    window.addEventListener('raven-decor-change', reload)
    window.addEventListener('pageshow', reload)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload() })
  }
})()
