import { AssetRegistry } from '../assets/asset-registry.js';
import { CHAPTER_MANIFESTS, getChapterPack, hasChapterProgress, readChapterProgress } from '../chapters/catalog.js';
import { createChapterSession, isChapterSession } from '../chapters/chapter-session.js';
import { hydrateFromDesktopSaveBundle } from '../chapters/portable-save.js';
import type { LabConfig } from '../chapters/session-lab-types.js';
import {
  isTauriDesktop,
  querySteamStatus,
  requestSteamFloatingKeyboard,
  wireExternalLinksForDesktop,
  wireSteamWishlistLink,
} from '../chapters/steam-bridge.js';
import type { ChapterPack } from '../chapters/types.js';
import { createSession, type Session } from '../game/session.js';
import { ComicStage } from '../renderer/comic-stage.js';
import { readPlayRoute } from './route.js';
import { Play, chapterBanner, readSkipPref, type PlayDom, type SkipTutorial } from './state.js';

function requirePlayDom(editorMode: boolean): PlayDom {
  const mount = document.getElementById('stage-mount');
  const stageWrap = document.getElementById('stage-wrapper');
  const termDockEl = document.getElementById('terminal-dock');
  const editorPaneEl = document.getElementById('code-editor-pane');
  const termEl = document.getElementById('terminal-panel');
  const hudEl = document.getElementById('hud');
  const statsEl = document.getElementById('outro');
  const captionEl = document.getElementById('stage-caption');
  const cineEl = document.getElementById('cinematic');
  const mastheadSubEl = document.getElementById('masthead-sub');
  const manualBtnEl = document.getElementById('tty-manual-btn');
  const manualModalEl = document.getElementById('manual-book-modal');
  // The terminal stays dark and HUD stays hidden until the intro & floor page-flip reveal complete.
  document.body.classList.add('term-off', 'hud-hidden');
  if (editorMode) document.body.classList.add('stage-only');
  if (!mount || !stageWrap || !termEl || !hudEl || !statsEl || !captionEl || !cineEl) {
    throw new Error('Missing shell nodes');
  }
  return {
    mount, stageWrap, termDockEl, editorPaneEl, termEl, hudEl, statsEl, captionEl, cineEl, mastheadSubEl, manualBtnEl, manualModalEl,
  };
}

async function loadStage(mount: HTMLElement): Promise<ComicStage> {
  const registry = new AssetRegistry();
  await registry.reloadAll();
  const stage = new ComicStage(mount, registry);
  stage.buildScene();
  if (import.meta.env.DEV) {
    const { readInitialShaderState } = await import('../ui/visual-lab.js');
    const boot = readInitialShaderState();
    stage.pixelOn = boot.pixelOn;
    stage.crtOn = boot.crtOn;
    stage.setPixelParams(boot.pixel);
    stage.setCrtParams(boot.crt);
    stage.setInk(boot.ink);
    stage.setStorm(boot.stormOn, boot.storm);
    stage.setZoom(boot.zoom);
  } else {
    stage.setInk({ outline: 1, halftone: 0.85 });
    stage.setStorm(true, 0.65);
    stage.setZoom(1);
  }
  stage.applyConfigVisuals();
  return stage;
}

export async function bootPlay(): Promise<Play> {
  const route = readPlayRoute(location.pathname, location.search);
  const urlParams = route.search;
  const editorMode = import.meta.env.DEV && urlParams.get('editor') === '1';
  const dom = requirePlayDom(editorMode);
  const stage = await loadStage(dom.mount);
  const levelParam = route.level;
  const floorParam = route.floor;
  const chapterParam = route.chapter || CHAPTER_MANIFESTS[0]?.id || '';
  let draft: ChapterPack | null = null;
  let lab: LabConfig | null = null;
  if (import.meta.env.DEV) {
    // `?draft=1` plays the chapter editor's unsaved pack; its progress and scrap are never recorded.
    if (urlParams.get('draft') === '1') {
      const { readDraftPack } = await import('../chapters/draft.js');
      draft = readDraftPack(chapterParam);
    }
    if (draft !== null && urlParams.get('lab') === '1') {
      const { labConfigFor } = await import('./lab.js');
      lab = labConfigFor(urlParams, true, chapterParam);
    }
  }
  const pack = draft ?? getChapterPack(chapterParam);
  const isPreview = import.meta.env.DEV && (draft !== null || editorMode || urlParams.get('preview') === '1');
  if (!isPreview && !lab) await hydrateFromDesktopSaveBundle();
  const chapterManifest = lab?.classic ? undefined : pack?.manifest;
  const session: Session = lab?.classic
    ? createSession({ lab })
    : pack
      ? createChapterSession({
          chapterId: chapterParam,
          pack,
          preview: isPreview,
          startLevelId: levelParam,
          chaosMode: urlParams.get('chaos') === '1',
          chaosSeed: urlParams.get('seed') ?? undefined,
          ...(lab ? { lab } : { deathCard: true }),
        })
      : createSession();

  if (!isChapterSession(session) && !lab?.classic && floorParam >= 2 && floorParam <= 5) {
    session.debugTeleport(floorParam as 1 | 2 | 3 | 4 | 5);
  }
  wireExternalLinksForDesktop();
  if (dom.mastheadSubEl) {
    const label = chapterManifest ? `${chapterManifest.badge} // ${chapterManifest.title}` : 'CLASSIC FLOORS';
    if (!isPreview && !lab) {
      const compact = chapterManifest?.badge ?? 'CLASSIC';
      const chapLink = document.createElement('a');
      chapLink.href = '/chapters.html';
      chapLink.textContent = 'Chapters';
      const wishLink = document.createElement('a');
      wishLink.id = 'masthead-wishlist-link';
      wishLink.textContent = '* Steam';
      wireSteamWishlistLink(wishLink);
      dom.mastheadSubEl.replaceChildren(
        document.createTextNode(`${compact} · `),
        chapLink,
        document.createTextNode(' · '),
        wishLink,
      );
    } else {
      dom.mastheadSubEl.textContent = label;
    }
  }
  if (!isPreview && !lab && isTauriDesktop()) {
    void querySteamStatus().then((st) => {
      if (!st.steamDeck) return;
      dom.termEl.addEventListener('pointerup', () => {
        const r = dom.termEl.getBoundingClientRect();
        void requestSteamFloatingKeyboard({
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.max(200, Math.round(r.width)),
          height: Math.max(80, Math.round(r.height)),
        });
      });
    });
  }

  const skipTutorial = (session as Session & { skipTutorial?: SkipTutorial }).skipTutorial?.bind(session);
  const directMidJump =
    (Boolean(levelParam) && (!isChapterSession(session) || session.getCurrentLevel().index > 1)) ||
    floorParam >= 2;
  const skipIntroPref =
    editorMode ||
    readSkipPref() ||
    ((Boolean(lab) || directMidJump || (isChapterSession(session) && hasChapterProgress(readChapterProgress(), chapterParam))) &&
      urlParams.get('intro') !== '1');

  const play = new Play(dom, stage, session, chapterBanner(session, chapterManifest), skipTutorial, skipIntroPref);
  play.terminalLab = lab;
  play.preview = isPreview;
  play.editorMode = editorMode;
  play.aiPaused = editorMode;
  return play;
}
