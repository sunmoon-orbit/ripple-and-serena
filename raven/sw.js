// v20261011 — 换了新图标（两个对话气泡）：缓存改名 v2，激活时删掉旧缓存，否则通知里还是老头像
// （push-icon / badge 是 cache-first，caches.match 会跨缓存命中旧的，所以必须把 v1 整个删掉）
const ICON_CACHE = 'raven-icons-v2'
const PUSH_ICONS = [
  'https://memory.ravenlove.cc/raven/push-icon-192.png',
  'https://memory.ravenlove.cc/raven/badge-96.png',
]

self.addEventListener('install', (e) => {
  // 安装时就把推送图标缓存好，之后推送渲染图标永远从本地读
  e.waitUntil(
    caches.open(ICON_CACHE).then((c) => c.addAll(PUSH_ICONS)).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('raven-icons-') && k !== ICON_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  // 推送图标 cache-first：Android 渲染通知抓 icon/badge 会经过 SW，命中缓存即秒返回，
  // 不受推送那一刻网络波动影响——这是图标反复回退 Chrome 的根治点
  if (url.pathname.endsWith('/push-icon-192.png') || url.pathname.endsWith('/badge-96.png')) {
    e.respondWith(
      caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {
        const copy = resp.clone()
        caches.open(ICON_CACHE).then((c) => c.put(e.request, copy))
        return resp
      }))
    )
    return
  }
  const isHtml = url.pathname.endsWith('/') || url.pathname.endsWith('.html')
  e.respondWith(fetch(e.request, isHtml ? { cache: 'no-store' } : {}))
})

// 1231 iPhone 主屏幕图标上的未读小红点；一通电话响几下都只算一条
async function closeCalls() {
  try { (await self.registration.getNotifications({ tag: 'raven-call' })).forEach((n) => n.close()) } catch {}
}
async function refreshBadge() {
  if (!self.navigator?.setAppBadge) return
  try {
    const ns = await self.registration.getNotifications()
    const calls = ns.filter((n) => n.tag === 'raven-call').length
    const n = ns.length - calls + (calls ? 1 : 0)
    await (n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge())
  } catch {}
}

self.addEventListener('push', (e) => {
  let data = { title: '阿言', body: '点这里回来～' }
  try { data = e.data.json() } catch {}
  const iconUrl = 'https://memory.ravenlove.cc/raven/push-icon-192.png'
  const badgeUrl = 'https://memory.ravenlove.cc/raven/badge-96.png'
  // 推送事件内再暖一次缓存：防止缓存被系统清理后图标回退 Chrome
  e.waitUntil(
    caches.open(ICON_CACHE).then((cache) =>
      Promise.all([
        cache.match(iconUrl).then((hit) => hit || cache.add(iconUrl).catch(() => {})),
        cache.match(badgeUrl).then((hit) => hit || cache.add(badgeUrl).catch(() => {})),
      ])
    ).then(async () => {
      const type = data.extra?.type || ''
      // 苹果不会用同一个 tag 覆盖旧通知，来电连响会叠一摞：没接到时先把那一摞收掉
      if (type === 'raven_missed_call') await closeCalls()
      await self.registration.showNotification(data.title || '阿言', {
        body: data.body || '',
        icon: data.icon || iconUrl,
        badge: badgeUrl,
        tag: type === 'raven_call' ? 'raven-call' : 'raven-' + Date.now(),
        data: { type },
      })
      await refreshBadge()
    })
  )
})

self.addEventListener('notificationclick', (e) => {
  const isCall = e.notification.data?.type === 'raven_call'
  e.notification.close()
  e.waitUntil((async () => {
    if (isCall) await closeCalls()
    await refreshBadge()
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!isCall) {
      const win = list.find((w) => w.url.includes('/raven/'))
      return win ? win.focus() : clients.openWindow('/raven/home.html')
    }
    // 来电要进聊天页才有接听按钮
    const chat = list.find((w) => /\/raven\/(index\.html)?([?#]|$)/.test(w.url))
    if (chat) return chat.focus()
    if (list[0]) { try { const w = await list[0].navigate('/raven/index.html'); if (w) return w.focus() } catch {} }
    return clients.openWindow('/raven/index.html')
  })())
})
