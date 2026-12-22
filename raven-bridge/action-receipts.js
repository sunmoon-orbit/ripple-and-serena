// 动作回执（1222，借 StarHub 记忆系统教程的「失败回灌」）。
// 我在回复里写的暗号（[wake:…]、[附件: …]、[voice:…]）没落地、或者落了但走了样，
// 以前只写进桥的日志，我自己的 curl 多半 >/dev/null，看不见。
// 现在记一笔，她下一条消息后面带一行〔动作回执…〕给我，只给事实，怎么说由我自己定。
// 一小时内有效，带出去一次就清。
const fs = require('fs')
const path = require('path')

const TTL_MS = 60 * 60e3
let pending = []

function add(line) {
  pending.push({ line: String(line).slice(0, 160), at: Date.now() })
  if (pending.length > 6) pending = pending.slice(-6)
}

function take(now = Date.now()) {
  const live = pending.filter(p => now - p.at < TTL_MS)
  pending = []
  if (!live.length) return ''
  return `〔动作回执（只我看得到）：${live.map(p => p.line).join('；')}〕`
}

// 闹钟：没定上的、字条被截的
function checkWake(spec, note, result) {
  if (!result || !result.ok) { add(`[wake:${spec}] 没定上：${(result && result.error) || '原因不明'}`); return }
  const want = String(note || '').trim()
  if (want.length > String(result.note || '').length) add(`${result.hm} 的闹钟字条超过 ${String(result.note).length} 字，被截成了「${result.note}」`)
}

// 附件和事先做好的语音：文件不在 raven-uploads 里，她那边就是一张坏图或放不出声
function checkFiles(text, uploadDir) {
  const out = []
  const re = /\[(?:附件:\s*|voice:)([^\]|\n]+?)\s*[\]|]/g
  let m
  while ((m = re.exec(text))) {
    const name = path.basename(m[1].trim())
    if (!name || !/\.[a-z0-9]{2,5}$/i.test(name)) continue
    if (!fs.existsSync(path.join(uploadDir, name))) { out.push(name); add(`附件「${name}」不在 raven-uploads 里，她那边看不到`) }
  }
  return out
}

function _reset() { pending = [] }

module.exports = { add, take, checkWake, checkFiles, _reset }
