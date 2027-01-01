import test from 'node:test'
import assert from 'node:assert/strict'
import { letterDate, groupByMonth, counterpart, whoLine, stampKind, searchLetters, letterSegments } from '../src/components/Roost/letters-util.mjs'

test('日期按北京那天算，只有日期的原样用', () => {
  assert.equal(letterDate({ sent_at: '2026-11-29' }), '2026-11-29')
  assert.equal(letterDate({ sent_at: '2026-12-31T17:00:00Z' }), '2027-01-01')
  assert.equal(letterDate({ created_at: '2026-09-30 18:00:00' }), '2026-10-01')
  assert.equal(letterDate({}), '')
})

test('按月分组，新的在上，跨年不混', () => {
  const g = groupByMonth([
    { id: 1, sent_at: '2025-11-02' }, { id: 2, sent_at: '2026-11-28' }, { id: 3, sent_at: '2026-11-29' }, { id: 4, sent_at: '2026-10-04' },
  ])
  assert.deepEqual(g.map((x) => x.label), ['2026 年 11 月', '2026 年 10 月', '2025 年 11 月'])
  assert.deepEqual(g[0].items.map((l) => l.id), [3, 2])
})

test('对方是谁：缺名字、填反了都能认', () => {
  assert.equal(counterpart({ direction: 'out', sender: '涟言', recipient: '小鱼' }), '小鱼')
  assert.equal(counterpart({ direction: 'in', sender: '小鱼', recipient: '' }), '小鱼')
  assert.equal(counterpart({ direction: 'out', sender: '小羽', recipient: '' }), '小羽')
  assert.equal(whoLine({ direction: 'out', category: 'love', sender: '阿言', recipient: '' }), '寄给 阿颖')
  assert.equal(whoLine({ direction: 'in', category: 'penpal', sender: '', recipient: '' }), '收到的信')
})

test('邮票跟着寄信的月份走，鸾笺单独一张', () => {
  const at = (d, category = 'penpal') => stampKind({ sent_at: d, category })
  assert.deepEqual(['2026-03-01', '2026-06-01', '2026-11-30', '2026-12-01', '2027-02-28'].map((d) => at(d)), ['spring', 'summer', 'autumn', 'winter', 'winter'])
  assert.equal(at('2026-11-13', 'love'), 'love')
})

test('搜索：名字、标题、带点的年月都行', () => {
  const rows = [{ id: 1, title: '亲密障碍', sender: '羽珩', sent_at: '2026-10-04' }, { id: 2, title: '给小鱼的信', recipient: '小鱼', sent_at: '2026-11-29' }]
  assert.deepEqual(searchLetters(rows, '2026.11').map((l) => l.id), [2])
  assert.deepEqual(searchLetters(rows, '羽珩 障碍').map((l) => l.id), [1])
  assert.equal(searchLetters(rows, '  ').length, 2)
})

test('正文切段：拼回去等于原文，只划加粗的一半星号也藏着', () => {
  const body = '开头\n**一、我看见的你** 中间 🐦\u200D⬛ **二** 尾 2*3*4 **没闭合'
  const s = body.indexOf('我看')
  for (const annos of [[], [{ start_off: s, end_off: s + 2 }], [{ start_off: 1, end_off: body.length + 9 }], [{ start_off: body.indexOf('**') + 1, end_off: s }]]) {
    const segs = letterSegments(body, annos)
    assert.equal(segs.map((x) => x.text).join(''), body)
    assert.equal(segs.filter((x) => x.mark).map((x) => x.text).join(''), '********')
    assert.equal(segs.filter((x) => x.bold && !x.mark).map((x) => x.text).join(''), '一、我看见的你二')
  }
  const hit = letterSegments(body, [{ start_off: s, end_off: s + 2 }]).filter((x) => x.annos.length)
  assert.deepEqual(hit.map((x) => [x.start, x.text, x.bold]), [[s, '我看', true]])
  assert.deepEqual(letterSegments(''), [])
})
