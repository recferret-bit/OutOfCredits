import { CHAPTER_MANIFESTS, isFieldManualAvailable } from '../chapters/catalog.js';
import type { AppEvent } from '../contracts/app-bus.js';
import { dom } from '../contracts/dom.js';
import { resolveManualPageIndex } from '../game/manual-catalog.js';
import type { BookPage } from '../game/manual-types.js';
import { mountManualBook, type ManualBook } from './manual-book.js';

/**
 * The Field Terminal view on Home. The locked card or the book, mounted into `#manual-mount`.
 * Sounds go out through `emit` so this file does not start its own music.
 */

let book: ManualBook | null = null;
let hostEl: HTMLElement | null = null;

export function releaseLandingManual(): void {
  const current = book;
  book = null;
  hostEl = null;
  current?.destroy();
}

function syncUrl(page: BookPage): void {
  const url = new URL(window.location.href);
  url.searchParams.set('page', String(page.index + 1));
  if (page.kind === 'command') url.searchParams.set('cmd', page.entry.command);
  else url.searchParams.delete('cmd');
  url.searchParams.delete('q');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

function bookQuery(): { initialQuery?: string; initialPage: number } {
  const params = new URLSearchParams(window.location.search);
  const cmd = params.get('cmd')?.trim() ?? '';
  const query = params.get('q')?.trim() ?? '';
  const pageParam = Number.parseInt(params.get('page') ?? '', 10);
  const initialQuery = cmd || query || undefined;
  const initialPage = initialQuery
    ? resolveManualPageIndex(initialQuery)
    : Number.isFinite(pageParam) && pageParam >= 1
      ? pageParam - 1
      : 0;
  return { initialQuery, initialPage };
}

function buildLockedCard(): HTMLElement {
  const first = CHAPTER_MANIFESTS[0];
  const playHref = first ? `/play/${encodeURIComponent(first.id)}` : '/chapters.html';
  return dom('section', { id: 'manual-locked-panel', class: 'edition-card' }, [
    dom('div', {}, [
      dom('div', { class: 'door-card-top' }, [
        dom('span', { class: 'door-kicker orange' }, ['FIELD MANUAL // LOCKED']),
        dom('span', {}, ['Obtain at Server Hub #1']),
      ]),
      dom('h2', {}, ['Reach Server Hub #1 to Obtain the Unix Field Manual']),
      dom('p', {}, [
        'You enter the machine empty-handed. Clear the opening sectors and reach Server Hub #1 so the Old Bearded Coder can hand you the hardcover Field Manual and Motherboard Map — unlocking ACH_FIELD_MANUAL, F1 in-game, and this standalone reference book.',
      ]),
    ]),
    dom('div', { class: 'hero-cta-row' }, [
      dom('a', { class: 'comic-btn primary', href: playHref }, ['Play Campaign to Unlock']),
      dom('a', { class: 'comic-btn paper', href: '/' }, ['Back to Home']),
    ]),
  ]);
}

/** Draw the locked card or the book. A second call keeps the open book. */
export function renderLandingManual(host: HTMLElement, emit: (event: AppEvent) => void): void {
  if (!isFieldManualAvailable()) {
    releaseLandingManual();
    host.replaceChildren(buildLockedCard());
    return;
  }
  if (book && hostEl === host) return;
  releaseLandingManual();
  host.replaceChildren();
  const { initialQuery, initialPage } = bookQuery();
  hostEl = host;
  book = mountManualBook(host, {
    modal: false,
    initialQuery,
    initialPage,
    onPageChange: (page, turned, animated) => {
      syncUrl(page);
      if (animated) emit(turned ? { kind: 'page' } : { kind: 'menu', action: 'move' });
    },
    onSearchDismiss: () => emit({ kind: 'menu', action: 'move' }),
  });
}
