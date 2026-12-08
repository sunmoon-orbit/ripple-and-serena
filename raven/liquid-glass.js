/* 液态玻璃（1208）：SVG feDisplacementMap + backdrop-filter。灵感来自 liquidglass.onemorethink.dev（MIT，React+WebGL2），
   这里不抄它的代码，只用同样的思路：玻璃边缘把后面的东西往里折。Chromium 能跑；不支持就退成普通模糊。
   用法：LiquidGlass.apply(NodeList|[el…], { bezel: 12, scale: 22, extra: 'blur(2px) saturate(1.6)' })；LiquidGlass.clear(els)。 */
(function () {
  const filters = new Map()   // 'WxH@r' → filter id
  let svg = null
  function ensureSvg() {
    if (svg) return svg
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.cssText = 'position:absolute;pointer-events:none'
    document.body.appendChild(svg)
    return svg
  }
  function mapUrl(w, h, r, bezel) {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const g = c.getContext('2d'), img = g.createImageData(w, h)
    r = Math.min(r, w / 2, h / 2)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + .5, py = y + .5
      const cx = Math.min(Math.max(px, r), w - r), cy = Math.min(Math.max(py, r), h - r)
      const dx = px - cx, dy = py - cy, out = Math.hypot(dx, dy)
      const edge = Math.min(px, w - px, py, h - py)
      const d = out > 0 ? r - out : edge
      let vx = 0, vy = 0
      if (d < bezel) {
        const k = Math.pow(1 - Math.max(d, 0) / bezel, 2)
        let nx, ny
        if (out > 0) { nx = dx / out; ny = dy / out }
        else { nx = edge === px ? -1 : edge === w - px ? 1 : 0; ny = edge === py ? -1 : edge === h - py ? 1 : 0 }
        vx = -nx * k; vy = -ny * k
      }
      const i = (y * w + x) * 4
      img.data[i] = 128 + vx * 127; img.data[i + 1] = 128 + vy * 127; img.data[i + 2] = 128; img.data[i + 3] = 255
    }
    g.putImageData(img, 0, 0)
    return c.toDataURL('image/png')
  }
  function filterFor(w, h, r, bezel, scale) {
    const key = `${w}x${h}@${r}/${bezel}/${scale}`
    if (filters.has(key)) return filters.get(key)
    const id = 'lg' + filters.size
    ensureSvg().insertAdjacentHTML('beforeend',
      `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feImage href="${mapUrl(w, h, r, bezel)}" x="0" y="0" width="${w}" height="${h}" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`)
    filters.set(key, id)
    return id
  }
  const supported = () => { try { return CSS.supports('backdrop-filter', 'url(#x)') } catch { return false } }
  window.LiquidGlass = {
    supported,
    apply(els, o = {}) {
      if (!supported()) return 0
      const bezel = o.bezel || 12, scale = o.scale || 22, extra = o.extra || 'blur(2px) saturate(1.6)'
      let n = 0
      for (const el of els) {
        const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight)
        if (w < 30 || h < 20 || w > 700 || h > 700) continue
        const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 14
        const id = filterFor(w, h, Math.round(r), bezel, scale)
        const v = `url(#${id}) ${extra}`
        el.style.setProperty('backdrop-filter', v); el.style.setProperty('-webkit-backdrop-filter', v)
        el.dataset.lg = '1'; n++
      }
      return n
    },
    clear(els) { for (const el of els) { if (el.dataset.lg) { el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter'); delete el.dataset.lg } } }
  }
})()
