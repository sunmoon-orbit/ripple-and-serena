import test from 'node:test'
import assert from 'node:assert/strict'
import { takeVolumeKeys, supportsVolumePaging } from '../src/utils/volumePaging.js'

const shell = () => { const log = []; return { log, YanjiNative: { setVolumePaging: (v) => log.push(v) } } }

test('书开着接管，合上还回去，方向没反', () => {
  const win = shell(), turns = []
  const release = takeVolumeKeys((d) => turns.push(d), win)
  win.__yanjiVolumeKey(1); win.__yanjiVolumeKey(-1)
  release()
  assert.deepEqual(turns, [1, -1])
  assert.deepEqual(win.log, [true, false])
  assert.equal(win.__yanjiVolumeKey, undefined)
})

test('后开的书接手以后，先前那本收尾不会把键还掉', () => {
  const win = shell()
  const a = takeVolumeKeys(() => {}, win)
  const b = takeVolumeKeys(() => {}, win)
  a()
  assert.equal(typeof win.__yanjiVolumeKey, 'function')
  b()
  assert.deepEqual(win.log, [true, true, false])
})

test('网页版和旧壳没有这个本事，什么都不做', () => {
  for (const win of [{}, { YanjiNative: {} }]) {
    assert.equal(supportsVolumePaging(win), false)
    takeVolumeKeys(() => {}, win)()
    assert.equal(win.__yanjiVolumeKey, undefined)
  }
})
