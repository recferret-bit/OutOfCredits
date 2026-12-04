import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
const { vite, base } = await startPageServer(5395);
for (const delay of [0, 2500]) {
  const b = await launchBrowser({ width: 1280, height: 820 });
  if (delay) {
    await b.send('Fetch.enable', { patterns: [{ urlPattern: '*.woff2' }] });
    b.on((m) => { if (m.method === 'Fetch.requestPaused') setTimeout(() => b.send('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {}), delay); });
  }
  await b.open(base + '/play/chapter-01-kiroween/level-04-hub-model-one?nointro=1');
  await b.waitFor('!!(window.__term && window.__term.phase()==="play" && !window.__term.busy())', 30000, 'idle');
  await sleep(delay + 2000);
  console.log('font delay', delay, JSON.stringify(await b.evaluate(`(() => { const r = document.querySelector('.xterm-rows'); const row = r && r.firstElementChild; return { rows: r ? r.children.length : 0, rowH: row ? Math.round(row.getBoundingClientRect().height * 100) / 100 : 0, fontOk: document.fonts.check('13px "IBM Plex Mono"') }; })()`)));
  await b.close();
}
await vite.close();
