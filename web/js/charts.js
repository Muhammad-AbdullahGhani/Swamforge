// Small SVG charts drawn by hand: scales, axes, dots, lines, bars.
export const NS = 'http://www.w3.org/2000/svg';
export function el(tag, attrs = {}, parent) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.append(e); return e; }
export function frame(svg, pad = { l: 52, r: 16, t: 14, b: 30 }) {
  svg.innerHTML = ''; const w = svg.clientWidth || 600, h = svg.clientHeight || 300;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  return { w, h, pad, x0: pad.l, x1: w - pad.r, y0: h - pad.b, y1: pad.t };
}
export const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
export function nice(lo, hi, n = 4) { const step = Math.pow(10, Math.floor(Math.log10((hi - lo) / n || 1))), k = [1, 2, 2.5, 5, 10].find((m) => (hi - lo) / (m * step) <= n) * step; const out = []; for (let v = Math.ceil(lo / k) * k; v <= hi + 1e-9; v += k) out.push(+v.toFixed(6)); return out; }
export function axes(svg, f, xs, ys, fx = (v) => v, fy = (v) => v, sx, sy) {
  for (const v of ys) { el('line', { x1: f.x0, x2: f.x1, y1: sy(v), y2: sy(v), class: 'grid' }, svg); el('text', { x: f.x0 - 8, y: sy(v) + 4, 'text-anchor': 'end' }, svg).textContent = fy(v); }
  for (const v of xs) el('text', { x: sx(v), y: f.y0 + 20, 'text-anchor': 'middle' }, svg).textContent = fx(v);
  el('line', { x1: f.x0, x2: f.x1, y1: f.y0, y2: f.y0, class: 'ax' }, svg);
}
export function path(points) { return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''); }
export function step(points) { let d = ''; points.forEach(([x, y], i) => { d += i ? `H${x.toFixed(1)}V${y.toFixed(1)}` : `M${x.toFixed(1)},${y.toFixed(1)}`; }); return d; }
