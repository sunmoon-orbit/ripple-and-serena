const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')
const { createRoundtable, extractAgentText } = require('../roundtable')

function fixture() {
  const broadcasts = []
  const posts = []
  const states = new Map()
  const messages = [{ id: 'm1', from: 'aying', to: ['lianyan'], text: '你好', attachments: [], replyTo: null, rootId: 'm1', aiWakeNo: 0, mentions: [], ts: new Date().toISOString() }]
  const deliveries = [{ id: 1, status: 'leased', message: messages[0] }]
  const crossing = {
    diagnostics: () => ({ childState: 'online', activeTurn: false, startingTurn: false, pendingApprovals: 0, activeOwner: null, orphaned: false }),
    startInternalTurn: async () => ({ threadId: 'thread-1', turnId: 'turn-1' }),
    listInternalModels: async () => [{ id: 'gpt-test', model: 'gpt-test', displayName: 'GPT Test', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }], defaultReasoningEffort: 'medium' }],
    validateInternalModel: async choice => ({ model: choice.model, effort: choice.effort || 'medium', inputModalities: ['text', 'image'] }),

    respondInternalApproval: data => ({ requestId: data.requestId, outcome: data.choice }),
  }
  const moonGet = async path => {
    if (path.startsWith('/roundtable/counts')) return { lianyan: { pending: deliveries.length }, yao: {} }
    if (path.startsWith('/roundtable/messages')) return { messages, nextAfter: 'm1' }
    if (path.startsWith('/roundtable/deliveries?')) return { deliveries: [] }
    if (path.startsWith('/roundtable/state/')) return { value: states.get(path.split('/').pop()) || null }
    throw new Error(path)
  }
  const moonPost = async (path, body, method) => {
    posts.push({ path, body, method })
    if (path === '/roundtable/messages') return { status: 201, data: { created: true, messages } }
    if (path === '/roundtable/deliveries/claim') return { status: 200, data: { delivery: body.target === 'lianyan' ? deliveries.shift() || null : null } }
    if (path.startsWith('/roundtable/deliveries/')) return { status: 200, data: { delivery: { id: 1, status: body.status } } }
    if (path.startsWith('/roundtable/state/')) {
      states.set(path.split('/').pop(), body.value)
      return { status: 200, data: { value: body.value } }
    }
    return { status: 200, data: { ok: true } }
  }
  const service = createRoundtable({ moonGet, moonPost, crossing, broadcast: x => broadcasts.push(x), tmuxSend: () => true, ccBusy: () => false, ccOnline: () => true, disableTimer: true, logger: { error() {} } })
  return { service, broadcasts, posts, messages, states }
}

async function http(service, method, pathname, body) {
  const req = new EventEmitter()
  req.method = method
  req.destroy = () => {}
  const response = new Promise(resolve => {
    const res = {
      status: 0,
      writeHead(status) { this.status = status },
      end(value) { resolve({ status: this.status, body: JSON.parse(value || '{}') }) },
    }
    const pending = service.handleHttp(req, res, new URL('http://local' + pathname))
    queueMicrotask(() => {
      if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    })
    void pending
  })
  return response
}

test('agent text extraction accepts current app-server shapes', () => {
  assert.equal(extractAgentText({ type: 'agentMessage', text: '正文' }), '正文')
  assert.equal(extractAgentText({ type: 'agentMessage', content: [{ type: 'text', text: '分段' }] }), '分段')
})

test('WS sender gets accepted before the message broadcast', async () => {
  const { service, broadcasts } = fixture()
  const sent = []
  await service.handleWs({ send: value => sent.push(JSON.parse(value)) }, { type: 'roundtable/send', cid: 'c1', text: '你好' })
  assert.equal(sent[0].type, 'roundtable/accepted')
  assert.equal(broadcasts[0].type, 'roundtable/message')
})

test('scheduler sends Claude the short reply instruction and marks submitted', async () => {
  const { service, posts } = fixture()
  await service.tick()
  assert.equal(posts.some(entry => entry.path === '/roundtable/deliveries/1' && entry.body.status === 'submitted'), true)
})

test('roundtable avatars persist safe upload URLs and broadcast updates', async () => {
  const { service, broadcasts } = fixture()
  const saved = await http(service, 'PUT', '/raven/roundtable/avatars', {
    person: 'aying', url: '/raven/uploads/1700000000_%E9%98%BF%E9%A2%96.webp',
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.avatars.aying, '/raven/uploads/1700000000_%E9%98%BF%E9%A2%96.webp')
  assert.equal(broadcasts.at(-1).type, 'roundtable/avatars')

  const loaded = await http(service, 'GET', '/raven/roundtable/avatars')
  assert.deepEqual(loaded.body.avatars, saved.body.avatars)

  const rejected = await http(service, 'PUT', '/raven/roundtable/avatars', {
    person: 'yao', url: 'https://example.com/tracker.png',
  })
  assert.equal(rejected.status, 400)
  assert.equal(rejected.body.error, 'invalid_avatar_url')
})

test('roundtable Codex models are live-listed, validated and persisted', async () => {
  const { service, states } = fixture()
  const listed = await http(service, 'GET', '/raven/roundtable/codex-models')
  assert.equal(listed.status, 200)
  assert.equal(listed.body.models[0].model, 'gpt-test')
  assert.equal(listed.body.selected, null)

  const saved = await http(service, 'PUT', '/raven/roundtable/codex-models', {
    model: 'gpt-test', effort: 'medium',
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.selected.model, 'gpt-test')
  assert.deepEqual(JSON.parse(states.get('roundtable_codex_model_v1')), saved.body.selected)
})

test('ambiguous turn startup is durably blocked and never retried as text-only', async () => {
  let calls = 0
  const patches = []
  let claimed = false
  const service = createRoundtable({
    disableTimer: true, logger: { error() {} },
    crossing: {
      diagnostics: () => ({ childState: 'online' }),
      startInternalTurn: async () => { calls++; throw new Error('turn/start timeout') },
    },
    moonGet: async route => route.includes('/state/') ? { value: 'thread-1' } : {},
    moonPost: async (route, body) => {
      if (route.endsWith('/claim')) {
        if (body.target !== 'yao' || claimed) return { status: 200, data: {} }
        claimed = true
        return { status: 200, data: { delivery: { id: 8, message: { id: 'm8', text: 'work', attachments: [] } } } }
      }
      patches.push(body)
      return { status: 200, data: {} }
    },
  })
  await service.tick()
  assert.equal(calls, 1)
  assert.equal(patches[0].status, 'blocked')
  assert.equal(patches.at(-1).status, 'blocked')
  assert.equal(patches.some(patch => patch.status === 'pending'), false)
})

test('a failed history subscription returns an error instead of escaping the handler', async () => {
  const service = createRoundtable({ disableTimer: true, moonGet: async () => { throw new Error('offline') } })
  const sent = []
  await service.handleWs({ send: data => sent.push(JSON.parse(data)) }, { type: 'roundtable/subscribe' })
  assert.equal(sent[0].type, 'roundtable/error')
})

 test('human replies preserve replyTo over WS and HTTP', async () => {
  const {service, posts} = fixture()
  await service.handleWs({send(){}}, {type:'roundtable/send',cid:'reply-1',text:'引用回答',replyTo:'original'})
  assert.equal(posts.find(p=>p.path==='/roundtable/messages').body.replyTo,'original')
  posts.length=0
  const result=await http(service,'POST','/raven/roundtable/messages',{cid:'reply-2',text:'引用回答',replyTo:'original'})
  assert.equal(result.status,201)
  assert.equal(posts.find(p=>p.path==='/roundtable/messages').body.replyTo,'original')
})

test('Yao gets only his own stickers, re-read every turn', async () => {
  const texts = []
  let shelf = []
  const service = createRoundtable({
    disableTimer: true, logger: { error() {} },
    stickers: () => { if (!shelf) throw new Error('shelf broken'); return shelf },
    crossing: {
      diagnostics: () => ({ childState: 'online' }),
      startInternalTurn: async args => { texts.push(args.text); return { threadId: 't', turnId: `turn-${texts.length}` } },
    },
    moonGet: async route => route.includes('/state/') ? { value: 't' } : {},
    moonPost: (() => {
      let n = 0, ready = false
      return async (route, body) => {
        if (!route.endsWith('/claim')) return { status: 200, data: {} }
        if (body.target !== 'yao') return { status: 200, data: {} }
        ready = !ready
        return { status: 200, data: ready ? { delivery: { id: ++n, message: { id: `m${n}`, from: 'aying', text: '在吗', attachments: [] } } } : {} }
      }
    })(),
  })
  await service.tick()
  shelf = [
    { file: 'u-0123456789.png', name: '曜·收到' },
    { file: 'c-qinyikou.png', name: '亲一口' },
    { file: 'u-aaaaaaaaaa.png', name: '曜曜睡觉' },
    { file: '../x.png', name: '曜·坏路径' },
  ]
  await service.tick()
  shelf = null
  await service.tick()
  assert.equal(texts.length, 3)
  assert.doesNotMatch(texts[0], /你的贴图/)
  assert.match(texts[1], /u-0123456789\.png＝收到/)
  assert.doesNotMatch(texts[1], /亲一口|曜曜睡觉|坏路径/)
  assert.doesNotMatch(texts[2], /你的贴图/)
  assert.match(texts[2], /在吗/)
})
