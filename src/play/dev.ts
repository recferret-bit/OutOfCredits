import '../styles/dev-inspector.css';
import { publishKernel } from '../contracts/app-bus.js';
import type { KernelEvent } from '../contracts/events.js';
import { findComixByRole, playComix, type ComixRole } from '../cinematic/index.js';
import { mountDevInspector } from '../sandbox/dev-inspector.js';
import { mountVisualLab } from '../ui/visual-lab.js';
import { powerOff, powerOn } from '../ui/screen.js';
import { holdForComix, syncPlayAudio } from './audio-sync.js';
import { exposeLabHooks, recordExec } from './lab.js';
import { runOverlay, statsFrom } from './outro.js';
import { exposeStageEditorHooks } from './stage-editor.js';
import type { Session } from '../game/session.js';
import type { GameSnapshot, TickResult } from '../game/types.js';
import { primeLaptopOpenSpeed } from './laptop.js';
import { FLOOR_NAMES, type Play } from './state.js';

type GiveItem = 'energy' | 'ram' | 'ssd';
type DebugGive = (item: GiveItem, amount?: number) => TickResult | GameSnapshot;

async function devCinematic(play: Play, role: ComixRole): Promise<void> {
  if (play.lifecycle.phase() !== 'play' || play.lifecycle.hasReason('cinematic')) return;
  const seq = findComixByRole(role);
  if (!seq) return;
  play.lifecycle.addReason('cinematic');
  play.events.emit({ kind: 'sync-pause' });
  const muted = play.session.snapshot().muted;
  if (role === 'ending') await powerOff();
  const stats = role === 'ending' ? statsFrom(play.session.snapshot()) : undefined;
  await runOverlay(play, () => {
    holdForComix(play, role);
    return playComix(seq.id, play.dom.cineEl, { muted, bus: play.session.bus }, stats);
  });
  syncPlayAudio(play);
  await powerOn(true);
  play.lifecycle.deleteReason('cinematic');
  play.events.emit({ kind: 'sync-pause' });
}

function emitKernelEvent(play: Play, ev: KernelEvent): void {
  play.events.emit({ kind: 'apply-events', events: [ev], snap: play.session.snapshot() });
  if (play.session.bus) publishKernel(play.session.bus, [ev]);
}

function exposePlayHooks(play: Play): void {
  // Automation hooks for headless playthroughs and editors (dev only).
  (window as unknown as { __game?: unknown }).__game = {
    exec: (line: string) => play.session.exec(line),
    tick: () => play.session.tick(),
    snapshot: () => play.session.snapshot(),
    events: () => play.eventLog,
    completeLaptopTasks: () => {
      const res = play.session.completePendingLaptopTasks?.();
      if (!res) return false;
      play.events.emit({ kind: 'apply-tick', res });
      return true;
    },
  };
  (window as unknown as { __editor?: unknown }).__editor = {
    isOpen: () => play.codeEditor?.isOpen() ?? false,
    close: () => play.codeEditor?.close(),
  };
  (window as unknown as { __menu?: unknown }).__menu = {
    open: () => play.events.emit({ kind: 'modal', modal: 'menu', action: 'open' }),
    close: () => play.events.emit({ kind: 'modal', modal: 'menu', action: 'close' }),
    isOpen: () => play.menu?.isOpen() ?? false,
  };
  (window as unknown as { __hint?: unknown }).__hint = {
    open: () => play.events.emit({ kind: 'modal', modal: 'hint', action: 'open' }),
    close: () => play.events.emit({ kind: 'modal', modal: 'hint', action: 'close' }),
    isOpen: () => play.hintDialog?.isOpen() ?? false,
  };
  (window as unknown as { __manual?: unknown }).__manual = {
    isOpen: () => play.manualBook?.isOpen() ?? false,
    open: (queryOrPage?: string | number) => play.events.emit({ kind: 'modal', modal: 'manual', action: 'open', query: queryOrPage }),
    close: () => play.events.emit({ kind: 'modal', modal: 'manual', action: 'close' }),
  };
  (window as unknown as { __map?: unknown }).__map = {
    isOpen: () => play.chapterMap?.isOpen() ?? false,
    open: (queryOrIndex?: string | number) => play.events.emit({ kind: 'modal', modal: 'map', action: 'open', query: queryOrIndex }),
    close: () => play.events.emit({ kind: 'modal', modal: 'map', action: 'close' }),
  };
  (window as unknown as { __laptopOverlay?: unknown }).__laptopOverlay = {
    isOpen: () => Boolean(play.laptopOverlay),
    state: () => play.laptopOverlay?.state() ?? null,
    open: (speed?: number) => {
      if (typeof speed === 'number') primeLaptopOpenSpeed(speed);
      play.events.emit({ kind: 'modal', modal: 'laptop', action: 'open' });
    },
    close: () => play.events.emit({ kind: 'modal', modal: 'laptop', action: 'close' }),
    send: (event: 'OPEN' | 'POWER' | 'CLOSE') => play.laptopOverlay?.send?.(event) ?? false,
    setSpeed: (speed: number) => play.laptopOverlay?.setSpeed?.(speed),
    showTask: (id: string) => play.laptopOverlay?.showTask?.(id),
    setCode: (js: string) => play.laptopOverlay?.setCode?.(js),
    runTask: (id: string) => play.laptopOverlay?.runTask?.(id) ?? Promise.resolve(false),
  };
  (window as unknown as { __term?: unknown }).__term = {
    submit: (line: string) => play.shell.submit(line),
    input: (data: string) => play.shell.term.input(data, true),
    reset: () => play.shell.reset(),
    busy: () => play.shell.busy(),
    print: (text: string) => play.shell.printAbove(text),
    emit: (ev: KernelEvent) => emitKernelEvent(play, ev),
    phase: () => play.lifecycle.phase(),
    paused: () => [...play.lifecycle.reasons],
    statsOpen: () => play.dom.statsEl.classList.contains('open'),
    text: () => {
      const buf = play.shell.term.buffer.active;
      const lines: string[] = [];
      for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? '');
      return lines.join('\n').trimEnd();
    },
  };
}

function bindDevKeysAndInspector(play: Play): void {
  const visualLab = mountVisualLab({
    setPixel: (on, params) => {
      play.stage.pixelOn = on;
      play.stage.setPixelParams(params);
      play.stage.applyConfigVisuals();
    },
    setCrt: (on, params) => {
      play.stage.crtOn = on;
      play.stage.setCrtParams(params);
      play.stage.applyConfigVisuals();
    },
    setInk: (params) => play.stage.setInk(params),
    setStorm: (on, intensity) => play.stage.setStorm(on, intensity),
    setProjection: (zoom) => play.stage.setZoom(zoom),
    setLight: (mode) => play.stage.setLightMode(mode),
  });

  const inspectorEl = document.getElementById('dev-inspector');
  const toggleBtn = document.getElementById('sandbox-toggle-btn');
  if (new URLSearchParams(location.search).get('dev') === '1') inspectorEl?.classList.remove('hidden');
  const toggleInspector = (): void => {
    if (!inspectorEl) return;
    inspectorEl.classList.toggle('hidden');
    play.session.bus?.emit({ kind: 'menu', action: 'move' });
  };
  if (toggleBtn) toggleBtn.onclick = toggleInspector;

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F2' || e.key === 'F8' || e.key === 'F9' || e.key === 'F10') {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
    }
    if (e.key === 'F2') toggleInspector();
    else if (e.key === 'F8') {
      visualLab.toggle();
      play.session.bus?.emit({ kind: 'menu', action: 'move' });
    } else if (e.key === 'F9') {
      visualLab.toggleCrt();
      play.session.bus?.emit({ kind: 'menu', action: 'move' });
    } else if (e.key === 'F10') {
      visualLab.togglePixel();
      play.session.bus?.emit({ kind: 'menu', action: 'move' });
    }
  }, true);
}

function mountInspectorPanel(play: Play): void {
  const container = document.getElementById('dev-inspector');
  if (!container) return;
  mountDevInspector(container, play.stage, {
    onTeleport: (floor) => {
      if (play.lifecycle.phase() !== 'play') return;
      const res = play.session.debugTeleport(floor as 1 | 2 | 3 | 4 | 5);
      play.shell.printAbove(res.output);
      const entered = res.events.some((e) => e.type === 'FLOOR_ENTERED');
      const snap = res.snapshot;
      const events = entered
        ? res.events
        : [...res.events, { type: 'FLOOR_ENTERED' as const, floorId: snap.floor, title: FLOOR_NAMES[snap.floor] ?? '', path: snap.cwd }];
      play.events.emit({ kind: 'apply-events', events, snap });
    },
    onHeal: () => {
      play.events.emit({ kind: 'paint', snap: play.session.debugHeal() });
      play.shell.printAbove('\x1b[32mHP restored.\x1b[0m');
    },
    onDamage: (amount = 10) => {
      const res = play.session.debugDamage(amount);
      play.events.emit({ kind: 'apply-events', events: res.events, snap: res.snapshot });
      play.shell.printAbove(`\x1b[31m-${amount} HP (dev panel).\x1b[0m`);
    },
    onGive: (item) => {
      const give = (play.session as Session & { debugGive?: DebugGive }).debugGive?.bind(play.session);
      if (!give) return;
      const r = give(item);
      if ('snapshot' in r) {
        if (r.output) play.shell.printAbove(r.output);
        play.events.emit({ kind: 'apply-events', events: r.events, snap: r.snapshot });
      } else play.events.emit({ kind: 'paint', snap: r });
    },
    onGrantItem: play.session.debugGrantItem
      ? (item) => {
        const r = play.session.debugGrantItem?.(item);
        if (!r) return;
        if (r.output) play.shell.printAbove(r.output);
        play.events.emit({ kind: 'apply-events', events: r.events, snap: r.snapshot });
      }
      : undefined,
    onDialogue: () => {
      if (play.lifecycle.phase() === 'play') void play.shell.submit('cat intercom.sock');
    },
    onTerminalLog: (msg) => play.shell.printAbove(msg),
    onPlayIntro: () => void devCinematic(play, 'opening'),
    onPlayOutro: () => void devCinematic(play, 'ending'),
    onAssetsReloaded: () => play.events.emit({ kind: 'paint', snap: play.session.snapshot() }),
    emit: (ev) => emitKernelEvent(play, ev),
  });
}

/** Dev-only play wiring: F2 inspector, F8/F9/F10 shader lab, lab hooks, stage editor hooks, and `window.__*` test handles. */
export function mountPlayDev(play: Play): void {
  play.onExec = (line, res) => recordExec(play, line, res);
  bindDevKeysAndInspector(play);
  mountInspectorPanel(play);
  exposePlayHooks(play);
  exposeLabHooks(play);
  exposeStageEditorHooks(play);
}
