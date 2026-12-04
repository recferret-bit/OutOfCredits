import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { captureScreen } from '../../lib/visual-capture.mjs';
const srv = createServer((q, r) => { const f = q.url.startsWith('/fonts/') ? 'public' + q.url : q.url.startsWith('/src/') ? q.url.slice(1) : 'scripts/harness/visual/fixtures' + q.url; if (existsSync(f) && q.url !== '/') { r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.woff2') ? 'font/woff2' : 'text/html' }); r.end(readFileSync(f)); } else { r.writeHead(404); r.end(); } });
await new Promise((ok) => srv.listen(5398, ok));
for (const n of [1, 2]) {
  const cap = await captureScreen({ base: 'http://127.0.0.1:5398', screen: { id: 'a', url: '/animated.html', clock: 'stepped', settle: 700 }, size: '800x600', seed: 1995, films: false, page: {} });
  writeFileSync(`scripts/harness/out/vprobe/fx${n}.png`, cap.still);
  console.log(n, cap.clock, cap.freezeMethod, cap.stable, await cap.browser.evaluate('performance.now()'));
  await cap.browser.close();
}
srv.close();
