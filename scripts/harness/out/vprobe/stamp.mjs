import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
import { writeFileSync } from 'node:fs';
const { vite, base } = await startPageServer(5396);
const b = await launchBrowser({ width: 1280, height: 820 });
await b.open(base + '/play/chapter-01-kiroween/level-01-tutorial-awakening?nointro=1');
await b.waitFor('!!(window.__term && window.__term.phase()==="play" && !window.__term.busy())', 30000, 'idle');
await sleep(1500);
await b.evaluate('void window.__term.submit("ls"), true');
let best = null;
for (let i = 0; i < 14; i++) {
  const txt = await b.evaluate(`(document.getElementById('tutorial-card')||{}).innerText || ''`);
  const stamped = await b.evaluate("document.getElementById('tutorial-card')?.classList.contains('done') === true");
  const s = await b.send('Page.captureScreenshot', { format: 'png', clip: { x: 900, y: 80, width: 380, height: 420, scale: 1 } });
  if (stamped && !best && i >= 3) { best = Buffer.from(s.data, 'base64'); console.log('stamp seen at frame', i, JSON.stringify(txt.slice(0, 80))); }
  await sleep(100);
}
if (best) writeFileSync('scripts/harness/out/vprobe/stamp.png', best); else console.log('card never got the done class');
await b.close(); await vite.close();
