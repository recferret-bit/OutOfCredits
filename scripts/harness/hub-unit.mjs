#!/usr/bin/env node
// Unit tests for the landing tabs (spec .kiro/specs/landing-tabs/): the Comix tile model and the header table.
//   node scripts/harness/hub-unit.mjs
// Pure logic through Vite SSR, no browser. The pages themselves are checked by scripts/desktop/landing-smoke.mjs.
import assert from 'node:assert/strict';
import { withProcgen } from './lib/load.mjs';
import { testRunner } from './lib/test-kit.mjs';

const { test, count } = testRunner();
const rec = (cleared) => ({ cleared, bestRank: 'S', bestCommands: 1, bestTimeSec: 1, updatedAt: 0 });
const manifest = (id, status, levels = 3) => ({ id, title: `T ${id}`, subtitle: `S ${id}`, badge: `B ${id}`, status, levels: Array.from({ length: levels }, (_, i) => ({ id: `l${i}` })) });

await withProcgen(async (tiles) => {
  const { buildComixTiles, buildSequenceTiles, buildComixSections } = tiles;

  await test('intro and outro become Watch tiles by role, with the player href, and ignore other sequences', () => {
    const seq = (id, role, status = 'playable') => ({ id, title: `T ${id}`, subtitle: `S ${id}`, role, status });
    const out = buildSequenceTiles([seq('a b', 'opening'), seq('z', 'ending'), seq('m', 'interlude'), seq('d', 'opening', 'draft')]);
    assert.deepEqual(out.map((t) => [t.key, t.badge, t.kind]), [['a b', 'INTRO', 'sequence'], ['z', 'OUTRO', 'sequence']]);
    assert.equal(out[0].watchHref, '/cinematic.html?play=a%20b');
  });

  await test('sections: CHAPTER 1 holds intro, issue, outro; chapters 2 to 5 follow without a header', () => {
    const seq = (id, role) => ({ id, title: id, subtitle: '', role, status: 'playable' });
    const out = buildComixSections([seq('i', 'opening'), seq('o', 'ending')], [manifest('c1', 'playable')], {});
    assert.deepEqual(out.map((s) => s.heading), ['CHAPTER 1', undefined]);
    assert.deepEqual(out[0].tiles.map((t) => t.key), ['i', 'c1', 'o']);
    assert.deepEqual(out[1].tiles.map((t) => t.title), ['CHAPTER 2', 'CHAPTER 3', 'CHAPTER 4', 'CHAPTER 5']);
  });

  await test('a playable chapter is an open tile with progress from cleared levels only', () => {
    const out = buildComixTiles([manifest('c1', 'playable')], { c1: { l0: rec(true), l1: rec(false), l2: rec(true) } }, []);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, 'open');
    assert.deepEqual(out[0].progress, { cleared: 2, total: 3 });
    assert.equal(out[0].readHref, '/comic.html?chapter=c1');
    assert.equal(out[0].playHref, '/play/c1');
  });

  await test('a chapter with no saved progress is open with 0 cleared', () => {
    assert.deepEqual(buildComixTiles([manifest('c1', 'playable', 11)], {}, [])[0].progress, { cleared: 0, total: 11 });
  });

  await test('a chapter that is not playable is a locked tile with no links and no progress', () => {
    const t = buildComixTiles([manifest('c2', 'spec')], {}, [])[0];
    assert.equal(t.kind, 'locked');
    assert.equal(t.readHref, undefined);
    assert.equal(t.playHref, undefined);
    assert.equal(t.progress, undefined);
  });

  await test('the roadmap adds locked tiles CHAPTER 2 to 5 after the chapters, by default', () => {
    const out = buildComixTiles([manifest('c1', 'playable')], {});
    assert.deepEqual(out.map((t) => t.kind), ['open', 'locked', 'locked', 'locked', 'locked']);
    assert.deepEqual(out.slice(1).map((t) => t.title), ['CHAPTER 2', 'CHAPTER 3', 'CHAPTER 4', 'CHAPTER 5']);
    assert.ok(out.slice(1).every((t) => !t.readHref && !t.playHref && !t.progress));
  });

  await test('ids with special characters are escaped in the links', () => {
    const t = buildComixTiles([manifest('a b&c', 'playable')], {}, [])[0];
    assert.equal(t.readHref, '/comic.html?chapter=a%20b%26c');
    assert.equal(t.playHref, '/play/a%20b%26c');
  });

  await test('no manifests still gives the roadmap tiles', () => {
    assert.equal(buildComixTiles([], {}).length, 4);
  });
}, '/src/hub/comix-tiles.ts');

await withProcgen(async (tabs) => {
  await test('the header table: Field Terminal sits right of Achievements, Desktop Builds is last, Steam is top right', () => {
    const items = tabs.hubItems();
    assert.deepEqual(items.map((i) => i.id), ['play', 'chapters', 'workshop', 'comix', 'achievements', 'manual', 'desktop', 'steam']);
    assert.deepEqual(items.filter((i) => i.place === 'main').map((i) => i.id), ['play', 'chapters', 'workshop', 'comix', 'achievements', 'manual', 'desktop']);
    assert.deepEqual(items.filter((i) => i.place === 'corner').map((i) => i.id), ['steam']);
    assert.deepEqual(
      items.filter((i) => i.kind === 'tab').map((i) => [i.tab, i.href]),
      [
        ['chapters', '/chapters.html'],
        ['workshop', '/workshop.html'],
        ['comix', '/comix.html'],
        ['achievements', '/achievements.html'],
        ['desktop', '/desktop.html'],
      ],
    );
    const manual = items.find((i) => i.id === 'manual');
    assert.equal(manual.kind, 'link');
    assert.equal(manual.label, 'Field Terminal');
    assert.equal(manual.href, '/?terminal=1');
    assert.equal(manual.tab, undefined);
    assert.equal(items.find((i) => i.kind === 'steam').href, '/?wishlist=1');
    assert.equal(items.find((i) => i.id === 'chapters').href, '/chapters.html');
    assert.equal(items.find((i) => i.id === 'workshop').href, '/workshop.html');
    const play = items.find((i) => i.id === 'play');
    assert.equal(play.label, 'Play Demo');
    assert.equal(play.pulse, true);
    assert.match(play.href, /^\/play\/[^/]+$/);
    const chapterId = decodeURIComponent(play.href.split('/')[2]);
    const continued = tabs.hubItems(false, { [chapterId]: { reached: { cleared: true } } }).find((i) => i.id === 'play');
    assert.equal(continued.label, 'Continue');
    assert.match(continued.href, new RegExp(`^${play.href}/[^/]+$`));
  });

  await test('resolveHubTarget keeps deep links and redirects legacy /chapters.html params', () => {
    const parse = (raw) => new URL(raw, 'http://localhost');
    assert.deepEqual(tabs.resolveHubTarget(parse('/chapters.html?level=l2&chaos=1')), {
      tab: 'chapters',
      search: '?level=l2&chaos=1',
      hash: '',
    });
    assert.deepEqual(tabs.resolveHubTarget(parse('/workshop.html?tab=bestiary')), {
      tab: 'workshop',
      search: '?tab=bestiary',
      hash: '',
    });
    assert.deepEqual(tabs.resolveHubTarget(parse('/chapters.html?tab=achievements')), {
      tab: 'achievements',
      search: '',
      hash: '',
    });
    assert.deepEqual(tabs.resolveHubTarget(parse('/chapters.html?tab=grimoire')), {
      tab: 'workshop',
      search: '',
      hash: '',
    });
    assert.deepEqual(tabs.resolveHubTarget(parse('/chapters.html?tab=bestiary#metagame-deck')), {
      tab: 'workshop',
      search: '?tab=bestiary',
      hash: '#metagame-deck',
    });
    assert.deepEqual(tabs.resolveHubTarget(parse('/chapters.html#metagame-deck')), {
      tab: 'workshop',
      search: '',
      hash: '#metagame-deck',
    });
    assert.equal(tabs.resolveHubTarget(parse('/manual.html')), null);
    assert.deepEqual(tabs.resolveHubTarget(parse('/?terminal=1')), { tab: 'home', search: '?terminal=1', hash: '' });
    assert.deepEqual(tabs.resolveHubTarget(parse('/?page=3&cmd=ls')), { tab: 'home', search: '?page=3&cmd=ls', hash: '' });
    assert.equal(tabs.isTerminalView('?terminal=1'), true);
    assert.equal(tabs.isTerminalView('?page=2'), true);
    assert.equal(tabs.isTerminalView('?cmd=chmod'), true);
    assert.equal(tabs.isTerminalView('?q=-9'), true);
    assert.equal(tabs.isTerminalView('?wishlist=1'), false);
    assert.equal(tabs.isTerminalView(''), false);
    assert.equal(tabs.terminalClickSearch('?terminal=1', '?page=3&cmd=ls'), '?page=3&cmd=ls&terminal=1');
    assert.equal(tabs.terminalClickSearch('?terminal=1', ''), '?terminal=1');
    assert.equal(tabs.terminalClickSearch('?terminal=1', '?wishlist=1'), '?terminal=1');
    assert.deepEqual(tabs.resolveHubTarget(parse('/desktop.html'), false), { tab: 'desktop', search: '', hash: '' });
    assert.deepEqual(tabs.resolveHubTarget(parse('/desktop.html'), true), { tab: 'home', search: '', hash: '' });
  });

  await test('Tauri desktop omits the Desktop Builds header tab while web keeps it', () => {
    const tauriItems = tabs.hubItems(true);
    assert.deepEqual(tauriItems.map((i) => i.id), ['play', 'chapters', 'workshop', 'comix', 'achievements', 'manual', 'steam']);
    assert.deepEqual(tauriItems.filter((i) => i.place === 'corner').map((i) => i.id), ['steam']);
    assert.equal(tauriItems.some((i) => i.id === 'desktop'), false);
    assert.equal(tabs.hubItems(false).some((i) => i.id === 'desktop'), true);
  });
}, '/src/hub/tabs.ts');

await withProcgen(async (catalog) => {
  const levels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const cleared = (id) => ({ [id]: { cleared: true } });

  await test('the play control is Play Demo until a sector is cleared, then Continue on the frontier', () => {
    const levels = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const manifest = { id: 'ch', levels };
    const cleared = (id) => ({ [id]: { cleared: true } });
    assert.deepEqual(catalog.demoPlayLink(undefined, {}, '/chapters.html'), { label: 'Play Demo', href: '/chapters.html' });
    assert.deepEqual(catalog.demoPlayLink(manifest, {}, '/chapters.html'), { label: 'Play Demo', href: '/play/ch' });
    assert.deepEqual(catalog.demoPlayLink(manifest, { ch: cleared('a') }, '/chapters.html'), { label: 'Continue', href: '/play/ch/b' });
    assert.deepEqual(
      catalog.demoPlayLink(manifest, { ch: { ...cleared('a'), ...cleared('b'), ...cleared('c') } }, '/chapters.html'),
      { label: 'Continue', href: '/play/ch/c' },
    );
  });

  await test('a fresh local save opens only the first sector of the current chapter', () => {
    assert.equal(catalog.openedSectorCount(levels, undefined), 1);
    assert.equal(catalog.openedSectorCount(levels, {}), 1);
    assert.equal(catalog.pickOpenedLevel(levels, {}, 'c')?.id, 'a');
    assert.equal(catalog.pickOpenedLevel(levels, {}, null)?.id, 'a');
  });

  await test('clearing a sector opens only the next one, and a gap does not skip ahead', () => {
    assert.equal(catalog.openedSectorCount(levels, cleared('a')), 2);
    assert.equal(catalog.openedSectorCount(levels, { ...cleared('a'), ...cleared('b') }), 3);
    assert.equal(catalog.openedSectorCount(levels, cleared('b')), 1);
    assert.equal(catalog.pickOpenedLevel(levels, cleared('a'), 'b')?.id, 'b');
    assert.equal(catalog.pickOpenedLevel(levels, cleared('a'), 'c')?.id, 'b');
    assert.equal(catalog.pickOpenedLevel(levels, cleared('a'), 'a')?.id, 'a');
    assert.equal(catalog.pickOpenedLevel(levels, { ...cleared('a'), ...cleared('b'), ...cleared('c') }, null)?.id, 'c');
  });
}, '/src/chapters/catalog.ts');

// Full screen (spec .kiro/specs/fullscreen-mode/): each scenario loads the helper fresh, with its own fake page.
function fakePage({ refuse = false, tauri = null } = {}) {
  const on = { doc: {}, win: {} };
  const add = (bag) => (type, fn) => { (bag[type] ||= []).push(fn); };
  const fire = (bag, type, ev = {}) => (bag[type] || []).forEach((fn) => fn(ev));
  const docEl = {
    requestFullscreen: async () => {
      if (refuse) throw new Error('refused');
      doc.fullscreenElement = docEl;
      fire(on.doc, 'fullscreenchange');
    },
  };
  const doc = {
    fullscreenElement: null,
    documentElement: docEl,
    exitFullscreen: async () => { doc.fullscreenElement = null; fire(on.doc, 'fullscreenchange'); },
    addEventListener: add(on.doc),
  };
  const win = { addEventListener: add(on.win) };
  if (tauri) win.__TAURI_INTERNALS__ = { invoke: tauri };
  globalThis.window = win;
  globalThis.document = doc;
  const key = (k, extra = {}) => {
    const ev = { key: k, repeat: false, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra };
    fire(on.win, 'keydown', ev);
    return ev;
  };
  return { doc, win, key, fire: (type) => fire(on.win, type) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
function dropFakePage() {
  delete globalThis.window;
  delete globalThis.document;
}

await withProcgen(async (fs) => {
  await test('fullscreen (web): F11 toggles the page, the change callback and isFullscreen follow, one listener per page', async () => {
    const page = fakePage();
    try {
      const seen = [];
      fs.onFullscreenChange((v) => seen.push(v));
      fs.installFullscreenKey();
      fs.installFullscreenKey();
      assert.equal(fs.isFullscreen(), false);
      const ev = page.key('F11');
      assert.equal(ev.prevented, true, 'the browser F11 is replaced');
      await settle();
      assert.equal(fs.isFullscreen(), true);
      page.key('F11', { repeat: true });
      await settle();
      assert.equal(fs.isFullscreen(), true, 'a held F11 does not toggle again');
      assert.equal(await fs.toggleFullscreen(), false);
      assert.deepEqual(seen, [true, false], 'one listener, so each toggle notifies once');
      assert.equal(page.key('a').prevented, false, 'other keys pass through');
    } finally {
      dropFakePage();
    }
  });
}, '/src/chapters/fullscreen.ts');

await withProcgen(async (fs) => {
  await test('fullscreen (web): a refused request throws nothing and leaves it off', async () => {
    fakePage({ refuse: true });
    try {
      assert.equal(await fs.toggleFullscreen(), false);
      assert.equal(fs.isFullscreen(), false);
    } finally {
      dropFakePage();
    }
  });
}, '/src/chapters/fullscreen.ts');

await withProcgen(async (fs) => {
  await test('fullscreen (Tauri): toggles the main window through the window plugin and reads the state back', async () => {
    const calls = [];
    let winOn = true;
    const page = fakePage({
      tauri: async (cmd, args) => {
        calls.push([cmd, args]);
        if (cmd === 'plugin:window|is_fullscreen') return winOn;
        if (cmd === 'plugin:window|set_fullscreen') { winOn = args.value; return null; }
        throw new Error(`unexpected ${cmd}`);
      },
    });
    try {
      const seen = [];
      fs.onFullscreenChange((v) => seen.push(v));
      await settle();
      assert.equal(fs.isFullscreen(), true, 'the window starts full screen (tauri.conf.json)');
      assert.equal(await fs.toggleFullscreen(), false);
      assert.ok(calls.some(([c, a]) => c === 'plugin:window|set_fullscreen' && a.label === 'main' && a.value === false));
      assert.equal(page.doc.fullscreenElement, null, 'Tauri never uses the page Fullscreen API');
      winOn = true;
      page.fire('resize');
      await settle();
      assert.equal(fs.isFullscreen(), true, 'a change made by the OS is picked up on resize');
      assert.deepEqual(seen, [true, false, true]);
    } finally {
      dropFakePage();
    }
  });
}, '/src/chapters/fullscreen.ts');

console.log(`\nhub unit: ${count()} tests passed`);
