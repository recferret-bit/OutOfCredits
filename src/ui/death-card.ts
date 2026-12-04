import type { DeathCardView } from '../game/types.js';
import { dom } from './dom-lite.js';
import { clock } from './hud.js';

/** The play-screen card shown when a chapter battle kills the vibecoder and no SSD backup remains. */
export interface DeathCard {
  show(view: DeathCardView): void;
  hide(): void;
  focus(): void;
}

/** Mounts `#death-card` into the stage wrapper. The Restart level button calls `onRestart`. */
export function mountDeathCard(host: HTMLElement, onRestart: () => void): DeathCard {
  const source = dom('p', { id: 'death-source' }, ['']);
  const killed = dom('dd', { id: 'death-killed' }, ['']);
  const time = dom('dd', { id: 'death-time' }, ['0:00']);
  const commands = dom('dd', { id: 'death-commands' }, ['0']);
  const deaths = dom('dd', { id: 'death-deaths' }, ['0']);
  const backups = dom('dd', { id: 'death-backups' }, ['0']);
  const button = dom('button', { type: 'button', id: 'death-restart' }, ['Restart level']);
  button.addEventListener('click', onRestart);
  const root = dom('div', {
    id: 'death-card',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'death-heading',
  }, [
    dom('div', { class: 'card' }, [
      dom('p', { class: 'kicker' }, ['KERNEL PANIC']),
      dom('h2', { id: 'death-heading' }, ['SESSION WIPED']),
      source,
      dom('dl', {}, [
        dom('dt', {}, ['Killed by']), killed,
        dom('dt', {}, ['Time']), time,
        dom('dt', {}, ['Commands']), commands,
        dom('dt', {}, ['Deaths']), deaths,
        dom('dt', {}, ['Backups']), backups,
      ]),
      button,
    ]),
  ]);
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      button.focus();
    }
  });
  host.append(root);
  return {
    show(view) {
      const line = `${view.source} wiped your session.`;
      source.textContent = line;
      killed.textContent = view.source;
      time.textContent = clock(view.timeSec);
      commands.textContent = String(view.commands);
      deaths.textContent = String(view.deaths);
      backups.textContent = String(view.backups);
      root.classList.add('open');
    },
    hide() {
      root.classList.remove('open');
    },
    focus() {
      button.focus();
    },
  };
}
