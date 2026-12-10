const http = require('http')

// The upstream authenticates the bridge; clients only use their existing Raven credential.
function createNativePushProxy({ authorized, moonToken, port = 3210 }) {
  return function nativePush(req, res) {
    if (!authorized(req)) { res.writeHead(401); res.end(); return }
    const cursor = String(req.headers['last-event-id'] || '')
    if (cursor && !/^[a-f0-9-]{36}$/.test(cursor)) { res.writeHead(400); res.end(); return }
    const upstream = http.get({ hostname: '127.0.0.1', port, path: '/push/native-stream',
      headers: { Authorization: `Bearer ${moonToken}`, 'Last-Event-ID': cursor },
    }, incoming => {
      if (incoming.statusCode !== 200) { res.writeHead(503); res.end(); incoming.resume(); return }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
      res.flushHeaders()
      incoming.pipe(res)
      incoming.on('error', () => res.destroy())
    })
    // Includes revoked credentials: long-lived connections must not bypass logout.
    const check = setInterval(() => { if (!authorized(req)) res.destroy() }, 45000)
    check.unref()
    upstream.setTimeout(100000, () => upstream.destroy())
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(503); res.end() })
    res.on('close', () => { clearInterval(check); upstream.destroy() })
  }
}
module.exports = { createNativePushProxy }
