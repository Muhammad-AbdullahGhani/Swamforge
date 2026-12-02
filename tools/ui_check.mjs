// Walks through every view in real Chrome and takes screenshots. Needs the server on 8091. Usage: node tools/ui_check.mjs <outDir> [live]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(new URL('../../poster-app/web/package.json', import.meta.url));
const { chromium, devices } = require('playwright-core');
const out = process.argv[2] || 'shots', U = 'http://127.0.0.1:8091/app.html'; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
let bad = 0; const ok = (n, v, i = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i); };
for (const [name, o] of [['d', { viewport: { width: 1440, height: 900 } }], ['p', (({ defaultBrowserType, ...d }) => d)(devices['Pixel 7'])]]) {
  const c = await b.newContext(o), p = await c.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); p.setDefaultTimeout(60000);
  const shot = (n) => p.screenshot({ path: `${out}/${name}-${n}.png` });
  await p.goto(U); await p.waitForFunction(() => window.__s?.day, null, { timeout: 60000 }); await p.waitForTimeout(1500); await shot('1start');
  await p.evaluate(() => { window.__s.t = 540; }); await p.waitForTimeout(700); await shot('2evening');
  const h = await p.evaluate(() => [document.querySelector('#hud-textbook').textContent, document.querySelector('#hud-evolved').textContent]); console.log('   hud:', h.join(' || '));
  ok(`${name} both fleets show numbers`, h.every((x) => /\d+\.\d%/.test(x)));
  for (const k of ['rain', 'event', 'short']) { await p.click(`[data-kind=${k}]`); await p.waitForFunction((k) => window.__s.day?.kind === k, k); await p.evaluate(() => { window.__s.t = 560; }); await p.waitForTimeout(700); if (name === 'd' || k === 'event') await shot(`3${k}`); }
  ok(`${name} specialist label follows the day`, /Short-staffed/.test(await p.textContent('#duty')), await p.textContent('#duty'));
  await p.click('[data-view=evolution]'); await p.waitForTimeout(600); await shot('4evolution');
  await p.locator('[data-why]').first().click(); await p.waitForSelector('.why'); ok(`${name} analyst answers`, (await p.textContent('.why')).length > 40);
  await p.click('[data-view=results]'); await p.waitForTimeout(500); await shot('5results'); ok(`${name} results table`, /Evolved team/.test(await p.textContent('#table')));
  if (name === 'd' && process.argv[3] === 'live') {
    await p.click('[data-view=run]'); await p.locator('#gens').fill('10'); await p.locator('#pop').fill('16'); await p.click('#start');
    await p.waitForFunction(() => window.__live.hist.length >= 10 || /ended|Stopped/.test(document.querySelector('#live-note').textContent), null, { timeout: 120000 }); await p.waitForTimeout(2500); await shot('6live');
    ok(`${name} live evolution runs and finishes`, (await p.evaluate(() => window.__live.hist.length)) >= 10 && /Done/.test(await p.textContent('#log')), await p.textContent('#live-note'));
  }
  ok(`${name} no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${name} no page errors`, !errs.length, errs.slice(0, 3).join(' | '));
  await c.close();
}
console.log(bad ? `${bad} problems` : 'all good'); await b.close(); process.exitCode = bad ? 1 : 0;
