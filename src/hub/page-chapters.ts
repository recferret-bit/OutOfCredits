import { CHAPTER_MANIFESTS, pickOpenedLevel, readChapterProgress } from '../chapters/catalog.js';
import { refreshOnSaveChange } from './boot.js';
import { renderLevelDossier, renderLevelGrid, type ChaptersState } from './chapters-dossier.js';
import { captureActiveFocusSelector, restoreActiveFocus } from './focus.js';
import { replaceHubUrl } from './tabs.js';

/** Current Chapter landing tab: playable chapter sector grid + live level dossier. */
export function mount(): void {
  const gridEl = document.getElementById('level-grid');
  const dossierEl = document.getElementById('level-dossier');
  const subtitleEl = document.getElementById('selected-issue-subtitle');
  if (!gridEl || !dossierEl) return;

  const params = new URLSearchParams(window.location.search);
  const reqChapter = params.get('chapter');
  const chapter =
    CHAPTER_MANIFESTS.find((c) => c.status === 'playable' && c.id === reqChapter) ??
    CHAPTER_MANIFESTS.find((c) => c.status === 'playable') ??
    CHAPTER_MANIFESTS[0];
  const firstLevel = chapter?.levels[0];
  if (!chapter || !firstLevel) return;

  const requestedId = params.get('level');
  const state: ChaptersState = {
    chapter,
    activeLevel: firstLevel,
    launchChaos: params.get('chaos') === '1',
  };
  let dirtyUrl = params.has('level') || params.has('chaos') || params.has('chapter');
  let pendingRequest = true;

  const syncUrl = (): void => {
    const hash = window.location.hash;
    const want =
      dirtyUrl || state.launchChaos || state.activeLevel.id !== firstLevel.id
        ? (() => {
            const q = new URLSearchParams();
            q.set('level', state.activeLevel.id);
            if (state.launchChaos) q.set('chaos', '1');
            return `/chapters.html?${q.toString()}${hash}`;
          })()
        : `/chapters.html${hash}`;
    replaceHubUrl(want);
  };

  if (subtitleEl) {
    subtitleEl.textContent = `${chapter.badge}: ${chapter.title} · ${chapter.levels.length} Sectors · Client: ${chapter.clientName} · Mentor: ${chapter.allyNpc.id}`;
  }

  const render = (): void => {
    const focusSel = captureActiveFocusSelector();
    const progress = readChapterProgress();
    const requestId = pendingRequest ? requestedId : state.activeLevel.id;
    pendingRequest = false;
    state.activeLevel = pickOpenedLevel(chapter.levels, progress[chapter.id], requestId) ?? firstLevel;
    syncUrl();
    gridEl.dataset.chapterId = chapter.id;
    renderLevelGrid(gridEl, state, progress, (lvl) => {
      state.activeLevel = lvl;
      dirtyUrl = true;
      render();
    });
    renderLevelDossier(dossierEl, state, progress, (checked) => {
      state.launchChaos = checked;
      dirtyUrl = true;
      render();
    });
    restoreActiveFocus(focusSel);
  };

  render();
  refreshOnSaveChange(render);
}
