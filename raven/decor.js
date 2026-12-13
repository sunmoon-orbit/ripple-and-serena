(() => {
  'use strict'
  const base = new URL('.', document.currentScript.src)
  const keys = { bubble: 'raven-decor-bubble', pendant: 'raven-decor-pendant' }
  let catalogPromise
  const imageCache = new Map()
  const states = new WeakMap()
  function asset(path) {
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
    return catalogPromise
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
  function selection() {
    try { return { bubble: localStorage.getItem(keys.bubble) || '', pendant: localStorage.getItem(keys.pendant) || '' } }
    catch { return { bubble: '', pendant: '' } }
  }
  function reset(root) {
    delete root.dataset.decorBubble; delete root.dataset.decorPendant
    root.querySelectorAll('.decor-corner').forEach(el => el.remove())
  }
  function decorateMessage(msg, bubble) {
    if (!msg.matches('.msg.user, .msg.assistant')) return
    if (!bubble || msg.classList.contains('sticker-msg')) {
      msg.querySelectorAll(':scope > .decor-corner').forEach(el => el.remove()); delete msg.dataset.decorApplied; return
    }
    if (msg.dataset.decorApplied === bubble.id && msg.querySelector(':scope > .decor-corner')) return
    msg.querySelectorAll(':scope > .decor-corner').forEach(el => el.remove())
    const side = msg.classList.contains('user') ? bubble.user : bubble.assistant
    for (const corner of side.corners || []) {
      const img = document.createElement('img'); img.className = 'decor-corner'; img.alt = ''; img.setAttribute('aria-hidden', 'true')
      img.dataset.corner = corner.position; img.style.setProperty('--corner-size', corner.size + 'px'); img.src = asset(corner.src)
      msg.appendChild(img)
    }
    msg.dataset.decorApplied = bubble.id
  }
  function refresh(root) {
    const bubble = states.get(root)?.bubble
    root.querySelectorAll('.msg-wrap > label, .decor-avatar').forEach(el => el.classList.add('decor-avatar'))
    root.querySelectorAll('.msg.user, .msg.assistant').forEach(el => decorateMessage(el, bubble))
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
  function save(kind, id) {
    // Fail visibly on storage errors; never claim a choice was saved when it was not.
    if (!keys[kind]) throw new Error('invalid decor category')
    if (id) localStorage.setItem(keys[kind], id); else localStorage.removeItem(keys[kind])
    window.dispatchEvent(new Event('raven-decor-change'))
  }
  window.RavenDecor = { catalog, selection, apply, save, refresh }
  const chat = document.getElementById('chat-messages')
  if (chat) {
    const reload = () => apply(chat)
    reload()
    // Observe new message wrappers only; streaming text and decoration nodes do not cause rescans.
    new MutationObserver(records => {
      const bubble = states.get(chat)?.bubble
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || node.classList.contains('decor-corner')) continue
        if (node.matches('.msg-wrap')) {
          node.querySelectorAll(':scope > label').forEach(el => el.classList.add('decor-avatar'))
          node.querySelectorAll('.msg').forEach(el => decorateMessage(el, bubble))
        } else if (node.matches('.msg')) decorateMessage(node, bubble)
      }
    }).observe(chat, { childList: true, subtree: true })
    window.addEventListener('storage', e => { if (!e.key || Object.values(keys).includes(e.key)) reload() })
    window.addEventListener('raven-decor-change', reload)
    window.addEventListener('pageshow', reload)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reload() })
  }
})()
