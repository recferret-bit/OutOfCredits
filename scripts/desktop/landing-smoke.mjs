#!/usr/bin/env node
// Real headless Chrome smoke test for the startup landing funnel (`/`), native <dialog> waitlist validation,
// live trophy rack & portable JSON save import, offline zero-CDN network check, and `/chapters.html?tab=achievements`.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { projectRoot, startPageServer } from '../harness/lib/load.mjs';
import { findChrome, launchChromeCdp, makeEvaluator } from './cdp-lite.mjs';
import { verifyLandingManualLinks, verifyManualTargetPage, verifySteamOpensInPlace, verifyTabSwitching } from './landing-tabs-check.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const outDir = resolve(projectRoot, 'scripts/harness/out');

async function measureContrast(evalJs, selector) {
  return evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const cs = getComputedStyle(el);
    const parseRgb = (s) => (s.match(/\\d+(\\.\\d+)?/g) || [0, 0, 0]).slice(0, 3).map((n) => Number(n) / 255);
    const lum = ([r, g, b]) =>
      [r, g, b]
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
    const l1 = lum(parseRgb(cs.color));
    const l2 = lum(parseRgb(cs.backgroundColor));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  })()`);
}

async function installTauriMock(evalJs, opts = {}) {
  await evalJs(`(() => {
    const cfg = ${JSON.stringify(opts)};
    window.__ipcCalls = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        window.__ipcCalls.push({ cmd, args });
        if (cmd === 'desktop_read_save_bundle') return cfg.readBundle ?? null;
        if (cmd === 'desktop_export_json_file') {
          return '/Users/dev/Downloads/' + (cfg.renameSave && args?.filename === 'out-of-credits-save.json' ? 'out-of-credits-save-2.json' : args?.filename);
        }
        return { synced: args?.apiNames?.length ?? 0, unlocked: true, steamRunning: Boolean(cfg.steamRunning) };
      },
    };
  })()`);
}

async function verifyHeroAndWaitlistDialog(cdp, evalJs, base, externalUrls) {
  await cdp.send('Page.navigate', { url: `${base}/` });
  await sleep(900);

  const initial = await evalJs(`(() => ({
    playHref: document.querySelector('#hub-header a.hub-play')?.getAttribute('href'),
    playLabel: document.querySelector('#hub-header a.hub-play')?.textContent?.trim(),
    playPulse: document.querySelector('#hub-header a.hub-play')?.classList.contains('hub-play-pulse') === true,
    playMotion: (() => {
      const el = document.querySelector('#hub-header a.hub-play');
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      return { reduce, name: el ? getComputedStyle(el).animationName : '' };
    })(),
    ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    fontPreloads: document.querySelectorAll('link[rel="preload"][as="font"]').length,
    skipLink: Boolean(document.querySelector('a.skip-link[href="#main-heading"]')),
    faqCount: document.querySelectorAll('details.comic-faq[name="steam-faq"]').length,
    movedOut: {
      trophyRack: Boolean(document.getElementById('achievements-rack-host')),
      saveBar: Boolean(document.getElementById('export-save-btn') || document.getElementById('import-save-btn') || document.querySelector('.portability-bar')),
      osCards: document.querySelectorAll('.os-card').length,
      oldAnchors: document.querySelectorAll('a[href="#desktop-builds"], a[href="#achievements-showcase"]').length,
    },
    heroButtons: document.querySelectorAll('.hero-copy .hero-cta-row .comic-btn:not([href*="/play/"])').length + document.querySelectorAll('#hero-play-cta, #open-steam-waitlist-btn, #hero-desktop-cta').length,
    parodyText: document.body.textContent.includes('Anti-Gravy') && document.body.textContent.includes('kiro disclaimer'),
  }))()`);

  assert.equal(initial.playLabel, 'Play Demo');
  assert.equal(initial.playPulse, true);
  assert.equal(initial.playHref, '/play/chapter-01-kiroween');
  if (initial.playMotion.reduce) assert.equal(initial.playMotion.name, 'none');
  else assert.equal(initial.playMotion.name, 'hub-play-pulse');
  for (const sel of ['#hub-header a.comic-btn.primary', '#hub-header [data-open-waitlist]', '#hub-header a[href="/?terminal=1"]']) {
    const ratio = await measureContrast(evalJs, sel);
    assert.ok(ratio >= 4.5, `${sel} must meet WCAG AA >= 4.5:1 contrast, got ${ratio.toFixed(2)}`);
  }
  await verifyLandingManualLinks(evalJs, measureContrast);
  assert.equal(initial.ogImage, '/comix/chapter-01-kiroween/page-01.png', 'OpenGraph social image must be wired');
  assert.equal(initial.fontPreloads, 2, 'Primary local WOFF2 display & mono fonts must preload');
  assert.equal(initial.skipLink, true, 'Skip link must target #main-heading');
  assert.equal(initial.faqCount, 3, 'Exclusive native <details name="steam-faq"> accordion must render');
  assert.deepEqual(initial.movedOut, { trophyRack: false, saveBar: false, osCards: 0, oldAnchors: 0 }, 'The trophy rack, the save bar and the OS cards live on their own tab pages, not on /');
  assert.equal(initial.heroButtons, 0, 'The hero has no Play, Wishlist or Desktop Builds buttons (the header has them); only the resume link may appear');
  assert.equal(initial.parodyText, true, 'Parody & non-affiliation notice must be present on /');
  assert.deepEqual(externalUrls, [], `Expected 0 external runtime requests on /, saw: ${externalUrls.join(', ')}`);

  mkdirSync(outDir, { recursive: true });
  const shotLanding = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-1440.png'), Buffer.from(shotLanding.data, 'base64'));

  const dialogResult = await evalJs(`(() => {
    document.querySelector('#hub-header [data-open-waitlist]').click();
    const dlg = document.getElementById('steam-waitlist-dialog');
    const email = document.getElementById('waitlist-email');
    const form = document.getElementById('steam-waitlist-form');
    email.value = 'bad-email';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    email.dispatchEvent(new Event('blur', { bubbles: true }));
    const invalidAria = email.getAttribute('aria-invalid');
    const describedInvalid = email.getAttribute('aria-describedby') || '';
    email.value = 'founder@outofcredits.dev';
    email.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('waitlist-platform').value = 'linux-deck';
    form.requestSubmit();
    return {
      opened: dlg.open,
      invalidAria,
      describedInvalid,
      validAria: email.getAttribute('aria-invalid'),
      telemetry: document.getElementById('hero-telemetry-strip').textContent,
    };
  })()`);

  assert.equal(dialogResult.opened, true, 'Waitlist <dialog> must open via showModal()');
  assert.equal(dialogResult.invalidAria, 'true', 'Invalid email after blur must set aria-invalid="true"');
  assert.ok(dialogResult.describedInvalid.includes('waitlist-email-error'), 'Invalid email must link waitlist-email-error');
  assert.equal(dialogResult.validAria, 'false', 'Corrected email must clear aria-invalid back to "false"');
  assert.ok(dialogResult.telemetry.includes('LINUX-DECK SAVED'), 'Saving waitlist pass must update telemetry strip');

  const shotDialog = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-dialog.png'), Buffer.from(shotDialog.data, 'base64'));
}

const SAMPLE_BUNDLE_JS = `{
  format: 'haunted-terminal-save',
  version: 1,
  exportedAt: '2026-11-17T18:00:00.000Z',
  progress: { 'chapter-01-kiroween': { 'level-01-tutorial-awakening': { cleared: true, bestRank: 'S', bestCommands: 6, bestTimeSec: 18, updatedAt: 1700000000000 } } },
  metagame: { scrap: 120, unlockedPerks: ['perk-overclock-dimm'], activePerks: ['perk-overclock-dimm'], seenMalware: ['hank.tty'], usedCommands: ['ls'], awardedRanks: {} },
  achievements: { schemaVersion: 1, unlocked: { first_boot: { id: 'first_boot', steamApiName: 'ACH_FIRST_BOOT', unlockedAt: 1700000000000 }, campaign_clear: { id: 'campaign_clear', steamApiName: 'ACH_CAMPAIGN_CLEAR', unlockedAt: 1700000001000 } }, stats: { malwareKilled: 3, sectorsCleared: 1, sRanksEarned: 1, clearedMechanics: ['terminal'], loadedCores: [] } },
}`;

/** The header every tab page shares: Steam at the top right, Field Terminal right of Achievements, Desktop Builds on the right edge, the current tab marked. */
async function checkHeader(evalJs, path, currentLabel, steamKind) {
  const h = await evalJs(`(() => ({
    main: [...document.querySelectorAll('#hub-header .hub-nav-links > *')].map((e) => e.textContent.trim()),
    corner: [...document.querySelectorAll('#hub-header .hub-nav-corner > *')].map((e) => e.textContent.trim()),
    current: [...document.querySelectorAll('#hub-header [aria-current="page"]')].map((e) => e.textContent.trim()),
    active: [...document.querySelectorAll('#hub-header .hub-nav-links .active, #hub-header .hub-nav-corner .active')].map((e) => e.textContent.trim()),
    steam: document.querySelector('#hub-header .hub-nav-corner button[data-open-waitlist]') ? 'button' : 'none',
    dialog: Boolean(document.getElementById('steam-waitlist-dialog')),
    skip: Boolean(document.querySelector('#hub-header a.skip-link[href="#main-heading"]')) && Boolean(document.getElementById('main-heading')),
    hrefs: Object.fromEntries([...document.querySelectorAll('#hub-header .hub-nav-links a, #hub-header .hub-nav-corner a')].map((a) => [a.textContent.trim(), a.getAttribute('href')])),
    pulse: document.querySelector('#hub-header a.hub-play')?.classList.contains('hub-play-pulse') === true,
  }))()`);
  const playLabel = h.main[0];
  assert.ok(playLabel === 'Play Demo' || playLabel === 'Continue', `${path}: play control is Play Demo or Continue, got ${playLabel}`);
  assert.deepEqual(
    h.main.slice(1),
    ['Current Chapter', 'Workshop', 'Comix', 'Achievements', 'Field Terminal', 'Desktop Builds'],
    `${path}: main header items`,
  );
  assert.deepEqual(h.corner, ['Steam Coming Soon'], `${path}: corner header items`);
  assert.deepEqual(h.current, [currentLabel], `${path}: exactly the own tab is aria-current`);
  assert.equal(h.steam, steamKind, `${path}: Steam Coming Soon is a ${steamKind}`);
  assert.equal(h.dialog, true, `${path}: the waitlist dialog exists on every hub page`);
  await verifySteamOpensInPlace(evalJs, path);
  assert.equal(h.skip, true, `${path}: skip link targets #main-heading`);
  assert.equal(h.hrefs['Desktop Builds'], '/desktop.html');
  assert.equal(h.hrefs.Achievements, '/achievements.html');
  assert.equal(h.hrefs.Comix, '/comix.html');
  assert.equal(h.hrefs['Current Chapter'], '/chapters.html');
  assert.equal(h.hrefs.Workshop, '/workshop.html');
  assert.equal(h.hrefs['Field Terminal'], '/?terminal=1');
  assert.equal(h.pulse, true, `${path}: the play control pulses`);
  if (playLabel === 'Play Demo') assert.match(h.hrefs[playLabel], /^\/play\/[^/]+$/, `${path}: Play Demo opens the chapter start`);
  else assert.match(h.hrefs[playLabel], /^\/play\/[^/]+\/[^/?#]+$/, `${path}: Continue opens the reached sector`);
  if (!currentLabel.startsWith('COMIX // TTY')) assert.deepEqual(h.active, [currentLabel], `${path}: the own tab is styled active`);
}

async function openPage(cdp, base, path, waitFor) {
  await cdp.send('Page.navigate', { url: `${base}${path}` });
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const ready = await makeEvaluator(cdp)(`Boolean(${waitFor})`).catch(() => false);
    if (ready) return;
  }
  throw new Error(`${path}: ${waitFor} never appeared`);
}

async function verifyAchievementsPage(cdp, evalJs, base, externalUrls) {
  await openPage(cdp, base, '/achievements.html', `document.querySelector('#achievements-rack-host .trophy-card')`);
  await checkHeader(evalJs, '/achievements.html', 'Achievements', 'button');
  const fresh = await evalJs(`(() => ({
    trophyCards: document.querySelectorAll('#achievements-rack-host .trophy-card').length,
    hasProgressTag: Boolean(document.querySelector('#achievements-rack-host progress.ach-progress')),
    secretMasked: [...document.querySelectorAll('#achievements-rack-host .trophy-title')].filter((n) => n.textContent.includes('????')).length,
    bar: ['export-save-btn', 'import-save-btn', 'import-save-input', 'save-portability-feedback'].every((id) => document.getElementById(id)),
    osCards: document.querySelectorAll('.os-card').length,
  }))()`);
  assert.equal(fresh.trophyCards, 15, '/achievements.html must render all 15 local achievement cards');
  assert.equal(fresh.hasProgressTag, true, 'Trophy rack must use native <progress> bar');
  assert.equal(fresh.secretMasked, 2, 'Both secret achievements must mask their titles when locked');
  assert.equal(fresh.bar, true, '/achievements.html must carry the save export/import bar with its ids');
  assert.equal(fresh.osCards, 0, 'The OS cards are not on /achievements.html');
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-achievements.png'), Buffer.from(shot.data, 'base64'));

  await installTauriMock(evalJs, { renameSave: true });
  const importCheck = await evalJs(`(async () => {
    const sampleBundle = ${SAMPLE_BUNDLE_JS};
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify(sampleBundle)], 'save.json', { type: 'application/json' }));
    const input = document.getElementById('import-save-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 120));
    const importFeedback = document.getElementById('save-portability-feedback').textContent;
    document.querySelector('[data-focus-key="ach-filter-unlocked"]').click();
    // Export Save & Trophies (.json) inside simulated Tauri shell -> must dispatch desktop_export_json_file IPC (not cancelled <a download>)
    document.getElementById('export-save-btn')?.click();
    await new Promise((r) => setTimeout(r, 40));
    return {
      feedback: importFeedback,
      exportFeedback: document.getElementById('save-portability-feedback').textContent,
      unlockedShown: document.querySelectorAll('#achievements-rack-host .trophy-card.unlocked').length,
      ipcCalls: window.__ipcCalls,
    };
  })()`);
  assert.ok(importCheck.feedback.includes('2/15 achievements unlocked'));
  assert.ok(importCheck.exportFeedback.includes('Exported out-of-credits-save-2.json (2/15 ACH_*'));
  assert.equal(importCheck.unlockedShown, 2);
  assert.ok(
    importCheck.ipcCalls.some((c) => c.cmd === 'desktop_export_json_file' && c.args?.filename === 'out-of-credits-save.json'),
    'Export Save (.json) inside Tauri must route through desktop_export_json_file IPC',
  );
  assert.ok(importCheck.ipcCalls.some((c) => c.cmd === 'steam_sync_achievements'), 'Save bundle import must immediately sync ACH_* keys to Tauri DesktopBridge');
  assert.ok(importCheck.ipcCalls.some((c) => c.cmd === 'desktop_write_save_bundle'), 'Save bundle import must mirror out-of-credits-save.json to Tauri app_data_dir for Steam Auto-Cloud');
  assert.deepEqual(externalUrls, [], `Expected 0 external runtime requests on /achievements.html, saw: ${externalUrls.join(', ')}`);
}

async function verifyDesktopPage(cdp, evalJs, base, externalUrls) {
  await openPage(cdp, base, '/desktop.html', `document.querySelector('.os-card')`);
  await checkHeader(evalJs, '/desktop.html', 'Desktop Builds', 'button');
  const page = await evalJs(`(() => ({
    osCards: [...document.querySelectorAll('.os-card h3')].map((h) => h.textContent.trim()),
    trophyRack: Boolean(document.getElementById('achievements-rack-host')),
    saveBar: Boolean(document.getElementById('export-save-btn')),
  }))()`);
  assert.equal(page.osCards.length, 3, '/desktop.html must show the macOS, Windows and Linux cards');
  assert.deepEqual([page.trophyRack, page.saveBar], [false, false], 'The trophy rack and the save bar are not on /desktop.html');
  await installTauriMock(evalJs);
  const calls = await evalJs(`(async () => {
    // An external GitHub Releases anchor inside the simulated Tauri shell -> desktop_open_external_url IPC exactly once
    document.querySelector('a[href="https://github.com/recferret-bit/OutOfCredits/releases/latest"]')?.click();
    await new Promise((r) => setTimeout(r, 40));
    return window.__ipcCalls;
  })()`);
  const openUrlCalls = calls.filter((c) => c.cmd === 'desktop_open_external_url' && String(c.args?.url).startsWith('https://github.com/recferret-bit/OutOfCredits/releases'));
  assert.equal(openUrlCalls.length, 1, 'External release links clicked inside Tauri must route through desktop_open_external_url IPC exactly once');
  assert.deepEqual(externalUrls, [], `Expected 0 external runtime requests on /desktop.html, saw: ${externalUrls.join(', ')}`);
}

async function verifyComixPage(cdp, evalJs, base, externalUrls) {
  await openPage(cdp, base, '/comix.html', `document.querySelector('.comix-tile')`);
  await checkHeader(evalJs, '/comix.html', 'Comix', 'button');
  const tiles = await evalJs(`(() => ({
    heads: [...document.querySelectorAll('.comix-section-head')].map((h) => h.textContent),
    sizes: [...new Set([...document.querySelectorAll('.comix-tile')].map((t) => t.offsetWidth + 'x' + t.offsetHeight))],
    open: [...document.querySelectorAll('.comix-tile.open')].map((t) => ({
      title: t.querySelector('h3')?.textContent,
      progress: t.querySelector('.comix-tile-progress span')?.textContent,
      hrefs: [...t.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    })),
    locked: [...document.querySelectorAll('.comix-tile.locked')].map((t) => ({
      title: t.querySelector('h3')?.textContent,
      disabled: t.getAttribute('aria-disabled'),
      interactive: t.querySelectorAll('a, button, [tabindex]').length,
    })),
  }))()`);
  // The intro and the outro come first (Watch tiles), then one open tile per playable chapter.
  assert.deepEqual([tiles.open[0].hrefs, tiles.open[2].hrefs], [['/cinematic.html?play=intro'], ['/cinematic.html?play=outro']], 'Intro first and Outro last, around the issue');
  assert.deepEqual(tiles.heads, ['CHAPTER 1'], 'Only chapter 1 has a sub header');
  assert.equal(tiles.sizes.length, 1, 'Every tile has the size of the issue tile');
  tiles.open.splice(2, 1);
  tiles.open.splice(0, 1);
  assert.equal(tiles.open.length, 1, '/comix.html must show one open tile per playable chapter');
  assert.equal(tiles.open[0].progress, '1/11 levels cleared', 'The open tile shows the progress of the imported save');
  assert.deepEqual(tiles.open[0].hrefs, ['/comic.html?chapter=chapter-01-kiroween', '/play/chapter-01-kiroween']);
  assert.deepEqual(tiles.locked.map((t) => t.title), ['CHAPTER 2', 'CHAPTER 3', 'CHAPTER 4', 'CHAPTER 5']);
  assert.ok(tiles.locked.every((t) => t.disabled === 'true' && t.interactive === 0), 'Locked tiles are rendered, disabled and have no link, button or tab stop');
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-comix.png'), Buffer.from(shot.data, 'base64'));
  // The reader the Read link opens.
  await cdp.send('Page.navigate', { url: `${base}${tiles.open[0].hrefs[0]}` });
  await sleep(500);
  assert.equal(await evalJs(`Boolean(document.getElementById('reader-mount'))`), true, 'The Read link must open the comic reader');
  assert.deepEqual(externalUrls, [], `Expected 0 external runtime requests on /comix.html, saw: ${externalUrls.join(', ')}`);
}

/** Home after the import: the resume slot and the live telemetry, then the waitlist pass export through the Tauri mock. */
async function verifyHomeAfterImport(cdp, evalJs, base) {
  await openPage(cdp, base, '/', `document.querySelector('#hub-header [data-open-waitlist]')`);
  await checkHeader(evalJs, '/', 'COMIX // TTYOUT OF CREDITS', 'button');
  await verifyLandingManualLinks(evalJs, (e, sel) => measureContrast(e, sel), true);
  await installTauriMock(evalJs, { renameSave: true });
  const home = await evalJs(`(async () => {
    document.querySelector('#hub-header [data-open-waitlist]')?.click();
    document.getElementById('waitlist-export-btn')?.click();
    document.getElementById('waitlist-close-btn')?.click();
    await new Promise((r) => setTimeout(r, 50));
    // Simulate cross-tab localStorage update ('storage' event) -> telemetry strip must refresh live
    localStorage.setItem('out-of-credits:metagame:v1', JSON.stringify({
      scrap: 250, unlockedPerks: ['perk-overclock-dimm'], activePerks: ['perk-overclock-dimm'], seenMalware: [], usedCommands: [], awardedRanks: {}
    }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'out-of-credits:metagame:v1' }));
    return {
      resumeHref: document.querySelector('#hero-resume-slot a')?.getAttribute('href') || '',
      playLabel: document.querySelector('#hub-header a.hub-play')?.textContent?.trim() || '',
      playHref: document.querySelector('#hub-header a.hub-play')?.getAttribute('href') || '',
      telemetryAfterStorage: document.getElementById('hero-telemetry-strip').textContent,
      ipcCalls: window.__ipcCalls,
    };
  })()`);
  assert.ok(home.resumeHref.includes('/play/chapter-01-kiroween/level-02-task-ram-heist'));
  assert.equal(home.playLabel, 'Continue');
  assert.ok(home.playHref.includes('/play/chapter-01-kiroween/level-02-task-ram-heist'));
  assert.ok(home.telemetryAfterStorage.includes('250'), 'Cross-tab storage event must live-refresh telemetry strip');
  assert.ok(
    home.ipcCalls.some((c) => c.cmd === 'desktop_export_json_file' && c.args?.filename === 'out-of-credits-steam-waitlist.json'),
    'Export Pass (.json) inside Tauri must route through desktop_export_json_file IPC',
  );
}

async function verifyWishlistDeepLinkAndMobileViewport(cdp, evalJs, base) {
  // Verify deep-link `/?wishlist=1` (used by End-of-Demo Victory Card) auto-opens `<dialog>` and cleans URL query.
  await cdp.send('Page.navigate', { url: `${base}/?wishlist=1` });
  await sleep(450);
  const deepLinkCheck = await evalJs(`(() => {
    const dlg = document.getElementById('steam-waitlist-dialog');
    const open = Boolean(dlg?.open);
    const search = window.location.search;
    dlg?.close();
    return { open, search };
  })()`);
  assert.equal(deepLinkCheck.open, true, '/?wishlist=1 deep-link must automatically open the Steam waitlist <dialog>');
  assert.equal(deepLinkCheck.search, '', '/?wishlist=1 must clean query parameter via replaceState');

  // Verify narrow mobile viewport (360x800) has 0 horizontal overflow on `/` and inside `<dialog>`
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
  await sleep(150);
  const shotMobile = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-360.png'), Buffer.from(shotMobile.data, 'base64'));
  const mobileCheck = await evalJs(`(() => {
    document.querySelector('#hub-header [data-open-waitlist]').click();
    const dlg = document.getElementById('steam-waitlist-dialog').getBoundingClientRect();
    return {
      winW: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      dlgRight: Math.round(dlg.right),
    };
  })()`);
  const shotMobileDlg = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, 'landing-360-dialog.png'), Buffer.from(shotMobileDlg.data, 'base64'));
  await evalJs(`document.getElementById('waitlist-close-btn').click()`);
  assert.equal(mobileCheck.winW, 360, 'Mobile viewport must remain 360px without forced zoom-out');
  assert.ok(mobileCheck.docW <= 360, `Expected 0 horizontal overflow at 360px, got scrollWidth=${mobileCheck.docW}`);
  assert.ok(mobileCheck.dlgRight <= 360, `Expected <dialog> inside 360px viewport, got right=${mobileCheck.dlgRight}`);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
}

async function verifyCurrentChapterAndWorkshop(cdp, evalJs, base, externalUrls) {
  await openPage(cdp, base, '/chapters.html', `document.querySelector('#level-grid .level-card')`);
  await checkHeader(evalJs, '/chapters.html', 'Current Chapter', 'button');
  await evalJs(`localStorage.removeItem('out-of-credits:progress:v1')`);
  await openPage(cdp, base, '/chapters.html', `document.querySelector('#level-grid .level-card.locked')`);
  const lockedState = await evalJs(`(() => {
    const cards = [...document.querySelectorAll('#level-grid .level-card')];
    const before = document.querySelector('#level-grid .level-card.active')?.getAttribute('data-level-id') || '';
    const second = cards[1];
    second?.focus();
    second?.click();
    return {
      cards: cards.length,
      openCount: cards.filter((card) => !card.disabled).length,
      secondDisabled: Boolean(second?.disabled),
      active: document.querySelector('#level-grid .level-card.active')?.getAttribute('data-level-id') || '',
      before,
      search: location.search,
      hasIssueRack: Boolean(document.getElementById('issue-rack')),
      hasWorkshopRack: Boolean(document.getElementById('workshop-rack')),
      hasBinder: Boolean(document.getElementById('binder-content')),
      deploy: Boolean(document.getElementById('deploy-fast-btn')),
    };
  })()`);
  assert.equal(lockedState.cards, 11, '/chapters.html must show all 11 sectors of the playable chapter');
  assert.equal(lockedState.openCount, 1, 'a fresh local save opens only the first sector');
  assert.equal(lockedState.secondDisabled, true, 'sectors after an uncleared one stay locked');
  assert.equal(lockedState.active, lockedState.before, 'clicking a locked sector must not select it');
  assert.equal(lockedState.search, '', 'a locked deep-link-free page stays on the first sector');
  assert.equal(lockedState.deploy, true, 'the opened sector keeps Deploy');
  assert.deepEqual([lockedState.hasIssueRack, lockedState.hasWorkshopRack, lockedState.hasBinder], [false, false, false], '/chapters.html must not render #issue-rack, #workshop-rack, or #binder-content');

  await evalJs(`(() => {
    const grid = document.getElementById('level-grid');
    const first = grid.querySelector('.level-card');
    localStorage.setItem('out-of-credits:progress:v1', JSON.stringify({
      [grid.dataset.chapterId]: {
        [first.dataset.levelId]: { cleared: true, bestRank: 'C', bestCommands: 3, bestTimeSec: 12, updatedAt: 1 },
      },
    }));
  })()`);
  await openPage(cdp, base, '/chapters.html', `document.querySelectorAll('#level-grid .level-card:not(.locked)').length === 2`);
  const chState = await evalJs(`(() => {
    const initial = [...document.querySelectorAll('#level-grid .level-card')];
    const openCount = initial.filter((card) => !card.disabled).length;
    const lockedId = initial.find((card) => card.disabled)?.getAttribute('data-level-id') || '';
    initial[0]?.focus();
    initial[0]?.click();
    const second = document.querySelectorAll('#level-grid .level-card')[1];
    second?.focus();
    second?.click();
    const afterCardFocus = document.activeElement?.getAttribute('data-level-id') || '';
    const searchAfterCard = location.search;
    const chaos = document.getElementById('dossier-chaos');
    chaos?.focus();
    chaos?.click();
    const searchAfterChaos = location.search;
    const chaosFocus = document.activeElement?.id || '';
    const deployHref = document.getElementById('deploy-fast-btn')?.getAttribute('href') || '';
    const link = document.createElement('a');
    link.href = '/chapters.html?level=' + encodeURIComponent(lockedId);
    document.body.appendChild(link);
    link.click();
    link.remove();
    return {
      openCount,
      afterCardFocus,
      searchAfterCard,
      searchAfterChaos,
      chaosFocus,
      deployHref,
      lockedId,
      afterLockedLink: document.querySelector('#level-grid .level-card.active')?.getAttribute('data-level-id') || '',
      searchAfterLocked: location.search,
    };
  })()`);
  assert.equal(chState.openCount, 2, 'clearing sector 1 in the local save opens sector 2 only');
  assert.equal(chState.afterCardFocus, 'level-02-task-ram-heist', 'Selecting an opened sector card on /chapters.html must preserve focus');
  assert.equal(chState.searchAfterCard, '?level=level-02-task-ram-heist');
  assert.equal(chState.searchAfterChaos, '?level=level-02-task-ram-heist&chaos=1');
  assert.equal(chState.chaosFocus, 'dossier-chaos', 'Toggling Chaos Contract on /chapters.html must preserve focus');
  assert.ok(chState.deployHref.includes('chaos=1'));
  assert.notEqual(chState.afterLockedLink, chState.lockedId, 'a link to a locked sector must not open it');
  assert.equal(chState.searchAfterLocked.includes(chState.lockedId), false, 'the URL must drop a locked sector id');

  await openPage(cdp, base, '/workshop.html', `document.querySelector('#workshop-rack .perk-card')`);
  await checkHeader(evalJs, '/workshop.html', 'Workshop', 'button');
  await installTauriMock(evalJs);
  const wsState = await evalJs(`(async () => {
    const hasAchTab = Boolean(document.getElementById('tab-achievements'));
    const hasDupExport = Boolean(document.getElementById('chapters-export-save-btn'));
    const buyBtn = document.querySelector('[data-perk-id="perk-linter-goggles"]');
    buyBtn?.focus();
    buyBtn?.click();
    await new Promise((r) => setTimeout(r, 50));
    const focusAfterBuy = document.activeElement?.getAttribute('data-perk-id') || '';
    const flash = document.querySelector('#workshop-rack .workshop-flash')?.textContent || '';
    document.getElementById('tab-bestiary')?.click();
    const bestiaryCards = document.querySelectorAll('#binder-content .binder-card').length;
    const bestiarySearch = location.search;
    return {
      hasAchTab,
      hasDupExport,
      focusAfterBuy,
      flash,
      bestiaryCards,
      bestiarySearch,
      ipcCalls: window.__ipcCalls,
    };
  })()`);
  const bossTagContrast = await measureContrast(evalJs, '.mech-tag.boss');
  const grimoireSearch = await evalJs(`(() => { document.getElementById('tab-grimoire')?.click(); return location.search; })()`);
  assert.equal(wsState.hasAchTab, false, '/workshop.html must not duplicate the Achievements binder sub-tab');
  assert.equal(wsState.hasDupExport, false, '/workshop.html must not duplicate save export buttons');
  assert.equal(wsState.focusAfterBuy, 'perk-linter-goggles', 'Purchasing a Workshop perk must preserve focus');
  assert.ok(wsState.flash.includes('ACH_BASHRC_ARTISAN'));
  assert.ok(wsState.bestiaryCards > 0);
  assert.equal(wsState.bestiarySearch, '?tab=bestiary');
  assert.equal(grimoireSearch, '');
  assert.ok(bossTagContrast >= 4.5, `.mech-tag.boss must meet WCAG AA >= 4.5:1 contrast, got ${bossTagContrast.toFixed(2)}`);
  assert.ok(
    wsState.ipcCalls.some((c) => c.cmd === 'steam_unlock_achievement' && c.args?.apiName === 'ACH_BASHRC_ARTISAN'),
    'Purchasing a Workshop perk on /workshop.html must forward ACH_BASHRC_ARTISAN to Tauri DesktopBridge',
  );

  await openPage(cdp, base, '/', `document.querySelector('#hub-header a[href="/workshop.html"]')`);
  const spaDeepLink = await evalJs(`(async () => {
    window.__alive = 'same document';
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const fetched = performance.getEntriesByType('resource').filter((r) => /\\/(chapters|workshop)\\.html$/.test(new URL(r.name).pathname)).length;
      if (fetched >= 2) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    document.querySelector('#hub-header a[href="/workshop.html"]')?.click();
    const afterDoor = { path: location.pathname, alive: window.__alive, perks: document.querySelectorAll('#workshop-rack .perk-card').length };
    const link = document.createElement('a');
    link.href = '/chapters.html?level=level-02-task-ram-heist';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return {
      afterDoor,
      afterDeep: {
        path: location.pathname,
        search: location.search,
        alive: window.__alive,
        activeLevel: document.querySelector('#level-grid .level-card.active')?.getAttribute('data-level-id') || '',
      },
    };
  })()`);
  assert.deepEqual(spaDeepLink.afterDoor.alive, 'same document');
  assert.equal(spaDeepLink.afterDoor.path, '/workshop.html');
  assert.ok(spaDeepLink.afterDoor.perks > 0);
  assert.equal(spaDeepLink.afterDeep.alive, 'same document');
  assert.equal(spaDeepLink.afterDeep.path, '/chapters.html');
  assert.equal(spaDeepLink.afterDeep.search, '?level=level-02-task-ram-heist');
  assert.equal(spaDeepLink.afterDeep.activeLevel, 'level-02-task-ram-heist');

  await openPage(cdp, base, '/chapters.html?tab=achievements', `document.querySelector('#achievements-rack-host .trophy-card')`);
  assert.equal(await evalJs(`location.pathname`), '/achievements.html', 'Legacy /chapters.html?tab=achievements must route to /achievements.html');
  await openPage(cdp, base, '/chapters.html?tab=bestiary', `document.querySelector('#workshop-rack .perk-card')`);
  assert.equal(await evalJs(`location.pathname + location.search`), '/workshop.html?tab=bestiary', 'Legacy /chapters.html?tab=bestiary must route to /workshop.html?tab=bestiary');
  assert.deepEqual(externalUrls, [], `Expected 0 external runtime requests on /chapters.html and /workshop.html, saw: ${externalUrls.join(', ')}`);
}

async function verifySteamStoreCutoverAndAutoCloud(cdp, evalJs, base) {
  await cdp.send('Page.navigate', { url: `${base}/` });
  await sleep(400);
  const cloudBundle = JSON.stringify({
    format: 'haunted-terminal-save',
    version: 1,
    exportedAt: '2026-11-18T00:00:00Z',
    progress: {},
    metagame: { scrap: 45, unlockedPerks: [], activePerks: [], seenMalware: [], usedCommands: [], awardedRanks: {} },
    achievements: {
      schemaVersion: 1,
      unlocked: { open_weights_init: { id: 'open_weights_init', steamApiName: 'ACH_OPEN_WEIGHTS_INIT', unlockedAt: 100 } },
      stats: { malwareKilled: 0, sectorsCleared: 0, sRanksEarned: 0, clearedMechanics: [], loadedCores: ['qwen'] },
    },
  });
  await installTauriMock(evalJs, { readBundle: cloudBundle, steamRunning: true });
  const cutover = await evalJs(`(async () => {
    const waitlistMod = await import('/src/hub/waitlist.ts');
    const bridgeMod = await import('/src/chapters/steam-bridge.ts');
    const saveMod = await import('/src/chapters/portable-save.ts');
    const liveMeta = {
      status: 'live',
      steamAppId: 480,
      steamDemoAppId: null,
      steamStoreUrl: 'https://store.steampowered.com/app/480/?utm_source=web',
      waitlistFormUrl: '',
    };
    const updatedBtns = waitlistMod.syncSteamCtaLabels(document, liveMeta);
    const btnLabels = [...document.querySelectorAll('[data-open-waitlist]')].map((b) => b.textContent.trim());
    const heroTag = document.querySelector('[data-steam-status-tag]')?.textContent?.trim();
    const validHref = bridgeMod.resolveSteamWishlistHref(liveMeta);
    const badHref = bridgeMod.resolveSteamWishlistHref({ ...liveMeta, steamStoreUrl: 'https://evil.example/app/480' });
    const allowChecks = {
      okSteam: bridgeMod.isAllowedExternalReleaseUrl('https://store.steampowered.com/app/480/?utm_source=web'),
      okGh: bridgeMod.isAllowedExternalReleaseUrl('https://github.com/recferret-bit/OutOfCredits/releases/latest'),
      badTraversal: bridgeMod.isAllowedExternalReleaseUrl('https://github.com/recferret-bit/OutOfCredits/../../evil'),
      badEncoded: bridgeMod.isAllowedExternalReleaseUrl('https://github.com/recferret-bit/OutOfCredits/%2e%2e/evil'),
      badLinkFilter: bridgeMod.isAllowedExternalReleaseUrl('https://store.steampowered.com/linkfilter/?u=https://evil.example'),
    };
    localStorage.clear();
    window.__ipcCalls = [];
    const hydrated = await saveMod.hydrateFromDesktopSaveBundle();
    await new Promise((r) => setTimeout(r, 30));
    return { updatedBtns, btnLabels, heroTag, validHref, badHref, allowChecks, hydrated, ipcCalls: window.__ipcCalls };
  })()`);
  assert.equal(cutover.updatedBtns, 2, 'Both [data-open-waitlist] CTAs (header and funnel) on / must update on live Steam Store cutover');
  assert.ok(cutover.btnLabels.every((t) => t === '★ Wishlist on Steam ↗'), `Expected uniform Steam CTA labels, got: ${cutover.btnLabels.join(' | ')}`);
  assert.equal(cutover.heroTag, 'STEAM EDITION // AVAILABLE ON STEAM');
  assert.deepEqual(cutover.validHref, { href: 'https://store.steampowered.com/app/480/?utm_source=web', external: true });
  assert.deepEqual(cutover.badHref, { href: '/?wishlist=1', external: false });
  assert.deepEqual(cutover.allowChecks, { okSteam: true, okGh: true, badTraversal: false, badEncoded: false, badLinkFilter: false });
  assert.equal(cutover.hydrated, true, 'Cold-boot Auto-Cloud save bundle must hydrate localStorage');
  assert.ok(
    cutover.ipcCalls.some((c) => c.cmd === 'steam_sync_achievements' && c.args?.apiNames?.includes('ACH_OPEN_WEIGHTS_INIT')),
    'Cold-boot Auto-Cloud hydration must sync ACH_* keys to Tauri DesktopBridge',
  );
  assert.equal(
    cutover.ipcCalls.some((c) => c.cmd === 'desktop_write_save_bundle'),
    false,
    'Unmodified Auto-Cloud hydration must not dirty-rewrite out-of-credits-save.json',
  );
}

async function verifyTabSwitchingFlow(cdp, evalJs, base) {
  await openPage(cdp, base, '/comix.html', `document.querySelector('.comix-tile')`);
  await verifyTabSwitching(evalJs, cdp);
  await verifyManualTargetPage(openPage, cdp, evalJs, base);
}

async function verifyTauriHidesDesktopTab(cdp, evalJs, base) {
  const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__TAURI_INTERNALS__ = { invoke: async () => null };',
  });
  try {
    await openPage(cdp, base, '/', `document.querySelector('#hub-header .hub-nav-links')`);
    const items = await evalJs(`(() => ({
      main: [...document.querySelectorAll('#hub-header .hub-nav-links > *')].map((e) => e.textContent.trim()),
      corner: [...document.querySelectorAll('#hub-header .hub-nav-corner > *')].map((e) => e.textContent.trim()),
    }))()`);
    assert.ok(items.main[0] === 'Play Demo' || items.main[0] === 'Continue', `Tauri play control, got ${items.main[0]}`);
    assert.deepEqual(items.main.slice(1), ['Current Chapter', 'Workshop', 'Comix', 'Achievements', 'Field Terminal'], 'Tauri desktop header must omit Desktop Builds');
    assert.deepEqual(items.corner, ['Steam Coming Soon']);
    await openPage(cdp, base, '/desktop.html', `document.getElementById('hero-telemetry-strip')`);
    assert.equal(await evalJs(`location.pathname`), '/', 'Tauri desktop must redirect /desktop.html to /');
  } finally {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
}

async function verifyLandingFlows(cdp, base, externalUrls) {
  const evalJs = makeEvaluator(cdp);
  await verifyHeroAndWaitlistDialog(cdp, evalJs, base, externalUrls);
  await verifyAchievementsPage(cdp, evalJs, base, externalUrls);
  await verifyDesktopPage(cdp, evalJs, base, externalUrls);
  await verifyComixPage(cdp, evalJs, base, externalUrls);
  await verifyTabSwitchingFlow(cdp, evalJs, base);
  await verifyHomeAfterImport(cdp, evalJs, base);
  await verifyWishlistDeepLinkAndMobileViewport(cdp, evalJs, base);
  await verifyCurrentChapterAndWorkshop(cdp, evalJs, base, externalUrls);
  await verifySteamStoreCutoverAndAutoCloud(cdp, evalJs, base);
  await verifyTauriHidesDesktopTab(cdp, evalJs, base);
}

async function main() {
  const chromePath = findChrome();
  if (!chromePath) {
    console.log('SKIP landing-smoke: no Chrome binary found');
    return;
  }
  const profile = mkdtempSync(join(tmpdir(), 'haunted-landing-smoke-'));
  let vite = null;
  let chrome = null;
  const errors = [];
  const externalUrls = [];

  try {
    const srv = await startPageServer(5368, { hmr: false, watch: null });
    vite = srv.vite;
    const base = srv.base.replace(/\/$/, '');
    const launched = await launchChromeCdp(chromePath, profile, new URL(base).origin, errors, externalUrls);
    chrome = launched.chrome;
    await verifyLandingFlows(launched.cdp, base, externalUrls);
    assert.deepEqual(errors, [], `Console/page errors during landing-smoke: ${errors.join(' | ')}`);
    launched.cdp.close();
    console.log('PASS landing-smoke: Home, Desktop Builds, Achievements, Comix, Current Chapter & Workshop tabs, <dialog> validation, offline fonts (0 external URLs), and save import verified');
  } finally {
    if (chrome && chrome.exitCode === null) chrome.kill();
    if (vite) await vite.close();
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* ignore cleanup race */ }
  }
}

main().catch((err) => {
  console.error(`FAIL landing-smoke: ${err.message}`);
  process.exit(1);
});
