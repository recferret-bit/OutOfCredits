#!/usr/bin/env node
// Architecture & shared core unit gate: state-machine engine, PlayLifecycle & PlayEventBus,
// KiroCompanion & AgentDirector & EscMenu state machines, pure unix-applets POSIX edge cases,
// and renderer stage-selfcheck FX coverage.
//   node scripts/harness/architecture-unit.mjs     exit 0 = all assertions pass
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { projectRoot, withProcgen } from './lib/load.mjs';
import { testRunner } from './lib/test-kit.mjs';
import { fakeDom } from './props/kit.mjs';

const { test, count } = testRunner();

await withProcgen(async (_procgen, vite) => {
  const load = (path) => vite.ssrLoadModule(path);
  const { createStateMachine, nextMachineState, reachableStates } = await load('/src/contracts/state-machine.ts');
  const {
    WORD_REVEAL_STEP_MS,
    MIN_POST_REVEAL_HOLD_MS,
    countRevealSteps,
    planWordReveal,
    mountWordReveal,
    isReducedMotionPreferred,
  } = await load('/src/contracts/word-reveal.ts');
  const {
    parseDialogMarkdown,
    dialogPlainText,
    clampDialogText,
    formatDialogAnsi,
  } = await load('/src/contracts/dialog-markdown.ts');
  const { colourise } = await load('/src/ui/terminal-colour.ts');
  const { taunt } = await load('/src/ui/tutorial.ts');
  const { PLAY_PHASES, PLAY_PHASE_TRANSITIONS, createPlayLifecycle } = await load('/src/play/lifecycle.ts');
  const { createPlayBus, routeModalAction } = await load('/src/play/events.ts');
  const { anyModalOpen, closeOtherModals } = await load('/src/play/state.ts');
  const {
    KIRO_CORES,
    KIRO_CRACK_TRANSITIONS,
    createKiroCrackMachine,
    KiroCompanion,
    inspectTextWithKiro,
  } = await load('/src/game/kiro.ts');
  const { TUTORIAL_TRANSITIONS, createTutorialMachine, AgentDirector, battleBanner } = await load('/src/game/agents.ts');
  const { ESC_MENU_TRANSITIONS, createEscMenuMachine, stripMarker } = await load('/src/ui/esc-menu.ts');
  const { CHAPTER_MAP_TRANSITIONS, createChapterMapMachine } = await load('/src/ui/chapter-map.ts');
  const { MANUAL_BOOK_TRANSITIONS, createManualBookMachine } = await load('/src/ui/manual-book.ts');
  const { NATIVE_MODAL_TRANSITIONS, createNativeModalMachine, createNativeModal } = await load('/src/ui/modal-dialog.ts');
  const { DIALOG_TRANSITIONS } = await load('/src/ui/dialog-box.ts');
  const { DIALOG_SOCKET_TRANSITIONS, createDialogSocketMachine, mountDialogOrchestrator } = await load('/src/ui/dialog-orchestrator.ts');
  const { VISUAL_LAB_TRANSITIONS, createVisualLabMachine } = await load('/src/ui/visual-lab-panel.ts');
  const { SEARCH_DRAWER_TRANSITIONS, createSearchDrawerMachine } = await load('/src/ui/manual-book-search.ts');
  const { createChapterSession } = await load('/src/chapters/chapter-session.ts');
  const { isDescendantOrSelf, makeNode, makeRoot } = await load('/src/game/tree.ts');
  const { CHAPTER_HANDLERS } = await load('/src/chapters/session-shell.ts');
  const { CHAPTER_COMMANDS } = await load('/src/chapters/session-state.ts');
  const applets = await load('/src/game/unix-applets.ts');
  const { allEvents } = await load('/src/renderer/stage-selfcheck.ts');
  const { LEVEL_TRANSITION_PHASES, LEVEL_TRANSITION_TRANSITIONS } = await load('/src/renderer/stage-level-transition.ts');
  const { fxCuesFor } = await load('/src/renderer/event-fx.ts');
  const { FX_IDS } = await load('/src/renderer/fx-player.ts');
  const { FxCatalog } = await load('/src/procgen/index.ts');
  const { BATTLE_TRANSITIONS } = await load('/src/game/battle.ts');
  const { executeRestartCommand } = await load('/src/game/commands-proc.ts');
  const {
    SETTLED_FPS,
    PANEL_TRANSITIONS,
    createPanelLifecycle,
    resetPanelRuntime,
    panelStatesSnapshot,
  } = await load('/src/cinematic/panel-lifecycle.ts');

  await test('state-machine: transitions, listeners, unsubscribe, reset, and reachableStates', () => {
    const table = {
      a: { NEXT: 'b' },
      b: { NEXT: 'c', BACK: 'a' },
      c: {},
      orphan: { NEXT: 'a' },
    };
    assert.equal(nextMachineState(table, 'a', 'NEXT'), 'b');
    assert.equal(nextMachineState(table, 'a', 'BACK'), null);
    assert.deepEqual([...reachableStates(table, 'a')].sort(), ['a', 'b', 'c']);

    const log = [];
    const fsm = createStateMachine({
      initial: 'a',
      transitions: table,
      onTransition: (to, from, ev) => log.push(`hook:${from}->${to}:${ev}`),
    });
    const unsub = fsm.subscribe((to, from, ev) => log.push(`sub:${from}->${to}:${ev}`));

    assert.equal(fsm.can('BACK'), false);
    assert.equal(fsm.send('BACK'), false);
    assert.equal(fsm.state, 'a');
    assert.equal(log.length, 0);

    assert.equal(fsm.can('NEXT'), true);
    assert.equal(fsm.send('NEXT'), true);
    assert.equal(fsm.state, 'b');
    assert.deepEqual(log, ['hook:a->b:NEXT', 'sub:a->b:NEXT']);

    unsub();
    assert.equal(fsm.send('NEXT'), true);
    assert.equal(fsm.state, 'c');
    assert.equal(log.length, 3); // hook ran, unsubscribed listener did not

    fsm.reset('a');
    assert.equal(fsm.state, 'a');
  });

  await test('PlayLifecycle: reaches every phase and derives pause/overlay gates deterministically', () => {
    const reached = reachableStates(PLAY_PHASE_TRANSITIONS, 'boot');
    for (const p of PLAY_PHASES) assert.ok(reached.has(p), `unreachable play phase: ${p}`);

    const lc = createPlayLifecycle(false);
    assert.equal(lc.phase(), 'boot');
    assert.equal(lc.hasReason('intro'), true);
    assert.equal(lc.derive({ manualOpen: false, mapOpen: false }).shellBlocked, true);
    assert.equal(lc.derive({ manualOpen: false, mapOpen: false }).hideHud, true);

    assert.equal(lc.send('ENTER_INTRO'), true);
    assert.equal(lc.send('BEGIN_PLAY'), true);
    lc.deleteReason('intro');
    assert.equal(lc.phase(), 'play');
    assert.equal(lc.canOpenManualOrMap(), true);
    assert.equal(lc.canOpenEscMenu(false), true);
    assert.equal(lc.canRestartFloor(), true);
    assert.equal(lc.derive({ manualOpen: true, mapOpen: false }).shellBlocked, true);
    assert.equal(lc.derive({ manualOpen: false, mapOpen: false }).clockPaused, false);

    lc.addReason('hidden');
    const hiddenOnly = lc.derive({ manualOpen: false, mapOpen: false });
    assert.equal(hiddenOnly.clockPaused, true);
    assert.equal(hiddenOnly.stormPaused, true);
    assert.equal(hiddenOnly.shellBlocked, false); // hidden alone never blocks terminal
    assert.equal(hiddenOnly.closeOverlays, false);
    lc.deleteReason('hidden');

    lc.addReason('transition');
    const inTransition = lc.derive({ manualOpen: false, mapOpen: false });
    assert.equal(inTransition.clockPaused, true);
    assert.equal(inTransition.stormPaused, true);
    assert.equal(inTransition.shellBlocked, true);
    assert.equal(inTransition.hideHud, false);
    assert.equal(lc.canOpenEscMenu(false), false);
    assert.equal(lc.canRestartFloor(), false);
    lc.deleteReason('transition');

    assert.equal(lc.beginEndingHold(), true);
    assert.equal(lc.beginEndingHold(), false); // idempotent
    assert.equal(lc.canOpenManualOrMap(), false);
    assert.equal(lc.send('BEGIN_ENDING'), true);
    assert.equal(lc.send('FINISH_OUTRO'), true);
    assert.equal(lc.phase(), 'stats');
    assert.equal(lc.canOpenEscMenu(true), false);

    lc.addReason('transition');
    lc.resetForPlayAgain();
    assert.equal(lc.phase(), 'intro');
    assert.equal(lc.isEndingStarted(), false);
    assert.equal(lc.hasReason('intro'), true);
    assert.equal(lc.hasReason('transition'), false);

    lc.resetForLabSwap(true);
    assert.equal(lc.phase(), 'play');
    assert.deepEqual([...lc.reasons], ['hidden']);
  });

  await test('PlayEventBus: fans out typed events and isolates unsubscribed listeners', () => {
    const bus = createPlayBus();
    const a = [];
    const b = [];
    const stopA = bus.subscribe((ev) => a.push(ev.kind));
    bus.subscribe((ev) => b.push(ev.kind));
    bus.emit({ kind: 'run-start' });
    stopA();
    bus.emit({ kind: 'floor-restart' });
    assert.deepEqual(a, ['run-start']);
    assert.deepEqual(b, ['run-start', 'floor-restart']);
  });

  await test('comix panel lifecycle FSM reachability and valid/invalid transitions', () => {
    assert.equal(SETTLED_FPS, 12);
    assert.deepEqual(
      [...reachableStates(PANEL_TRANSITIONS, 'hidden')].sort(),
      ['active', 'archived', 'hidden', 'settled'],
    );
    const map = createPanelLifecycle([
      { id: 'p0', pageIndex: 0 },
      { id: 'p1', pageIndex: 1 },
    ]);
    assert.deepEqual(panelStatesSnapshot(map), { p0: 'hidden', p1: 'hidden' });

    const p0 = map.get('p0');
    assert.equal(p0.machine.send('settle'), false);
    assert.equal(p0.machine.send('reset'), false);
    assert.equal(p0.machine.state, 'hidden');

    assert.equal(p0.machine.send('enter'), true);
    assert.equal(p0.machine.state, 'active');
    assert.equal(p0.machine.send('enter'), false);

    assert.equal(p0.machine.send('settle'), true);
    assert.equal(p0.machine.state, 'settled');
    assert.equal(p0.machine.send('enter'), false);
    assert.equal(p0.machine.send('settle'), false);

    p0.holdAt = 3.25;
    p0.lastStepFrame = 42;
    p0.actorStates.set('hero', { state: 'idle', stateTime: 0.4, deathProgress: 0, look: [1, 0] });

    assert.equal(p0.machine.send('archive'), true);
    assert.equal(p0.machine.state, 'archived');
    assert.equal(p0.machine.send('enter'), false);
    assert.equal(p0.machine.send('settle'), false);
    assert.equal(p0.machine.send('archive'), false);

    resetPanelRuntime(p0);
    assert.equal(p0.machine.state, 'hidden');
    assert.equal(p0.holdAt, null);
    assert.equal(p0.lastStepFrame, -1);
    assert.equal(p0.actorStates.size, 0);
  });

  await test('KiroCompanion crack FSM & AUDIT_RULES inspect heuristics', () => {
    assert.deepEqual([...reachableStates(KIRO_CRACK_TRANSITIONS, 'idle')].sort(), ['cracking', 'idle']);
    const fsm = createKiroCrackMachine();
    assert.equal(fsm.send('STEP'), false); // idle ignores STEP
    assert.equal(fsm.send('START'), true);
    assert.equal(fsm.send('ABORT'), true);
    assert.equal(fsm.state, 'idle');

    // qwen takes 2 steps; leaving sector aborts cleanly; llama takes 3 steps
    const kiro = new KiroCompanion();
    kiro.startCrack('/vault', 'cloud.gate', '/vault/cloud.gate');
    assert.equal(kiro.crackPhase, 'cracking');
    const step1 = kiro.advanceCrack('/vault');
    assert.equal(step1.completedTargetPath, null);
    const step2 = kiro.advanceCrack('/vault');
    assert.equal(step2.completedTargetPath, '/vault/cloud.gate');
    assert.equal(kiro.crackPhase, 'idle');
    assert.equal(kiro.isUnlocked('/vault/cloud.gate'), true);

    kiro.loadCore('llama');
    assert.equal(kiro.mitigateDamage(12).amount, 7);
    kiro.startCrack('/vault', 'gate2', '/vault/gate2');
    assert.equal(kiro.advanceCrack('/vault').completedTargetPath, null); // 1/3
    const aborted = kiro.advanceCrack('/somewhere_else');
    assert.equal(aborted.completedTargetPath, null);
    assert.ok(aborted.note.includes('aborted'));
    assert.equal(kiro.crackPhase, 'idle');

    // AUDIT_RULES coverage
    const leak = inspectTextWithKiro('API_KEY=sk_live_abc', '.env', KIRO_CORES.qwen);
    assert.ok(leak.includes('Leaked live secret'));
    const docker = inspectTextWithKiro('FROM node:99-vibe\nRUN ./cryptominer.sh', 'Dockerfile', KIRO_CORES.deepseek);
    assert.ok(docker.includes('node:20-alpine') && docker.includes('cryptominer.sh'));
    const clean = inspectTextWithKiro('const ok = 1;\n', 'ok.ts', KIRO_CORES.mistral);
    assert.ok(clean.includes('Clean buffer'));
    assert.equal(kiro.loadCore('mistral').ok, true);
    assert.equal(kiro.mitigateRattle(5), 2);
    assert.equal(kiro.bonusStrikeDamage(), 1);
  });

  await test('AgentDirector tutorial FSM reaches all states and locks terminal states until reset', () => {
    assert.deepEqual(
      [...reachableStates(TUTORIAL_TRANSITIONS, 'waiting')].sort(),
      ['abandoned', 'active', 'finished', 'waiting'],
    );
    const fsm = createTutorialMachine();
    assert.equal(fsm.send('START_COMPLETE'), false);
    assert.equal(fsm.send('ARRIVE'), true);
    assert.equal(fsm.send('SKIP'), true);
    assert.equal(fsm.state, 'finished');

    const dir = new AgentDirector();
    assert.equal(dir.tutorialPhase, 'waiting');
    assert.ok(dir.arrive() !== null);
    assert.equal(dir.arrive(), null); // ARRIVE invalid once active
    assert.equal(dir.tutorialPhase, 'active');

    const ch = dir.observe([['ls']], { failed: false, leftDesk: true });
    assert.equal(dir.tutorialPhase, 'finished');
    assert.ok(ch.events.some((e) => e.type === 'TUTORIAL_STEP' && e.done === true));
    assert.equal(dir.active(), false);
    assert.deepEqual(dir.skip(), { text: '', events: [] }); // finished cannot transition again

    dir.reset();
    assert.equal(dir.tutorialPhase, 'waiting');
    dir.abandon();
    assert.equal(dir.tutorialPhase, 'abandoned');
    assert.equal(dir.arrive(), null);
  });

  await test('EscMenu confirm FSM reaches all modes and stripMarker normalizes checklist prefixes', () => {
    assert.deepEqual(
      [...reachableStates(ESC_MENU_TRANSITIONS, 'closed')].sort(),
      ['closed', 'confirm_leave', 'confirm_restart', 'idle'],
    );
    const fsm = createEscMenuMachine();
    assert.equal(fsm.send('ARM_RESTART'), false);
    assert.equal(fsm.send('OPEN'), true);
    assert.equal(fsm.send('ARM_RESTART'), true);
    assert.equal(fsm.send('ARM_LEAVE'), true);
    assert.equal(fsm.send('CANCEL_LEAVE'), true);
    assert.equal(fsm.state, 'idle');
    assert.equal(fsm.send('CLOSE'), true);
    assert.equal(fsm.state, 'closed');

    assert.equal(stripMarker('[ ] Fix bug'), 'Fix bug');
    assert.equal(stripMarker('  [X] Done'), 'Done');
    assert.equal(stripMarker('[x] Checked'), 'Checked');
  });

  await test('unix-applets: chmod, wc, grep, cut, head/tail, rev UTF-8, sed, signals, pkill, and LCP completion', () => {
    assert.equal(applets.applyChmodMode(0o644, 'u+x,go-r'), 0o700);
    assert.equal(applets.applyChmodMode(0o000, '755'), 0o755);
    assert.equal(applets.applyChmodMode(0o644, 'invalid_spec'), null);

    assert.deepEqual(applets.wcStats(''), { lines: 0, words: 0, chars: 0 });
    assert.equal(applets.formatWc('a b\nc\n', '-l'), '2\n');
    assert.equal(applets.formatWc('a b\nc\n', '-wc'), '3 6\n');

    const badGrep = applets.parseGrepArgs([]);
    assert.ok('error' in badGrep);
    const rxFallback = applets.compileGrepRegex('[unclosed', true);
    assert.equal(rxFallback.test('has [UNCLOSED bracket'), true);
    const gSpec = applets.parseGrepArgs(['-in', 'fatal', 'a.log', 'b.log']);
    assert.ok(!('error' in gSpec));
    const gRes = applets.runGrepSources(
      [{ name: 'a.log', text: 'ok\nFATAL hit\n' }, { name: 'b.log', text: 'fatal two\n' }],
      gSpec,
    );
    assert.equal(gRes.hits, 2);
    assert.equal(gRes.stdout, 'a.log:2:FATAL hit\nb.log:1:fatal two\n');

    const badCut = applets.parseCutArgs(['-d:', '-fx']);
    assert.ok('error' in badCut);
    const cSpec = applets.parseCutArgs(['-d:', '-f1,3-']);
    assert.ok(!('error' in cSpec));
    assert.equal(applets.applyCutText('a:b:c:d\nplain\n', cSpec), 'a:c:d\nplain\n');
    const cField2 = applets.parseCutArgs(['-d:', '-f2']);
    assert.ok(!('error' in cField2));
    assert.equal(applets.applyCutText('a:b:c\nplain\n', cField2), 'b\nplain\n');

    assert.ok('error' in applets.parseHeadTailArgs(['-n', '-2'], 'head'));
    assert.equal(applets.sliceHeadTail('1\n2\n3\n', 'head', 0), '');
    assert.equal(applets.sliceHeadTail('1\n2\n3\n', 'tail', 2), '2\n3\n');

    // Surrogate-pair safe Unicode reversal
    assert.equal(applets.reverseLines('ab😀c\n'), 'c😀ba\n');
    assert.equal(applets.reverseLines(''), '');

    assert.equal(applets.emptySedPattern('s//x/'), true);
    assert.equal(applets.emptySedPattern('s/a/b/'), false);
    const sed = applets.compileSedScript('s/([a-z]+)=([0-9]+)/\\1:[\\2]&/g', { extended: true, supportBackrefs: true });
    assert.ok(sed !== null);
    assert.equal(sed('x=7 y=9\n'), 'x:[7]x=7 y:[9]y=9\n');

    assert.equal(applets.parseSignalToken('-9'), 'SIGKILL');
    assert.equal(applets.parseSignalToken('TERM'), 'SIGTERM');
    assert.equal(applets.parseSignalToken('STOP'), 'SIGSTOP');
    assert.equal(applets.parseSignalToken('CONT'), 'SIGCONT');
    assert.equal(applets.parseSignalToken('NOPE'), null);

    const kRun = applets.parseKillArgs(['-s', 'KILL', '404', '666'], 'usage', 2);
    assert.deepEqual(kRun, { kind: 'run', signal: 'SIGKILL', pids: [404, 666] });
    const kErr = applets.parseKillArgs(['abc'], 'usage', 2);
    assert.equal(kErr.kind, 'error');

    const pk = applets.parsePkillArgs(['-fx', '-P', '666', '--', 'zombie worker']);
    assert.equal(pk.ok, true);
    assert.equal(applets.matchesPkill({ pid: 667, ppid: 666, name: 'zombie worker', user: 'root', cpu: 0, state: 'ZOMBIE' }, pk), true);
    assert.equal(applets.matchesPkill({ pid: 668, ppid: 1, name: 'zombie worker', user: 'root', cpu: 0, state: 'ZOMBIE' }, pk), false);

    assert.equal(applets.finishTabCompletion('cd i', 'cd ', 'i', ['iron_gate/']).line, 'cd iron_gate/');
    assert.equal(applets.finishTabCompletion('cat t', 'cat ', 't', ['todo.note']).line, 'cat todo.note ');
    assert.equal(applets.finishTabCompletion('cat a', 'cat ', 'a', ['alpha.log', 'alpaca.txt']).line, 'cat alp');
  });

  await test('stage-selfcheck allEvents maps to valid FxCatalog cues including fx.fight', () => {
    const events = allEvents();
    const cues = events.flatMap(fxCuesFor);
    assert.ok(cues.some((c) => c.id === 'fx.fight'), 'missing fx.fight cue from allEvents()');
    const played = new Set(cues.map((c) => c.id));
    for (const id of played) {
      assert.ok(FX_IDS.includes(id), `unknown cue id ${id}`);
      assert.ok(FxCatalog.has(id), `missing FxCatalog entry for ${id}`);
    }
    const directStageOnly = new Set(['fx.lightning-strike', 'fx.enemy-fireball']);
    for (const id of directStageOnly) {
      assert.ok(FxCatalog.has(id), `missing FxCatalog entry for direct stage FX ${id}`);
    }
    const missingFromSelfcheck = FX_IDS.filter((id) => !directStageOnly.has(id) && !played.has(id));
    assert.deepEqual(missingFromSelfcheck, [], `FX_IDS not covered by stage-selfcheck allEvents: ${missingFromSelfcheck.join(', ')}`);
  });

  await test('BATTLE_TRANSITIONS reaches all battle phases and executeRestartCommand shares confirm state flow', () => {
    const reached = reachableStates(BATTLE_TRANSITIONS, 'idle');
    assert.deepEqual([...reached].sort(), ['enemy', 'idle', 'intro', 'player']);

    let pending = null;
    let confirmed = 0;
    const armStep = executeRestartCommand(
      pending,
      { commands: 5, ticks: 10 },
      [],
      'Sector 01',
      (next) => { pending = next; },
      () => { confirmed++; return { stdout: 'CONFIRMED', stderr: '', code: 0, events: [] }; },
    );
    assert.equal(armStep.code, 0);
    assert.ok(armStep.stdout.includes('[RESTART]'));
    assert.deepEqual(pending, { armedAtCommand: 5, armedAtTick: 10 });
    assert.equal(confirmed, 0);

    // Too late by tick window -> re-arms instead of confirming
    const expiredStep = executeRestartCommand(
      pending,
      { commands: 6, ticks: 50 },
      [],
      'Sector 01',
      (next) => { pending = next; },
      () => { confirmed++; return { stdout: 'CONFIRMED', stderr: '', code: 0, events: [] }; },
    );
    assert.ok(expiredStep.stdout.includes('[RESTART]'));
    assert.equal(confirmed, 0);

    // Next command inside window confirms
    const okStep = executeRestartCommand(
      pending,
      { commands: 7, ticks: 55 },
      [],
      'Sector 01',
      (next) => { pending = next; },
      () => { confirmed++; return { stdout: 'CONFIRMED', stderr: '', code: 0, events: [] }; },
    );
    assert.equal(okStep.stdout, 'CONFIRMED');
    assert.equal(confirmed, 1);
  });

  await test('UI state machines: chapter-map, manual-book, modal-dialog, dialog-box, and dialog-orchestrator', () => {
    assert.deepEqual([...reachableStates(CHAPTER_MAP_TRANSITIONS, 'closed')].sort(), ['browsing', 'closed', 'confirming']);
    const mapFsm = createChapterMapMachine();
    assert.equal(mapFsm.send('ARM_DEPLOY'), false);
    assert.equal(mapFsm.send('OPEN'), true);
    assert.equal(mapFsm.send('ARM_DEPLOY'), true);
    assert.equal(mapFsm.state, 'confirming');
    assert.equal(mapFsm.send('CANCEL_DEPLOY'), true);
    assert.equal(mapFsm.state, 'browsing');
    assert.equal(mapFsm.send('ARM_DEPLOY'), true);
    assert.equal(mapFsm.send('SELECT'), true);
    assert.equal(mapFsm.state, 'browsing');
    assert.equal(mapFsm.send('CLOSE'), true);
    assert.equal(mapFsm.state, 'closed');

    assert.deepEqual([...reachableStates(MANUAL_BOOK_TRANSITIONS, 'closed')].sort(), ['closed', 'open']);
    const bookModalFsm = createManualBookMachine(false);
    assert.equal(bookModalFsm.state, 'closed');
    assert.equal(bookModalFsm.send('CLOSE'), false);
    assert.equal(bookModalFsm.send('OPEN'), true);
    assert.equal(bookModalFsm.send('CLOSE'), true);
    assert.equal(createManualBookMachine(true).state, 'open');

    assert.deepEqual([...reachableStates(NATIVE_MODAL_TRANSITIONS, 'closed')].sort(), ['closed', 'open']);
    const nativeFsm = createNativeModalMachine();
    assert.equal(nativeFsm.send('OPEN'), true);
    assert.equal(nativeFsm.send('OPEN'), false);
    assert.equal(nativeFsm.send('CLOSE'), true);

    assert.deepEqual([...reachableStates(DIALOG_TRANSITIONS, 'idle')].sort(), ['entering', 'exiting', 'hold', 'idle']);
    assert.deepEqual([...reachableStates(DIALOG_SOCKET_TRANSITIONS, 'free')].sort(), ['free', 'socket_locked']);
    const sockFsm = createDialogSocketMachine();
    assert.equal(sockFsm.send('UNLOCK'), false);
    assert.equal(sockFsm.send('LOCK'), true);
    assert.equal(sockFsm.send('CLEAR'), true);
    assert.equal(sockFsm.state, 'free');

    // Exercise createNativeModal lifecycle with returnFocus restoration and single onClose callback
    const dom = fakeDom();
    dom.install();
    try {
      const trigger = dom.doc.body.appendChild(dom.make('button'));
      trigger.focus();
      const dialog = dom.make('dialog');
      const closeBtn = dom.make('button');
      const focusTarget = dom.make('button');
      let closeCount = 0;
      let returnedTo = null;
      dialog.open = false;
      dialog.showModal = () => { dialog.open = true; };
      dialog.close = () => { dialog.open = false; };
      const modal = createNativeModal(dialog, [closeBtn], (back) => {
        closeCount += 1;
        returnedTo = back;
      });
      modal.open(focusTarget);
      assert.equal(modal.isOpen(), true);
      assert.equal(dialog.classList.contains('open'), true);
      assert.equal(dom.doc.activeElement, focusTarget);
      modal.close();
      modal.close(); // idempotent
      assert.equal(modal.isOpen(), false);
      assert.equal(closeCount, 1);
      assert.equal(returnedTo, trigger);

      // Exercise mountDialogOrchestrator socket lock & unlock
      const host = dom.doc.body.appendChild(dom.make('div'));
      const orch = mountDialogOrchestrator(host, () => dom.make('canvas'));
      orch.handleEvent({
        type: 'OBSTACLE_DIALOGUE_RENDERED',
        payload: { obstacleId: 'sock', speakerName: 'Hank', portraitSprite: 'door.socket', mood: 'hinting', bubbleStyle: 'COMIX_CLASSIC', anchorInodeId: 1, pages: [{ text: 'hi', highlightedUnixTokens: [] }], ansiTerminalBanner: '' },
      });
      assert.equal(orch.stats().socketOpen, true);
      orch.handleEvent({ type: 'AGENT_TAUNT', agent: 'clod', model: 'agent.clod', mood: 'smug', text: 'CLOD: "Watch me."' });
      assert.equal(orch.stats().activeSide, null); // chatter waits while socket is locked
      assert.equal(orch.stats().pending, 1);
      orch.handleEvent({ type: 'PUZZLE_DOOR_RESOLVED', socketInodeId: 1, unlockedInodeId: 2, solvedViaInput: 'ok' });
      assert.equal(orch.stats().socketOpen, false);
      assert.equal(orch.stats().activeSide, 'right'); // chatter wakes on unlock
      orch.clear();
    } finally {
      dom.uninstall();
    }
  });

  await test('isDescendantOrSelf checks VFS ancestry accurately across self, descendants, ancestors, and siblings', () => {
    const root = makeRoot();
    const dirA = makeNode(root, 'a', 'dir', 0o755);
    const dirB = makeNode(root, 'b', 'dir', 0o755);
    const sub = makeNode(dirA, 'sub', 'dir', 0o755);
    const leaf = makeNode(sub, 'leaf.txt', 'file', 0o644);
    assert.equal(isDescendantOrSelf(dirA, dirA), true);
    assert.equal(isDescendantOrSelf(sub, dirA), true);
    assert.equal(isDescendantOrSelf(leaf, dirA), true);
    assert.equal(isDescendantOrSelf(leaf, root), true);
    assert.equal(isDescendantOrSelf(dirA, sub), false);
    assert.equal(isDescendantOrSelf(dirB, dirA), false);
    assert.equal(isDescendantOrSelf(leaf, dirB), false);
  });

  await test('CHAPTER_HANDLERS covers chapter commands and PlayEventBus routes modal open/close/toggle mutually exclusively', () => {
    for (const cmd of CHAPTER_COMMANDS) {
      assert.equal(Object.hasOwn(CHAPTER_HANDLERS, cmd), true, `CHAPTER_HANDLERS missing ${cmd}`);
    }
    for (const alias of ['.', 'logout', 'inv', 'nano', 'vim', 'code', 'dossier', 'rig', 'ach', 'trophies', 'retry', 'docker-compose']) {
      assert.equal(Object.hasOwn(CHAPTER_HANDLERS, alias), true, `CHAPTER_HANDLERS missing alias ${alias}`);
    }

    const bus = createPlayBus();
    const openState = { manual: false, map: false, hint: false, menu: false, editor: false };
    const fakePlay = {
      menu: { isOpen: () => openState.menu, close: () => { openState.menu = false; } },
      manualBook: { isOpen: () => openState.manual, close: () => { openState.manual = false; } },
      chapterMap: { isOpen: () => openState.map, close: () => { openState.map = false; } },
      hintDialog: { isOpen: () => openState.hint, close: () => { openState.hint = false; } },
      codeEditor: { isOpen: () => openState.editor },
      laptopOverlay: null,
    };
    const modalTarget = {
      openManual: () => { closeOtherModals(fakePlay, 'manual'); openState.manual = true; },
      closeManual: () => { openState.manual = false; },
      isManualOpen: () => openState.manual,
      openMap: () => { closeOtherModals(fakePlay, 'map'); openState.map = true; },
      closeMap: () => { openState.map = false; },
      isMapOpen: () => openState.map,
      openHint: () => { closeOtherModals(fakePlay, 'hint'); openState.hint = true; },
      closeHint: () => { openState.hint = false; },
      isHintOpen: () => openState.hint,
      openMenu: () => { closeOtherModals(fakePlay, 'menu'); openState.menu = true; },
      closeMenu: () => { openState.menu = false; },
      isMenuOpen: () => openState.menu,
      openLaptop: () => { closeOtherModals(fakePlay, 'laptop'); fakePlay.laptopOverlay = { state: () => 'closed', close: () => { fakePlay.laptopOverlay = null; } }; },
      closeLaptop: () => fakePlay.laptopOverlay?.close(),
      isLaptopOpen: () => Boolean(fakePlay.laptopOverlay),
    };
    bus.subscribe((ev) => {
      if (ev.kind === 'modal') routeModalAction(modalTarget, ev);
    });

    assert.equal(anyModalOpen(fakePlay), false);
    bus.emit({ kind: 'modal', modal: 'manual', action: 'toggle' });
    assert.deepEqual([openState.manual, anyModalOpen(fakePlay)], [true, true]);
    bus.emit({ kind: 'modal', modal: 'map', action: 'open', query: '2' });
    assert.deepEqual([openState.manual, openState.map], [false, true]);
    bus.emit({ kind: 'modal', modal: 'hint', action: 'toggle' });
    assert.deepEqual([openState.map, openState.hint], [false, true]);
    bus.emit({ kind: 'modal', modal: 'menu', action: 'open' });
    assert.deepEqual([openState.hint, openState.menu], [false, true]);
    bus.emit({ kind: 'modal', modal: 'menu', action: 'toggle' });
    assert.equal(anyModalOpen(fakePlay), false);
    bus.emit({ kind: 'modal', modal: 'laptop', action: 'toggle' });
    assert.deepEqual([Boolean(fakePlay.laptopOverlay), anyModalOpen(fakePlay)], [true, true]);
    bus.emit({ kind: 'modal', modal: 'map', action: 'open' });
    assert.deepEqual([fakePlay.laptopOverlay, openState.map], [null, true]);
    bus.emit({ kind: 'modal', modal: 'laptop', action: 'toggle' });
    assert.deepEqual([openState.map, Boolean(fakePlay.laptopOverlay)], [false, true]);
    bus.emit({ kind: 'modal', modal: 'laptop', action: 'toggle' });
    assert.equal(anyModalOpen(fakePlay), false);
    openState.editor = true;
    assert.equal(anyModalOpen(fakePlay), true);
    assert.equal(anyModalOpen(fakePlay, ['editor']), false);
  });

  await test('VISUAL_LAB_TRANSITIONS and SEARCH_DRAWER_TRANSITIONS enforce explicit valid states', () => {
    assert.deepEqual([...reachableStates(VISUAL_LAB_TRANSITIONS, 'closed')].sort(), ['closed', 'destroyed', 'open']);
    const lab = createVisualLabMachine();
    assert.equal(lab.state, 'closed');
    assert.equal(lab.send('CLOSE'), false);
    assert.equal(lab.send('OPEN'), true);
    assert.equal(lab.state, 'open');
    assert.equal(lab.send('CLOSE'), true);
    assert.equal(lab.state, 'closed');
    assert.equal(lab.send('DESTROY'), true);
    assert.equal(lab.state, 'destroyed');
    assert.equal(lab.send('OPEN'), false);
    assert.equal(lab.send('DESTROY'), false);

    assert.deepEqual([...reachableStates(SEARCH_DRAWER_TRANSITIONS, 'closed')].sort(), ['closed', 'open', 'suppressed']);
    const drawer = createSearchDrawerMachine();
    assert.equal(drawer.state, 'closed');
    assert.equal(drawer.send('OPEN'), true);
    assert.equal(drawer.send('SUPPRESS'), true);
    assert.equal(drawer.state, 'suppressed');
    assert.equal(drawer.send('CLOSE'), false);
    assert.equal(drawer.send('ALLOW_FOCUS'), true);
    assert.equal(drawer.state, 'closed');
    assert.equal(drawer.send('SUPPRESS'), true);
    assert.equal(drawer.send('OPEN'), true);
    assert.equal(drawer.state, 'open');
  });

  await test('ChapterSession cmdRm refuses removing root, cwd, or ancestor directories', () => {
    const ch = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevel: 0 });
    ch.skipIntro();
    ch.skipTutorial();
    const startCwd = ch.snapshot().cwd;
    for (const cmd of ['rm .', 'rm -r .', 'rm ..', 'rm -r ..', 'rm -rf /']) {
      const res = ch.exec(cmd);
      assert.equal(res.code, 1, `${cmd} unexpectedly succeeded`);
      assert.match(res.output, /refusing to remove/, `${cmd} missing refusal message`);
    }
    assert.equal(ch.snapshot().cwd, startCwd);
    assert.equal(ch.exec('pwd').output.trim(), startCwd);
  });

  await test('LEVEL_TRANSITION_TRANSITIONS reaches all phases and supports skip from active states', () => {
    const reached = reachableStates(LEVEL_TRANSITION_TRANSITIONS, 'idle');
    for (const p of LEVEL_TRANSITION_PHASES) assert.ok(reached.has(p), `unreachable transition phase: ${p}`);
    const fsm = createStateMachine({ initial: 'idle', transitions: LEVEL_TRANSITION_TRANSITIONS });
    assert.equal(fsm.send('SKIP'), false);
    assert.equal(fsm.send('BEGIN'), true);
    assert.equal(fsm.state, 'exit_walk');
    assert.equal(fsm.send('ENTER_DOOR'), true);
    assert.equal(fsm.state, 'gutter_pan');
    assert.equal(fsm.send('FINISH_PAN'), true);
    assert.equal(fsm.state, 'entry_walk');
    assert.equal(fsm.send('LAND'), true);
    assert.equal(fsm.state, 'idle');
    for (const ev of ['ENTER_DOOR', 'FINISH_PAN', 'LAND']) {
      fsm.reset('idle');
      fsm.send('BEGIN');
      if (ev === 'FINISH_PAN' || ev === 'LAND') fsm.send('ENTER_DOOR');
      if (ev === 'LAND') fsm.send('FINISH_PAN');
      assert.equal(fsm.send('SKIP'), true);
      assert.equal(fsm.state, 'idle');
    }
  });

  await test('dialog-markdown & word-reveal: parses Markdown safely, pre-sizes DOM steps, clamps fences, and formats xterm ANSI', () => {
    const rich = 'Run `ls -la` **now**!\nSecond *line*.\n\n- Check `.logs/api.log`\n- Fix **heap**\n\n```yaml\nJAVA_OPTS: "-Xmx512m"\nPORT: 3000\n```';
    const blocks = parseDialogMarkdown(rich);
    assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'list', 'code_block']);
    assert.equal(blocks[0].lines.length, 2);
    assert.equal(blocks[1].items.length, 2);
    assert.equal(blocks[2].lang, 'yaml');
    assert.deepEqual(blocks[2].lines, ['JAVA_OPTS: "-Xmx512m"', 'PORT: 3000']);
    assert.equal(countRevealSteps('   '), 0);

    // Malformed delimiters, globs, and raw HTML degrade safely to plain text
    const tricky = 'Run rm *.log and *.tmp with `unclosed and **bold <script>alert(1)</script>\n```sh\nno close fence';
    const trickyBlocks = parseDialogMarkdown(tricky);
    assert.equal(trickyBlocks.some((b) => b.kind === 'code_block'), false);
    assert.ok(dialogPlainText(trickyBlocks).includes('rm *.log and *.tmp'));
    assert.ok(dialogPlainText(trickyBlocks).includes('<script>alert(1)</script>'));

    const dom = fakeDom();
    dom.install();
    try {
      const host = dom.make('div');
      const handle = mountWordReveal(host, rich);
      assert.equal(handle.wordCount, countRevealSteps(rich));
      assert.equal(host.querySelectorAll('.md-p').length, 1);
      assert.equal(host.querySelectorAll('br').length, 1);
      assert.equal(host.querySelectorAll('.md-code').length, 2);
      assert.equal(host.querySelectorAll('.md-strong').length, 2);
      assert.equal(host.querySelectorAll('.md-em').length, 1);
      assert.equal(host.querySelectorAll('.md-li').length, 2);
      const pre = host.querySelector('.md-pre');
      assert.ok(pre && pre.dataset.lang === 'yaml');

      // Step 1 shows first word only; inline code chip, list items, and <pre> stay hidden while reserving size
      handle.showWords(1);
      assert.deepEqual(host.querySelectorAll('.wr-shown').map((n) => n.textContent), ['Run']);
      assert.equal(host.querySelector('.md-code').style.visibility, 'hidden');
      assert.equal(host.querySelector('.md-li').style.visibility, 'hidden');
      assert.equal(pre.style.visibility, 'hidden');

      // Step 2 reveals the entire `ls -la` chip atomically
      handle.showWords(2);
      assert.equal(host.querySelector('.md-code').style.visibility, '');
      assert.equal(host.querySelector('.md-code').textContent, 'ls -la');

      // Step right before code block keeps <pre> hidden; next step reveals <pre> and line 1 only
      const beforeCode = handle.wordCount - 2;
      handle.showWords(beforeCode);
      assert.equal(pre.style.visibility, 'hidden');
      handle.showWords(beforeCode + 1);
      assert.equal(pre.style.visibility, '');
      const codeLines = host.querySelectorAll('.md-code-line');
      assert.equal(codeLines[0].style.visibility, '');
      assert.equal(codeLines[1].style.visibility, 'hidden');

      handle.showAll();
      assert.equal(host.querySelectorAll('.wr-ghost').length, 0);
      assert.equal(codeLines[1].style.visibility, '');
      assert.equal(isReducedMotionPreferred(), false);
    } finally {
      dom.uninstall();
    }

    // Clamp keeps fences and inline backticks balanced within budget
    const fenced = 'Intro\n```sh\necho one\necho two\necho three\n```\nTail';
    const clampedFence = clampDialogText(fenced, 28);
    assert.ok(clampedFence.length <= 28);
    assert.equal(clampedFence.split('\n').filter((l) => /^\s*```/.test(l)).length % 2, 0);
    const clampedTick = clampDialogText('Run `very_long_command_here` now', 16);
    assert.ok(clampedTick.length <= 16);
    assert.equal([...clampedTick].filter((c) => c === '`').length % 2, 0);

    // ANSI mirror strips raw backticks/fences and colours multi-line speaker blocks (including Dad)
    const ansi = formatDialogAnsi('Use `ls -la`\n```sh\npwd\n```', '38;2;76;201;240');
    assert.ok(ansi.includes('ls -la') && !ansi.includes('`'));
    assert.ok(ansi.includes('pwd') && !ansi.includes('```'));
    const coloured = colourise('[OLD CODER (DAD.TTY)] First line\n- Check `map`\n[ITEM RECEIVED] Map\n');
    const cLines = coloured.split('\n');
    assert.ok(cLines[0].includes('\x1b[1;38;2;6;214;160m[OLD CODER (DAD.TTY)]'));
    assert.ok(cLines[1].includes('38;2;6;214;160m') && cLines[1].includes('map') && !cLines[1].includes('`'));
    assert.equal(cLines[2], '[ITEM RECEIVED] Map');
    const tauntAnsi = taunt({ type: 'AGENT_TAUNT', agent: 'gork', model: 'agent.gork', text: 'Fix `payment.js`\nnow!', mood: 'laugh' });
    assert.ok(tauntAnsi.includes('[GORK]') && tauntAnsi.includes('payment.js') && !tauntAnsi.includes('`'));
    const battleAnsi = battleBanner({ type: 'BATTLE_STARTED', battle: 1, agent: 'antigravy', model: 'agent.antigravy', taunt: '**HAHA!** `gravy_sentry.bin`\nfireballs!', advice: 'Run `chmod -x`', enemyIds: ['e1'] });
    assert.ok(battleAnsi.includes('gravy_sentry.bin') && !battleAnsi.includes('`') && !battleAnsi.includes('**'));
    const sockAnsi = colourise('\x1b[35m[ TRANSISTOR GATE // COMIX_CLASSIC ]\x1b[0m\nRun `ls -la`!\n');
    assert.ok(sockAnsi.includes('ls -la') && !sockAnsi.includes('`'));

    assert.equal(WORD_REVEAL_STEP_MS, 120);
    assert.deepEqual(planWordReveal(5, 2400), { stepMs: WORD_REVEAL_STEP_MS, holdMs: 2400, revealMs: 4 * WORD_REVEAL_STEP_MS });
    assert.deepEqual(planWordReveal(40, 1800), { stepMs: WORD_REVEAL_STEP_MS, holdMs: 39 * WORD_REVEAL_STEP_MS + MIN_POST_REVEAL_HOLD_MS, revealMs: 39 * WORD_REVEAL_STEP_MS });
    const capped = planWordReveal(100, 4800, { maxHoldMs: 4800 });
    assert.ok(capped.holdMs <= 4800 && capped.revealMs <= 4800 - MIN_POST_REVEAL_HOLD_MS);
    const subSec = planWordReveal(5, 280);
    assert.equal(subSec.holdMs, 280);
    assert.ok(subSec.revealMs > 0 && subSec.revealMs < 280);
    assert.deepEqual(planWordReveal(12, 2400, { instant: true }), { stepMs: 0, holdMs: 2400, revealMs: 0 });
  });

  await test('flying bats: side-to-side middle/top Bézier endpoints, clean level entry, flock size and pitch clamp', async () => {
    const bat = await load('/src/renderer/bat-path.ts');
    const bounds = { minX: -5, maxX: 5, minY: 0, maxY: 6 };
    const spanY = bounds.maxY - bounds.minY;
    let seed = 12345;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0x100000000);
    const sizes = new Set();
    const startSides = new Set();
    for (let i = 0; i < 400; i++) {
      const flock = bat.makeFlock(rand, bounds);
      sizes.add(flock.length);
      assert.ok(flock.length >= 1 && flock.length <= 6);
      const sx = Math.sign(flock[0].p0.x - (bounds.minX + bounds.maxX) / 2);
      startSides.add(sx);
      for (const f of flock) {
        assert.ok(f.p0.x < bounds.minX || f.p0.x > bounds.maxX);
        assert.ok(f.p3.x < bounds.minX || f.p3.x > bounds.maxX);
        // Opposite horizontal side: left/right flips between start and end; height stays in middle-to-upper band.
        assert.equal(Math.sign(f.p3.x - (bounds.minX + bounds.maxX) / 2), -sx);
        assert.ok(f.p0.y >= bounds.minY + spanY * 0.4 && f.p0.y <= bounds.maxY);
        assert.ok(f.p3.y >= bounds.minY + spanY * 0.4 && f.p3.y <= bounds.maxY);
        // Clean level initial entry: tangent at t=0 has zero pitch.
        const at0 = bat.cubicBezier(f.p0, f.p1, f.p2, f.p3, 0);
        const at1 = bat.cubicBezier(f.p0, f.p1, f.p2, f.p3, 0.02);
        const entryHeading = bat.computeBatHeading(at0, at1, f.p3.x > f.p0.x);
        assert.ok(Math.abs(entryHeading.rotZ) < 0.02, `entry rotZ should be clean level (~0), got ${entryHeading.rotZ}`);
        assert.deepEqual(at0, f.p0);
        assert.deepEqual(bat.cubicBezier(f.p0, f.p1, f.p2, f.p3, 1), f.p3);
        assert.ok(f.scale >= 0.7 && f.scale <= 1.3);
        assert.ok(f.durationSec >= 2 / 1.25 - 1e-9 && f.durationSec <= 3.5 / 0.75 + 1e-9);
      }
      const scales = new Set(flock.map((f) => f.scale));
      assert.equal(scales.size, flock.length, 'each bat differs in size');
    }
    assert.deepEqual([...sizes].sort(), [1, 2, 3, 4, 5, 6], 'every group size 1..6 occurs');
    assert.deepEqual([...startSides].sort((a, b) => a - b), [-1, 1], 'both left and right start sides occur');
    let prev = 0;
    for (let i = 1; i <= 100; i++) {
      const e = bat.easeInOutSine(i / 100);
      assert.ok(e >= prev);
      prev = e;
    }
    assert.equal(bat.easeInOutSine(0), 0);
    assert.equal(bat.easeInOutSine(1), 1);

    const scoped = bat.makeFlock(() => 0.5, bounds, [2, 3]);
    assert.ok(scoped.length >= 2 && scoped.length <= 3, `custom countRange [2,3] gave ${scoped.length}`);

    // Quadrant travel alignment: local nose (-1,0,0) under scale(sx, s, s) then rotZ aligns with (dx, dy) & stays upright.
    for (const [dx, dy] of [[5, 1], [5, -1], [-5, 1], [-5, -1]]) {
      const h = bat.computeBatHeading({ x: 0, y: 0 }, { x: dx, y: dy }, false);
      const probe = new THREE.Object3D();
      probe.scale.set(h.facingLeft ? -2 : 2, 2, 2);
      probe.rotation.z = h.rotZ;
      probe.updateMatrixWorld(true);
      const nose = new THREE.Vector3(-1, 0, 0).applyMatrix4(probe.matrixWorld).normalize();
      const len = Math.hypot(dx, dy);
      const dot = nose.x * (dx / len) + nose.y * (dy / len);
      assert.ok(dot > 0.999, `bat nose aligns with (${dx},${dy}), got dot=${dot}`);
      const up = new THREE.Vector3(0, 1, 0).applyMatrix4(probe.matrixWorld);
      assert.ok(up.y > 0, `bat stays upright for (${dx},${dy}), up.y=${up.y}`);
    }
    assert.ok(Math.abs(bat.computeBatHeading({ x: 0, y: 0 }, { x: 1, y: 4 }, false).pitch - 0.28) < 1e-6);
    assert.equal(bat.computeBatHeading({ x: 1, y: 1 }, { x: 1, y: 1 }, true).facingLeft, true);
    assert.equal(bat.computeBatHeading({ x: 1, y: 1 }, { x: 1, y: 1 }, false).facingLeft, false);
  });

  await test('stage-bats: prop.bat_flying flock orientation, behind-actors/lightning/FX layering, bat_wings burst + 4+-bat stagger, pause/reduced-motion silence', async () => {
    const { createAppBus } = await load('/src/contracts/app-bus.ts');
    const stageBats = await load('/src/renderer/stage-bats.ts');
    const makeMockStage = () => {
      const bus = createAppBus();
      const sfx = [];
      bus.subscribe((ev) => { if (ev.kind === 'sfx') sfx.push(ev.cue); });
      return {
        sfx,
        stage: {
          world: new THREE.Group(),
          extraComics: new Set(),
          audioBus: bus,
          bats: stageBats.createBatsState(),
          stormPaused: false,
          devNoStorm: false,
          reducedMotion: { on: false },
          panelLeft: 4.9,
          panelRight: -1.15,
          camPanX: 0,
          feetY: 0.62,
          viewTop: 4.9,
        },
      };
    };

    // Small flock (2 bats): spawns prop.bat_flying behind actors/lightning/FX (z > 0.22, renderOrder < 0), mirrors travel direction, emits bat_wings once, disposes cleanly.
    const small = makeMockStage();
    stageBats.setBatsAmbient(small.stage, { enabled: true, minGapSec: 0.25, maxGapSec: 0.25, count: [2, 2] });
    stageBats.stepBats(small.stage, 0.3);
    assert.equal(small.stage.bats.flying.length, 2);
    for (const b of small.stage.bats.flying) {
      assert.equal(b.model.spec.id, 'prop.bat_flying');
      assert.equal(Math.sign(b.model.group.scale.x), b.flight.p3.x > b.flight.p0.x ? -1 : 1);
      assert.ok(b.model.group.position.z > 0.22, `bat must sit behind ACTOR_Z (0.22), got z=${b.model.group.position.z}`);
      assert.ok(b.model.group.renderOrder < 0, `bat renderOrder must draw under actors/lightning/FX, got ${b.model.group.renderOrder}`);
    }
    for (let i = 0; i < 200 && small.stage.bats.flying.length > 0; i += 1) {
      stageBats.stepBats(small.stage, 0.05);
    }
    assert.equal(small.stage.bats.flying.length, 0);
    assert.equal(small.stage.world.children.length, 0);
    assert.equal(small.stage.extraComics.size, 0);
    assert.deepEqual(small.sfx, ['bat_wings']);

    // Large flock (5 bats): emits bat_wings on entry plus one staggered second burst.
    const large = makeMockStage();
    stageBats.setBatsAmbient(large.stage, { enabled: true, minGapSec: 0.25, maxGapSec: 0.25, count: [5, 5] });
    stageBats.stepBats(large.stage, 0.3);
    for (let i = 0; i < 200 && large.stage.bats.flying.length > 0; i += 1) {
      stageBats.stepBats(large.stage, 0.05);
    }
    assert.deepEqual(large.sfx, ['bat_wings', 'bat_wings']);

    // Paused & reduced-motion silence: no spawn, no audio, active flock clears on reduced motion.
    const silent = makeMockStage();
    stageBats.setBatsAmbient(silent.stage, { enabled: true, minGapSec: 0.2, maxGapSec: 0.2, count: [3, 3] });
    silent.stage.stormPaused = true;
    stageBats.stepBats(silent.stage, 0.5);
    assert.equal(silent.stage.bats.flying.length, 0);
    assert.equal(silent.sfx.length, 0);
    silent.stage.stormPaused = false;
    silent.stage.reducedMotion.on = true;
    stageBats.stepBats(silent.stage, 0.5);
    assert.equal(silent.stage.bats.flying.length, 0);
    assert.equal(silent.sfx.length, 0);
    silent.stage.reducedMotion.on = false;
    stageBats.stepBats(silent.stage, 0.5);
    assert.equal(silent.stage.bats.flying.length, 3);
    silent.stage.reducedMotion.on = true;
    stageBats.stepBats(silent.stage, 0.05);
    assert.equal(silent.stage.bats.flying.length, 0);
    assert.equal(silent.stage.world.children.length, 0);
  });

  await test('SceneTransform helpers, compensateInkOutlines & zero hardcoded chapter data in engine layouts/sfx', async () => {
    const rv = await load('/src/contracts/room-view.ts');
    const procgen = await load('/src/procgen/index.ts');
    assert.deepEqual(rv.normalizeScale(undefined), [1, 1, 1]);
    assert.deepEqual(rv.normalizeScale(1.5), [1.5, 1.5, 1.5]);
    assert.deepEqual(rv.normalizeScale([2, 0.5, 3]), [2, 0.5, 3]);
    assert.deepEqual(rv.normalizeScale(NaN), [1, 1, 1]);
    assert.deepEqual(rv.normalizeRotationDeg(undefined), [0, 0, 0]);
    assert.deepEqual(rv.normalizeRotationDeg(90), [0, 0, 90]);
    assert.deepEqual(rv.normalizeRotationDeg([10, -20, 45]), [10, -20, 45]);
    const [rx, ry, rz] = rv.normalizeRotationRad([180, 90, -90]);
    assert.ok(Math.abs(rx - Math.PI) < 1e-6 && Math.abs(ry - Math.PI / 2) < 1e-6 && Math.abs(rz + Math.PI / 2) < 1e-6);
    assert.ok(rv.zOrderToZOffset(-2) > 0 && rv.zOrderToZOffset(2) < 0 && rv.zOrderToZOffset(0) === 0);
    assert.equal(rv.zOrderToRenderOrder(2.5), 25);

    const built = procgen.buildModel(procgen.ModelCatalog.build('pickup.ram'));
    const shells = [];
    built.group.traverse((o) => {
      if (o.userData?.outline && o.geometry?.userData?.inkBase) shells.push(o);
    });
    assert.ok(shells.length > 0, 'pickup.ram must carry ink shells with geometry.userData.inkBase');
    const shell = shells[0];
    const { basePos, baseWeight } = shell.geometry.userData.inkBase;
    const pos = shell.geometry.getAttribute('position');
    built.group.scale.set(2, 0.5, 4);
    procgen.compensateInkOutlines(built.group);
    const key1 = shell.userData.inkCompKey;
    const targetWeight = typeof shell.userData.targetInkWeight === 'number' ? shell.userData.targetInkWeight : baseWeight;
    const ws = new THREE.Vector3();
    shell.parent.getWorldScale(ws);
    const wDx = (pos.getX(0) - basePos[0]) * ws.x;
    const wDy = (pos.getY(0) - basePos[1]) * ws.y;
    const wDz = (pos.getZ(0) - basePos[2]) * ws.z;
    const worldThick = Math.hypot(wDx, wDy, wDz);
    assert.ok(Math.abs(worldThick - targetWeight) < 1e-4, `world outline thickness=${worldThick}, expected ${targetWeight}`);
    const snapX = pos.getX(0);
    procgen.compensateInkOutlines(built.group);
    assert.equal(shell.userData.inkCompKey, key1);
    assert.equal(pos.getX(0), snapX, 'compensateInkOutlines is idempotent across repeated calls');
    built.group.scale.set(0, 1, 1);
    procgen.compensateInkOutlines(built.group);
    assert.ok(Array.from(pos.array).every(Number.isFinite), 'near-zero scale never yields NaN/Infinity');

    const viewLayoutsSrc = readFileSync(resolve(projectRoot, 'src/game/view-layouts.ts'), 'utf8');
    const sfxDoorsSrc = readFileSync(resolve(projectRoot, 'src/audio/sfx-doors.ts'), 'utf8');
    for (const chapterToken of ['wires_and_chips', 'gpu_alley', 'ui_dashboard', 'logic_cell', 'docker_forge', 'compose_furnace', 'clod_overlord_core', 'clod_kernel_core', 'vram_crate']) {
      assert.equal(viewLayoutsSrc.includes(chapterToken), false, `view-layouts.ts still hardcodes ${chapterToken}`);
      assert.equal(sfxDoorsSrc.includes(chapterToken), false, `sfx-doors.ts still hardcodes ${chapterToken}`);
    }
  });

  await test('hero turn, door tuck, emote, flyTo & 3D comix tracks preserve anisotropic scaleVec, 3D baseRot & ink width', async () => {
    const cast = await load('/src/renderer/stage-cast.ts');
    const turn = await load('/src/renderer/stage-hero-turn.ts');
    const tracks = await load('/src/cinematic/tracks.ts');
    const actor = cast.buildStageActor({
      key: 'entity',
      id: 'hero-xform',
      model: 'prop.fan',
      kind: 'prop',
      x: 2.0,
      hidden: false,
      scale: [1.8, 0.7, 1.3],
      rotation: [12, -20, 30],
      zOrder: 1.5,
    }, 1);
    const sx0 = actor.scaleVec[0];
    const sy0 = actor.scaleVec[1];
    const sz0 = actor.scaleVec[2];
    const [rx0, ry0, rz0] = actor.baseRot;
    assert.ok(Math.abs(sx0 - 1.8) < 1e-6 && Math.abs(sy0 - 0.7) < 1e-6 && Math.abs(sz0 - 1.3) < 1e-6);

    turn.poseHeroWalk(actor, -1, 0.5);
    assert.ok(Math.abs(actor.body.rotation.y - (ry0 + turn.HERO_TURN_YAW)) < 1e-5, 'poseHeroWalk offsets relative to baseRot[1]');
    assert.ok(Math.abs(actor.body.scale.x - sx0) < 1e-5, 'poseHeroWalk screen-right keeps positive scale.x');
    turn.poseHeroWalk(actor, 1, 0.5);
    assert.ok(Math.abs(actor.body.rotation.y - (ry0 - turn.HERO_TURN_YAW)) < 1e-5, 'poseHeroWalk screen-left offsets relative to baseRot[1]');
    assert.ok(Math.abs(actor.body.scale.x + sx0) < 1e-5, 'poseHeroWalk screen-left mirrors body.scale.x');
    turn.applyDoorTuck(actor, 1);
    assert.ok(Math.abs(actor.body.scale.x + sx0 * 0.82) < 1e-5 && Math.abs(actor.body.scale.y - sy0 * 0.82) < 1e-5 && Math.abs(actor.body.scale.z - sz0 * 0.82) < 1e-5, 'applyDoorTuck scales all three axes from scaleVec preserving facing');
    turn.resetHeroPose(actor);
    assert.ok(Math.abs(actor.body.rotation.x - rx0) < 1e-6 && Math.abs(actor.body.rotation.y - ry0) < 1e-6 && Math.abs(actor.body.rotation.z - rz0) < 1e-6, 'resetHeroPose restores 3D baseRot');
    assert.ok(Math.abs(actor.body.scale.x - sx0) < 1e-6 && Math.abs(actor.body.scale.y - sy0) < 1e-6 && Math.abs(actor.body.scale.z - sz0) < 1e-6, 'resetHeroPose restores anisotropic scaleVec and facing');
    cast.disposeStageActor(actor);

    // 3D Comix tracks: squash_land + scalar scaleTo on anisotropic baseScaleVec preserve ratios & rotTo.
    const { listComixPacks } = await load('/src/cinematic/catalog.ts');
    const { compileTimeline } = await load('/src/cinematic/timeline.ts');
    const procgen = await load('/src/procgen/index.ts');
    const builtProp = {
      model: procgen.buildModel(procgen.ModelCatalog.build('prop.coffee_mug')),
      animator: { update() {}, seek() {}, setState() {}, setLook() {}, dispose() {} },
    };
    const propGroup = builtProp.model.group;
    const basePack = structuredClone(listComixPacks()[0]);
    const page0 = basePack.pages[0];
    page0.tracks = [
      {
        kind: 'actor_motion',
        actor: 'aniso-mug',
        from: String(page0.from),
        until: String(page0.from + 2),
        span: [String(page0.from), String(page0.from + 1)],
        fromPos: { x: 1, y: 1, z: 0.4 },
        toPos: { x: 2, y: 1, z: 0.4 },
        scaleTo: 1.6,
        rotTo: [10, 20, 30],
        deform: 'squash_land',
      },
    ];
    const timeline = compileTimeline(basePack);
    const fakeWorld = {
      pack: basePack,
      timeline,
      page: { panelSize: () => ({ w: 800, h: 600 }) },
      stage: { shot: { x: 0, y: 0, w: 4, h: 3 }, shake: 0, flash: 0, setPixelSize() {}, compensateInk() {} },
      room: builtProp,
      audio: null,
      sound: null,
      actors: new Map(),
      props: new Map([[
        'aniso-mug',
        {
          spec: { id: 'aniso-mug', model: 'prop.coffee_mug', at: { x: 1, y: 1, z: 0.4 } },
          actor: builtProp,
          index: 0,
          basePos: new THREE.Vector3(1, 1, 0.4),
          baseScaleVec: [0.8, 1.6, 0.8],
          baseRot: [0, 0, 0],
          baseZOrder: 0,
          baseVisible: true,
        },
      ]]),
      fixtures: new Map(),
      partBases: [],
      zoneBases: new Map(),
      current: page0.panels[0].id,
      prev: 0,
      kept: new Set(),
      ambientLoopsStarted: false,
    };
    tracks.poseComix(fakeWorld, page0.from + 0.5);
    assert.ok(Math.abs(propGroup.scale.y / propGroup.scale.x - 2) < 1e-4, 'scalar scaleTo preserves anisotropic y/x ratio');
    tracks.poseComix(fakeWorld, page0.from + 1.02);
    assert.ok(Math.abs(propGroup.scale.z - 1.6) < 1e-4, 'squash_land honors scaleTo z-scale ratio');
    assert.ok(Math.abs(propGroup.rotation.x - (10 * Math.PI) / 180) < 1e-4 && Math.abs(propGroup.rotation.y - (20 * Math.PI) / 180) < 1e-4, 'squash_land restores full 3D rotTo');
    procgen.disposeModel(builtProp.model);
  });

  await test('portRole, laidTransistor direct overrides, FX_CUE, and non-kiro spawn/despawn/fx script steps', async () => {
    const viewMod = await load('/src/game/view.ts');
    const cast = await load('/src/renderer/stage-cast.ts');
    const eventFx = await load('/src/renderer/event-fx.ts');
    const eventCast = await load('/src/renderer/stage-event-cast.ts');
    const levelTrans = await load('/src/renderer/stage-level-transition.ts');
    const fxMod = await load('/src/renderer/fx-player.ts');
    const { createChapterSession } = await load('/src/chapters/chapter-session.ts');
    const cat = await load('/src/chapters/generated/catalog-data.ts');

    const room = viewMod.buildRoom({
      floor: 1,
      cwd: '/srv/test',
      lantern: false,
      dark: false,
      entryDoor: true,
      held: null,
      hp: 100,
      maxHp: 100,
      xray: false,
      flood: 0,
      things: [
        { name: 'vault', type: 'dir', open: true },
        { name: 'gate', type: 'dir', open: true },
        { name: 'note.txt', type: 'file', open: true },
      ],
      entities: [],
      exits: { gate: true },
      ghost: false,
      mimic: false,
      gateOpen: true,
      plankBridged: true,
      gargoyle: 'gone',
      zombies: 0,
      bossDead: false,
      bossFrozen: false,
      phase1: false,
      portal: false,
      powerOn: false,
      valveOpen: false,
      hostiles: 0,
    });
    assert.equal(room.actors.find((a) => a.id === 'door:entry')?.portRole, 'entry');
    assert.equal(room.actors.find((a) => a.id === 'door:gate')?.portRole, 'exit');
    assert.equal(room.actors.find((a) => a.id === 'door:vault')?.portRole, 'sub');
    assert.equal(room.actors.find((a) => a.id === 'file:note.txt')?.portRole, undefined);

    const doorStage = {
      panelLeft: 4.9,
      panelRight: -1.15,
      room: { model: { group: new THREE.Group(), sockets: { 'door.right': [-0.75, 0, 0], 'door.left': [3.75, 0, 0] } } },
      actors: new Map([
        ['door:sub', { key: 'gate', id: 'door:sub', kind: 'door', modelId: 'door.ethernet', portRole: 'sub', roomSocket: 'door.right', exiting: false, disposed: false, home: new THREE.Vector3(-0.9, 0, 0) }],
        ['door:exit', { key: 'dir', id: 'door:exit', kind: 'door', modelId: 'door.usb', portRole: 'exit', exiting: false, disposed: false, home: new THREE.Vector3(1.2, 0, 0) }],
        ['door:entry', { key: 'entry', id: 'door:entry', kind: 'door', modelId: 'door.serial', exiting: false, disposed: false, home: new THREE.Vector3(4.1, 0, 0) }],
        ['door:real-entry', { key: 'dir', id: 'door:real-entry', kind: 'door', modelId: 'door.hdmi', portRole: 'entry', exiting: false, disposed: false, home: new THREE.Vector3(3.4, 0, 0) }],
      ]),
    };
    assert.equal(levelTrans.findExitDoorX(doorStage), 1.2);
    assert.equal(levelTrans.findEntryDoorX(doorStage), 3.4);
    doorStage.actors.get('door:exit').exiting = true;
    assert.equal(levelTrans.findExitDoorX(doorStage), -0.9);
    doorStage.actors.get('door:real-entry').disposed = true;
    assert.equal(levelTrans.findEntryDoorX(doorStage), 4.1);
    doorStage.actors.clear();
    assert.equal(levelTrans.findExitDoorX(doorStage), -0.75);
    assert.equal(levelTrans.findEntryDoorX(doorStage), 3.75);
    doorStage.room = null;
    assert.equal(levelTrans.findExitDoorX(doorStage), -1.15 + 0.65);
    assert.equal(levelTrans.findEntryDoorX(doorStage), 4.9 - 0.65);

    const roomWithZeroEnt = viewMod.buildRoom({
      floor: 1, cwd: '/srv/test', lantern: false, dark: false, entryDoor: true, held: null,
      hp: 100, maxHp: 100, xray: false, flood: 0, things: [], exits: {},
      entities: [{ id: 'zero-e', kind: 'npc', label: 'Zero', model: 'npc.kiro_ghost', x: 0.5, zOrder: 0, rotation: 0 }],
      ghost: false, mimic: false, gateOpen: true, plankBridged: true, gargoyle: 'gone',
      zombies: 0, bossDead: false, bossFrozen: false, phase1: false, portal: false,
      powerOn: false, valveOpen: false, hostiles: 0,
    });
    const zeroEntActor = roomWithZeroEnt.actors.find((a) => a.id === 'zero-e');
    assert.equal(zeroEntActor?.zOrder, 0);
    assert.equal(zeroEntActor?.rotation, 0);

    const mirroredHero = cast.buildStageActor({
      key: 'vibecoder', id: 'vibecoder', model: 'vibecoder.dev', kind: 'vibecoder', x: 0, scale: [-1, 1, 1],
    }, 1);
    assert.equal(mirroredHero.body.scale.x, -1);
    cast.applyActorTransform(mirroredHero, {
      key: 'vibecoder', id: 'vibecoder', model: 'vibecoder.dev', kind: 'vibecoder', x: 0, scale: [1, 1, 1],
    });
    assert.equal(mirroredHero.body.scale.x, 1);
    cast.disposeStageActor(mirroredHero);

    const defTrans = cast.buildStageActor({
      key: 'entity',
      id: 'pickup:trans-default',
      model: 'item.tube_transistor',
      kind: 'pickup',
      x: 0.2,
      hidden: false,
    }, 1);
    assert.deepEqual(defTrans.baseScale, [1, 1, 1]);
    assert.deepEqual(defTrans.scaleVec, [1.45, 1.45, 1.45]);
    assert.ok(Math.abs(defTrans.baseRot[2] - Math.PI / 2) < 1e-6);
    assert.ok(defTrans.body.position.y > 0);
    cast.disposeStageActor(defTrans);

    const customTrans = cast.buildStageActor({
      key: 'entity',
      id: 'pickup:trans-upright',
      model: 'item.tube_transistor',
      kind: 'pickup',
      x: 0.2,
      hidden: false,
      scale: 2,
      rotation: 0,
    }, 1);
    assert.deepEqual(customTrans.baseScale, [1, 1, 1]);
    assert.deepEqual(customTrans.scaleVec, [2, 2, 2]);
    assert.ok(Math.abs(customTrans.baseRot[2]) < 1e-6);
    assert.equal(customTrans.body.position.x, 0);
    assert.equal(customTrans.body.position.y, 0);
    cast.disposeStageActor(customTrans);

    assert.deepEqual(eventFx.fxCuesFor({ type: 'FX_CUE', preset: 'fx.sigkill' }), []);
    const fxLayer = new THREE.Group();
    const fxPlayer = new fxMod.FxPlayer({ layer: fxLayer, shake() {}, flash() {} });
    const fakeStage = {
      fxPlayer,
      panelLeft: 2.2,
      panelRight: -2.2,
      feetY: -0.9,
      viewTop: 2.1,
      hero: () => null,
      room: { sockets: {} },
      actors: new Map(),
    };
    assert.equal(eventCast.handleCastEvent(fakeStage, { type: 'FX_CUE', preset: 'fx.sigkill', x: 2.0, y: 1.1, text: 'ZAP' }, null, []), true);
    assert.ok(fxPlayer.played.has('fx.sigkill'));
    assert.equal(eventCast.handleCastEvent(fakeStage, { type: 'FX_CUE', preset: 'fx.fight' }, null, []), true);
    assert.ok(fxPlayer.played.has('fx.fight'));
    assert.equal(eventCast.handleCastEvent(fakeStage, { type: 'FX_CUE', preset: 'fx.does_not_exist' }, null, []), true);
    fxPlayer.clear();

    const baseManifest = cat.GENERATED_MANIFESTS[0];
    const spawnPack = {
      manifest: {
        ...baseManifest,
        id: 'script-spawn-fx-unit',
        levels: [{ index: 1, id: 's1', title: 'S1', cwd: '/lvl', roomKind: 'desk', floorTheme: 1, mechanic: 'terminal', mechanicLabel: 'T', difficulty: 1, teaches: [], enemies: [] }],
      },
      levels: [{
        id: 's1', index: 1, title: 'S1', cwd: '/lvl', roomKind: 'desk', floorTheme: 1, mechanic: 'terminal', summary: 'spawn/despawn/fx',
        files: [{ path: '/lvl/exit_gate', kind: 'dir', mode: 0o755 }],
        enemies: [],
        pickups: [],
        patches: [],
        winRules: [{ kind: 'dir_accessible', path: '/lvl/exit_gate', description: 'open' }],
        exitDir: '/lvl/exit_gate',
        solutionCommands: ['cd exit_gate'],
        script: {
          arrival: [
            { kind: 'spawn', entityId: 'ghost_orb', model: 'prop.fan', x: 2.1, y: 0.4, zOrder: 1, scale: 1.5, rotation: 25, label: 'ORB' },
            { kind: 'fx', preset: 'fx.gate-open', x: 2.1, y: 0.9, text: 'POP!' },
          ],
          triggers: [
            { when: { kind: 'ran_command', name: 'ls' }, steps: [{ kind: 'despawn', entityId: 'ghost_orb' }] },
          ],
        },
      }],
      dialogs: { levels: {} },
    };
    const sess = createChapterSession({ chapterId: 'script-spawn-fx-unit', pack: spawnPack, preview: true, startLevelId: 's1' });
    sess.skipIntro();
    const arrivalEvs = sess.arriveLevel().events;
    assert.ok(arrivalEvs.some((e) => e.type === 'FX_CUE' && e.preset === 'fx.gate-open' && e.x === 2.1 && e.y === 0.9 && e.text === 'POP!'));
    const orbActor = sess.snapshot().room.actors.find((a) => a.id === 'ghost_orb');
    assert.ok(orbActor && orbActor.model === 'prop.fan' && orbActor.x === 2.1 && orbActor.y === 0.4 && orbActor.zOrder === 1 && orbActor.scale === 1.5 && orbActor.rotation === 25 && orbActor.label === 'ORB');
    sess.exec('ls');
    assert.equal(sess.snapshot().room.actors.some((a) => a.id === 'ghost_orb'), false);
  });

  await test('door cable rigs, RoomActor.locked, gated sockets, shine lights, and firewall bar retraction', async () => {
    const viewMod = await load('/src/game/view.ts');
    const cast = await load('/src/renderer/stage-cast.ts');
    const doorRigMod = await load('/src/renderer/stage-door-rig.ts');
    const { createChapterSession } = await load('/src/chapters/chapter-session.ts');

    const ch = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevel: 0 });
    ch.skipIntro();
    ch.skipTutorial();
    const snap = ch.snapshot();
    const lockedExit = snap.room.actors.find((a) => a.portRole === 'exit');
    assert.ok(lockedExit && lockedExit.locked === true, 'chapter 1 initial exit door must report locked: true');

    const socketRoom = viewMod.buildRoom({
      floor: 2,
      cwd: '/srv/test',
      lantern: false,
      dark: false,
      entryDoor: true,
      held: null,
      hp: 100,
      maxHp: 100,
      xray: false,
      flood: 0,
      things: [
        { name: 'gate.sock', type: 'socket', open: false },
        { name: 'intercom.sock', type: 'socket', open: true },
        { name: 'dad.tty.sock', type: 'socket', open: true },
        { name: 'exit_gate', type: 'dir', open: true },
      ],
      entities: [],
      exits: { exit_gate: true },
      ghost: false,
      mimic: false,
      gateOpen: true,
      plankBridged: true,
      gargoyle: 'gone',
      zombies: 0,
      bossDead: false,
      bossFrozen: false,
      phase1: false,
      portal: false,
      powerOn: false,
      valveOpen: false,
      hostiles: 0,
    });
    assert.equal(socketRoom.actors.find((a) => a.id === 'door:entry')?.locked, false);
    assert.equal(socketRoom.actors.find((a) => a.id === 'sock:gate.sock')?.locked, true);
    assert.equal(socketRoom.actors.find((a) => a.id === 'sock:intercom.sock')?.locked, false);
    assert.equal(socketRoom.actors.find((a) => a.id === 'sock:dad.tty.sock')?.locked, undefined);
    assert.equal(socketRoom.actors.find((a) => a.id === 'door:exit_gate')?.locked, false);

    for (const m of ['door.usb', 'door.ethernet', 'door.hdmi', 'door.serial', 'door.firewall', 'door.loopback', 'door.socket']) {
      assert.equal(doorRigMod.isPowerDoorActor({ kind: m === 'door.socket' ? 'npc' : 'door', modelId: m }), true, `${m} should be power door`);
    }
    assert.equal(doorRigMod.isPowerDoorActor({ kind: 'door', modelId: 'door.devnull' }), false);

    const seenVariants = new Set();
    for (let s = 1; s <= 40; s++) {
      seenVariants.add(doorRigMod.pickDoorCableVariant(`door:${s}`, s * 17));
    }
    assert.deepEqual([...seenVariants].sort(), ['ceiling_drop', 'floor_trench', 'mixed_harness', 'wall_conduit']);

    const exitActor = cast.buildStageActor({
      key: 'gate',
      id: 'door:exit_test',
      model: 'door.ethernet',
      kind: 'door',
      portRole: 'exit',
      x: -0.8,
      locked: true,
      hidden: false,
      label: 'exit_test [locked]',
    }, 11);
    exitActor.home.set(-3.98, 0, 0);
    exitActor.base.copy(exitActor.home);
    exitActor.viewX = -0.8;

    const emitted = [];
    const sparks = [];
    const host = {
      room: { seed: 42 },
      view: { dark: true },
      reducedMotion: { on: false },
      devNoStorm: false,
      stormPaused: false,
      audioBus: { emit: (ev) => emitted.push(ev) },
      actors: new Map([[exitActor.id, exitActor]]),
    };

    const rig = doorRigMod.ensureDoorRig(host, exitActor);
    assert.ok(rig && rig.cavityGlow && rig.primaryLed && rig.pulses.length > 0);
    assert.equal(rig.inwardX, 1, 'screen-right door cables must route inward (+x)');

    doorRigMod.syncDoorPowerImmediate(host, exitActor, true);
    doorRigMod.stepDoorPower(host, 0.05, (a, pos) => sparks.push({ id: a.id, pos: pos.clone() }));
    assert.equal(rig.primaryLed.mat.uniforms.uEmissive.value, 0);
    assert.equal(rig.cavityGlow.mat.uniforms.uEmissive.value, 0);
    assert.ok(rig.pulses.every((p) => !p.mesh.visible && p.mat.uniforms.uEmissive.value === 0));
    assert.deepEqual(doorRigMod.activeDoorLights(host), []);

    doorRigMod.syncDoorPowerImmediate(host, exitActor, false);
    for (let i = 0; i < 65; i++) {
      doorRigMod.stepDoorPower(host, 0.1, (a, pos) => sparks.push({ id: a.id, pos: pos.clone() }));
    }
    assert.ok(rig.primaryLed.mat.uniforms.uEmissive.value > 0.8);
    assert.ok(rig.cavityGlow.mat.uniforms.uEmissive.value > 0.6);
    assert.ok(rig.pulses.every((p) => p.mesh.visible));
    assert.ok(rig.pulses.some((p) => p.mat.uniforms.uEmissive.value > 1.0));
    const lights = doorRigMod.activeDoorLights(host);
    const { ZONES } = await load('/src/procgen/core/palette.ts');
    const { MAX_COMIC_FX_LIGHTS, mergeComicFxLights } = await load('/src/shaders/comic-material.ts');
    assert.equal(MAX_COMIC_FX_LIGHTS, 8);
    assert.equal(lights.length, 2, 'exit door emits combined yellow + green light pair');
    assert.deepEqual(lights.map((l) => l.color), [ZONES.powerAmber.color, ZONES.phosphor.color]);
    assert.ok(lights.every((l) => l.radius <= 1.6 && l.power >= 0.2 && l.power <= 0.4));
    const fakeStrike = Array.from({ length: 4 }, (_, idx) => ({
      x: 1 + idx * 0.4,
      y: 0.9,
      radius: 6.8,
      power: 2.1 - idx * 0.2,
      color: ZONES.dataCyan.color,
    }));
    const mergedDuringStrike = [
      ...mergeComicFxLights([fakeStrike], Math.max(0, MAX_COMIC_FX_LIGHTS - lights.length)),
      ...lights,
    ];
    assert.equal(mergedDuringStrike.length, 6);
    assert.ok(mergedDuringStrike.some((l) => l.color === ZONES.powerAmber.color));
    assert.ok(mergedDuringStrike.some((l) => l.color === ZONES.phosphor.color));
    assert.equal(exitActor.offset.y, 0);
    assert.ok(sparks.length > 0, 'unlocked live exit door emits micro-sparks');
    assert.ok(emitted.some((e) => e.kind === 'sfx' && e.cue === 'kiro_crack_step'), 'unlocked live exit door emits exit beacon beep');

    sparks.length = 0;
    emitted.length = 0;
    host.reducedMotion.on = true;
    for (let i = 0; i < 65; i++) {
      doorRigMod.stepDoorPower(host, 0.1, (a, pos) => sparks.push({ id: a.id, pos: pos.clone() }));
    }
    assert.equal(sparks.length, 0);
    assert.equal(emitted.length, 0);
    assert.equal(doorRigMod.activeDoorLights(host).length, 2);

    const fwActor = cast.buildStageActor({
      key: 'gate',
      id: 'door:fw_test',
      model: 'door.firewall',
      kind: 'door',
      portRole: 'sub',
      x: 1.5,
      locked: true,
      hidden: false,
      label: 'firewall [locked]',
    }, 17);
    fwActor.home.set(1.8, 0, 0);
    fwActor.base.copy(fwActor.home);
    fwActor.viewX = 1.5;
    doorRigMod.ensureDoorRig(host, fwActor);
    host.actors.set(fwActor.id, fwActor);
    doorRigMod.setFirewallOpenProgress(fwActor, 0);
    const barClosedY = fwActor.model.parts.get('bar0').position.y;
    doorRigMod.syncDoorPowerImmediate(host, fwActor, false);
    fwActor.animator.update(0.05);
    doorRigMod.stepDoorPower(host, 0.05);
    const barOpenY = fwActor.model.parts.get('bar0').position.y;
    assert.ok(barOpenY > barClosedY + 1.0, 'door.firewall bars stay retracted upward after animator.step + stepDoorPower');
    assert.equal(fwActor.offset.y, 0);

    doorRigMod.disposeDoorRig(exitActor);
    doorRigMod.disposeDoorRig(fwActor);
    assert.equal(exitActor.doorRig, null);
    assert.equal(fwActor.doorRig, null);
    cast.disposeStageActor(exitActor);
    cast.disposeStageActor(fwActor);
  });

  await test('vim engine supports full modal FSM, motions, insert/replace, visual, undo/redo, search, Ex commands, and -c batch CLI', async () => {
    const { VIM_MODE_TRANSITIONS } = await load('/src/game/vim-types.ts');
    const { reachableStates } = await load('/src/contracts/state-machine.ts');
    const { createVimState, stepVimKey, runVimCli } = await load('/src/game/vim.ts');

    const reach = reachableStates(VIM_MODE_TRANSITIONS, 'normal');
    assert.deepEqual([...reach].sort(), ['command', 'insert', 'normal', 'replace', 'search', 'visual', 'visual-line']);

    const files = new Map([['app.yml', 'JAVA_OPTS: "-Xmx64m"\nport: 8080\n']]);
    const io = {
      read: (p) => (files.has(p) ? { ok: true, content: files.get(p), exists: true } : { ok: true, content: '', exists: false }),
      write: (p, c) => {
        files.set(p, c);
        return { ok: true };
      },
    };

    const s = createVimState({ path: 'app.yml', content: files.get('app.yml'), readOnly: false });
    for (const ch of ['0', 'f', '6', 'c', 'w', '5', '1', '2', 'm', 'Escape']) stepVimKey(s, ch, io);
    assert.equal(s.lines[0], 'JAVA_OPTS: "-Xmx512m"');

    // Undo and redo round-trip cleanly.
    stepVimKey(s, 'u', io);
    assert.equal(s.lines[0], 'JAVA_OPTS: "-Xmx64m"');
    stepVimKey(s, '\x12', io);
    assert.equal(s.lines[0], 'JAVA_OPTS: "-Xmx512m"');

    // Visual line yank & paste adds a duplicated line; undo restores.
    for (const ch of ['V', 'y', 'p']) stepVimKey(s, ch, io);
    assert.equal(s.lines.length, 3);
    stepVimKey(s, 'u', io);
    assert.equal(s.lines.length, 2);

    // Search forward jumps to 8080, Ex :set nu & :wq writes back to IO.
    for (const ch of ['/', '8', '0', '8', '0', 'Enter']) stepVimKey(s, ch, io);
    assert.equal(s.row, 1);
    for (const ch of [':', 's', 'e', 't', ' ', 'n', 'u', 'Enter']) stepVimKey(s, ch, io);
    assert.equal(s.showNumbers, true);
    let outcome = 'continue';
    for (const ch of [':', 'w', 'q', 'Enter']) outcome = stepVimKey(s, ch, io).outcome;
    assert.equal(outcome, 'saved-quit');
    assert.ok(files.get('app.yml').includes('-Xmx512m'));

    // Batch CLI -c saves cleanly without interactive blocking, and -R blocks :w without force.
    const batch = runVimCli(['-c', '%s/-Xmx512m/-Xmx1g/', '-c', 'wq', 'app.yml'], io);
    assert.equal(batch.kind, 'headless');
    assert.equal(batch.saved, true);
    assert.ok(files.get('app.yml').includes('-Xmx1g'));
    const ro = createVimState({ path: 'app.yml', content: files.get('app.yml'), readOnly: true });
    for (const ch of [':', 'w', 'Enter']) stepVimKey(ro, ch, io);
    assert.match(ro.status, /readonly/i);
  });

  await test('docker & compose engine evaluates memory limits (OOM Exit 137 vs >=256m), auto-recreates cleanly, and preserves Level 8/9 stacks', async () => {
    const { evaluateComposeRuntime, parseMemoryMb, validateDockerCompose } = await load('/src/game/docker-compose-eval.ts');
    const { createDockerState, runDockerCli } = await load('/src/game/docker.ts');
    const { evaluateLevelClearAchievements, ACHIEVEMENT_SPECS, resetAchievementsForTest } = await load('/src/chapters/achievements.ts');
    const { createChapterSession } = await load('/src/chapters/chapter-session.ts');

    assert.equal(parseMemoryMb('64m'), 64);
    assert.equal(parseMemoryMb('512M'), 512);
    assert.equal(parseMemoryMb('1g'), 1024);
    assert.equal(parseMemoryMb('2G'), 2048);

    const lowCompose = 'services:\n  java-api:\n    image: eclipse-temurin:21\n    environment:\n      JAVA_OPTS: "-Xmx128m"\n  postgres:\n    image: postgres:16\n';
    assert.equal(validateDockerCompose(lowCompose).ok, true);
    assert.equal(evaluateComposeRuntime(lowCompose).ok, false);
    assert.equal(evaluateComposeRuntime(lowCompose.replace('128m', '256m')).ok, true);
    const viaMemLimit = 'services:\n  java-api:\n    image: openjdk:21\n    mem_limit: 512m\n';
    assert.equal(evaluateComposeRuntime(viaMemLimit).ok, true);

    let yml = lowCompose;
    const dockerState = createDockerState('unit');
    const io = {
      cwd: '/stack',
      readFile: (p) => (p.includes('compose') ? { ok: true, content: yml, path: '/stack/docker-compose.yml' } : { ok: false, error: 'missing' }),
      readOptional: () => null,
      findComposeFile: () => ({ path: '/stack/docker-compose.yml', content: yml }),
    };
    const failUp = runDockerCli(dockerState, ['compose', 'up', '-d'], io);
    assert.equal(failUp.code, 1);
    assert.equal(failUp.composeResult?.kind, 'up-oom');
    assert.match(runDockerCli(dockerState, ['ps', '-a'], io).stdout, /Exited \(137\)/);
    yml = lowCompose.replace('128m', '512m');
    const okUp = runDockerCli(dockerState, ['compose', 'up', '-d'], io);
    assert.equal(okUp.code, 0);
    assert.equal(okUp.composeResult?.kind, 'up-healthy');
    assert.match(runDockerCli(dockerState, ['ps'], io).stdout, /Up 1 second \(healthy\)/);
    assert.equal(runDockerCli(dockerState, ['compose', 'down', '-v'], io).code, 0);
    assert.match(runDockerCli(dockerState, ['prune'], io).stdout, /Deleted Containers/);

    // ACH_FULL_STACK_FIXER unlocks after terminal-code + docker-image + docker-compose without requiring html-css.
    assert.ok(!ACHIEVEMENT_SPECS.find((a) => a.steamApiName === 'ACH_FULL_STACK_FIXER').description.includes('HTML/CSS'));
    resetAchievementsForTest();
    evaluateLevelClearAchievements({ openingSector: false, mechanic: 'terminal-code', rank: 'A', chaos: false, preview: false, lab: false });
    evaluateLevelClearAchievements({ openingSector: false, mechanic: 'docker-image', rank: 'A', chaos: false, preview: false, lab: false });
    const stackAch = evaluateLevelClearAchievements({ openingSector: false, mechanic: 'docker-compose', rank: 'A', chaos: false, preview: false, lab: false });
    assert.ok(stackAch.some((e) => e.steamApiName === 'ACH_FULL_STACK_FIXER'));
    resetAchievementsForTest();

    // Level 5 OOM crash deals 0 HP damage, locks edit/sed, opens after vim rescue + compose up with 4 floating prop.file actors.
    const chap = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-05-task-ui-grid', pidSeed: 1 });
    chap.arriveLevel();
    chap.skipOpeningDialog();
    assert.equal(chap.exec('edit docker-compose.yml').code, 1);
    assert.equal(chap.exec("sed -i 's/64m/512m/' docker-compose.yml").code, 1);
    const hp0 = chap.snapshot().hp;
    const crash1 = chap.exec('docker compose up -d');
    assert.equal(crash1.code, 1);
    assert.equal(chap.snapshot().hp, hp0);
    assert.ok(crash1.events.some((e) => e.type === 'COMPOSE_OOM_CRASH' && e.actors.length === 4));
    assert.equal(chap.exec('docker compose up -d').code, 1);
    assert.equal(chap.snapshot().hp, hp0);
    chap.exec('ls -la');
    chap.exec('cat .logs/java-api.log');
    chap.exec("vim -c '%s/-Xmx64m/-Xmx512m/' -c 'wq' docker-compose.yml");
    const launched = chap.exec('docker compose up -d');
    assert.equal(launched.code, 0);
    const floats = launched.snapshot.room.actors.filter((a) => a.id?.startsWith('docker:float:'));
    assert.equal(floats.length, 4);
    assert.ok(floats.every((a) => a.model === 'prop.file' && (a.y ?? 0) >= 1.5));
  });

  await test('vim insert motion keys, cc/S/dw/db/d<N>G/dgg/SS3, classic readEditableFile, and docker edge cases', async () => {
    const { createVimState, stepVimKey } = await load('/src/game/vim.ts');
    const { evaluateComposeRuntime } = await load('/src/game/docker-compose-eval.ts');
    const { createDockerState, runDockerCli } = await load('/src/game/docker.ts');
    const { createSession } = await load('/src/game/session.ts');

    const runKeys = (content, keys) => {
      const s = createVimState({ path: 't.txt', content });
      for (const k of keys) stepVimKey(s, k, {});
      return s;
    };

    // Motion characters typed inside Insert/Replace mode are inserted literally, not treated as Normal motions.
    assert.deepEqual(runKeys('ok', ['a', ...'hjklwbe0^$G%', '\x1b']).lines, ['ohjklwbe0^$G%k']);
    assert.deepEqual(runKeys('hello\nworld', ['i', '\x1b[3~', '\x1b']).lines, ['ello', 'world']);
    assert.equal(runKeys('aaa\nbbb', ['\x1bOB']).row, 1);

    // cc / S on 1-line and last-line buffers replace in-place with a single undo step.
    assert.deepEqual(runKeys('hello', ['c', 'c']).lines, ['']);
    const ccLast = runKeys('aaa\nbbb', ['j', 'c', 'c']);
    assert.deepEqual(ccLast.lines, ['aaa', '']);
    assert.equal(ccLast.row, 1);
    assert.deepEqual(runKeys('aaa\nbbb\nccc', ['j', 'c', 'c', 'x', '\x1b', 'u']).lines, ['aaa', 'bbb', 'ccc']);
    assert.deepEqual(runKeys('aaa\nbbb', ['j', 'S']).lines, ['aaa', '']);

    // dw at EOF, db exclusivity, post-operator counts & dgg.
    assert.deepEqual(runKeys('foo', ['d', 'w']).lines, ['']);
    assert.deepEqual(runKeys('foo bar', ['w', 'd', 'w']).lines, ['foo ']);
    assert.deepEqual(runKeys('aaa\n  bbb ccc', ['2', 'd', 'w']).lines, ['ccc']);
    assert.deepEqual(runKeys('hello world', ['w', 'd', 'b']).lines, ['world']);
    assert.deepEqual(runKeys('hello\nworld', ['j', 'd', 'b']).lines, ['world']);
    assert.deepEqual(runKeys('a\nb\nc\nd', ['d', '3', 'G']).lines, ['d']);
    assert.deepEqual(runKeys('a\nb\nc\nd', ['3', 'd', 'G']).lines, ['d']);
    assert.deepEqual(runKeys('a\nb\nc\nd', ['j', 'j', 'd', 'g', 'g']).lines, ['d']);

    // Classic Game supports readEditableFile for :e reloads.
    const classic = createSession({ seed: 1 });
    assert.equal(classic.readEditableFile('app.js').ok, true);

    // -Xmx64m telemetry triggers OOM; deploy.resources.reservations never overwrites limits.
    const telemetryCompose = 'services:\n  java-api:\n    image: api\n    environment:\n      JAVA_OPTS: "-Xmx64m telemetry"\n';
    assert.equal(evaluateComposeRuntime(telemetryCompose).ok, false);
    const resCompose = 'services:\n  java-api:\n    image: api\n    deploy:\n      resources:\n        limits:\n          memory: 512M\n        reservations:\n          memory: 64M\n';
    assert.equal(evaluateComposeRuntime(resCompose).ok, true);

    // docker up, docker compose top, logs --tail N, and compose start refusing to mask OOMKilled.
    let yml = telemetryCompose;
    const dst = createDockerState('u');
    const dio = {
      cwd: '/srv',
      readFile: () => ({ ok: false, error: 'missing' }),
      readOptional: () => null,
      findComposeFile: () => ({ path: '/srv/docker-compose.yml', content: yml }),
    };
    assert.equal(runDockerCli(dst, ['up', '-d'], dio).code, 1);
    assert.equal(runDockerCli(dst, ['compose', 'start'], dio).code, 1);
    assert.equal(runDockerCli(dst, ['start', 'java-api'], dio).code, 1);
    assert.equal(runDockerCli(dst, ['compose', 'logs', '--tail', '2', 'java-api'], dio).stdout.trim().split('\n').length, 2);
    assert.equal(runDockerCli(dst, ['logs', '--tail', '1', 'u-java-api-1'], dio).stdout.trim().split('\n').length, 1);
    yml = resCompose;
    assert.equal(runDockerCli(dst, ['compose', 'start'], dio).code, 0);
    assert.match(runDockerCli(dst, ['compose', 'top'], dio).stdout, /start-java-api/);
    assert.equal(runDockerCli(dst, ['down'], dio).code, 0);
  });

  await test('command animations emit VIBECODER_ACTION before collection, hot-swap hero model, and walk left/right & return', async () => {
    const { createChapterSession } = await load('/src/chapters/chapter-session.ts');
    const ch = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-02-task-ram-heist' });
    assert.equal(ch.exec('ls').code, 0);
    const catStep = ch.exec('cat vault_notes.txt');
    assert.equal(catStep.code, 0);
    assert.ok(catStep.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === 'vault_notes.txt'), 'chapter cat targets plain file');
    assert.equal(ch.exec('chmod -x gravy_sentry.bin').code, 0);
    const mvStep = ch.exec('mv tube_transistor ~');
    assert.equal(mvStep.code, 0);
    const actIdx = mvStep.events.findIndex((e) => e.type === 'VIBECODER_ACTION' && e.action === 'collect' && e.targetEntityId === 'pickup_l2_transistor');
    const pickIdx = mvStep.events.findIndex((e) => e.type === 'PICKUP_COLLECTED' && e.entityId === 'pickup_l2_transistor');
    const rmIdx = mvStep.events.findIndex((e) => e.type === 'FILE_REMOVED' && e.entityId === 'pickup_l2_transistor');
    assert.ok(actIdx >= 0 && pickIdx > actIdx && rmIdx > actIdx, 'chapter mv pickup ~ emits VIBECODER_ACTION before collection & removal');

    const { createSession } = await load('/src/game/session.ts');
    const classic = createSession({ seed: 1 });
    classic.skipIntro();
    classic.skipTutorial();
    const cMv = classic.exec('mv ram_16gb.dimm ~');
    assert.equal(cMv.code, 0);
    const cActIdx = cMv.events.findIndex((e) => e.type === 'VIBECODER_ACTION' && e.action === 'collect' && e.targetEntityId === 'f1-ram');
    const cPickIdx = cMv.events.findIndex((e) => e.type === 'PICKUP_COLLECTED' && e.entityId === 'f1-ram');
    const cRmIdx = cMv.events.findIndex((e) => e.type === 'FILE_REMOVED' && e.entityId === 'f1-ram');
    assert.ok(cActIdx >= 0 && cPickIdx > cActIdx && cRmIdx > cActIdx, 'classic mv pickup ~ emits VIBECODER_ACTION before collection & removal');
    const cCat = classic.exec('cat todo.note');
    assert.ok(cCat.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === 'todo.note'), 'classic cat targets plain file');

    // Dialog commands across levels: riddles, ally sockets, kiro, subdir reads/grep -r, docker/compose, and redirects.
    const ch3 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-03-task-gpu-salvage' });
    assert.equal(ch3.exec('ls -la').code, 0);
    const sockRead = ch3.exec('cat transistor_gate.sock');
    assert.ok(sockRead.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === 'transistor_gate.sock'), 'cat riddle socket targets socket');
    const sockWrite = ch3.exec('echo warm_filament > transistor_gate.sock');
    const swAct = sockWrite.events.findIndex((e) => e.type === 'VIBECODER_ACTION' && e.action === 'write' && e.targetEntityId === 'transistor_gate.sock');
    const swDoor = sockWrite.events.findIndex((e) => e.type === 'PUZZLE_DOOR_RESOLVED');
    assert.ok(swAct >= 0 && swDoor > swAct, 'echo > riddle socket emits VIBECODER_ACTION before unlock');

    const ch4 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-04-hub-model-one' });
    const dadRead = ch4.exec('cat dad.tty.sock');
    const dadAct = dadRead.events.findIndex((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === 'dad.tty.sock');
    const dadDlg = dadRead.events.findIndex((e) => e.type === 'OBSTACLE_DIALOGUE_RENDERED');
    assert.ok(dadAct >= 0 && dadDlg > dadAct, 'cat dad.tty.sock emits VIBECODER_ACTION before dialogue');
    const kLoad = ch4.exec('kiro load qwen');
    assert.ok(kLoad.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'cast' && e.targetEntityId === 'kiro'), 'kiro load targets kiro');

    const ch5 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-05-task-ui-grid' });
    ch5.exec('ls -la');
    const logCat = ch5.exec('cat .logs/java-api.log');
    assert.ok(logCat.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === '.logs'), 'subdir cat targets .logs door actor');
    const dcUp = ch5.exec('docker compose up -d');
    assert.ok(dcUp.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'cast' && e.targetEntityId === 'docker-compose.yml'), 'docker compose up targets docker-compose.yml');
    const dcPs = ch5.exec('docker ps -a');
    assert.ok(dcPs.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === 'docker-compose.yml'), 'docker ps -a targets docker-compose.yml');

    const ch6 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-06-task-logic-purge' });
    ch6.exec('ls -a');
    const grepR = ch6.exec('grep -r STASH .spare_parts');
    assert.ok(grepR.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'read' && e.targetEntityId === '.spare_parts'), 'grep -r .spare_parts targets .spare_parts');

    const ch8 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-08-task-docker-forge', pidSeed: 1 });
    const pid8 = ch8.snapshot().room.actors.find((a) => a.id === 'ransomware_l8')?.pid;
    assert.equal(ch8.exec(`kill -9 ${pid8}`).code, 0);
    assert.equal(ch8.exec('chmod 644 Dockerfile ram_16gb.dimm gpu_tensor_chip_03.img').code, 0);
    assert.equal(ch8.exec("sed -i 's/node:99-vibe-turbo/node:20-alpine/' Dockerfile").code, 0);
    assert.equal(ch8.exec("sed -i 's/EXPOSE 9999/EXPOSE 3000/' Dockerfile").code, 0);
    assert.equal(ch8.exec("sed -i 's/broken_server.js/server.js/' Dockerfile").code, 0);
    const dBuild = ch8.exec('docker build -t byterig-web:1.0 .');
    assert.equal(dBuild.code, 0);
    assert.ok(dBuild.events.some((e) => e.type === 'VIBECODER_ACTION' && e.action === 'cast' && e.targetEntityId === 'Dockerfile'), 'docker build targets Dockerfile');

    const ch11 = createChapterSession({ chapterId: 'chapter-01-kiroween', startLevelId: 'level-11-boss-clod-core' });
    const streamStep = ch11.exec('cat clod_prompt_flood.stream > /dev/null');
    const streamActs = streamStep.events.filter((e) => e.type === 'VIBECODER_ACTION');
    assert.equal(streamActs.length, 1, 'cat stream > /dev/null merges into one walk/cast action');
    assert.equal(streamActs[0]?.action, 'cast');
    assert.equal(streamActs[0]?.targetEntityId, 'clod_prompt_flood.stream');
    const grepRedir = ch11.exec('grep OPEN_WEIGHT_SIG open_weights_advisor.log > kiro_override.sock');
    const grActs = grepRedir.events.filter((e) => e.type === 'VIBECODER_ACTION');
    assert.deepEqual(grActs.map((e) => [e.action, e.targetEntityId]), [['read', 'open_weights_advisor.log'], ['write', 'kiro_override.sock']]);

    const cast = await load('/src/renderer/stage-cast.ts');
    const turn = await load('/src/renderer/stage-hero-turn.ts');
    const motion = await load('/src/renderer/stage-motion.ts');
    const { TweenManager } = await load('/src/renderer/tween.ts');
    const hero = cast.buildStageActor({ key: 'vibecoder', id: 'vibecoder', model: 'vibecoder.dev_bare', kind: 'vibecoder', x: 0 }, 1);
    const left = cast.buildStageActor({ key: 'entity', id: 'left-item', model: 'item.tube_transistor', kind: 'pickup', x: 1.5 }, 2);
    const right = cast.buildStageActor({ key: 'entity', id: 'right-item', model: 'item.laptop', kind: 'pickup', x: -1.5 }, 3);
    hero.base.x = 0; hero.home.x = 0;
    left.base.x = 1.5; right.base.x = -1.5;

    turn.setHeroFacing(hero, 1);
    const gen0 = hero.gen;
    cast.setHeroFaceTier(hero, 0, undefined, 'vibecoder.dev');
    assert.equal(hero.disposed, false);
    assert.equal(hero.gen, gen0, 'setHeroFaceTier preserves walk tween gen on held-item swap');
    assert.equal(hero.modelId, 'vibecoder.dev');
    assert.ok(hero.body.scale.x < 0, 'held-item hot-swap preserves left-facing mirror');
    turn.resetHeroPose(hero);

    const stage = {
      actors: new Map([[hero.id, hero], [left.id, left], [right.id, right]]),
      tweens: new TweenManager(),
      config: { transitionMs: 260 },
      view: { lantern: false },
      isLevelTransitioning: () => false,
    };

    // Walk screen-left (+X) to left-item and return home.
    motion.heroAction(stage, hero, 'collect', 'left-item');
    stage.tweens.update(250);
    assert.ok(hero.base.x > 0 && hero.body.scale.x < 0 && hero.body.rotation.y < hero.baseRot[1], 'outbound left walk mirrors scale.x < 0 and negative yaw');
    stage.tweens.update(250);
    stage.tweens.update(400);
    stage.tweens.update(250);
    assert.ok(hero.body.scale.x > 0 && hero.body.rotation.y > hero.baseRot[1], 'return walk right restores scale.x > 0 and positive yaw');
    stage.tweens.update(300);
    assert.ok(Math.abs(hero.base.x - hero.home.x) < 1e-6 && hero.body.scale.x > 0 && Math.abs(hero.body.rotation.y - hero.baseRot[1]) < 1e-6, 'return from left restores home & rest pose');

    // Walk screen-right (-X) to right-item and return home.
    motion.heroAction(stage, hero, 'collect', 'right-item');
    stage.tweens.update(250);
    assert.ok(hero.base.x < 0 && hero.body.scale.x > 0 && hero.body.rotation.y > hero.baseRot[1], 'outbound right walk uses positive scale.x and positive yaw');
    stage.tweens.update(250);
    stage.tweens.update(400);
    stage.tweens.update(250);
    assert.ok(hero.body.scale.x < 0 && hero.body.rotation.y < hero.baseRot[1], 'return walk left mirrors scale.x < 0 and negative yaw');
    stage.tweens.update(300);
    assert.ok(Math.abs(hero.base.x - hero.home.x) < 1e-6 && hero.body.scale.x > 0 && Math.abs(hero.body.rotation.y - hero.baseRot[1]) < 1e-6, 'return from right restores home & rest pose');

    cast.disposeStageActor(hero);
    cast.disposeStageActor(left);
    cast.disposeStageActor(right);
  });

  console.log(`\narchitecture-unit OK (${count()} tests)`);
}, '/src/game/session.ts');
