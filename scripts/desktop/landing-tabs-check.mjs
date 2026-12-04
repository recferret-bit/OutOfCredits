// Tab switching check of landing-smoke.mjs, on the Comix page already open in headless Chrome.
import assert from 'node:assert/strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tab switching is instant: once the pages are fetched a click swaps the content in the same task, with no page load. */
export async function verifyTabSwitching(evalJs, cdp = null) {
  await evalJs(`new Promise((ok) => { const t = setInterval(() => { if (performance.getEntriesByType('resource').filter((r) => /\\/(desktop|achievements|chapters|workshop)\\.html$|\\/$/.test(new URL(r.name).pathname)).length >= 5) { clearInterval(t); ok(true); } }, 50); setTimeout(() => ok(false), 4000); })`);
  await evalJs(`(() => { window.__alive = 'same document'; window.__headerNode = document.querySelector('#hub-header .hub-nav'); })()`);
  const steps = [
    ['/achievements.html', '.trophy-card'],
    ['/desktop.html', '.os-card, main article'],
    ['/chapters.html', '#level-grid .level-card'],
    ['/workshop.html', '#workshop-rack .perk-card'],
    ['/', '#hero-telemetry-strip .telemetry-chip'],
    ['/comix.html', '.comix-tile'],
  ];
  const measureAll = async (label) => {
    let baselineBox = null;
    for (const [href, ready] of steps) {
      const r = await evalJs(`(() => {
        document.querySelector('#hub-header a[href="${href}"]').click();
        const hdr = document.getElementById('hub-header').getBoundingClientRect();
        const main = document.querySelector('body > main.hub-shell').getBoundingClientRect();
        return { path: location.pathname, alive: window.__alive, sameHeader: window.__headerNode === document.querySelector('#hub-header .hub-nav'),
          drawn: document.querySelectorAll('${ready}').length > 0, mains: document.querySelectorAll('body > main').length,
          current: [...document.querySelectorAll('#hub-header [aria-current="page"]')].length,
          box: {
            clientW: document.documentElement.clientWidth,
            hdrLeft: Math.round(hdr.left),
            hdrW: Math.round(hdr.width),
            mainLeft: Math.round(main.left),
            mainW: Math.round(main.width),
          } };
      })()`);
      assert.equal(r.path, href, `${href}: the URL follows the tab`);
      assert.equal(r.alive, 'same document', `${href}: no page load (same document)`);
      assert.equal(r.sameHeader, true, `${href}: the header node is never replaced`);
      assert.equal(r.drawn, true, `${href}: the page is drawn in the same task as the click`);
      assert.equal(r.mains, 1, `${href}: exactly one <main>`);
      assert.equal(r.current, 1, `${href}: one current tab`);
      if (!baselineBox) baselineBox = r.box;
      else assert.deepEqual(r.box, baselineBox, `${href} (${label}): view width and alignment must stay constant regardless of vertical scrollbar`);
    }
  };
  await measureAll('1440x900');
  if (cdp) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    await measureAll('1024x768');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  await evalJs(`history.back()`);
  await sleep(300);
  assert.equal(await evalJs(`location.pathname + ':' + Boolean(document.querySelector('#hero-telemetry-strip .telemetry-chip')) + ':' + window.__alive`), '/:true:same document', 'Back returns to Home inside the same document');
  const terminal = await evalJs(`(() => {
    document.querySelector('#hub-header a[href="/?terminal=1"]').click();
    const shown = {
      path: location.pathname,
      search: location.search,
      alive: window.__alive,
      sameHeader: window.__headerNode === document.querySelector('#hub-header .hub-nav'),
      marketingHidden: document.getElementById('home-marketing')?.hidden === true,
      bookShown: Boolean(document.getElementById('manual-locked-panel') || document.querySelector('.mb-book-shell')),
      current: [...document.querySelectorAll('#hub-header [aria-current="page"]')].map((e) => e.textContent.trim()),
    };
    document.querySelector('#hub-header a.hub-brand').click();
    return {
      shown,
      home: {
        path: location.pathname + location.search,
        alive: window.__alive,
        marketingHidden: document.getElementById('home-marketing')?.hidden === true,
        hero: Boolean(document.querySelector('#hero-telemetry-strip .telemetry-chip')),
      },
    };
  })()`);
  assert.equal(terminal.shown.path, '/', 'Field Terminal stays on Home');
  assert.equal(terminal.shown.search, '?terminal=1', 'Field Terminal sets ?terminal=1 without a page load');
  assert.equal(terminal.shown.alive, 'same document', 'Field Terminal does not load another page');
  assert.equal(terminal.shown.sameHeader, true, 'Field Terminal keeps the header node');
  assert.equal(terminal.shown.marketingHidden, true, 'Field Terminal hides the hero');
  assert.equal(terminal.shown.bookShown, true, 'Field Terminal draws the book or the locked card in the same task');
  assert.deepEqual(terminal.shown.current, ['Field Terminal'], 'Field Terminal is the current header item');
  assert.equal(terminal.home.path, '/', 'The brand mark brings the hero back');
  assert.equal(terminal.home.alive, 'same document');
  assert.equal(terminal.home.marketingHidden, false);
  assert.equal(terminal.home.hero, true);
  assert.equal(await evalJs(`(() => { document.querySelector('#hub-header [data-open-waitlist]').click(); const o = document.getElementById('steam-waitlist-dialog').open; document.getElementById('steam-waitlist-dialog').close(); return o; })()`), true, 'The Steam dialog still opens after tab switches');
}

/** The header's Steam button opens the waitlist dialog on the page itself. */
export async function verifySteamOpensInPlace(evalJs, path) {
  const steam = await evalJs(`(() => {
    const before = location.href;
    document.querySelector('#hub-header [data-open-waitlist]').click();
    const dlg = document.getElementById('steam-waitlist-dialog');
    const out = { open: dlg.open, same: location.href === before, email: Boolean(document.getElementById('waitlist-email')) };
    dlg.close();
    return out;
  })()`);
  assert.deepEqual(steam, { open: true, same: true, email: true }, `${path}: Steam Coming Soon opens the dialog without leaving the page`);
}

/** Home has no entry-door block and no Field Manual slots. Field Terminal opens the book view on Home. */
export async function verifyLandingManualLinks(evalJs, measureContrast, unlocked = false) {
  const links = await evalJs(`(() => ({
    tty: Boolean(document.getElementById('home-manual-tty')),
    demo: Boolean(document.getElementById('home-manual-demo-slot')),
    doors: Boolean(document.getElementById('entry-doors') || document.querySelector('[aria-labelledby="entry-doors"]')),
    header: document.querySelector('#hub-header a[href="/?terminal=1"]')?.textContent.trim() || '',
  }))()`);
  const state = unlocked ? 'after a save import' : 'on a fresh visit';
  assert.deepEqual(
    links,
    { tty: false, demo: false, doors: false, header: 'Field Terminal' },
    `Home ${state} keeps Field Terminal in the header and has no entry doors or Field Manual slots`,
  );
  const headerRatio = await measureContrast(evalJs, '#hub-header a[href="/?terminal=1"]');
  assert.ok(headerRatio >= 4.5, `#hub-header a[href="/?terminal=1"] contrast must be >= 4.5, got ${headerRatio.toFixed(2)}`);
}

export async function verifyManualTargetPage(openPage, cdp, evalJs, base) {
  await openPage(cdp, base, '/manual.html', `document.getElementById('manual-locked-panel')`);
  const lockedOk = await evalJs(`(() => Boolean(document.getElementById('manual-locked-panel') && !document.querySelector('.mb-book-shell')))()`);
  assert.equal(lockedOk, true, '/manual.html must show locked state before ACH_FIELD_MANUAL is earned');

  await evalJs(`(() => {
    const raw = JSON.parse(localStorage.getItem('out-of-credits:achievements:v1') || '{"schemaVersion":1,"unlocked":{},"stats":{}}');
    raw.unlocked = raw.unlocked || {};
    raw.unlocked.field_manual = { id: 'field_manual', steamApiName: 'ACH_FIELD_MANUAL', unlockedAt: 1700000002000 };
    localStorage.setItem('out-of-credits:achievements:v1', JSON.stringify(raw));
  })()`);
  await openPage(cdp, base, '/manual.html', `document.querySelector('#mb-search-input')`);
  const ok = await evalJs(`(() => Boolean(document.querySelector('.mb-book-shell') && document.documentElement.scrollWidth <= window.innerWidth))()`);
  assert.equal(ok, true, 'After ACH_FIELD_MANUAL unlocks, /manual.html must load standalone Field Manual cleanly without overflow');
}
