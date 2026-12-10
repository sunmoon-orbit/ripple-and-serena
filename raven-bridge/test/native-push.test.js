const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const Database = require('better-sqlite3')
const { createNativePushFeed } = require('../integration/native-push-feed')
const { createNativePushProxy } = require('../native-push')

function response() {
  const res = new EventEmitter()
  res.chunks = []; res.writableLength = 0
  res.writeHead = code => { res.status = code }
  res.flushHeaders = () => {}
  res.write = chunk => { res.chunks.push(chunk); return true }
  res.end = res.destroy = () => res.emit('close')
  return res
}
function events(res) {
  return res.chunks.filter(c => c.startsWith('id:')).map(c => JSON.parse(c.split('\ndata: ')[1]))
}
test('feed shares IDs with FCM, isolates Yanji, replays after restart and expires stale calls', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'native-push-test-'))
  const file = path.join(dir, 'fixture.db')
  let now = 100000
  let db = new Database(file)
  try {
    let feed = createNativePushFeed(db, { now: () => now })
    const a = response(); feed.subscribe({ headers: {} }, a)
    const payload = feed.publish({ title: 'fixture', body: 'test' }, 60, 'raven')
    assert.equal(events(a)[0].eventId, payload.extra.eventId)
    feed.publish({ title: 'other' }, 60, 'yanji')
    assert.equal(events(a).length, 1)
    const call = feed.publish({ extra: { type: 'raven_call', callId: 'fixture-call' } }, 2, 'raven')
    a.emit('close')
    db.close()
    now += 3000
    db = new Database(file)
    feed = createNativePushFeed(db, { now: () => now })
    const replay = response(); feed.subscribe({ headers: {} }, replay)
    assert.equal(events(replay).length, 1)
    assert.equal(events(replay)[0].eventId, payload.extra.eventId)
    assert.ok(!events(replay).some(e => e.eventId === call.extra.eventId))
    replay.emit('close')
    const after = response(); feed.subscribe({ headers: { 'last-event-id': payload.extra.eventId } }, after)
    assert.equal(events(after).length, 0)
    feed.publish({ title: 'next' }, 60, 'all')
    assert.equal(events(after).length, 1)
    after.emit('close')
    now += 61000
    const expired = response(); feed.subscribe({ headers: {} }, expired)
    assert.equal(events(expired).length, 0)
    expired.emit('close')
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }) }
})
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
