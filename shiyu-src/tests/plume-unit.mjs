import { test } from 'node:test'
import assert from 'node:assert/strict'
import { together, count, clock, utcTime, beijingDay, shiftDay, anniversaryDays, dateLabel, memoryText, heatWindow, weeklyBars, chartCeiling, listBeijingDay, relativeTime } from '../src/components/plume-utils.js'

test('anniversary volume and inclusive days change at Beijing midnight', () => {
  assert.deepEqual(together(new Date('2025-10-09T16:00:00Z')), { days: 1, volume: '01' })
  assert.deepEqual(together(new Date('2026-10-09T15:59:59Z')), { days: 365, volume: '01' })
  assert.deepEqual(together(new Date('2026-10-09T16:00:00Z')), { days: 366, volume: '02' })
  assert.deepEqual(together(new Date('2026-12-29T04:00:00Z')), { days: 446, volume: '02' })
})
test('counts distinguish unavailable from zero and support seven digits', () => {
  assert.equal(count(undefined), '—'); assert.equal(count(null), '—'); assert.equal(count(NaN), '—')
  assert.equal(count(0), '0'); assert.equal(count(101356), '101,356'); assert.equal(count(1234567), '1,234,567')
})
test('echo times are shown in Beijing time', () => {
  assert.equal(clock('2026-12-29 04:12:30'), '12:12'); assert.equal(clock('2026-12-29T17:05:00.000Z'), '01:05')
  assert.equal(clock(''), ''); assert.equal(clock(undefined), '')
})

test('UTC timestamps, Beijing grouping and inclusive anniversaries do not depend on device timezone', () => {
  assert.equal(utcTime('2026-12-28 16:00:00'), Date.parse('2026-12-28T16:00:00Z'))
  assert.equal(beijingDay('2026-12-28 15:59:59'), '2026-12-28')
  assert.equal(beijingDay('2026-12-28 16:00:00'), '2026-12-29')
  assert.equal(beijingDay('2026-12-29T00:00:00+08:00'), '2026-12-29')
  assert.equal(anniversaryDays('2025-10-10', new Date('2026-12-28T16:00:00Z')), 446)
  assert.equal(anniversaryDays('2026-02-07', new Date('2026-12-28T16:00:00Z')), 326)
  assert.equal(anniversaryDays('invalid'), null)
  assert.equal(dateLabel('2025-12-31', new Date('2026-01-02T01:00:00Z')), '2025 年 12 月 31 日')
  assert.equal(dateLabel('2025-12-31', new Date('2026-01-01T01:00:00Z')), '昨天 · 12 月 31 日')
})
test('titles only derive from a short first line with a nonempty body', () => {
  assert.deepEqual(memoryText('# **窗边的灯**\n今天添了一盏台灯。'), { title: '窗边的灯', body: '今天添了一盏台灯。' })
  assert.deepEqual(memoryText('只有一行'), { title: '', body: '只有一行' })
  const long = '字'.repeat(21) + '\n正文'
  assert.deepEqual(memoryText(long), { title: '', body: long })
  assert.equal(memoryText('😀'.repeat(20) + '\n正文').title.length, 40)
})
test('12 natural weeks fit Monday–Sunday, future blanks and API page overlap for every weekday', () => {
  for (let weekday = 0; weekday < 7; weekday++) for (let page = 0; page < 4; page++) {
    const today = shiftDay('2026-12-28', weekday), now = new Date(today + 'T12:00:00+08:00'), w = heatWindow(page, now)
    assert.equal(new Date(w.start).getUTCDay(), 1)
    assert.equal(new Date(w.end).getUTCDay(), 0)
    assert.equal(w.days.length, 84)
    assert.equal(new Set(w.days).size, 84)
    for (const day of w.days.filter(d => d <= today)) {
      const age = (Date.parse(today) - Date.parse(day)) / 86400000
      assert.ok(w.offsets.some(offset => age >= offset && age <= offset + 83), `${day} missing on page ${page}`)
    }
    assert.equal(w.days.filter(d => d > today).length, page === 0 ? 6 - weekday : 0)
    if (page > 0) assert.equal(shiftDay(w.end, 1), heatWindow(page - 1, now).start)
  }
})
test('rolling bars use last 12 buckets, real start dates and integer axis ticks', () => {
  const bars = weeklyBars(Array.from({ length: 28 }, (_, i) => i), new Date('2026-12-29T02:00:00Z'))
  assert.equal(bars.length, 12); assert.equal(bars[0].n, 16); assert.equal(bars[11].date, '2026-12-22')
  for (const max of [0, 1, 9, 50, 200, 1250]) { assert.ok(chartCeiling([max]) >= max); assert.equal(chartCeiling([max]) % 4, 0) }
})
test('Beijing date lookup merges UTC dates without duplicates or adjacent-day leaks', async () => {
  const calls = [], memories = [
    { id: 1, created_at: '2026-12-28 15:59:59' }, { id: 2, created_at: '2026-12-28 16:00:00' },
    { id: 3, created_at: '2026-12-29 15:59:59' }, { id: 4, created_at: '2026-12-29 16:00:00' },
  ]
  const result = await listBeijingDay(async params => { calls.push(params); return memories.filter(m => m.created_at.startsWith(params.date)) }, { limit: 200, type: '!tech' }, '2026-12-29')
  assert.deepEqual(result.rows.map(m => m.id), [3, 2]); assert.equal(result.truncated, false)
  assert.deepEqual(calls.map(c => c.date), ['2026-12-28', '2026-12-29'])
  assert.ok(calls.every(c => c.limit === 500 && c.type === '!tech'))
  assert.equal((await listBeijingDay(async () => Array.from({length:500},(_,id)=>({id,created_at:'2026-12-29 01:00:00'})),{limit:200},'2026-12-29')).truncated,true)
})

test('synced slugs are hidden, bracket titles are used, and nothing is invented', () => {
  assert.deepEqual(memoryText('【user-serena-food-prefs-1004】她的口味：爱番茄\n\n细节'), { title: '她的口味', body: '爱番茄\n\n细节' })
  assert.deepEqual(memoryText('【user-x-1】她：「我要能修啊」这句话说得很长很长很长很长很长'), { title: '', body: '她：「我要能修啊」这句话说得很长很长很长很长很长' })
  assert.deepEqual(memoryText('【1128 三座山】正文'), { title: '1128 三座山', body: '正文' })
  assert.deepEqual(memoryText('【只有标题】'), { title: '', body: '【只有标题】' })
})
test('days ago follows Beijing dates, matching the group heading', () => {
  const now = new Date('2026-12-29T09:50:00Z')
  assert.equal(relativeTime('2026-12-27 12:00:00', now), '2 天前')
  assert.equal(relativeTime('2026-12-28 12:00:00', now), '21 小时前')
  assert.equal(relativeTime('2026-12-27 16:30:00', now), '1 天前')
})
