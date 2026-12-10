const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { createNativePushProxy } = require('../native-push')

test('proxy rejects anonymous localhost clients and forwards authenticated SSE without leaking credentials', async t => {
  let upstreamCalls = 0
  const upstream = http.createServer((req, res) => {
    upstreamCalls++
    assert.equal(req.headers.authorization, 'Bearer fixture-moon')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end(': connected\n\ndata: {"eventId":"fixture"}\n\n')
  })
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
  const proxy = createNativePushProxy({ port: upstream.address().port, moonToken: 'fixture-moon',
    authorized: req => req.headers.authorization === 'Bearer fixture-raven' })
  const server = http.createServer(proxy)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); upstream.close() })
  const url = 'http://127.0.0.1:' + server.address().port
  const denied = await fetch(url)
  assert.equal(denied.status, 401)
  assert.equal(upstreamCalls, 0)
  const accepted = await fetch(url, { headers: { Authorization: 'Bearer fixture-raven' } })
  assert.equal(accepted.status, 200)
  assert.match(await accepted.text(), /connected/)
  assert.equal(upstreamCalls, 1)
  const invalid = await fetch(url, { headers: { Authorization: 'Bearer fixture-raven', 'Last-Event-ID': '../secret' } })
  assert.equal(invalid.status, 400)
  assert.equal(upstreamCalls, 1)
})
