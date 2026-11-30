import { GRIMOIRE_ENTRIES, dossierOf, type MetagameStore } from '../chapters/catalog.js';
import type { ChapterManifest } from '../chapters/types.js';
import { el } from './dom.js';

export type WorkshopBinderTab = 'grimoire' | 'bestiary';

function labeledRow(label: string, text: string, color?: string): HTMLParagraphElement {
  return el('p', { style: color ? `font-size:12px;color:${color};` : 'font-size:12px;' }, el('strong', {}, label), ` ${text}`);
}

/** Renders the two-tab reference binder (Command Grimoire or Hardware Spirit & Malware Dossier) on Workshop. */
export function renderWorkshopBinder(
  host: HTMLElement,
  tab: WorkshopBinderTab,
  chapter: ChapterManifest | undefined,
  meta: MetagameStore,
): void {
  if (tab === 'grimoire') {
    host.replaceChildren(
      ...GRIMOIRE_ENTRIES.map((g) => {
        const practiced = meta.usedCommands.includes(g.command.split(' ')[0] ?? '');
        return el(
          'article',
          { class: 'binder-card' },
          el(
            'div',
            { class: 'level-card-top' },
            el('strong', { style: 'font-family:var(--display);font-size:16px;' }, g.command),
            el('span', { class: 'mech-tag' }, `${g.category}${practiced ? ' [x]' : ''}`),
          ),
          el('code', { class: 'binder-syntax' }, g.syntax),
          labeledRow('Linux Reality:', g.realWorld),
          labeledRow('Comic Stage:', g.comicEffect, '#0a5c44'),
        );
      }),
    );
    return;
  }

  const parodyBanner = el(
    'div',
    { class: 'workshop-flash' },
    '[*] KIRO.D PARODY, TRADEMARK & POST-KIROWEEN NOTICE: The "Big Four" (Anti-Gravy, Codec, Gork, Clod) are original fictional parodies—no real AI brands are used for rival agents. "Kiro" marks belong to Amazon.com, Inc. or its affiliates; all Kiro/Kiroween & ghost elements are a non-affiliated Kiroween 2026 hackathon tribute and will be reworked into original IP after the event before Steam release. Run ',
    el('code', {}, 'kiro disclaimer'),
    ' in the terminal for details.',
  );

  const cards = dossierOf(chapter).map((b) => {
    const seen = meta.seenMalware.includes(b.id);
    const roleCls = `mech-tag ${b.role === 'BOSS' ? 'boss' : b.role === 'ALLY' ? 'hub' : ''}`.trim();
    return el(
      'article',
      { class: 'binder-card' },
      el(
        'div',
        { class: 'level-card-top' },
        el('strong', { style: 'font-family:var(--display);font-size:15px;' }, b.name),
        el('span', { class: roleCls }, `${b.role}${seen ? ' · LOGGED' : ''}`),
      ),
      el('code', { class: 'binder-syntax' }, b.model),
      labeledRow('Hardware Host:', b.hostHardware),
      labeledRow('Counterplay:', b.counterplay, '#8e1f4a'),
    );
  });

  host.replaceChildren(parodyBanner, ...cards);
}
