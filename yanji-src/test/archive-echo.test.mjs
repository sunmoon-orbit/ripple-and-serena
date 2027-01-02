import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) }
const { archiveEcho, isGlue } = await import('../src/utils/archiveEcho.js')

const NOW = Date.parse('2027-01-02T12:00:00Z')
const wait = ms => new Promise(r => setTimeout(r, ms))
// 假原文库：只认 old 里的旧话；每次查询随机慢一点，让几轮交错着回来
const db = old => async path => {
  await wait(Math.random() * 15)
  if (path.includes('/context')) return { messages: old }
  const q = decodeURIComponent(path.match(/q=([^&]*)/)[1])
  const results = old.filter(m => m.content.includes(q))
  return { total: results.length, results }
}
const msg = (id, content) => ({ id, conversation_id: 1, role: 'human', content, created_at: '2026-10-01 08:00:00' })

test('连接词开头没实在内容的不贴，有内容的照样贴', async () => {
  store.clear()
  assert.equal(await archiveEcho('比如说出去玩', db([msg(1, '比如说出去刷外卡付款的时候')]), NOW), '')
  assert.match(await archiveEcho('蜂鸟偷喝柿子酒', db([msg(2, '昨晚蜂鸟偷喝柿子酒被抓')]), NOW), /蜂鸟偷喝柿子酒/)
  assert.equal(isGlue('因为在楼梯摔了'), false)
})

test('同一句同时问十遍，同一条旧话只贴一次', async () => {
  store.clear()
  const get = db([msg(3, '昨晚蜂鸟偷喝柿子酒被抓')])
  const out = await Promise.all(Array.from({ length: 10 }, () => archiveEcho('蜂鸟偷喝柿子酒', get, NOW)))
  assert.equal(out.filter(Boolean).length, 1)
})

test('两个对话同时各贴一条，两笔都记住，互不覆盖', async () => {
  store.clear()
  const get = db([msg(4, '昨晚蜂鸟偷喝柿子酒被抓'), msg(5, '鸦鸦先生今天迟到')])
  const out = await Promise.all([archiveEcho('蜂鸟偷喝柿子酒', get, NOW), archiveEcho('鸦鸦先生', get, NOW)])
  assert.equal(out.filter(Boolean).length, 2)
  assert.deepEqual(Object.keys(JSON.parse(store.get('yanji-archive-echo')).shown).sort(), ['4', '5'])
})

test('和归巢桥那份的规矩一字不差', () => {
  const pick = s => ['GLUE', 'THIN'].map(n => s.match(new RegExp(`const ${n} = (.*)`))[1])
  const at = p => readFileSync(new URL(p, import.meta.url), 'utf8')
  assert.deepEqual(pick(at('../src/utils/archiveEcho.js')), pick(at('../../raven-bridge/rare-echo.js')))
})
