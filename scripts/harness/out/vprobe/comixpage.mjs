import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
const { vite, base } = await startPageServer(5397);
const b = await launchBrowser({ width: 1280, height: 820 });
await b.open(base + '/comix.html');
await b.waitFor('!!document.querySelector(".comix-tile")', 20000, 'tiles');
await sleep(500);
console.log(JSON.stringify(await b.evaluate(`(() => ({
  nav: [...document.querySelectorAll('.hub-nav-links > *')].map((e) => e.tagName + ':' + e.textContent + (e.getAttribute('aria-current') ? ':current' : '') + (e.classList.contains('active') ? ':active' : '')),
  steam: document.querySelector('.hub-nav-links a[href="/?wishlist=1"]') ? 'link' : (document.querySelector('[data-open-waitlist]') ? 'button' : 'none'),
  tiles: [...document.querySelectorAll('.comix-tile')].map((t) => t.className + ' | ' + t.querySelector('h3').textContent + ' | links=' + t.querySelectorAll('a,button').length + ' | ' + (t.getAttribute('aria-disabled') ?? '')),
  progress: document.querySelector('.comix-tile-progress span')?.textContent,
  hrefs: [...document.querySelectorAll('.comix-tile.open a')].map((a) => a.getAttribute('href')),
}))()`), null, 1));
const s = await b.send('Page.captureScreenshot', { format: 'png' });
(await import('node:fs')).writeFileSync('scripts/harness/out/vprobe/comix-page.png', Buffer.from(s.data, 'base64'));
console.log('problems', b.problems);
await b.close(); await vite.close();
