import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
import { createHash } from 'node:crypto';
const { vite, base } = await startPageServer(5390);
const b = await launchBrowser({ width: 1280, height: 820 });
const events = [];
const hash = async () => { const s = await b.send('Page.captureScreenshot', { format: 'png' }); return createHash('sha1').update(s.data).digest('hex').slice(0, 10); };
const pre = `(() => { let a = 1995 >>> 0; Math.random = () => { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; try { localStorage.setItem('haunted.lab.stormOn','0'); } catch {} })();`;
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: pre });
const mode = process.argv[2] ?? 'virtual';
const t0 = Date.now();
if (mode === 'virtual') {
  await b.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  await b.open(base + '/play?nointro=1');
  // advance in chunks until the game booted
  for (let i = 0; i < 80; i++) {
    await b.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: 250 });
    await sleep(60);
    const ok = await b.evaluate('!!(window.__term && window.__game)').catch(() => false);
    if (ok) { console.log('booted after virtual', (i+1)*250, 'ms, real', Date.now()-t0); break; }
  }
} else {
  await b.open(base + '/play?nointro=1');
  await b.waitFor('!!(window.__term && window.__game)', 30000, 'boot');
  console.log('booted real', Date.now()-t0);
}
console.log('phase', await b.evaluate('window.__term.phase()+" busy="+window.__term.busy()').catch(e=>e.message));
const hs = [];
for (let i = 0; i < 6; i++) {
  if (mode === 'virtual') { await b.send('Emulation.setVirtualTimePolicy', { policy: 'advance', budget: 83 }); await sleep(80); } else await sleep(83);
  hs.push(await hash());
}
console.log('frames', hs.join(' '));
console.log('problems', b.problems.slice(0,5));
await b.close(); await vite.close();
