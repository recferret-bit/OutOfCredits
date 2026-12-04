import '../styles/manual-book.css';
import { hubBus, setHubDispose } from './boot.js';
import { markCurrentTab } from './nav.js';
import { isTerminalView } from './tabs.js';
import { releaseLandingManual, renderLandingManual } from '../ui/manual-landing.js';

/**
 * Home is two views in one document: the marketing page, and Field Terminal.
 * The book view is `/?terminal=1` (also `page`, `cmd`, or `q`). Spec: .kiro/specs/field-terminal-landing-tab/.
 */

const HERO_HEADING = '#home-marketing h1';

function placeHeading(book: boolean): void {
  const hero = document.querySelector(HERO_HEADING);
  const terminal = document.getElementById('field-terminal-heading');
  if (book) {
    hero?.removeAttribute('id');
    terminal?.setAttribute('id', 'main-heading');
    return;
  }
  terminal?.removeAttribute('id');
  if (hero) hero.id = 'main-heading';
}

/** Drop the book and the book-view layout. `clearRefresh` calls this when Home is left. */
export function releaseHomeTerminal(): void {
  document.body.classList.remove('home-terminal');
  releaseLandingManual();
}

/** Show the marketing page or Field Terminal from the current URL. */
export function showHomeView(): void {
  const marketing = document.getElementById('home-marketing');
  const terminal = document.getElementById('field-terminal');
  if (!marketing || !terminal) return;
  const book = isTerminalView(location.search);
  marketing.hidden = book;
  terminal.hidden = !book;
  const footer = document.querySelector('footer.hub-footer-wrap');
  if (footer instanceof HTMLElement) footer.hidden = book;
  document.body.classList.toggle('home-terminal', book);
  placeHeading(book);
  markCurrentTab('home');
  const mount = document.getElementById('manual-mount');
  if (book && mount) renderLandingManual(mount, (event) => hubBus()?.emit(event));
  else releaseLandingManual();
}

/** Register the save redraw and the cleanup for the Home page. */
export function watchHomeView(): void {
  setHubDispose(releaseHomeTerminal);
}
