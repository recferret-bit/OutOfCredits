import '../styles/manual-book.css';
import { buildPlayUrl, getChapterPack } from '../chapters/catalog.js';
import { isChapterSession } from '../chapters/chapter-session.js';
import { mountChapterMap } from '../ui/chapter-map.js';
import { mountCodeEditor } from '../ui/code-editor.js';
import { mountDialogOrchestrator } from '../ui/dialog-orchestrator.js';
import { mountHintDialog } from '../ui/hint-dialog.js';
import { mountDeathCard } from '../ui/death-card.js';
import { mountHud } from '../ui/hud.js';
import { mountManualBook } from '../ui/manual-book.js';
import { drawPortrait } from '../renderer/portrait.js';
import { colourise, mountShell } from '../ui/terminal.js';
import { mountPlayAudio, syncPlayAudio } from './audio-sync.js';
import { routeModalAction } from './events.js';
import { clearPlayLaptopProgress, closeLaptop, isLaptopOpen, openLaptop, saveRoomFileToPlay } from './laptop.js';
import { finishPlayLevelTransition } from './loop.js';
import { mountPlayMenu } from './menu.js';
import { anyModalOpen, chapterBanner, closeOtherModals, STORY, writeSkipPref, type Play } from './state.js';

/** Enter during the battle intro skips it; the typed line stays on the prompt and does not run (Req 12). */
function skipBattleIntroOnEnter(play: Play): boolean {
  if (play.lifecycle.phase() !== 'play' || !isChapterSession(play.session)) return false;
  const res = play.session.skipBattleIntro();
  if (!res) return false;
  play.events.emit({ kind: 'apply-tick', res });
  return true;
}

function runShellLine(play: Play, line: string): { output: string; clear?: boolean; stderr?: string } {
  if (play.lifecycle.phase() !== 'play') return { output: '' };
  const session = play.session;
  const res = session.exec(line);
  play.onExec?.(line, res);
  play.execTaunts = [];
  let extra: string[];
  try {
    play.events.emit({ kind: 'apply-events', events: res.events, snap: res.snapshot, printed: res.output });
    const down = Boolean(res.snapshot.deathCard);
    if (isChapterSession(session) && play.codeEditor) {
      const edReq = session.consumeEditorRequest();
      if (edReq && !down) {
        session.holdTurnTimer('editor', true);
        play.codeEditor.open(edReq);
        play.session.bus?.emit({ kind: 'menu', action: 'open' });
      }
    }
    const vimReq = session.consumeVimRequest?.();
    if (!down && vimReq && play.shell.openVim) {
      session.holdTurnTimer?.('editor', true);
      play.session.bus?.emit({ kind: 'menu', action: 'open' });
      play.shell.openVim(vimReq, {
        onSave: (filePath, content) => {
          if (!session.saveEditableFile) return { ok: false, error: 'save unavailable' };
          const savedRes = session.saveEditableFile(filePath, content);
          session.bus?.emit({ kind: 'command', result: savedRes.stderr ? 'fail' : 'ok' });
          play.events.emit({ kind: 'apply-events', events: savedRes.events, snap: savedRes.snapshot, printed: savedRes.output });
          if (savedRes.stderr) return { ok: false, error: savedRes.stderr.trim() };
          return { ok: true, message: savedRes.output };
        },
        onRead: (filePath) => {
          if (!session.readEditableFile) return { ok: false, error: 'reload unavailable' };
          const r = session.readEditableFile(filePath);
          return r.ok ? { ok: true, content: r.content, exists: r.exists ?? true } : { ok: false, error: r.error };
        },
        onExit: (pendingOutput) => {
          session.bus?.emit({ kind: 'menu', action: 'close' });
          session.holdTurnTimer?.('editor', false);
          if (pendingOutput) play.shell.printAbove(colourise(pendingOutput));
          if (!play.editorMode && play.lifecycle.phase() === 'play') window.setTimeout(() => play.shell.focus(), 0);
        },
      });
    }
    const skinReq = session.consumeSkinRequest?.();
    if (skinReq) play.events.emit({ kind: 'skin-change', id: skinReq });
    const manualReq = session.consumeManualRequest?.();
    if (!down && manualReq !== null && manualReq !== undefined && !play.terminalLab) {
      play.events.emit({ kind: 'modal', modal: 'manual', action: 'open', query: manualReq });
    }
    const mapReq = session.consumeMapRequest?.();
    if (!down && mapReq !== null && mapReq !== undefined && !play.terminalLab) {
      play.events.emit({ kind: 'modal', modal: 'map', action: 'open', query: mapReq });
    }
  } finally {
    extra = play.execTaunts ?? [];
    play.execTaunts = null;
  }
  if (extra.length > 0) {
    const sep = res.output && !res.output.endsWith('\n') ? '\n' : '';
    return { output: `${res.output}${sep}${extra.join('\n')}\n`, clear: res.clear, stderr: res.stderr };
  }
  return { output: res.output, clear: res.clear, stderr: res.stderr };
}

function handleNonPausingModalClose(play: Play): void {
  play.events.emit({ kind: 'sync-pause' });
  syncPlayAudio(play);
  if (play.editorMode) return;
  window.setTimeout(() => {
    if (play.lifecycle.phase() === 'play' && !anyModalOpen(play)) {
      play.shell.focus();
    }
  }, 0);
}

export function mountPlayShell(play: Play): void {
  mountPlayAudio(play);
  play.shell = mountShell(play.dom.termEl, {
    run: (line) => runShellLine(play, line),
    complete: (before) => play.session.complete(before),
    prompt() {
      const snap = play.session.snapshot();
      return { cwd: snap.cwd, gold: snap.promptGold };
    },
    onEnter: () => skipBattleIntroOnEnter(play),
    onAudibleKey: (key) => play.session.bus?.emit({ kind: 'key', key }),
  });
  play.shell.setBlocked(true);
  const pane = play.dom.editorPaneEl;
  const dock = play.dom.termDockEl;
  if (pane && dock) {
    play.codeEditor = mountCodeEditor(pane, dock, {
      onSave: (fileName, content) => saveRoomFileToPlay(play, fileName, content),
      onMove: () => play.session.bus?.emit({ kind: 'menu', action: 'move' }),
      onClose: () => {
        play.session.bus?.emit({ kind: 'menu', action: 'close' });
        if (isChapterSession(play.session)) play.session.holdTurnTimer('editor', false);
        if (!play.editorMode && play.lifecycle.phase() === 'play') window.setTimeout(() => play.shell.focus(), 0);
      },
      onLayoutChange: () => {
        window.requestAnimationFrame(() => {
          play.shell.fit();
          play.stage.resize();
        });
      },
    });
  }
  if (play.dom.manualModalEl) {
    play.manualBook = mountManualBook(play.dom.manualModalEl, {
      modal: true,
      onPageChange: (_page, turned, animated) => {
        if (animated) play.session.bus?.emit(turned ? { kind: 'page' } : { kind: 'menu', action: 'move' });
      },
      onSearchDismiss: () => play.session.bus?.emit({ kind: 'menu', action: 'move' }),
      onInsertCommand: (cmd) => {
        play.events.emit({ kind: 'modal', modal: 'manual', action: 'close' });
        if (play.shell.dialogLocked) return;
        play.shell.setInput(cmd);
        window.setTimeout(() => play.shell.focus(), 0);
      },
      onClose: () => handleNonPausingModalClose(play),
    });
  }
}

function openHintDialog(play: Play): void {
  if (!play.hintDialog || !play.lifecycle.canOpenHint(play.dom.statsEl.classList.contains('open'))) return;
  closeOtherModals(play, 'hint');
  play.hintDialog.open(play.session.snapshot());
}

function openMenuModal(play: Play): void {
  if (!play.menu) return;
  const statsOpen = play.dom.statsEl.classList.contains('open');
  if (!play.lifecycle.canOpenEscMenu(statsOpen) || play.codeEditor?.isOpen() || play.shell?.isVimOpen?.()) return;
  closeOtherModals(play, 'menu');
  play.menu.open(play.session.snapshot());
}

function openManualModal(play: Play, queryOrPage?: string | number): void {
  if (!play.manualBook || !play.lifecycle.canOpenManualOrMap()) return;
  if (!play.session.snapshot().inventory.items.includes('manual')) return;
  closeOtherModals(play, 'manual');
  play.manualBook.open(queryOrPage);
  play.events.emit({ kind: 'sync-pause' });
  syncPlayAudio(play);
}

function closeManualModal(play: Play): void {
  if (!play.manualBook?.isOpen()) return;
  play.manualBook.close();
  syncPlayAudio(play);
}

function openChapterMap(play: Play, queryOrIndex?: string | number): void {
  if (!play.chapterMap || !play.lifecycle.canOpenManualOrMap()) return;
  if (!play.session.snapshot().inventory.items.includes('map')) return;
  closeOtherModals(play, 'map');
  play.chapterMap.open(queryOrIndex);
  play.events.emit({ kind: 'sync-pause' });
  syncPlayAudio(play);
}

function closeChapterMap(play: Play): void {
  if (!play.chapterMap?.isOpen()) return;
  play.chapterMap.close();
  syncPlayAudio(play);
}

function playAgain(play: Play, skip: boolean): void {
  if (play.lifecycle.phase() !== 'stats') return;
  clearPlayLaptopProgress();
  play.laptopBooted = false;
  play.skipIntroPref = skip;
  writeSkipPref(skip);
  play.hud?.hideStats();
  window.clearTimeout(play.cardTimer);
  finishPlayLevelTransition(play, true);
  play.stashedFloorCard = null;
  play.lifecycle.resetForPlayAgain();
  const res = play.session.restart({ intro: true });
  play.activeBanner = isChapterSession(play.session)
    ? chapterBanner(play.session, getChapterPack(play.session.chapterId)?.manifest)
    : STORY;
  play.shell.reset();
  play.events.emit({ kind: 'apply-events', events: res.events, snap: res.snapshot });
  play.events.emit({ kind: 'run-start' });
}

export function mountPlayHud(play: Play): void {
  play.dialogs?.clear();
  const chapter = isChapterSession(play.session) ? play.session : null;
  play.dialogs = mountDialogOrchestrator(play.dom.stageWrap, drawPortrait, {
    tutorial: play.tutorial,
    reducedMotion: () => play.stage.reducedMotion.on,
    onRightDialogOpen: () => play.stage.clearDialogueBubble(),
    onDialogOpen: (line) => play.session.bus?.emit({ kind: 'dialog', speaker: line.speaker }),
    onDialogIdle: () => {
      if (!isChapterSession(play.session)) return;
      const snap = play.session.finishScriptDialog?.();
      if (snap) play.events.emit({ kind: 'paint', snap });
    },
  });
  play.dialogBox = play.dialogs.box;
  play.hintDialog = mountHintDialog(play.dom.stageWrap, {
    onClose: (returnFocus) => {
      play.session.bus?.emit({ kind: 'menu', action: 'move' });
      if (play.editorMode) return;
      window.setTimeout(() => {
        if (anyModalOpen(play, ['editor'])) return;
        if (play.codeEditor?.isOpen()) {
          const editorTarget = returnFocus?.isConnected && returnFocus.closest('#code-editor-pane')
            ? returnFocus
            : play.dom.editorPaneEl?.querySelector<HTMLElement>('#ce-textarea, textarea');
          editorTarget?.focus({ preventScroll: true });
          return;
        }
        if (play.lifecycle.phase() === 'play') play.shell.focus();
      }, 0);
    },
  });
  play.chapterMap = mountChapterMap(play.dom.stageWrap, {
    getManifest: () => (chapter ? getChapterPack(chapter.chapterId)?.manifest : undefined),
    getCurrentLevelId: () => (chapter ? chapter.getCurrentLevel().id : null),
    hasUnsavedLevelProgress: () => play.session.snapshot().commands > play.levelEntryCommands,
    onMove: () => play.session.bus?.emit({ kind: 'menu', action: 'move' }),
    onOpen: () => play.session.bus?.emit({ kind: 'menu', action: 'open' }),
    onDeploy: (level, chapterId) => {
      if (isChapterSession(play.session)) {
        const res = play.session.jumpToLevel(level.id);
        const arr = play.session.arriveLevel();
        play.activeBanner = chapterBanner(play.session, getChapterPack(play.session.chapterId)?.manifest);
        play.levelEntryCommands = arr.snapshot.commands;
        const printed = [res.output, arr.output].filter(Boolean).join('');
        if (printed) play.shell.printAbove(colourise(printed, arr.stderr ?? res.stderr));
        play.events.emit({ kind: 'apply-events', events: [...res.events, ...arr.events], snap: arr.snapshot, printed });
        const params = new URLSearchParams(location.search);
        const nextUrl = buildPlayUrl(play.session.chapterId, level.id, true, {
          chaos: params.get('chaos') === '1',
          seed: params.get('seed') ?? undefined,
          ...(import.meta.env.DEV ? { dev: params.get('dev') === '1' } : {}),
        });
        window.history.replaceState(null, '', nextUrl);
        if (!play.editorMode) {
          window.setTimeout(() => {
            if (play.lifecycle.phase() === 'play') play.shell.focus();
          }, 0);
        }
      } else {
        window.location.assign(buildPlayUrl(chapterId, level.id, true));
      }
    },
    onClose: () => handleNonPausingModalClose(play),
  });
  if (!play.deathCard) {
    play.deathCard = mountDeathCard(play.dom.stageWrap, () => play.events.emit({ kind: 'floor-restart' }));
  }
  play.hud = mountHud(play.dom.hudEl, play.dom.stageWrap, play.dom.statsEl, {
    drawPortrait,
    maxFloors: chapter ? chapter.getLevels().length : 5,
    onHint: () => play.events.emit({ kind: 'modal', modal: 'hint', action: 'toggle' }),
    onMap: () => play.events.emit({ kind: 'modal', modal: 'map', action: 'toggle' }),
    onManual: () => play.events.emit({ kind: 'modal', modal: 'manual', action: 'toggle' }),
    onLaptop: () => play.events.emit({ kind: 'modal', modal: 'laptop', action: 'toggle' }),
    onSkipDialog: () => {
      const statsOpen = play.dom.statsEl.classList.contains('open');
      if (!play.lifecycle.canOpenEscMenu(statsOpen) || !isChapterSession(play.session)) return;
      const res = play.session.skipOpeningDialog();
      if (!res) return;
      play.dialogs?.clear();
      play.events.emit({ kind: 'apply-tick', res });
    },
    onPlayAgain: (skip) => play.events.emit({ kind: 'play-again', skipIntro: skip }),
  });
  play.events.emit({ kind: 'paint', snap: play.session.snapshot() });
}

export function bindPlayInput(play: Play): void {
  const modalTarget = {
    openManual: (q?: string | number) => openManualModal(play, q),
    closeManual: () => closeManualModal(play),
    isManualOpen: () => Boolean(play.manualBook?.isOpen()),
    openMap: (q?: string | number) => openChapterMap(play, q),
    closeMap: () => closeChapterMap(play),
    isMapOpen: () => Boolean(play.chapterMap?.isOpen()),
    openHint: () => openHintDialog(play),
    closeHint: () => play.hintDialog?.close(),
    isHintOpen: () => Boolean(play.hintDialog?.isOpen()),
    openMenu: () => openMenuModal(play),
    closeMenu: () => play.menu?.close(),
    isMenuOpen: () => Boolean(play.menu?.isOpen()),
    openLaptop: () => openLaptop(play, () => handleNonPausingModalClose(play)),
    closeLaptop: () => closeLaptop(play),
    isLaptopOpen: () => isLaptopOpen(play),
  };
  play.events.subscribe((ev) => {
    if (ev.kind === 'session-swapped') {
      mountPlayHud(play);
    } else if (ev.kind === 'play-again') {
      playAgain(play, ev.skipIntro);
    } else if (ev.kind === 'modal') {
      routeModalAction(modalTarget, ev);
    }
  });

  play.dom.manualBtnEl?.addEventListener('click', () => play.events.emit({ kind: 'modal', modal: 'manual', action: 'toggle' }));
  window.addEventListener('keydown', (e) => {
    if (play.lifecycle.hasReason('death')) {
      const inCard = e.target instanceof Element && Boolean(e.target.closest('#death-card'));
      if (!inCard) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    if (e.key === 'Enter' && !e.repeat && play.lifecycle.hasReason('transition')) {
      e.preventDefault();
      e.stopPropagation();
      finishPlayLevelTransition(play, true);
      if (!play.editorMode) {
        window.setTimeout(() => {
          if (play.lifecycle.phase() === 'play' && !anyModalOpen(play)) play.shell.focus();
        }, 0);
      }
      return;
    }
    if (e.key === 'F1' || e.key === 'F3' || e.key === 'F4') {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
    }
    if (e.key === 'F1') play.events.emit({ kind: 'modal', modal: 'manual', action: 'toggle' });
    else if (e.key === 'F3') play.events.emit({ kind: 'modal', modal: 'map', action: 'toggle' });
    else if (e.key === 'F4') play.events.emit({ kind: 'modal', modal: 'laptop', action: 'toggle' });
  }, true);

  let fitFrame = 0;
  const refit = () => {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(() => {
      play.shell.fit();
      play.stage.resize();
    });
  };
  window.addEventListener('resize', refit);
  new ResizeObserver(refit).observe(play.dom.termEl);

  document.addEventListener('click', (e) => {
    if (play.editorMode) return;
    const el = e.target as Element | null;
    if (!el?.closest('button, .item-slot.clickable') || el.closest('#outro, #cinematic, #code-editor-pane, #manual-book-modal, #esc-menu, #hint-dialog, #hud-hint, #chapter-map-dialog, #hud-map, .item-slot.item-map, .item-slot.item-manual, #laptop-overlay, .item-slot.item-laptop')) return;
    if (play.lifecycle.phase() === 'play' && !anyModalOpen(play)) {
      window.setTimeout(() => play.shell.focus(), 0);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) play.lifecycle.addReason('hidden');
    else play.lifecycle.deleteReason('hidden');
    play.events.emit({ kind: 'sync-pause' });
  });
  mountPlayMenu(play);
}
