import { Cities } from './city.js';
import { axes, el, frame, nice, path, scale, step } from './charts.js';

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (v) => `${(100 * v).toFixed(1)}%`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ABOUT = { Normal: 'Ordinary trading. Every fleet starts here, and this brain covers whatever has no specialist.', Rain: 'Slower roads and more orders. Created first: rain was where the champion did worst.', 'Short-staffed': 'A quarter of the riders did not turn up. The team leans on the riders it has.', Surge: 'Orders arriving far faster than usual for the hour, like after a match.' };

// reveal sections as they arrive
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -12% 0px' });
$$('.reveal').forEach((x) => io.observe(x));

// the four calls open one at a time
$$('.calls li').forEach((li, i) => {
  li.tabIndex = 0; li.setAttribute('role', 'button');
  const open = () => $$('.calls li').forEach((o) => { o.classList.toggle('open', o === li); o.setAttribute('aria-expanded', String(o === li)); });
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  if (i === 0) open(); else li.setAttribute('aria-expanded', 'false');
});

$('#copy').addEventListener('click', async (e) => { try { await navigator.clipboard.writeText($('#cmd').textContent); const l = e.currentTarget.querySelector('span'); l.textContent = 'Copied'; setTimeout(() => (l.textContent = 'Copy'), 1600); } catch { e.currentTarget.querySelector('span').textContent = 'Select and copy'; } });

const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });

(async () => {
  const [run, day] = await Promise.all([get('/data/run.json'), get('/data/replay-normal.json')]);
  const R = run.results, me = R['Evolved specialists'], book = R['Fastest arrival'];
  $('#h-evo').textContent = $('#fig-evo').textContent = `${Math.round(100 * me.on_time)}%`; $('#h-book').textContent = $('#fig-book').textContent = `${Math.round(100 * book.on_time)}%`;

  // hero: the evolved team playing a normal day, slowly circling the city
  const city = new Cities($('#hero'), { single: true, theme: 'dark' });
  const aim = () => { const wide = innerWidth > 760; city.radius = wide ? 10.8 : 15; city.height = wide ? 8.2 : 12; city.fov = wide ? 28 : 34; city.lookY = wide ? -0.35 : -0.2; };
  aim(); addEventListener('resize', aim);
  city.build(day.city); city.show(day);
  const f = day.fleets.evolved, T = day.minutes, del = new Float32Array(T), ok = new Float32Array(T);
  day.orders.forEach((o, k) => { const d = f.orders[k][3]; if (d == null) return; const i = Math.min(T - 1, Math.ceil(d)); del[i]++; if (d <= o[4]) ok[i]++; });
  for (let i = 1; i < T; i++) { del[i] += del[i - 1]; ok[i] += ok[i - 1]; }
  let t = 520, last = performance.now(), visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe($('#hero'));
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!visible || document.hidden) return;
    t += calm ? 0 : dt * 6; if (t > T - 30) t = 420;
    city.frame(t); city.render(calm ? 0 : now / 60000);
    const i = Math.floor(t), h = (11 + Math.floor(t / 60)) % 24;
    $('#live-t').textContent = `${String(h).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    $('#live-on').textContent = del[i] ? `${Math.round((100 * ok[i]) / del[i])}% on time` : '';
  };
  city.frame(t); city.render(0);
  requestAnimationFrame(() => document.body.classList.add('ready'));

  // a closer look beside the four calls, drawn only while it is on screen
  const near = new Cities($('#closeup'), { single: true, theme: 'dark' });
  Object.assign(near, { radius: 6.4, height: 5.2, fov: 32, lookY: 0 });
  near.build(day.city); near.show(day);
  let nt = 540, nl = performance.now(), seen = false;
  new IntersectionObserver(([e]) => (seen = e.isIntersecting)).observe($('#closeup'));
  const closer = (now) => {
    requestAnimationFrame(closer);
    const dt = Math.min(0.1, (now - nl) / 1000); nl = now;
    if (!seen || document.hidden) return;
    nt += calm ? 0 : dt * 3; if (nt > T - 30) nt = 420;
    near.frame(nt); near.render(calm ? 0.5 : 0.5 + now / 90000);
  };
  requestAnimationFrame(closer);
  requestAnimationFrame(loop);

  // the run, generation by generation
  const svg = $('#fit'), fr = frame(svg), hist = run.history, costs = hist.flatMap((x) => x.costs).sort((a, b) => a - b);
  const hi = costs[Math.floor(costs.length * 0.93)] * 1.05, lo = Math.min(...hist.map((x) => x.record)) * 0.9;
  const sx = scale(-0.5, hist.length - 0.5, fr.x0, fr.x1), sy = scale(lo, hi, fr.y0, fr.y1);
  axes(svg, fr, nice(0, hist.length - 1, 7).filter(Number.isInteger), nice(lo, hi, 4), (v) => v, (v) => Math.round(v), sx, sy);
  hist.forEach((x, g) => x.costs.forEach((c, k) => { if (c <= hi) el('circle', { cx: sx(g) + ((k * 7919) % 11 - 5) * 0.6, cy: sy(c), r: 2, fill: '#636366', opacity: 0.4 }, svg); }));
  run.events.forEach((e, i) => { const x = sx(e.gen - 0.5); el('line', { x1: x, x2: x, y1: fr.y1, y2: fr.y0, stroke: '#ffb454', 'stroke-dasharray': '3 4', opacity: .7 }, svg); const tx = el('text', { x: x + 6, y: fr.y1 + 12 + i * 15 }, svg); tx.textContent = `${e.situation} specialist`; tx.style.fill = '#ffb454'; });
  el('path', { d: step(hist.map((x) => [sx(x.gen), sy(x.record)])), fill: 'none', stroke: '#30d158', 'stroke-width': 2.8 }, svg);
  el('text', { x: (fr.x0 + fr.x1) / 2, y: fr.h - 2, 'text-anchor': 'middle' }, svg).textContent = 'generation';
  void path;

  // the team
  const team = [{ situation: 'Normal', gen: 0 }, ...run.events];
  $('#members').innerHTML = team.map((m) => `<div><small>${m.gen ? `generation ${m.gen}` : 'from the start'}</small><b>${esc(m.situation)}</b><p>${esc(ABOUT[m.situation] || '')}${m.why ? ` When it split off, the champion was on time ${pct(m.why[m.situation])} of the time here.` : ''}</p></div>`).join('');

  // results
  const wins = me.per_day_cost.filter((v, i) => v < book.per_day_cost[i]).length;
  const lostBook = book.lost, lostMe = me.lost;
  $('#big').innerHTML = `<div class="hero-num"><span>Orders on time, evolved team</span><b>${pct(me.on_time)}</b><div><div class="bar"><i style="width:${100 * book.on_time}%;background:#636366"></i></div><span style="display:block;margin:8px 0 14px;font-size:14px"><s>Textbook rule ${pct(book.on_time)}</s></span><div class="bar"><i style="width:${100 * me.on_time}%;background:#ffb454"></i></div></div></div>`
    + `<div><span>Average delivery</span><b>${me.avg_min.toFixed(1)}<small style="font-size:.45em;color:var(--dim)"> min</small></b><span><s>was ${book.avg_min.toFixed(1)} min</s></span></div>`
    + `<div><span>Driving per order</span><b>${Math.round(100 * (1 - me.km / book.km))}%<small style="font-size:.45em;color:var(--dim)"> less</small></b><span><s>${book.km.toFixed(2)} → ${me.km.toFixed(2)} km</s></span></div>`
    + `<div><span>Test days won</span><b>${wins}<small style="font-size:.45em;color:var(--dim)"> of 20</small></b><span><s>same orders, same riders</s></span></div>`
    + `<div><span>Lost orders a day</span><b>${lostMe.toFixed(1)}</b><span><s>textbook rule ${lostBook.toFixed(1)}</s></span></div>`;
  const ORDER = ['Nearest rider', 'Fastest arrival', 'Hand-tuned', 'Evolved generalist', 'Evolved specialists'], SHORT = { 'Nearest rider': 'Nearest rider', 'Fastest arrival': 'Textbook rule', 'Hand-tuned': 'Hand-tuned', 'Evolved generalist': 'Evolved, one brain', 'Evolved specialists': 'Evolved team' };
  { const s2 = $('#kinds'), per = Math.max(1, Math.floor(((s2.clientWidth || 600) - 68) / 128)), f2 = frame(s2, { l: 52, r: 16, t: 20 + 18 * Math.ceil(ORDER.length / per), b: 30 }), kinds = Object.keys(me.by_kind), x = scale(0, kinds.length, f2.x0, f2.x1), y = scale(0.3, 1, f2.y0, f2.y1), bw = (x(1) - x(0)) / (ORDER.length + 1.5), col = ['#3a3a3c', '#545458', '#76767b', '#a1a1a6', '#ffb454'];
    axes(s2, f2, [], [0.4, 0.6, 0.8, 1], () => '', (v) => `${v * 100}%`, x, y);
    kinds.forEach((k, i) => { ORDER.forEach((s, j) => { const v = R[s].by_kind[k].on_time; el('rect', { x: x(i) + bw * (j + 0.75), y: y(v), width: bw - 3, height: f2.y0 - y(v), rx: 3, fill: col[j] }, s2); }); el('text', { x: x(i + 0.5), y: f2.y0 + 20, 'text-anchor': 'middle' }, s2).textContent = { normal: 'Normal', rain: 'Rain', event: 'Stadium night', short: 'Short-staffed' }[k]; });
    const lg = el('g', { transform: `translate(${f2.x0},8)` }, s2); ORDER.forEach((s, j) => { const x = (j % per) * 128, y = Math.floor(j / per) * 18; el('rect', { x, y: y - 6, width: 10, height: 10, rx: 2, fill: col[j] }, lg); el('text', { x: x + 15, y: y + 3 }, lg).textContent = SHORT[s]; }); }
  $('#honest').textContent = `Most of the gain comes from evolution itself (one brain: ${pct(R['Evolved generalist'].on_time)} on time). Splitting into specialists adds a smaller step, mostly on short-staffed days. Rain stays hardest for every strategy: at the evening peak there are simply not enough riders. A hand-tuned version of the same brain reaches ${pct(R['Hand-tuned'].on_time)}, so the improvement is not just the brain's design.`;
})().catch(() => { document.body.classList.add('ready'); });
