import { test } from 'node:test'
import assert from 'node:assert/strict'
import { together, count, clock } from '../src/components/plume-utils.js'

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
