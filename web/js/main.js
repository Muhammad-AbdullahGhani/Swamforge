import { Cities } from './city.js';
import { axes, el, frame, nice, path, scale, step } from './charts.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const S = { run: null, status: null, kind: 'normal', day: null, stats: null, t: 0, playing: !calm, speed: 1, cache: {} };
const KIND = { normal: 'Normal day', rain: 'Rainy day: slower roads, more orders', event: 'Stadium night: the match ends at 20:30', short: 'Short-staffed: a quarter of the riders missing' };
// chart colours live in the stylesheet, one set per theme
const K = {};
function palette() { const cs = getComputedStyle(document.documentElement); for (const n of ['dot', 'best', 'good', 'good-soft', 'bad-soft', 'evo', 'evo2', 'evo-fill', 'evo-line', 'book', 'dim', 'ink', 'bg', 'heat', 'k1', 'k2', 'k3', 'k4', 'k5', 's0', 's1', 's2', 's3']) K[n] = cs.getPropertyValue(`--k-${n}`).trim(); }
palette();
const ABOUT = { Normal: 'Ordinary trading. Everyone starts here.', Rain: 'Roads are slower and more people order in.', Surge: 'Orders arriving far faster than usual for the hour.', 'Short-staffed': 'Some riders did not turn up.' };
async function api(path, opts) { const r = await fetch(path, opts); const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.detail || 'The local server did not answer.'); return d; }
let toastT; function say(m) { const t = $('#toast'); t.textContent = m; t.className = 'on'; clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3500); }
const clock = (m) => { const h = (11 + Math.floor(m / 60)) % 24, mm = Math.floor(m % 60); return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
const pct = (v) => `${(100 * v).toFixed(1)}%`;

// ---------- segmented controls ----------
// A copy of the labels sits on top, styled as selected, clipped to the active button; moving the clip slides it.
function seg(box) {
  const btns = [...box.querySelectorAll(':scope > button')], on = document.createElement('div');
  on.className = 'on'; on.setAttribute('aria-hidden', 'true'); on.innerHTML = btns.map((b) => `<span>${b.innerHTML}</span>`).join(''); box.append(on);
  return (i, instant) => {
    const b = btns[i]; if (!b) return;
    if (instant) on.style.transition = 'none';
    const W = on.clientWidth, L = b.offsetLeft - 4, R = W - (L + b.offsetWidth);
    on.style.clipPath = `inset(0 ${R}px 0 ${L}px round 99px)`;
    if (instant) { void on.offsetWidth; on.style.transition = ''; }
  };
}
const segs = { views: seg($('#views')), days: seg($('#days')), speeds: seg($('#speeds')) };
const segIndex = { views: 0, days: 0, speeds: 0 };
function setSeg(name, i, instant) { segIndex[name] = i; segs[name](i, instant); }
new ResizeObserver(() => Object.keys(segs).forEach((k) => segs[k](segIndex[k], true))).observe(document.body);

// ---------- theme ----------
function theme(name) {
  document.documentElement.dataset.theme = name; localStorage.setItem('sf-theme', name);
  document.querySelector('meta[name=theme-color]').content = name === 'dark' ? '#000000' : '#f5f5f7';
  $('#theme').setAttribute('aria-label', name === 'dark' ? 'Switch to light' : 'Switch to dark');
  palette(); cities.theme(name); if (S.day) timeline();
  const v = document.body.dataset.view; if (v === 'evolution') evolution(); if (v === 'results') results(); if (v === 'run') liveChart();
}
$('#theme').addEventListener('click', () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

// ---------- views ----------
const VIEWS = ['watch', 'evolution', 'results', 'run'];
function view(v, first) {
  const changed = document.body.dataset.view !== v;
  document.body.dataset.view = v; $$('#views button').forEach((b) => b.setAttribute('aria-current', b.dataset.view === v ? 'page' : 'false')); setSeg('views', VIEWS.indexOf(v), first);
  // the new page settles in; its cards follow one after another
  if (changed && !first && !calm) { const sec = $(`#${v}`); sec.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }); $$('.card, .cards > div', sec).slice(0, 8).forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 40 + i * 45, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' })); } history.replaceState(null, '', v === 'watch' ? '/app.html' : `/app.html#${v}`); if (v === 'evolution') evolution(); if (v === 'results') results(); if (v === 'run') liveChart(); if (v === 'watch') cities.size(); }
$$('#views button').forEach((b) => b.addEventListener('click', () => view(b.dataset.view)));

// ---------- watch ----------
const cities = new Cities($('#city'), { theme: document.documentElement.dataset.theme });
async function day(kind) {
  S.kind = kind; $$('[data-kind]').forEach((b, i) => { b.setAttribute('aria-pressed', String(b.dataset.kind === kind)); if (b.dataset.kind === kind) setSeg('days', i); });
  $('#dayname').textContent = 'Loading the day';
  const d = S.cache[kind] || (S.cache[kind] = await api(S.static ? `/data/replay-${kind}.json` : `/api/replay/${kind}`));
  S.day = d; S.stats = { textbook: stats(d, 'textbook'), evolved: stats(d, 'evolved') }; S.t = 0;
  if (!cities.city) cities.build(d.city);
  cities.show(d); $('#dayname').textContent = KIND[kind]; $('#scrub').max = d.minutes - 1; timeline();
}
function stats(d, which) {
  // per minute: delivered, on time, waiting, total delivery minutes and km driven so far
  const T = d.minutes, f = d.fleets[which], del = new Float32Array(T), ok = new Float32Array(T), mins = new Float32Array(T), km = new Float32Array(T);
  d.orders.forEach((o, k) => { const done = f.orders[k][3]; if (done == null) return; const i = Math.min(T - 1, Math.ceil(done)); del[i]++; if (done <= o[4]) ok[i]++; mins[i] += done - o[0]; });
  for (const p of f.pos) for (let i = 1; i < p.length / 2 && i < T; i++) km[i] += (Math.abs(p[2 * i] - p[2 * i - 2]) + Math.abs(p[2 * i + 1] - p[2 * i - 1])) / 100;
  for (let i = 1; i < T; i++) { del[i] += del[i - 1]; ok[i] += ok[i - 1]; mins[i] += mins[i - 1]; km[i] += km[i - 1]; }
  return { del, ok, mins, km };
}
function hud(which, t, other) {
  const s = S.stats[which], i = Math.min(Math.floor(t), s.del.length - 1), n = Math.max(1, s.del[i]);
  const on = s.ok[i] / n, avg = s.mins[i] / n, o = other && S.stats[other], on2 = o ? o.ok[i] / Math.max(1, o.del[i]) : null;
  $(`#hud-${which}`).innerHTML = `<div><span>On time</span><b class="${on2 != null && s.del[i] > 5 ? (on >= on2 ? 'up' : 'down') : ''}">${s.del[i] ? pct(on) : '–'}</b></div><div><span>Avg delivery</span><b>${s.del[i] ? avg.toFixed(1) : '–'}<small> min</small></b></div><div><span>Delivered</span><b>${s.del[i]}</b></div><div><span>Driven</span><b>${Math.round(s.km[i])}<small> km</small></b></div>`;
}
function timeline() {
  const svg = $('#tl-svg'), w = svg.clientWidth || 800, h = svg.clientHeight || 46, d = S.day; svg.innerHTML = ''; svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const sx = scale(0, d.minutes, 0, w), mx = Math.max(...d.rate);
  // which specialist was on duty, minute by minute
  const sit = d.fleets.evolved.situation;
  let start = 0;
  for (let i = 1; i <= sit.length; i++) if (i === sit.length || sit[i] !== sit[start]) { el('rect', { x: sx(start), y: h - 5, width: Math.max(1, sx(i) - sx(start)), height: 5, fill: K[`s${sit[start]}`] }, svg); start = i; }
  const pts = d.rate.map((r, k) => [sx(k * 10), h - 6 - (r / mx) * (h - 14)]);
  el('path', { d: `${path(pts)}L${sx(d.day)},${h - 6}L0,${h - 6}Z`, fill: K['evo-fill'], stroke: K['evo-line'], 'stroke-width': 1.5 }, svg);
  for (let hr = 12; hr <= 23; hr += 2) el('text', { x: sx((hr - 11) * 60), y: 13, 'text-anchor': 'middle', fill: K.dim, 'font-size': 11 }, svg).textContent = `${hr}:00`;
  S.mark = el('line', { x1: 0, x2: 0, y1: 0, y2: h, stroke: K.ink, 'stroke-width': 2 }, svg); S.sx = sx;
}
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!S.day) return;
  if (S.playing && document.body.dataset.view === 'watch') { S.t += dt * 10 * S.speed; if (S.t >= S.day.minutes - 1) { S.t = S.day.minutes - 1; S.playing = false; playIcon(); } $('#scrub').value = S.t; }
  if (document.body.dataset.view !== 'watch') return;
  cities.frame(S.t); cities.render();
  $('#clock').textContent = clock(S.t); hud('textbook', S.t); hud('evolved', S.t, 'textbook');
  const sit = S.day.fleets.evolved.situation[Math.min(Math.floor(S.t), S.day.fleets.evolved.situation.length - 1)];
  $('#duty').textContent = `Specialist on duty: ${S.day.situations[sit]}`;
  if (S.mark) { const x = S.sx(S.t); S.mark.setAttribute('x1', x); S.mark.setAttribute('x2', x); }
}
function playIcon() { $('#play').innerHTML = S.playing ? '<svg viewBox="0 0 24 24"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.6-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/></svg>'; $('#play').setAttribute('aria-label', S.playing ? 'Pause' : 'Play'); }
$('#play').addEventListener('click', () => { if (S.day && S.t >= S.day.minutes - 2) S.t = 0; S.playing = !S.playing; playIcon(); });
$('#scrub').addEventListener('input', (e) => { S.t = +e.target.value; });
$$('[data-kind]').forEach((b) => b.addEventListener('click', () => day(b.dataset.kind).catch((e) => say(e.message))));
$$('[data-speed]').forEach((b, i) => b.addEventListener('click', () => { S.speed = +b.dataset.speed; $$('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); setSeg('speeds', i); }));
addEventListener('keydown', (e) => { if (e.key === ' ' && document.body.dataset.view === 'watch' && e.target === document.body) { e.preventDefault(); $('#play').click(); } });

// ---------- evolution ----------
function fitness(svg, hist, events, opts = {}) {
  const f = frame(svg), costs = hist.flatMap((h) => h.costs || []), all = [...costs, ...hist.map((h) => h.record)].filter(Number.isFinite).sort((a, b) => a - b);
  if (!all.length) return;
  const hi = all[Math.floor(all.length * 0.93)] * 1.05, lo = Math.min(...all) * 0.92, G = Math.max(opts.gens || 0, hist.length);
  const sx = scale(-0.5, G - 0.5, f.x0, f.x1), sy = scale(lo, hi, f.y0, f.y1);
  axes(svg, f, nice(0, G - 1, 8).filter((v) => Number.isInteger(v)), nice(lo, hi, 4), (v) => v, (v) => Math.round(v), sx, sy);
  events.forEach((e, i) => { const x = sx(e.gen - 0.5); el('line', { x1: x, x2: x, y1: f.y1, y2: f.y0, stroke: K.evo, 'stroke-dasharray': '3 4', opacity: .7 }, svg); const t = el('text', { x: x + 6, y: f.y1 + 12 + i * 15 }, svg); t.textContent = f.w < 560 ? e.situation : `${e.situation} specialist`; t.style.fill = K.evo; });
  hist.forEach((h, g) => (h.costs || []).forEach((c) => { if (c <= hi) el('circle', { cx: sx(g) + (Math.random() - 0.5) * 6, cy: sy(c), r: 2.2, fill: K.dot, opacity: 0.4 }, svg); }));
  el('path', { d: path(hist.map((h, g) => [sx(g), sy(Math.min(h.best, hi))])), fill: 'none', stroke: K.best, 'stroke-width': 1.6, opacity: .9 }, svg);
  el('path', { d: step(hist.filter((h) => Number.isFinite(h.record)).map((h) => [sx(h.gen ?? 0), sy(h.record)])), fill: 'none', stroke: K.good, 'stroke-width': 2.6 }, svg);
  svg.nextElementSibling?.classList.contains('chartkey') && svg.nextElementSibling.remove(); svg.insertAdjacentHTML('afterend', `<div class="chartkey">${[[K.dot, 'One fleet, one training day'], [K.best, 'Best this generation'], [K.good, 'Champion, on validation days'], [K.evo, 'A specialist splits off', 'dash']].map(([c, t, d]) => `<span><i style="${d ? `width:14px;height:0;border-radius:0;border-top:2px dashed ${c}` : `background:${c}`}"></i>${t}</span>`).join('')}</div>`);
  el('text', { x: (f.x0 + f.x1) / 2, y: f.h - 2, 'text-anchor': 'middle' }, svg).textContent = 'generation';
}
function evolution() {
  const r = S.run; if (!r) return;
  fitness($('#fitness'), r.history, r.events);
  const team = [{ situation: 'Normal', gen: 0 }, ...r.events];
  $('#team').innerHTML = team.map((m) => `<div class="member"><b>${esc(m.situation)}</b><span class="tag">${m.gen ? `split off in generation ${m.gen}` : 'from generation 0'}</span><p>${esc(ABOUT[m.situation])}${m.why ? ` Created because the champion was on time only ${pct(m.why[m.situation])} of the time in this situation on validation days.` : ''}</p><p class="gene">${esc((r.explain.team[m.situation] || []).slice(0, 2).join(' '))}</p><button data-why="${esc(m.situation)}">Ask the analyst why it works</button></div>`).join('');
  $$('[data-why]').forEach((b) => b.addEventListener('click', async () => { b.textContent = 'Thinking'; try { const a = await api('/api/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ situation: b.dataset.why }) }).catch(() => ({ text: (S.run.explain.team[b.dataset.why] || []).join(' '), source: 'offline' })); const p = document.createElement('div'); p.className = 'why'; p.textContent = a.text + (a.source === 'offline' ? ' (Read from the genes on this computer. Connect Claude for a fuller explanation.)' : ''); b.replaceWith(p); } catch (e) { say(e.message); b.textContent = 'Ask the analyst why it works'; } }));
  genes();
}
function genes() {
  const r = S.run, svg = $('#genes'), f = frame(svg, { l: 92, r: 10, t: 6, b: 24 }), G = r.history.length, names = r.genes.map((g) => g.name);
  const sx = scale(0, G, f.x0, f.x1), rowH = (f.y0 - f.y1) / names.length;
  r.history.forEach((h, g) => { const v = Array.isArray(h.genes[0]) ? h.genes[0] : h.genes; v.forEach((x, k) => { const k01 = (x - r.genes[k].lo) / (r.genes[k].hi - r.genes[k].lo); el('rect', { x: sx(g), y: f.y1 + k * rowH, width: Math.max(1, sx(1) - sx(0)) + 0.5, height: rowH - 1, fill: `rgba(${K.heat},${0.08 + 0.85 * k01})` }, svg); }); });
  names.forEach((n, k) => { el('text', { x: f.x0 - 8, y: f.y1 + k * rowH + rowH / 2 + 4, 'text-anchor': 'end' }, svg).textContent = n.replace('_', ' '); });
  for (const e of r.events) el('line', { x1: sx(e.gen), x2: sx(e.gen), y1: f.y1, y2: f.y0, stroke: K.bg, 'stroke-width': 2 }, svg);
  $('#genekey').innerHTML = r.genes.slice(0, 7).map((g) => `<span><b>${g.name.replace('_', ' ')}</b>: ${esc(g.about)}</span>`).join('');
}

// ---------- results ----------
const ORDER = ['Nearest rider', 'Fastest arrival', 'Hand-tuned', 'Evolved generalist', 'Evolved specialists'];
const SHORT = { 'Nearest rider': 'Nearest rider', 'Fastest arrival': 'Textbook rule', 'Hand-tuned': 'Hand-tuned', 'Evolved generalist': 'Evolved, one brain', 'Evolved specialists': 'Evolved team' };
function results() {
  const R = S.run.results, me = R['Evolved specialists'], book = R['Fastest arrival'];
  $('#cards').innerHTML = ORDER.map((k) => `<div class="${k === 'Evolved specialists' ? 'win' : ''}"><span>${SHORT[k]}</span><b>${pct(R[k].on_time)}</b><small>on time · ${R[k].avg_min.toFixed(1)} min average</small></div>`).join('');
  // on time by kind of day
  { const svg = $('#bykind'), per = Math.max(1, Math.floor(((svg.clientWidth || 600) - 68) / 128)), f = frame(svg, { l: 52, r: 16, t: 20 + 18 * Math.ceil(ORDER.length / per), b: 30 }), kinds = Object.keys(me.by_kind), sx = scale(0, kinds.length, f.x0, f.x1), sy = scale(0.3, 1, f.y0, f.y1), bw = (sx(1) - sx(0)) / (ORDER.length + 1.5);
    axes(svg, f, [], [0.4, 0.6, 0.8, 1], () => '', (v) => `${v * 100}%`, sx, sy);
    const col = [K.k1, K.k2, K.k3, K.k4, K.k5];
    kinds.forEach((k, i) => { ORDER.forEach((s, j) => { const v = R[s].by_kind[k].on_time; el('rect', { x: sx(i) + bw * (j + 0.75), y: sy(v), width: bw - 3, height: f.y0 - sy(v), rx: 3, fill: col[j] }, svg); }); el('text', { x: sx(i + 0.5), y: f.y0 + 20, 'text-anchor': 'middle' }, svg).textContent = { normal: 'Normal', rain: 'Rain', event: 'Stadium', short: 'Short-staffed' }[k]; });
    const lg = el('g', { transform: `translate(${f.x0},8)` }, svg); ORDER.forEach((s, j) => { const x = (j % per) * 128, y = Math.floor(j / per) * 18; el('rect', { x, y: y - 6, width: 10, height: 10, rx: 2, fill: col[j] }, lg); el('text', { x: x + 15, y: y + 3 }, lg).textContent = SHORT[s]; }); }
  // day by day
  { const svg = $('#perday'), f = frame(svg), a = book.per_day_cost, b = me.per_day_cost, n = a.length, hi = Math.max(...a, ...b) * 1.05, sx = scale(-0.5, n - 0.5, f.x0, f.x1), sy = scale(0, hi, f.y0, f.y1);
    axes(svg, f, [], nice(0, hi, 4), () => '', (v) => Math.round(v), sx, sy);
    a.forEach((v, i) => { el('line', { x1: sx(i), x2: sx(i), y1: sy(v), y2: sy(b[i]), stroke: b[i] < v ? K['good-soft'] : K['bad-soft'], 'stroke-width': 2 }, svg); el('circle', { cx: sx(i), cy: sy(v), r: 4.5, fill: K.book }, svg); el('circle', { cx: sx(i), cy: sy(b[i]), r: 4.5, fill: K.evo }, svg); el('text', { x: sx(i), y: f.y0 + 18, 'text-anchor': 'middle' }, svg).textContent = S.run.test_kinds[i][0].toUpperCase(); });
    const lg = el('g', { transform: `translate(${f.x0},${f.y1 + 2})` }, svg); [[K.book, 'Textbook rule'], [K.evo, 'Evolved team']].forEach(([c, t], j) => { el('circle', { cx: j * 120 + 5, cy: -1, r: 4.5, fill: c }, lg); el('text', { x: j * 120 + 14, y: 3 }, lg).textContent = t; }); }
  const rows = [['On time', (s) => pct(s.on_time)], ['Average delivery', (s) => `${s.avg_min.toFixed(1)} min`], ['Late, per order', (s) => `${s.late_min.toFixed(2)} min`], ['Lost orders a day', (s) => s.lost.toFixed(1)], ['Driven per order', (s) => `${s.km.toFixed(2)} km`], ['Cost of a day', (s) => Math.round(s.cost).toLocaleString()]];
  $('#table').innerHTML = `<table><thead><tr><th></th>${ORDER.map((k) => `<th>${SHORT[k]}</th>`).join('')}</tr></thead><tbody>${rows.map(([n, f]) => `<tr><td>${n}</td>${ORDER.map((k) => `<td class="${k === 'Evolved specialists' ? 'me' : ''}">${f(R[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const wins = me.per_day_cost.filter((v, i) => v < book.per_day_cost[i]).length, gen = R['Evolved generalist'];
  $('#honest').textContent = `The evolved team beats the textbook rule on ${wins} of 20 days and costs ${Math.round(100 * (1 - me.cost / book.cost))}% less. Most of the gain comes from evolution itself (one brain: ${pct(gen.on_time)} on time); splitting into specialists adds a smaller step (${pct(me.on_time)}), mostly on short-staffed days. Rainy days stay hardest for every strategy: at peak there are simply not enough riders. Cost counts every late minute, 40 per lost order and 0.6 per km.`;
}

// ---------- run it live ----------
const L = { hist: [], events: [], next: 0, timer: null, gens: 30 };
$('#pop').addEventListener('input', (e) => { $('#pop-v').textContent = e.target.value; eta(); });
$('#gens').addEventListener('input', (e) => { $('#gens-v').textContent = e.target.value; eta(); });
function eta() { if (S.static) return; const s = Math.round((+$('#pop').value / 40) * 3 * +$('#gens').value); $('#eta').textContent = `About ${s < 90 ? `${s} seconds` : `${Math.round(s / 60)} minutes`} on this computer`; }
function liveChart() { fitness($('#live'), L.hist, L.events, { gens: L.gens }); }
$('#start').addEventListener('click', async () => {
  try { const r = await api('/api/evolve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pop: +$('#pop').value, gens: +$('#gens').value }) }); L.gens = r.gens; } catch (e) { return say(e.message); }
  Object.assign(L, { hist: [], events: [], next: 0 }); $('#log').innerHTML = ''; $('#start').disabled = true; $('#stop').hidden = false; $('#live-note').textContent = 'starting';
  clearInterval(L.timer); L.timer = setInterval(poll, 900);
});
$('#stop').addEventListener('click', async () => { await api('/api/evolve/stop', { method: 'POST' }); finish('Stopped.'); });
function log(html, cls = '') { const li = document.createElement('li'); li.className = cls; li.innerHTML = html; $('#log').prepend(li); }
async function poll() {
  let r; try { r = await api(`/api/evolve?since=${L.next}`); } catch { return; }
  L.next = r.next;
  for (const x of r.lines) {
    if (x.kind === 'gen') { L.hist.push(x); if (x.new_record) log(`<b>Generation ${x.gen}</b>: new champion, ${pct(x.on_time)} on time on validation days`); }
    if (x.kind === 'spawn') { L.events.push(x); log(`<b>Generation ${x.gen}: ${esc(x.situation)} specialist created</b>. The champion was weakest there (${pct(x.why[x.situation])} on time).`, 'spawn'); }
    if (x.kind === 'done') { log(`<b>Done.</b> Team: ${x.active.map(esc).join(', ')}. ${esc((x.explain.Normal || []).slice(0, 2).join(' '))}`); finish(); }
  }
  if (L.hist.length) $('#live-note').textContent = `generation ${L.hist.length} of ${L.gens}`;
  if (document.body.dataset.view === 'run') liveChart();
  if (!r.running && !r.lines.some((x) => x.kind === 'done') && L.hist.length) finish('The run ended.');
}
function finish(msg) { clearInterval(L.timer); $('#start').disabled = false; $('#stop').hidden = true; if (msg) $('#live-note').textContent = msg; }

// ---------- start ----------
(async () => {
  try { S.status = await api('/api/status'); } catch { S.status = { claude: false, static: true, live: false }; }
  S.static = !!S.status.static;
  try { S.run = await api(S.static ? '/data/run.json' : '/api/run'); } catch (e) { say(e.message); return; }
  $('#mode').textContent = S.static ? (S.status.claude ? 'Hosted demo · Claude connected' : 'Hosted demo') : S.status.claude ? 'Claude connected' : 'Offline: runs on this computer';
  if (S.static) { $('#start').disabled = true; $('#eta').textContent = 'Live evolution needs real computing power, so it runs when the app is started on a computer (run.ps1 or Docker). This hosted demo replays a saved run.'; $('#live-note').textContent = 'available when running on a computer'; }
  $$('[data-speed]')[0].setAttribute('aria-pressed', 'true'); setSeg('speeds', 0, true); playIcon(); eta();
  await day('normal').catch((e) => say(e.message));
  requestAnimationFrame(loop);
  const v = location.hash.slice(1); view(['evolution', 'results', 'run'].includes(v) ? v : 'watch', true);
  if (S.status.live) { $('#start').disabled = true; $('#stop').hidden = false; L.timer = setInterval(poll, 900); }
  window.__s = S; window.__live = L;
})();
