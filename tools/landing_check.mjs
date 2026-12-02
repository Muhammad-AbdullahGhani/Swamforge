// Screenshots of the landing page as a static site, desktop and phone. Usage: node tools/landing_check.mjs <url> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(new URL('../../poster-app/web/package.json', import.meta.url));
const { chromium, devices } = require('playwright-core');
const [U, out] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu'] });
let bad = 0; const ok = (n, v, i = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i); };
for (const [name, o] of [['d', { viewport: { width: 1440, height: 900 } }], ['p', (({ defaultBrowserType, ...d }) => d)(devices['Pixel 7'])]]) {
  const c = await b.newContext(o), p = await c.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(U); await p.waitForFunction(() => document.body.classList.contains('ready')); await p.waitForTimeout(2200);
  await p.screenshot({ path: `${out}/${name}-hero.png` });
  // walk down so every section reveals, then take the whole page
  const H = await p.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < H; y += 500) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(140); }
  await p.waitForTimeout(900); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
  ok(`${name} numbers filled in`, /\d+\.\d%/.test(await p.textContent('#big')) && /\d+%/.test(await p.textContent('#h-evo')));
  ok(`${name} live replay ticks`, /on time/.test(await p.textContent('#live-on')), await p.textContent('#live-on'));
  ok(`${name} demo link`, (await p.getAttribute('.ctas .pill', 'href')) === '/app.html');
  ok(`${name} no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${name} no page errors`, !errs.length, errs.slice(0, 3).join(' | '));
  if (name === 'd') { await p.goto(U.replace(/\/$/, '') + '/app.html'); await p.waitForFunction(() => window.__s?.day, null, { timeout: 30000 }); ok('d demo app loads from the landing site', true); }
  await c.close();
}
console.log(bad ? `${bad} problems` : 'all good'); await b.close(); process.exitCode = bad ? 1 : 0;
