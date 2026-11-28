#!/usr/bin/env node
// Production URL & dist smoke verifier for Out Of Credits.
// Checks that player routes return HTTP 200 without dev markers, excluded dev/lab/studio routes return HTTP 404,
// headless Chrome boots `/` and `/play/chapter-01-kiroween?nointro=1` cleanly with 0 console/runtime errors,
// live WebGL + xterm mount, and zero exposed `window.__*` / `#dev-inspector` / `#sandbox-toggle-btn` surfaces.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { findChrome, launchChromeCdp, makeEvaluator, waitForEval } from './cdp-lite.mjs';
import { REPO_ROOT, isDirectCliRun } from './desktop-config.mjs';

export const PLAYER_HTTP_ROUTES = [
  '/',
  '/play/chapter-01-kiroween?nointro=1',
  '/comix.html',
  '/achievements.html',
  '/desktop.html',
  '/chapters.html',
  '/comic.html',
  '/manual',
  '/cinematic.html?play=intro&muted=1',
];

export const FORBIDDEN_DEV_HTTP_ROUTES = [
  '/dev.html',
  '/storybook.html',
  '/chapter-editor.html',
  '/editor',
  '/comix-editor.html',
  '/comix-editor',
  '/terminal-lab.html',
  '/terminal-lab',
  '/laptop-lab.html',
  '/laptop-lab',
  '/audio-lab.html',
  '/audio-lab',
];

const FORBIDDEN_GLOBALS = [
  '__game',
  '__term',
  '__editor',
  '__menu',
  '__hint',
  '__manual',
  '__map',
  '__laptopOverlay',
  '__lab',
  '__stageEditor',
  '__stage',
  '__cinematic',
  '__storybook',
  '__chapterEditor',
  '__comixEditor',
  '__terminalLab',
  '__laptop',
  '__audioLab',
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseLiveCli(argv = process.argv.slice(2)) {
  const opts = { mode: null, url: null, distDir: join(REPO_ROOT, 'dist'), skipBrowser: false, problems: [] };
  const modes = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') {
      const v = argv[i + 1];
      if (!v || v.startsWith('-')) opts.problems.push('--url needs a value');
      else {
        opts.url = v;
        modes.push('url');
        i += 1;
      }
    } else if (a === '--dist') {
      const v = argv[i + 1];
      if (!v || v.startsWith('-')) opts.problems.push('--dist needs a directory');
      else {
        opts.distDir = resolve(REPO_ROOT, v);
        i += 1;
      }
    } else if (a === '--dist-smoke') {
      modes.push('dist-smoke');
    } else if (a === '--selftest') {
      modes.push('selftest');
    } else if (a === '--skip-browser') {
      opts.skipBrowser = true;
    } else {
      opts.problems.push(`unknown argument: ${a}`);
    }
  }
  if (modes.length > 1) opts.problems.push(`one mode per run, got: ${modes.join(', ')}`);
  opts.mode = modes[0] ?? null;
  if (!opts.mode) opts.problems.push('missing mode: pass --url <url>, --dist-smoke, or --selftest');
  if (opts.url) {
    try {
      const u = new URL(opts.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') opts.problems.push('--url must use http:// or https://');
    } catch {
      opts.problems.push(`invalid --url: ${opts.url}`);
    }
  }
  return opts;
}

export function resolveStaticDistPath(distDir, rawPathname) {
  const clean = String(rawPathname ?? '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const rel = decoded.replace(/^\/+/, '');
  const segs = rel ? rel.split('/').filter(Boolean) : [];
  if (segs.some((s) => s === '.' || s === '..')) return null;

  const rootResolved = resolve(distDir);
  if (segs.length === 0) {
    const idx = join(rootResolved, 'index.html');
    return existsSync(idx) ? idx : null;
  }
  const exact = resolve(rootResolved, ...segs);
  if (exact !== rootResolved && !exact.startsWith(rootResolved + sep)) return null;
  if (existsSync(exact) && statSync(exact).isFile()) return exact;

  if (segs[0] === 'manual' && segs.length === 1) {
    const manualHtml = join(rootResolved, 'manual.html');
    return existsSync(manualHtml) ? manualHtml : null;
  }
  if (segs[0] === 'play' && (segs.length === 1 || !/\.[a-z0-9]+$/i.test(segs[segs.length - 1]))) {
    const playHtml = join(rootResolved, 'play.html');
    return existsSync(playHtml) ? playHtml : null;
  }
  return null;
}

export async function checkHttpRoutes(baseUrl, fetchImpl = fetch) {
  const base = String(baseUrl).replace(/\/$/, '');
  const issues = [];
  for (const route of PLAYER_HTTP_ROUTES) {
    const res = await fetchImpl(`${base}${route}`, { redirect: 'follow' });
    if (res.status !== 200) {
      issues.push(`GET ${route} returned HTTP ${res.status} (expected 200)`);
      continue;
    }
    const ctype = String(res.headers?.get?.('content-type') ?? '');
    if (ctype.includes('html') || route === '/' || route.includes('.html') || route.startsWith('/play/') || route === '/manual') {
      const html = await res.text();
      if (/<!--\s*dev-only:/i.test(html)) issues.push(`GET ${route} still contains dev-only marker comments`);
      if (/\/dev\.html\b/.test(html)) issues.push(`GET ${route} references /dev.html`);
    }
  }
  for (const route of FORBIDDEN_DEV_HTTP_ROUTES) {
    const res = await fetchImpl(`${base}${route}`, { redirect: 'manual' });
    if (res.status !== 404) issues.push(`GET ${route} returned HTTP ${res.status} (expected 404 for excluded dev route)`);
  }
  return issues;
}

export function startDistServer(distDir) {
  return new Promise((resolveStart, rejectStart) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const filePath = resolveStaticDistPath(distDir, reqUrl.pathname);
      if (!filePath) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ctype = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, { 'content-type': ctype });
      res.end(readFileSync(filePath));
    });
    server.on('error', rejectStart);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolveStart({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((resClose) => {
            server.closeAllConnections?.();
            server.close(() => resClose());
          }),
      });
    });
  });
}

export async function verifyLiveBrowser(baseUrl) {
  const chromePath = findChrome();
  if (!chromePath) throw new Error('no Chrome binary found (set CHROME_BIN)');

  const base = String(baseUrl).replace(/\/$/, '');
  const origin = new URL(base).origin;
  const profile = mkdtempSync(join(tmpdir(), 'haunted-live-verify-'));
  const errors = [];
  const externalUrls = [];
  let chrome = null;
  let cdp = null;

  try {
    const launched = await launchChromeCdp(chromePath, profile, origin, errors, externalUrls, [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ]);
    chrome = launched.chrome;
    cdp = launched.cdp;
    const evalJs = makeEvaluator(cdp);

    await cdp.send('Page.navigate', { url: `${base}/` });
    assert.equal(await waitForEval(evalJs, `document.querySelector('#hub-header a.comic-btn.primary')`, 6000), true, 'Home header did not mount');
    const home = await evalJs(`(() => ({
      devLink: document.querySelector('a[href="/dev.html"]') !== null,
      devInsp: document.getElementById('dev-inspector') !== null,
    }))()`);
    assert.deepEqual(home, { devLink: false, devInsp: false }, 'Home must omit /dev.html link and #dev-inspector');

    await cdp.send('Page.navigate', { url: `${base}/play/chapter-01-kiroween?nointro=1` });
    const playMounted = await waitForEval(
      evalJs,
      `(() => { const c = document.querySelector('#stage-mount canvas'); const t = document.querySelector('#terminal-panel .xterm'); return Boolean(c && c.clientWidth > 0 && c.clientHeight > 0 && t); })()`,
      10000,
    );
    assert.equal(playMounted, true, '/play/chapter-01-kiroween?nointro=1 failed to mount WebGL canvas + xterm');
    await sleep(300);

    const playCheck = await evalJs(`(() => {
      const names = ${JSON.stringify(FORBIDDEN_GLOBALS)};
      return {
        leakedGlobals: names.filter((k) => typeof window[k] !== 'undefined'),
        hasDevInspector: document.getElementById('dev-inspector') !== null,
        hasSandboxBtn: document.getElementById('sandbox-toggle-btn') !== null,
        hasPixelDlg: document.getElementById('pixel-dlg') !== null,
      };
    })()`);
    assert.deepEqual(playCheck, {
      leakedGlobals: [],
      hasDevInspector: false,
      hasSandboxBtn: false,
      hasPixelDlg: false,
    }, 'Production /play must expose zero window.__* globals or dev overlays');

    await cdp.send('Page.navigate', { url: `${base}/cinematic.html` });
    const redirected = await waitForEval(evalJs, `location.pathname.endsWith('/comix.html')`, 6000);
    assert.equal(redirected, true, 'Bare /cinematic.html without ?play= must redirect to /comix.html');
    const hasCineHook = await evalJs(`typeof window.__cinematic !== 'undefined'`);
    assert.equal(hasCineHook, false, 'Production /cinematic.html must not expose window.__cinematic');

    assert.deepEqual(errors, [], `Console/page errors during live verification: ${errors.join(' | ')}`);
    assert.deepEqual(externalUrls, [], `Unexpected external network requests: ${externalUrls.join(', ')}`);
  } finally {
    try { cdp?.close(); } catch { /* ignore close error */ }
    if (chrome && chrome.exitCode === null) chrome.kill();
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore cleanup race */ }
  }
}

async function runSelftest() {
  assert.equal(parseLiveCli(['--url', 'https://example.netlify.app']).mode, 'url');
  assert.ok(parseLiveCli([]).problems.length >= 1, 'missing mode must fail');
  assert.ok(parseLiveCli(['--url', 'ftp://bad.local']).problems.length >= 1, 'non-http URL must fail');
  assert.ok(parseLiveCli(['--url', 'https://x.netlify.app', '--dist-smoke']).problems.length >= 1, 'two modes must fail');

  const scratch = mkdtempSync(join(tmpdir(), 'haunted-live-selftest-'));
  try {
    mkdirSync(join(scratch, 'assets'), { recursive: true });
    writeFileSync(join(scratch, 'index.html'), '<!doctype html><html><body>home</body></html>');
    writeFileSync(join(scratch, 'play.html'), '<!doctype html><html><body>play</body></html>');
    writeFileSync(join(scratch, 'manual.html'), '<!doctype html><html><body>manual</body></html>');
    for (const p of ['comix.html', 'achievements.html', 'desktop.html', 'chapters.html', 'comic.html', 'cinematic.html']) {
      writeFileSync(join(scratch, p), '<!doctype html><html><body>ok</body></html>');
    }
    assert.equal(resolveStaticDistPath(scratch, '/'), join(scratch, 'index.html'));
    assert.equal(resolveStaticDistPath(scratch, '/play/chapter-01-kiroween'), join(scratch, 'play.html'));
    assert.equal(resolveStaticDistPath(scratch, '/manual'), join(scratch, 'manual.html'));
    assert.equal(resolveStaticDistPath(scratch, '/dev.html'), null);
    assert.equal(resolveStaticDistPath(scratch, '/editor'), null);
    assert.equal(resolveStaticDistPath(scratch, '/../package.json'), null);
    assert.equal(resolveStaticDistPath(scratch, '/%2e%2e/package.json'), null);

    const srv = await startDistServer(scratch);
    try {
      assert.deepEqual(await checkHttpRoutes(srv.baseUrl), [], 'clean static dist server must pass all HTTP checks');
      writeFileSync(join(scratch, 'dev.html'), '<html>dev</html>');
      const devIssues = await checkHttpRoutes(srv.baseUrl);
      assert.ok(devIssues.some((m) => m.includes('/dev.html') && m.includes('200')), 'HTTP checker must catch leaked /dev.html returning 200');
      rmSync(join(scratch, 'dev.html'));
      writeFileSync(join(scratch, 'index.html'), '<!-- dev-only:start --><a href="/dev.html">dev</a>');
      const markerIssues = await checkHttpRoutes(srv.baseUrl);
      assert.ok(markerIssues.some((m) => m.includes('dev-only')), 'HTTP checker must catch leaked dev-only markers');
    } finally {
      await srv.close();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log('verify-live-url selftest PASS');
}

async function verifyAgainstUrl(url, skipBrowser) {
  const httpIssues = await checkHttpRoutes(url);
  if (httpIssues.length > 0) {
    for (const issue of httpIssues) console.error(`FAIL     ${issue}`);
    return 1;
  }
  if (!skipBrowser) await verifyLiveBrowser(url);
  console.log(`PASS     verify-live-url ${url} (${PLAYER_HTTP_ROUTES.length} player 200s, ${FORBIDDEN_DEV_HTTP_ROUTES.length} dev 404s${skipBrowser ? '' : ', Chrome boot clean'})`);
  return 0;
}

if (isDirectCliRun(import.meta.url)) {
  const opts = parseLiveCli();
  if (opts.problems.length > 0) {
    for (const p of opts.problems) console.error(`usage    ${p}`);
    process.exit(1);
  }
  if (opts.mode === 'selftest') {
    await runSelftest();
  } else if (opts.mode === 'dist-smoke') {
    const srv = await startDistServer(opts.distDir);
    try {
      process.exitCode = await verifyAgainstUrl(srv.baseUrl, opts.skipBrowser);
    } finally {
      await srv.close();
    }
  } else {
    process.exitCode = await verifyAgainstUrl(opts.url, opts.skipBrowser);
  }
}
