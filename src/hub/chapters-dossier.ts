import {
  buildPlayUrl,
  getChapterLevels,
  openedSectorCount,
  type ChapterProgressStore,
  type LevelClearRecord,
} from '../chapters/catalog.js';
import type { ChapterLevelSummary, ChapterManifest } from '../chapters/types.js';
import { el } from './dom.js';

export interface ChaptersState {
  chapter: ChapterManifest;
  activeLevel: ChapterLevelSummary;
  launchChaos: boolean;
}

/** Renders the clickable sector grid cards for the active playable chapter. */
export function renderLevelGrid(
  gridEl: HTMLElement,
  state: ChaptersState,
  progress: ChapterProgressStore,
  onSelect: (lvl: ChapterLevelSummary) => void,
): void {
  const openCount = openedSectorCount(state.chapter.levels, progress[state.chapter.id]);
  gridEl.replaceChildren(
    ...state.chapter.levels.map((lvl, index) => {
      const opened = index < openCount;
      const isSelected = opened && lvl.id === state.activeLevel.id;
      const rec = progress[state.chapter.id]?.[lvl.id];
      const stars = '*'.repeat(lvl.difficulty) + '-'.repeat(5 - lvl.difficulty);
      const footStat = !opened
        ? el('span', { class: 'lock-pill' }, 'LOCKED')
        : rec?.cleared
          ? el('span', { class: 'rank-pill' }, `RANK ${rec.bestRank}${rec.chaosCleared ? ' !' : ''}`)
          : el('span', {}, lvl.enemies.length ? `${lvl.enemies.length} threat(s)` : 'Safe Zone');
      const btn = el(
        'button',
        {
          type: 'button',
          class: ['level-card', isSelected ? 'active' : '', opened ? '' : 'locked'].filter(Boolean).join(' '),
          'data-level-id': lvl.id,
          disabled: !opened,
        },
        el(
          'div',
          {},
          el(
            'div',
            { class: 'level-card-top' },
            el('span', { class: 'level-num' }, `LVL ${String(lvl.index).padStart(2, '0')}`),
            el('span', { class: `mech-tag ${lvl.mechanic}` }, lvl.mechanicLabel),
          ),
          el('h4', {}, lvl.title),
          el('div', { class: 'level-cwd' }, lvl.cwd),
        ),
        el('div', { class: 'level-card-foot' }, el('span', { title: `Difficulty ${lvl.difficulty}/5` }, stars), footStat),
      );
      if (opened) btn.addEventListener('click', () => onSelect(lvl));
      return btn;
    }),
  );
}

function comixStripNode(chapter: ChapterManifest): HTMLElement | null {
  if (!chapter.comix) return null;
  const thumbs = Array.from({ length: chapter.comix.pageCount }, (_, i) => {
    const p = i + 1;
    const pad = String(p).padStart(2, '0');
    return el(
      'a',
      { href: `/comic.html?chapter=${encodeURIComponent(chapter.id)}&page=${p}`, title: `Read Page ${p}` },
      el('img', { src: `/comix/${encodeURIComponent(chapter.id)}/page-${pad}.png`, alt: `Page ${p}` }),
    );
  });
  return el(
    'div',
    {},
    el(
      'div',
      { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:11px;' },
      el('strong', { style: 'color:var(--yellow);' }, `COMIX STORY PAGES (${chapter.comix.pageCount})`),
      el('a', { href: `/comic.html?chapter=${encodeURIComponent(chapter.id)}`, style: 'color:var(--teal);' }, 'Open Full Reader >'),
    ),
    el('div', { class: 'comix-strip-thumbs' }, ...thumbs),
  );
}

function personalBestNode(rec: LevelClearRecord | undefined): HTMLElement | null {
  if (!rec?.cleared) return null;
  return el(
    'div',
    { class: 'pb-banner' },
    el('strong', {}, 'SECTOR RECORD:'),
    ' Rank ',
    el('b', {}, rec.bestRank),
    ` · ${rec.bestCommands} cmd(s) · ${rec.bestTimeSec}s${rec.chaosCleared ? ' · Chaos Contract Cleared' : ''}`,
  );
}

function deployControlsNodes(
  state: ChaptersState,
  playFastUrl: string,
  playFullIntroUrl: string,
  onToggleChaos: (checked: boolean) => void,
): HTMLElement[] {
  const chaosInput = el('input', { type: 'checkbox', id: 'dossier-chaos', checked: state.launchChaos });
  chaosInput.checked = state.launchChaos;
  chaosInput.addEventListener('change', () => onToggleChaos(chaosInput.checked));
  const toggleRow = el(
    'label',
    { class: 'launch-toggle-row' },
    chaosInput,
    el('span', {}, el('strong', {}, 'Chaos Contract (', el('code', {}, 'cron_chaos'), ')'), ' — randomized PIDs & +25 Silicon Scrap'),
  );
  const introLink =
    state.activeLevel.index === 1 ? el('a', { class: 'comic-btn paper', href: playFullIntroUrl }, 'With Cinematic Intro') : null;
  const actions = el(
    'div',
    { style: 'display:flex;flex-wrap:wrap;gap:10px;' },
    el(
      'a',
      { id: 'deploy-fast-btn', class: 'comic-btn primary', href: playFastUrl, style: 'flex:1;' },
      `Deploy To Level ${String(state.activeLevel.index).padStart(2, '0')} >`,
    ),
    introLink,
  );
  return [toggleRow, actions];
}

/** Renders the right-hand sector dossier panel with personal bests, threats, Chaos toggle, and deploy buttons. */
export function renderLevelDossier(
  dossierEl: HTMLElement,
  state: ChaptersState,
  progress: ChapterProgressStore,
  onToggleChaos: (checked: boolean) => void,
): void {
  const chapter = state.chapter;
  const level = state.activeLevel;
  const fullSpec = getChapterLevels(chapter.id).find((s) => s.id === level.id);
  const rec = progress[chapter.id]?.[level.id];
  const openedCount = openedSectorCount(chapter.levels, progress[chapter.id]);
  const levelOpened = chapter.levels.findIndex((lvl) => lvl.id === level.id) < openedCount;
  const playOpts = { chaos: state.launchChaos };
  const playFastUrl = buildPlayUrl(chapter.id, level, true, playOpts);
  const playFullIntroUrl = buildPlayUrl(chapter.id, level, false, { ...playOpts, intro: level.index > 1 });

  const teachesChips = level.teaches.map((t) => el('span', { class: 'code-chip' }, t));
  const threatChips =
    level.enemies.length > 0
      ? level.enemies.map((e) => el('span', { class: 'enemy-chip' }, `malware.${e}`))
      : [el('span', { class: 'code-chip' }, '0 hostiles (Sanctuary Safe Zone)')];

  dossierEl.replaceChildren(
    ...[
      el('span', { class: 'caption-tag' }, `${chapter.badge} // LEVEL ${String(level.index).padStart(2, '0')} OF ${String(chapter.levels.length).padStart(2, '0')}`),
      el('h3', {}, level.title),
      el('p', { style: 'font-size:12.5px;color:#d8d0c1;' }, fullSpec?.summary ?? chapter.summary),
      personalBestNode(rec),
      el(
        'dl',
        { class: 'dossier-meta' },
        el('dt', {}, 'Directory'),
        el('dd', {}, el('code', {}, level.cwd)),
        el('dt', {}, 'Room Set'),
        el('dd', {}, el('code', {}, `room.${level.roomKind}`)),
        el('dt', {}, 'Mechanic'),
        el('dd', {}, level.mechanicLabel),
        el('dt', {}, 'Ally Spirit'),
        el('dd', {}, chapter.allyNpc.name),
        el('dt', {}, 'Issue Boss'),
        el('dd', {}, `${chapter.boss.name} (`, el('code', {}, `PID ${chapter.boss.pid}`), ')'),
      ),
      el(
        'div',
        {},
        el('div', { style: 'font-size:11px;color:#9e95b5;margin-bottom:5px;font-weight:600;' }, 'TEACHES / SHELL TOOLS'),
        el('div', { class: 'chip-list' }, ...teachesChips),
      ),
      el(
        'div',
        {},
        el('div', { style: 'font-size:11px;color:#9e95b5;margin-bottom:5px;font-weight:600;' }, 'ACTIVE THREATS'),
        el('div', { class: 'chip-list' }, ...threatChips),
      ),
      ...(levelOpened
        ? deployControlsNodes(state, playFastUrl, playFullIntroUrl, onToggleChaos)
        : [el('p', { class: 'lock-pill' }, 'LOCKED — clear the previous sector to open this one.')]),
      comixStripNode(chapter),
    ].filter((x): x is HTMLElement => x !== null),
  );
}
