import { CHAPTER_MANIFESTS } from '../chapters/catalog.js';
import { isTauriDesktop } from '../chapters/steam-bridge.js';

/**
 * The header of the hub pages as one table (specs .kiro/specs/landing-tabs/, .kiro/specs/landing-chapters-workshop/).
 * `tab` items are pages of the landing and can be the current one; `link` items leave it; `steam` opens the waitlist dialog.
 */
export type HubTabId = 'home' | 'desktop' | 'achievements' | 'comix' | 'chapters' | 'workshop';

export type HubItemKind = 'tab' | 'link' | 'steam';

export interface HubItem {
  id: string;
  label: string;
  href: string;
  kind: HubItemKind;
  /** The `comic-btn` colour class. */
  tone: 'primary' | 'teal' | 'paper' | 'steam-cta';
  /** Set for tab items: the page they open. */
  tab?: HubTabId;
}

export interface HubTarget {
  tab: HubTabId;
  search: string;
  hash: string;
}

/** The page (URL path) of each tab. */
export const TAB_PATHS: Record<HubTabId, string> = {
  home: '/',
  desktop: '/desktop.html',
  achievements: '/achievements.html',
  comix: '/comix.html',
  chapters: '/chapters.html',
  workshop: '/workshop.html',
};

export const HOME_HREF = TAB_PATHS.home;

/** Updates the address bar via `replaceState` only when pathname, query, or hash changed. */
export function replaceHubUrl(want: string): void {
  const cur = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (cur !== want) window.history.replaceState(null, '', want);
}

/** The tab a URL path opens, or null when it is not a tab page. */
export function tabOfPath(pathname: string): HubTabId | null {
  return (Object.keys(TAB_PATHS) as HubTabId[]).find((tab) => TAB_PATHS[tab] === pathname) ?? null;
}

/**
 * Resolves a same-origin hub URL into its target tab, query and hash, applying legacy `/chapters.html` redirects:
 * `?tab=achievements` -> `/achievements.html`; `?tab=grimoire|bestiary` or `#metagame-deck` -> `/workshop.html`.
 * In Tauri desktop builds, `/desktop.html` redirects to `/` since the user is already running the desktop app.
 */
export function resolveHubTarget(url: Pick<URL, 'pathname' | 'search' | 'hash'>, tauri = isTauriDesktop()): HubTarget | null {
  const tab = tabOfPath(url.pathname);
  if (!tab) return null;
  if (tab === 'desktop' && tauri) return { tab: 'home', search: '', hash: '' };
  if (tab === 'chapters') {
    const params = new URLSearchParams(url.search);
    const subTab = params.get('tab');
    if (subTab === 'achievements') return { tab: 'achievements', search: '', hash: '' };
    if (subTab === 'grimoire' || subTab === 'bestiary' || url.hash === '#metagame-deck') {
      return {
        tab: 'workshop',
        search: subTab === 'bestiary' ? '?tab=bestiary' : '',
        hash: url.hash === '#metagame-deck' ? '#metagame-deck' : '',
      };
    }
  }
  return { tab, search: url.search, hash: url.hash };
}

const WISHLIST_HREF = '/?wishlist=1';

/** The game entry: the first chapter of the catalog (no chapter id is written in code). */
function playHref(): string {
  const first = CHAPTER_MANIFESTS[0];
  return first ? `/play/${encodeURIComponent(first.id)}` : TAB_PATHS.chapters;
}

export function hubItems(tauri = isTauriDesktop()): HubItem[] {
  return [
    { id: 'play', label: 'Play Free Demo', href: playHref(), kind: 'link', tone: 'primary' },
    { id: 'steam', label: 'Steam Coming Soon', href: WISHLIST_HREF, kind: 'steam', tone: 'steam-cta' },
    ...(tauri ? [] : [{ id: 'desktop', label: 'Desktop Builds', href: TAB_PATHS.desktop, kind: 'tab' as const, tone: 'teal' as const, tab: 'desktop' as const }]),
    { id: 'achievements', label: 'Achievements', href: TAB_PATHS.achievements, kind: 'tab', tone: 'paper', tab: 'achievements' },
    { id: 'comix', label: 'Comix', href: TAB_PATHS.comix, kind: 'tab', tone: 'paper', tab: 'comix' },
    { id: 'chapters', label: 'Current Chapter', href: TAB_PATHS.chapters, kind: 'tab', tone: 'paper', tab: 'chapters' },
    { id: 'workshop', label: 'Workshop', href: TAB_PATHS.workshop, kind: 'tab', tone: 'paper', tab: 'workshop' },
  ];
}
