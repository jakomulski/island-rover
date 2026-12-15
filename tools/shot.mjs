// Headless smoke test: node tools/shot.mjs <outDir> [#hash] [WxH] [touch]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const [out, hash = '#debug', size = '1280x720', touch] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(readFileSync(new URL('../dist/index.html', import.meta.url))); }).listen(0);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] });
const p = await b.newPage({ viewport: { width, height }, hasTouch: !!touch, isMobile: !!touch });
p.on('console', m => { if (m.type() !== 'debug') console.log('[' + m.type() + ']', m.text().slice(0, 160)); });
p.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 400)));
await p.goto(`http://localhost:${srv.address().port}/${hash}`);
await p.waitForFunction(() => window.__started || /can.t start/.test(document.body.innerText), null, { timeout: 90000 });
await p.waitForTimeout(2500); await p.screenshot({ path: out + '/menu.png' });
if (await p.evaluate(() => !!window.__game)) {
  await p.evaluate(() => window.__game.drive()); await p.waitForTimeout(600);
  const st = () => p.evaluate(() => { const g = window.__game, c = g.car, n = c.node.position; return { pos: [n.x, n.y, n.z].map(v => +v.toFixed(2)), kmh: +(c.speed * 3.6).toFixed(0), yaw: +c.yaw.toFixed(2), wheels: c.grounded, found: g.found, mode: g.mode, fps: document.getElementById('fps').textContent }; });
  console.log('rest', JSON.stringify(await st()));
  await p.keyboard.down('ArrowUp'); await p.waitForTimeout(1500); console.log('go', JSON.stringify(await st())); await p.screenshot({ path: out + '/drive.png' });
  await p.keyboard.down('ArrowRight'); await p.waitForTimeout(1200); console.log('right', JSON.stringify(await st())); await p.keyboard.up('ArrowRight');
  await p.waitForTimeout(3000); console.log('on', JSON.stringify(await st())); await p.screenshot({ path: out + '/drive2.png' });
}
console.log(await p.evaluate(() => document.getElementById('stats').innerText.replace(/\n/g, ' ')));
await b.close(); srv.close();
