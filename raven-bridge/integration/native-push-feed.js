// Copy to moon-memory/native-push-feed.js, then apply moon-native-push.patch.
const { randomUUID } = require('node:crypto')

function createNativePushFeed(db, { now = Date.now, heartbeatMs = 45000 } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS native_push_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL,
    expires INTEGER NOT NULL, payload TEXT NOT NULL
  )`)
  const clients = new Set()
  const prune = () => {
    db.prepare('DELETE FROM native_push_events WHERE expires <= ?').run(now())
    db.exec('DELETE FROM native_push_events WHERE seq NOT IN (SELECT seq FROM native_push_events ORDER BY seq DESC LIMIT 500)')
  }
  const frame = event => `id: ${event.eventId}\ndata: ${JSON.stringify(event)}\n\n`
  const send = (res, value) => {
    try {
      if (res.writableLength > 65536) { res.destroy(); return }
      res.write(value)
    } catch (_) { clients.delete(res); res.destroy() }
  }
  return {
    publish(payload, ttl, target) {
      if (target !== 'raven' && target !== 'all') return payload
      const timestamp = now()
      const extra = { ...(payload.extra || {}), eventId: randomUUID(), sentAt: String(timestamp),
        expiresAt: String(timestamp + Math.max(0, Math.min(Number(ttl) || 0, 21600)) * 1000) }
      const result = { ...payload, extra }
      const event = { ...extra, title: payload.title || '归巢', body: payload.body || '' }
      db.prepare('INSERT INTO native_push_events (id, expires, payload) VALUES (?, ?, ?)')
        .run(extra.eventId, Number(extra.expiresAt), JSON.stringify(event))
      prune()
      for (const res of clients) send(res, frame(event))
      return result
    },
    subscribe(req, res) {
      const cursor = String(req.headers['last-event-id'] || '')
      if (cursor && !/^[a-f0-9-]{36}$/.test(cursor)) { res.writeHead(400); res.end(); return }
      if (clients.size >= 16) { res.writeHead(503); res.end(); return }
      prune()
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
      res.flushHeaders()
      res.write(': connected\n\n')
      const previous = cursor ? db.prepare('SELECT seq FROM native_push_events WHERE id = ?').get(cursor) : null
      const rows = db.prepare('SELECT payload FROM native_push_events WHERE seq > ? AND expires > ? ORDER BY seq')
        .all(previous?.seq || 0, now())
      for (const row of rows) send(res, frame(JSON.parse(row.payload)))
      clients.add(res)
      const timer = setInterval(() => send(res, ': heartbeat\n\n'), heartbeatMs)
      timer.unref()
      res.on('close', () => { clients.delete(res); clearInterval(timer) })
    },
  }
}
module.exports = { createNativePushFeed }
