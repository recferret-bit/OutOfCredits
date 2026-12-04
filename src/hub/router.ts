import { isTauriDesktop } from '../chapters/steam-bridge.js';
import { clearRefresh, setHubMusic } from './boot.js';
import { mount as mountHome } from './hub.js';
import { markCurrentTab } from './nav.js';
import { mount as mountAchievements } from './page-achievements.js';
import { mount as mountChapters } from './page-chapters.js';
import { mount as mountComix } from './page-comix.js';
import { mount as mountDesktop } from './page-desktop.js';
import { mount as mountWorkshop } from './page-workshop.js';
import { isTerminalView, resolveHubTarget, TAB_PATHS, terminalClickSearch, type HubTabId, type HubTarget } from './tabs.js';
import { syncSteamCtaLabels } from './waitlist.js';

/**
 * Tab switching without a page load. The six hub pages share one header and one script. Once the first page is up,
 * the other five pages are fetched and kept; a click on a tab swaps the page content in place (the header and the
 * waitlist dialog never move), updates the URL and mounts the new page. Anything that goes wrong falls back to a normal
 * navigation. Specs: .kiro/specs/landing-tabs/, .kiro/specs/landing-chapters-workshop/.
 */
const MOUNT: Record<HubTabId, () => void> = {
  home: mountHome,
  desktop: mountDesktop,
  achievements: mountAchievements,
  comix: mountComix,
  chapters: mountChapters,
  workshop: mountWorkshop,
};
/** The parts of a hub page that change from tab to tab: everything in `<body>` after the header. */
const CONTENT = 'body > main, body > footer.hub-footer-wrap';

const pages = new Map<HubTabId, Document>();
let current: HubTabId;
/** The newest switch; an older one still waiting for its page gives up. */
let latest = 0;

function targetHref(target: HubTarget): string {
  return `${TAB_PATHS[target.tab]}${target.search}${target.hash}`;
}

function scrollToHashOrTop(hash: string): void {
  if (hash.length > 1) {
    try {
      const el = document.getElementById(decodeURIComponent(hash.slice(1)));
      if (el) {
        el.scrollIntoView();
        return;
      }
    } catch {
      /* ignore malformed hash */
    }
  }
  window.scrollTo(0, 0);
}

async function fetchPage(tab: HubTabId): Promise<Document> {
  const cached = pages.get(tab);
  if (cached) return cached;
  const res = await fetch(TAB_PATHS[tab], { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`${TAB_PATHS[tab]}: ${res.status}`);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  pages.set(tab, doc);
  return doc;
}

function swapContent(doc: Document): void {
  document.querySelectorAll(CONTENT).forEach((node) => node.remove());
  let anchor: Element | null = document.getElementById('hub-header');
  doc.querySelectorAll(CONTENT).forEach((node) => {
    const copy = document.importNode(node, true) as Element;
    anchor?.after(copy);
    anchor = copy;
  });
  document.title = doc.title;
  const description = doc.querySelector('meta[name="description"]')?.getAttribute('content');
  if (description) document.querySelector('meta[name="description"]')?.setAttribute('content', description);
}

function show(target: HubTarget, doc: Document): void {
  clearRefresh();
  swapContent(doc);
  markCurrentTab(target.tab);
  current = target.tab;
  setHubMusic(target.tab);
  syncSteamCtaLabels();
  MOUNT[target.tab]();
  scrollToHashOrTop(target.hash);
}

/** Switch to a tab target. Instant when its page is already fetched; a failure becomes a normal navigation. */
async function go(target: HubTarget, push: boolean): Promise<void> {
  const mine = ++latest;
  const href = targetHref(target);
  if (target.tab === current) {
    if (push && href === `${location.pathname}${location.search}${location.hash}`) return;
    if (push) history.pushState(null, '', href);
    clearRefresh();
    MOUNT[current]();
    scrollToHashOrTop(target.hash);
    return;
  }
  try {
    const doc = pages.get(target.tab) ?? (await fetchPage(target.tab));
    if (mine !== latest) return;
    if (push) history.pushState(null, '', href);
    show(target, doc);
  } catch {
    location.assign(href);
  }
}

/** The hub target a plain left click on this link opens, or null when the browser should handle it. */
function targetOfClick(ev: MouseEvent): HubTarget | null {
  if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return null;
  const a = ev.target instanceof Element ? ev.target.closest('a[href]') : null;
  if (!a || (a.getAttribute('target') ?? '_self') !== '_self' || a.hasAttribute('download')) return null;
  const raw = a.getAttribute('href') ?? '';
  if (!raw || raw.startsWith('#')) return null;
  const url = new URL(raw, location.href);
  if (url.origin !== location.origin) return null;
  if (url.pathname === location.pathname && url.search === location.search && url.hash) return null;
  // Home queries other than the book (the waitlist link) stay a normal navigation.
  if (url.pathname === '/' && url.search && !isTerminalView(url.search)) return null;
  const target = resolveHubTarget(url);
  if (!target) return null;
  const search = terminalClickSearch(url.search, location.search);
  return search === url.search ? target : { tab: target.tab, search, hash: target.hash };
}

/** Fetch every page in the background once the first one is drawn (the one on screen too: it is a tab to come back to). */
function preloadAll(): void {
  const run = (): void => {
    const tauri = isTauriDesktop();
    for (const tab of Object.keys(TAB_PATHS) as HubTabId[]) {
      if (tab === 'desktop' && tauri) continue;
      void fetchPage(tab).catch(() => {});
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 1500 });
  else setTimeout(run, 200);
}

/** Mount the page already in the document and take over the tab links. */
export function startHubRouter(first: HubTabId): void {
  current = first;
  const initial = resolveHubTarget(location);
  if (initial && initial.tab !== first) {
    history.replaceState(null, '', targetHref(initial));
    void go(initial, false);
  } else {
    MOUNT[first]();
    if (location.hash) scrollToHashOrTop(location.hash);
  }
  document.addEventListener('click', (ev) => {
    const target = targetOfClick(ev);
    if (!target) return;
    ev.preventDefault();
    void go(target, true);
  });
  window.addEventListener('popstate', () => {
    const target = resolveHubTarget(location);
    if (target) {
      if (location.pathname !== TAB_PATHS[target.tab]) history.replaceState(null, '', targetHref(target));
      void go(target, false);
    } else {
      location.reload();
    }
  });
  preloadAll();
}
