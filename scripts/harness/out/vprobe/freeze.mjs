import { launchBrowser, sleep } from '../../lib/browser.mjs';
import { startPageServer } from '../../lib/load.mjs';
import { decodeImage, compareImages } from '../../lib/visual-diff.mjs';
const { vite, base } = await startPageServer(5392);
const b = await launchBrowser({ width: 1280, height: 820 });
await b.open(base + '/play/chapter-01-kiroween/level-01-tutorial-awakening?nointro=1');
await b.waitFor('!!(window.__term && window.__term.phase()==="play" && !window.__term.busy())', 30000, 'idle');
await sleep(1500);
const shot = async () => decodeImage(Buffer.from((await b.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const bbox = (x, y) => { let x0=1e9,y0=1e9,x1=-1,y1=-1,n=0; for (let i=0;i<x.data.length;i+=4) if (x.data[i]!==y.data[i]||x.data[i+1]!==y.data[i+1]||x.data[i+2]!==y.data[i+2]) { n++; const p=i/4, xx=p%x.width, yy=Math.floor(p/x.width); x0=Math.min(x0,xx);y0=Math.min(y0,yy);x1=Math.max(x1,xx);y1=Math.max(y1,yy);} return {n,box:[x0,y0,x1,y1]}; };
const mode = process.argv[2];
if (mode.includes('vt')) await b.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
if (mode.includes('anim')) { await b.send('Animation.enable'); await b.send('Animation.setPlaybackRate', { playbackRate: 0 }); }
await sleep(200);
const a = await shot(); await sleep(300); const c = await shot(); await sleep(600); const d = await shot();
console.log(mode, 'a-c', JSON.stringify(bbox(a, c)), 'a-d', JSON.stringify(bbox(a, d)));
await b.close(); await vite.close();
