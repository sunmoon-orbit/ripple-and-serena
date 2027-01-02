const test = require('node:test')
const assert = require('node:assert')
process.env.RARE_ECHO_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'rare-echo-'))
const { isGlue, echo } = require('../rare-echo')

test('连接词开头、没有实在内容的段不算稀有', () => {
  for (const w of ['比如说出去', '因为我中间', '因为没找到', '因为我小时', '然后我那会', '就是点进去', '或者说直接', '就基本上']) assert.ok(isGlue(w), w)
})

test('她标过有用的、有内容的段照样过', () => {
  for (const w of ['今天的练字作业', '那个卖望远镜的老板是', '主题调色盘', '小孩子才做选择', '因为在楼梯摔了', '比如说南瓜马车', '邪恶乌鸦', '三个西瓜一样大']) assert.ok(!isGlue(w), w)
})

test('整条走一遍：「比如说出去」翻到外卡那段，不贴', async () => {
  const old = { id: 999999901, role: 'human', conversation_id: 1, created_at: '2026-05-21 09:03:00', content: '有很多种用法，比如说出去散步的时候带一把伞' }
  const get = async p => {
    const q = decodeURIComponent((p.match(/q=([^&]*)/) || [])[1] || '')
    return old.content.includes(q) ? { total: 1, results: [old] } : { total: 500, results: [] }
  }
  const no = { phrases: new Set(), mems: new Set() }
  assert.strictEqual(await echo('比如说出去玩', get, Date.now(), null, no, async () => ({ sim: 0.521 })), '')
})
