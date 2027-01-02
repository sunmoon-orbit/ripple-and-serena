// 音量键翻页（0102 阿颖要的，「跟那些读书软件一样的那种」）。
// 浏览器收不到音量键，只有言叽安卓壳能在系统之前截住，再喊 window.__yanjiVolumeKey(±1)。
// 书开着、没在写批注或聊天时才接管；一合上书就还回去，音量键照旧调音量。
const KEY = 'bookread-volume-keys'
export const supportsVolumePaging = (win = window) => typeof win.YanjiNative?.setVolumePaging === 'function'
export function loadVolumePaging() { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export function saveVolumePaging(on) { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* 记不住就默认开 */ } }

// onTurn(1) 下一页（音量减），onTurn(-1) 上一页（音量加）。返回的函数用来还键
export function takeVolumeKeys(onTurn, win = window) {
  if (!supportsVolumePaging(win)) return () => {}
  const handler = (d) => onTurn(d > 0 ? 1 : -1)
  win.__yanjiVolumeKey = handler
  try { win.YanjiNative.setVolumePaging(true) } catch { /* 壳太旧就当没有 */ }
  return () => {
    if (win.__yanjiVolumeKey !== handler) return   // 已经有别的页面接手了，别把它的也还掉
    delete win.__yanjiVolumeKey
    try { win.YanjiNative.setVolumePaging(false) } catch { /* 同上 */ }
  }
}
