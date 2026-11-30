/**
 * `/cinematic.html`: standalone preview & freeze-frame studio for any comix in `comix/<slug>/`.
 *   ?play=<slug>             start that comix immediately (otherwise show a dynamic catalog menu)
 *   &t=<seconds>             freeze at that timestamp (fast-forwarded at fixed 1/60s steps)
 *   &muted=1  &skippable=0   playback options
 *   &draft=1                 play `localStorage['ht-comix-draft']` when it matches `<slug>`
 *   &editor=1                enable interactive wheel zoom & pointer drag-pan on the 3D stage
 *   &rank=S|A|B|C  &time=<s>  &commands=<n>  &shortcuts=a,b   scorecard stats
 * `window.__cinematic` exposes `{ state, which, manifests, text(), children(), seek(), sceneView(), ... }`.
 */
import type { AppBus, MusicSurface } from '../contracts/app-bus.js';
import { COMIX_MANIFESTS, playComix, type ComixStats, type DebugOptions } from './index.js';
import { cineScene } from './audio.js';
import { EditorSelectionOverlay, pickComixElementAt, type ComixElementRef } from './editor-select.js';
import { el } from './page.js';
import { panelStatesSnapshot, type PanelState } from './panel-lifecycle.js';
import type { ComixWorld } from './reel.js';
import type { Runner } from './runner.js';

export interface SceneViewState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface EditorCallbacks {
  onSceneView?: (v: SceneViewState) => void;
  onPageWheelZoom?: (factor: number) => void;
  onSelectElement?: (sel: ComixElementRef | null) => void;
}

interface PreviewRuntime {
  host: HTMLElement;
  menu: HTMLElement;
  listHost: HTMLElement;
  activeRunner: Runner | null;
  activeWorld: ComixWorld | null;
  editorCbs: EditorCallbacks | null;
  selectionOverlay: EditorSelectionOverlay;
  viewState: SceneViewState;
  state: { state: 'idle' | 'playing' | 'done'; which: string };
  stats: ComixStats;
  previewBaseOpts: { muted: boolean; skippable: boolean };
  previewBus: AppBus | null;
  debug: DebugOptions;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const clampZoom = (z: number): number => Math.max(0.25, Math.min(6, z));

function commitStagePan(rt: PreviewRuntime, stage: NonNullable<ComixWorld['stage']>): SceneViewState {
  const clamped = stage.syncClampedPan();
  rt.viewState.panX = clamped.panX;
  rt.viewState.panY = clamped.panY;
  rt.activeRunner?.redraw();
  const snap = { ...rt.viewState };
  rt.editorCbs?.onSceneView?.(snap);
  return snap;
}

function applySceneView(rt: PreviewRuntime, next: Partial<SceneViewState>): SceneViewState {
  if (next.zoom !== undefined && Number.isFinite(next.zoom)) rt.viewState.zoom = clampZoom(next.zoom);
  if (next.panX !== undefined && Number.isFinite(next.panX)) rt.viewState.panX = next.panX;
  if (next.panY !== undefined && Number.isFinite(next.panY)) rt.viewState.panY = next.panY;
  const stage = rt.activeWorld?.stage;
  if (stage) {
    stage.sceneZoom = rt.viewState.zoom;
    stage.scenePanX = rt.viewState.panX;
    stage.scenePanY = rt.viewState.panY;
    return commitStagePan(rt, stage);
  }
  const snap = { ...rt.viewState };
  rt.editorCbs?.onSceneView?.(snap);
  return snap;
}

function handleWheel(rt: PreviewRuntime, e: WheelEvent): void {
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    rt.editorCbs?.onPageWheelZoom?.(Math.exp(-e.deltaY * 0.0015));
    return;
  }
  const stage = rt.activeWorld?.stage;
  if (!stage) return;
  e.preventDefault();
  const z1 = clampZoom(rt.viewState.zoom * Math.exp(-e.deltaY * 0.0015));
  const curId = rt.activeWorld?.current;
  const panelEl = curId ? rt.host.querySelector<HTMLElement>(`[data-panel="${curId}"]`) : null;
  const rect = panelEl?.getBoundingClientRect();
  const v0 = stage.effectiveView();
  stage.sceneZoom = z1;
  rt.viewState.zoom = z1;
  if (
    rect &&
    rect.width > 1 &&
    rect.height > 1 &&
    e.clientX >= rect.left &&
    e.clientX <= rect.right &&
    e.clientY >= rect.top &&
    e.clientY <= rect.bottom
  ) {
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    const v1 = stage.effectiveView();
    rt.viewState.panX += nx * (v1.w - v0.w);
    rt.viewState.panY += ny * (v1.h - v0.h);
    stage.scenePanX = rt.viewState.panX;
    stage.scenePanY = rt.viewState.panY;
  }
  commitStagePan(rt, stage);
}

function installEditorInteractions(rt: PreviewRuntime): void {
  const { host } = rt;
  host.addEventListener('wheel', (e) => handleWheel(rt, e), { passive: false });

  interface DragState {
    id: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    canPan: boolean;
    moved: boolean;
  }
  let drag: DragState | null = null;
  host.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('.htc-controls')) return;
    const canPan = Boolean(
      rt.activeWorld?.stage &&
        (e.button === 1 || e.altKey || (e.button === 0 && (rt.activeRunner?.frozen || rt.activeRunner?.paused))),
    );
    const canPick = e.button === 0 && !e.altKey && Boolean(rt.activeWorld);
    if (!canPan && !canPick) return;
    if (canPan) e.preventDefault();
    drag = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      canPan,
      moved: false,
    };
  });
  host.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
      drag.moved = true;
      if (!drag.canPan) return;
      host.setPointerCapture(e.pointerId);
      host.style.cursor = 'grabbing';
    }
    if (!drag.canPan) return;
    const stage = rt.activeWorld?.stage;
    if (!stage) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    const upp = stage.unitsPerPx;
    applySceneView(rt, { panX: rt.viewState.panX + dx * upp, panY: rt.viewState.panY + dy * upp });
  });
  const endDrag = (e: PointerEvent, pickOnTap: boolean): void => {
    if (!drag || e.pointerId !== drag.id) return;
    const cur = drag;
    drag = null;
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    host.style.cursor = '';
    if (pickOnTap && !cur.moved && e.button === 0 && !e.altKey && rt.activeWorld) {
      const sel = pickComixElementAt(rt.activeWorld, e.clientX, e.clientY);
      rt.selectionOverlay.setSelected(sel, rt.activeWorld);
      rt.editorCbs?.onSelectElement?.(sel);
    }
  };
  host.addEventListener('pointerup', (e) => endDrag(e, true));
  host.addEventListener('pointercancel', (e) => endDrag(e, false));
}

function attachWindowCinematic(rt: PreviewRuntime): void {
  (window as unknown as { __cinematic: unknown }).__cinematic = {
    get state() {
      return rt.state.state;
    },
    get which() {
      return rt.state.which;
    },
    get time() {
      return rt.activeRunner?.time ?? 0;
    },
    get paused() {
      return rt.activeRunner?.paused ?? false;
    },
    get frozen() {
      return rt.activeRunner?.frozen ?? false;
    },
    get currentPanel() {
      return rt.host.querySelector<HTMLElement>('[data-active-panel]')?.dataset.activePanel ?? '';
    },
    panelStates: (): Record<string, PanelState> => (rt.activeWorld ? panelStatesSnapshot(rt.activeWorld.panels) : {}),
    seek(targetSec: number): boolean {
      if (!rt.activeRunner || rt.state.state !== 'playing') return false;
      rt.activeRunner.seek(targetSec);
      return true;
    },
    setPaused(p: boolean): boolean {
      if (!rt.activeRunner || rt.state.state !== 'playing') return false;
      rt.activeRunner.setPaused(p);
      return true;
    },
    playFromStart(): boolean {
      if (!rt.activeRunner || rt.state.state !== 'playing') return false;
      rt.activeRunner.playFromStart();
      return true;
    },
    sceneView: (): SceneViewState => ({ ...rt.viewState }),
    setSceneView: (next: Partial<SceneViewState>): SceneViewState => applySceneView(rt, next),
    resetSceneView: (): SceneViewState => applySceneView(rt, { zoom: 1, panX: 0, panY: 0 }),
    effectiveShot: (): { x: number; y: number; w: number; h: number } | null => {
      const stage = rt.activeWorld?.stage;
      if (!stage) return null;
      const s = stage.effectiveView();
      return { x: round2(s.x), y: round2(s.y), w: round2(s.w), h: round2(s.h) };
    },
    onEditorCallbacks: (cbs: EditorCallbacks): void => {
      rt.editorCbs = cbs;
    },
    selectedElement: (): ComixElementRef | null => rt.selectionOverlay.getSelected(),
    selectElement: (ref: ComixElementRef | null): ComixElementRef | null => {
      rt.selectionOverlay.setSelected(ref, rt.activeWorld);
      return rt.selectionOverlay.getSelected();
    },
    pickAt: (clientX: number, clientY: number): ComixElementRef | null => {
      if (!rt.activeWorld) return null;
      const sel = pickComixElementAt(rt.activeWorld, clientX, clientY);
      rt.selectionOverlay.setSelected(sel, rt.activeWorld);
      rt.editorCbs?.onSelectElement?.(sel);
      return sel;
    },
    manifests: () => COMIX_MANIFESTS.map((m) => ({ id: m.id, title: m.title, durationSec: m.durationSec, pages: m.pages.length })),
    text: () => rt.host.innerText,
    children: () => rt.host.childElementCount,
  };
}

async function playSequence(rt: PreviewRuntime, which: string): Promise<void> {
  rt.menu.hidden = true;
  rt.state.state = 'playing';
  rt.state.which = which;
  const silent = rt.previewBaseOpts.muted || rt.debug.freezeAt !== undefined;
  const role = COMIX_MANIFESTS.find((m) => m.id === which)?.role;
  const surface: MusicSurface = role === 'opening' ? 'cine-intro' : role === 'ending' ? 'cine-outro' : 'comic';
  if (!silent) {
    rt.previewBus?.emit({ kind: 'scene', scene: cineScene(surface) });
  }
  try {
    await playComix(which, rt.host, { ...rt.previewBaseOpts, bus: rt.previewBus ?? undefined }, rt.stats, rt.debug);
  } finally {
    rt.activeRunner = null;
    rt.activeWorld = null;
    if (!silent) {
      rt.previewBus?.emit({ kind: 'scene', scene: cineScene('play') });
    }
  }
  rt.state.state = 'done';
  rt.menu.hidden = false;
}

export function bootCinematicPreview(bus: AppBus | null = null): void {
  const params = new URLSearchParams(location.search);
  const host = document.getElementById('host')!;
  const menu = document.getElementById('menu')!;
  const listHost = document.getElementById('menu-list') ?? menu;

  const rt: PreviewRuntime = {
    host,
    menu,
    listHost,
    activeRunner: null,
    activeWorld: null,
    editorCbs: null,
    selectionOverlay: new EditorSelectionOverlay(),
    viewState: { zoom: 1, panX: 0, panY: 0 },
    state: { state: 'idle', which: '' },
    stats: {
      rank: ['S', 'A', 'B', 'C'].includes(params.get('rank') ?? '') ? (params.get('rank') as string) : 'A',
      timeSec: Number(params.get('time') ?? 1234),
      commands: Number(params.get('commands') ?? 87),
      shortcuts: (params.get('shortcuts') ?? 'ls -la,chmod +x,kill -9,cd -,!!,tab-complete').split(',').filter(Boolean),
    },
    previewBaseOpts: { muted: params.get('muted') === '1', skippable: params.get('skippable') !== '0' },
    previewBus: bus,
    debug: {
      onRunner: (r) => {
        rt.activeRunner = r;
      },
      onWorld: (w) => {
        rt.activeWorld = w;
        if (w.stage) {
          w.stage.sceneZoom = rt.viewState.zoom;
          w.stage.scenePanX = rt.viewState.panX;
          w.stage.scenePanY = rt.viewState.panY;
        }
        if (rt.debug.editor) {
          rt.selectionOverlay.attach(w);
          rt.selectionOverlay.update(w);
        }
      },
      onDraw: (w) => {
        if (rt.debug.editor) rt.selectionOverlay.update(w);
      },
    },
  };

  const freeze = params.has('t') ? Number(params.get('t')) : undefined;
  if (freeze !== undefined && Number.isFinite(freeze)) rt.debug.freezeAt = freeze;
  if (params.get('draft') === '1') rt.debug.draft = true;
  if (params.get('editor') === '1') {
    rt.debug.editor = true;
    installEditorInteractions(rt);
  }

  attachWindowCinematic(rt);

  if (!listHost.childElementCount) {
    for (const manifest of COMIX_MANIFESTS) {
      const btn = el('button', '', `PLAY ${manifest.title.toUpperCase()} (${manifest.durationSec}s · ${manifest.pages.length}p)`);
      btn.type = 'button';
      btn.dataset.play = manifest.id;
      btn.addEventListener('click', () => void playSequence(rt, manifest.id));
      listHost.appendChild(btn);
    }
  }
  const requested = params.get('play');
  if (requested && (rt.debug.draft || COMIX_MANIFESTS.some((m) => m.id === requested))) {
    void playSequence(rt, requested);
  } else {
    menu.hidden = false;
  }
}
