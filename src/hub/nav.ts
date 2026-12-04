import { el } from './dom.js';
import { HOME_HREF, TERMINAL_HREF, hubItems, isTerminalView, tabOfPath, type HubItem, type HubTabId } from './tabs.js';

function terminalOnHome(current: HubTabId): boolean {
  return current === 'home' && isTerminalView(window.location.search);
}

function itemIsCurrent(item: HubItem, current: HubTabId): boolean {
  if (item.id === 'manual') return terminalOnHome(current);
  return item.kind === 'tab' && item.tab === current && !terminalOnHome(current);
}

function renderItem(item: HubItem, current: HubTabId): HTMLElement {
  const marks = `${item.id === 'desktop' ? ' hub-nav-tail' : ''}${item.pulse ? ' hub-play hub-play-pulse' : ''}`;
  const cls = `comic-btn ${item.tone}${marks}`;
  if (item.kind === 'steam') {
    // The waitlist dialog exists on every hub page (boot.ts); the button opens it in place.
    return el('button', { type: 'button', class: cls, 'data-open-waitlist': '1' }, item.label);
  }
  const isCurrent = itemIsCurrent(item, current);
  return el('a', { class: isCurrent ? `${cls} active` : cls, href: item.href, 'aria-current': isCurrent ? 'page' : undefined }, item.label);
}

/** The shared header of the hub pages. Fills `#hub-header` (a `<header class="hub-header-wrap">`). */
export function renderHubNav(current: HubTabId, host: HTMLElement | null = document.getElementById('hub-header')): void {
  if (!host) return;
  const items = hubItems();
  const placed = (place: HubItem['place']): HTMLElement[] => items.filter((item) => item.place === place).map((item) => renderItem(item, current));
  host.replaceChildren(
    el('a', { class: 'skip-link', href: '#main-heading' }, 'Skip to main content'),
    el(
      'nav',
      { class: 'hub-nav', 'aria-label': 'Primary Navigation' },
      el(
        'a',
        { class: 'hub-brand', href: HOME_HREF, 'aria-current': current === 'home' && !terminalOnHome(current) ? 'page' : undefined },
        el('span', { class: 'hub-logo-badge' }, 'COMIX // TTY'),
        el('strong', {}, 'OUT OF ', el('span', {}, 'CREDITS')),
      ),
      el('div', { class: 'hub-nav-links' }, ...placed('main')),
      el('div', { class: 'hub-nav-corner' }, ...placed('corner')),
    ),
  );
}

function hrefIsCurrent(href: string, current: HubTabId): boolean {
  const terminal = terminalOnHome(current);
  if (href === HOME_HREF) return current === 'home' && !terminal;
  if (href === TERMINAL_HREF) return terminal;
  return tabOfPath(href) === current;
}

/** Keep the play control's label and sector in step with the save, without redrawing the header. */
export function syncPlayLink(host: HTMLElement | null = document.getElementById('hub-header')): void {
  const link = host?.querySelector<HTMLAnchorElement>('a.hub-play');
  const play = hubItems().find((item) => item.id === 'play');
  if (!link || !play) return;
  link.textContent = play.label;
  link.setAttribute('href', play.href);
}

/** Move the current-tab mark in the header already on the page, without drawing it again (the header never moves). */
export function markCurrentTab(current: HubTabId, host: HTMLElement | null = document.getElementById('hub-header')): void {
  host?.querySelectorAll<HTMLAnchorElement>('.hub-brand, .hub-nav-links a, .hub-nav-corner a').forEach((a) => {
    const isCurrent = hrefIsCurrent(a.getAttribute('href') ?? '', current);
    if (a.classList.contains('comic-btn')) a.classList.toggle('active', isCurrent);
    if (isCurrent) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
