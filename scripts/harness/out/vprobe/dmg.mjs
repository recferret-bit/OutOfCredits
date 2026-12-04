import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
const { vite, base } = await startPageServer(5391);
const b = await launchBrowser({ width: 1280, height: 820 });
await b.open(base + process.argv[2]);
await b.waitFor('!!(window.__term && window.__term.phase()==="play" && !window.__term.busy())', 30000, 'idle');
await b.evaluate('window.__term.submit("ls").then(() => true)'); const t0 = Date.now();
for (let i = 0; i < Number(process.argv[3] ?? 40); i++) {
  await sleep(1000);
  const s = await b.evaluate('(() => { const s = window.__game.snapshot(); return { hp: s.hp, types: [...new Set(window.__game.events().map((e) => e.type))].join(","), paused: window.__term.paused().join(",") }; })()');
  if (i % 5 === 0 || /DAMAGED|RESPAWN/.test(s.types)) console.log(Math.round((Date.now()-t0)/1000), JSON.stringify(s));
  if (/RESPAWN/.test(s.types)) break;
}
await b.close(); await vite.close();
