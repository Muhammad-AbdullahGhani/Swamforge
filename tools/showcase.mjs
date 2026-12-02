// Records a walkthrough video of the app and saves screenshots. Needs the server on 8091. Usage: node tools/showcase.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const require = createRequire(new URL('../../poster-app/web/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const out = process.argv[2]; mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await c.newPage(); p.setDefaultTimeout(90000);
// frames straight from Chrome's screencast, stitched by the system ffmpeg afterwards
mkdirSync(`${out}/frames`, { recursive: true });
const cdp = await c.newCDPSession(p), frames = [];
cdp.on('Page.screencastFrame', async (f) => { const n = frames.length; writeFileSync(`${out}/frames/${String(n).padStart(5, '0')}.jpg`, Buffer.from(f.data, 'base64')); frames.push(f.metadata.timestamp); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
const wait = (ms) => p.waitForTimeout(ms), shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
const view = async (v) => { await p.click(`[data-view=${v}]`); await wait(900); };
const scroll = async (sel, to, ms = 2400) => { await p.evaluate(([s, y, ms]) => { const e = document.querySelector(s), y0 = e.scrollTop, t0 = performance.now(); const go = (t) => { const k = Math.min(1, (t - t0) / ms), q = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; e.scrollTop = y0 + (y - y0) * q; if (k < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); }, [sel, to, ms]); await wait(ms + 300); };

await p.goto('http://127.0.0.1:8091/app.html'); await p.waitForFunction(() => window.__s?.day);
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
// a normal day, the lunch rush and then the evening
await p.click('[data-speed="3"]'); await wait(5500); await shot('01-lunch-rush');
await p.click('[data-speed="1"]'); await p.evaluate(() => { window.__s.t = 455; }); await wait(6500); await shot('02-evening-normal');
// stadium night: the match ends at 20:30
await p.click('[data-kind=event]'); await p.waitForFunction(() => window.__s.day?.kind === 'event'); await p.evaluate(() => { window.__s.t = 560; }); await wait(7000); await shot('03-stadium-night');
// short-staffed: the coordinator puts the specialist on duty
await p.click('[data-kind=short]'); await p.waitForFunction(() => window.__s.day?.kind === 'short'); await p.evaluate(() => { window.__s.t = 470; }); await wait(6500); await shot('04-short-staffed');
// how it evolved
await view('evolution'); await shot('05-evolution'); await scroll('#evolution', 520); await p.locator('[data-why]').nth(1).click(); await p.waitForSelector('.why'); await wait(1600); await shot('06-specialists');
// results
await view('results'); await shot('07-results'); await scroll('#results', 640); await shot('08-results-table');
// a live run from scratch
await view('run'); await p.locator('#pop').fill('16'); await p.locator('#gens').fill('10'); await p.dispatchEvent('#gens', 'input'); await p.click('#start');
await p.waitForFunction(() => window.__live.hist.length >= 10 || /ended|Stopped/.test(document.querySelector('#live-note').textContent), null, { timeout: 180000 }); await wait(2500); await shot('09-live-run');
await view('watch'); await p.click('[data-kind=normal]'); await wait(2500);
await cdp.send('Page.stopScreencast'); await wait(300); await c.close(); await b.close();
// each frame shows until the next one arrived, so the video keeps real time
const NL = String.fromCharCode(10);
const list = frames.map((t, i) => `file 'frames/${String(i).padStart(5, '0')}.jpg'${NL}duration ${Math.max(0.01, (frames[i + 1] ?? t + 0.5) - t).toFixed(3)}`).join(NL) + `${NL}file 'frames/${String(frames.length - 1).padStart(5, '0')}.jpg'${NL}`;
writeFileSync(`${out}/frames.txt`, list);
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'frames.txt', '-vf', 'fps=30,scale=1440:-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'walkthrough.mp4'], { cwd: out, encoding: 'utf8' });
console.log(frames.length, 'frames over', (frames.at(-1) - frames[0]).toFixed(0), 's', r.stderr || 'video written');
