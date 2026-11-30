import type * as THREE from 'three';
import type { ZoneId } from '../procgen/core/palette.js';
import { ModelCatalog, type AnimatorOptions } from '../procgen/index.js';
import { isLoopCue, type AppBus } from '../contracts/app-bus.js';
import {
  normalizeRotationRad, normalizeScale, zOrderToRenderOrder, zOrderToZOffset,
} from '../contracts/room-view.js';
import { cueComixAudio } from './audio-cues.js';
import { CineAudio, safeAudio } from './audio.js';
import { stepBeats } from './beats.js';
import { resolvePoint } from './expr.js';
import { buildLetters, resetLetterNodes, type LetterNodes } from './letters-build.js';
import { drawLetterNodes } from './letters-draw.js';
import { ComicPage, type PanelDef } from './page.js';
import { createPanelLifecycle, resetPanelRuntime } from './panel-lifecycle.js';
import type { ComixActor, ComixFixture, ComixProp, ComixStats, ComixWorld, DebugOptions, TrackedPartBase, TrackedZoneBase } from './reel.js';
import { runCinematic, type CineScript } from './runner.js';
import { makeBolt, makeComicBolt, makeVortex, partsNamed, Rain, v3 } from './set.js';
import { archiveTurnedPages, captureSettledPose, markSettledDirty, renderSettledPanels } from './settled-render.js';
import type { ComixPack } from './spec-types.js';
import { CinematicStage, fitPanelStage, type Actor } from './stage.js';
import { TerminalScreen } from './terminal-screen.js';
import { compileTimeline, resolveSkipTarget, type ResolvedTimeline } from './timeline.js';
import { poseComix } from './tracks.js';

export type { DebugOptions };

function buildPageDom(host: HTMLElement, timeline: ResolvedTimeline): ComicPage {
  const defs: PanelDef[] = timeline.panels.map((p) => ({
    id: p.id,
    page: p.pageIndex,
    landscape: p.landscape,
    portrait: p.portrait,
  }));
  return new ComicPage(host, defs, timeline.pageCount);
}

function applyBaseTransform(
  stage: CinematicStage,
  actor: Actor,
  pos: THREE.Vector3,
  scaleVec: [number, number, number],
  rotRad: [number, number, number],
  zOrder: number,
  visible: boolean,
): void {
  const g = actor.model.group;
  g.position.set(pos.x, pos.y, pos.z + zOrderToZOffset(zOrder));
  g.scale.set(scaleVec[0], scaleVec[1], scaleVec[2]);
  g.rotation.set(rotRad[0], rotRad[1], rotRad[2]);
  g.visible = visible;
  const ro = zOrderToRenderOrder(zOrder);
  g.traverse((obj) => {
    obj.renderOrder = ro;
  });
  stage.compensateInk(g);
}

function buildCast(stage: CinematicStage, pack: ComixPack, timeline: ResolvedTimeline): Map<string, ComixActor> {
  const actors = new Map<string, ComixActor>();
  pack.manifest.cast.forEach((spec, idx) => {
    const hoverModel = ModelCatalog.has(spec.model) && Boolean(ModelCatalog.build(spec.model, 1).tags?.includes('hover'));
    const animOpts: AnimatorOptions = hoverModel
      ? {
          hoverBob: {
            speed: Number((0.46 + ((idx * 37) % 9) * 0.065).toFixed(3)),
            amp: Number((0.034 + ((idx * 19) % 5) * 0.008).toFixed(3)),
          },
        }
      : {};
    const actor = stage.addModel(spec.model, idx + 1, animOpts);
    const pos = spec.at ? resolvePoint(spec.at, timeline.points) : { x: 0, y: 0, z: 0 };
    const basePos = v3(pos.x, pos.y, pos.z);
    const baseScaleVec = normalizeScale(spec.scale);
    const baseScale = typeof spec.scale === 'number' ? spec.scale : baseScaleVec[0];
    const baseRot = spec.rotation !== undefined ? normalizeRotationRad(spec.rotation) : ([0, 0, spec.rotationZ ?? 0] as [number, number, number]);
    const baseRotZ = baseRot[2];
    const baseZOrder = spec.zOrder ?? 0;
    const baseVisible = spec.visible !== false;
    applyBaseTransform(stage, actor, basePos, baseScaleVec, baseRot, baseZOrder, baseVisible);
    const currentLook: [number, number] = [spec.look?.[0] ?? 0, spec.look?.[1] ?? 0];
    if (spec.look) actor.animator.setLook(currentLook[0], currentLook[1]);
    actor.animator.seek(idx * 0.47);
    actors.set(spec.id, { spec, actor, basePos, baseScale, baseScaleVec, baseRot, baseRotZ, baseZOrder, baseVisible, currentLook });
  });
  return actors;
}

function buildFixtures(stage: CinematicStage, pack: ComixPack, timeline: ResolvedTimeline): Map<string, ComixFixture> {
  const fixtures = new Map<string, ComixFixture>();
  for (const spec of pack.manifest.stage.fixtures ?? []) {
    if (spec.kind === 'rain') {
      fixtures.set(spec.id, {
        kind: 'rain',
        id: spec.id,
        rain: new Rain(stage, { x: spec.x, y: spec.y, w: spec.w, h: spec.h }, spec.z, spec.drops ?? 26),
      });
    } else if (spec.kind === 'bolt') {
      const from = resolvePoint(spec.from, timeline.points);
      const to = resolvePoint(spec.to, timeline.points);
      const node = spec.style === 'comic'
        ? makeComicBolt(stage, v3(from.x, from.y, from.z), v3(to.x, to.y, to.z), spec.seed ?? 1)
        : makeBolt(stage, v3(from.x, from.y, from.z), v3(to.x, to.y, to.z));
      fixtures.set(spec.id, { kind: 'bolt', id: spec.id, node });
    } else if (spec.kind === 'terminal') {
      const at = resolvePoint(spec.at, timeline.points);
      const terminal = new TerminalScreen(stage, v3(at.x, at.y, at.z), spec.w, spec.h, spec.sessions);
      fixtures.set(spec.id, { kind: 'terminal', id: spec.id, terminal });
    } else {
      const at = resolvePoint(spec.at, timeline.points);
      const mesh = makeVortex(stage, v3(at.x, at.y, spec.z), spec.w, spec.h);
      fixtures.set(spec.id, { kind: 'vortex', id: spec.id, mesh, w: spec.w, h: spec.h });
    }
  }
  return fixtures;
}

function collectTrackBases(
  rooms: Map<string, Actor>,
  actors: Map<string, ComixActor>,
  props: Map<string, ComixProp>,
  timeline: ResolvedTimeline,
): {
  partBases: TrackedPartBase[];
  zoneBases: Map<string, TrackedZoneBase>;
} {
  const seenParts = new Set<THREE.Mesh>();
  const partBases: TrackedPartBase[] = [];
  const zoneBases = new Map<string, TrackedZoneBase>();
  const resolveTargets = (target: string): Array<{ key: string; actor: Actor }> => {
    if (target === 'room') return [...rooms.entries()].map(([id, actor]) => ({ key: `room:${id}`, actor }));
    const resolved = actors.get(target)?.actor ?? props.get(target)?.actor;
    return resolved ? [{ key: target, actor: resolved }] : [];
  };

  for (const tr of timeline.tracks) {
    const spec = tr.spec;
    if (spec.kind === 'part_visibility') {
      for (const { actor } of resolveTargets(spec.target)) {
        for (const prefix of spec.parts) {
          for (const mesh of partsNamed(actor, prefix)) {
            if (seenParts.has(mesh)) continue;
            seenParts.add(mesh);
            partBases.push({ mesh, visible: mesh.visible });
          }
        }
      }
    } else if (spec.kind === 'material_tint') {
      for (const { key: ownerKey, actor } of resolveTargets(spec.target)) {
        const key = `${ownerKey}:${spec.zone}`;
        if (zoneBases.has(key)) continue;
        const material = actor.model.materials.get(spec.zone as ZoneId);
        const color = material?.uniforms.uColor?.value as THREE.Color | undefined;
        if (material && color) zoneBases.set(key, { material, hex: color.getHex() });
      }
    }
  }
  return { partBases, zoneBases };
}

function buildRooms(stage: CinematicStage, pack: ComixPack, timeline: ResolvedTimeline): Map<string, Actor> {
  const rooms = new Map<string, Actor>();
  const ids = new Set<string>([pack.manifest.stage.room]);
  for (const tr of timeline.tracks) {
    if (tr.spec.kind === 'stage_set' && ModelCatalog.has(tr.spec.room)) ids.add(tr.spec.room);
  }
  for (const id of ids) {
    const room = stage.addModel(id, 1);
    room.model.group.visible = id === pack.manifest.stage.room;
    rooms.set(id, room);
  }
  return rooms;
}

function buildWorld(pack: ComixPack, timeline: ResolvedTimeline, page: ComicPage, stage: CinematicStage | null, audio: CineAudio): ComixWorld {
  const base: ComixWorld = {
    pack,
    timeline,
    page,
    stage,
    room: null,
    rooms: new Map(),
    audio,
    sound: safeAudio(audio),
    actors: new Map(),
    props: new Map(),
    fixtures: new Map(),
    partBases: [],
    zoneBases: new Map(),
    current: '',
    prev: 0,
    panels: createPanelLifecycle(timeline.panels),
    ambientLoopsStarted: false,
  };
  if (!stage) return base;
  stage.clampToRoom = timeline.clampToRoom;
  stage.setBackground(timeline.backgroundHex);
  const rooms = buildRooms(stage, pack, timeline);
  const room = rooms.get(pack.manifest.stage.room) ?? null;
  const props = new Map<string, ComixProp>();
  (pack.manifest.stage.props ?? []).forEach((prop, index) => {
    const placed = stage.addModel(prop.model, 1);
    const pos = resolvePoint(prop.at, timeline.points);
    const basePos = v3(pos.x, pos.y, pos.z);
    const baseScaleVec = normalizeScale(prop.scale);
    const baseRot = normalizeRotationRad(prop.rotation);
    const baseZOrder = prop.zOrder ?? 0;
    const baseVisible = prop.visible !== false;
    applyBaseTransform(stage, placed, basePos, baseScaleVec, baseRot, baseZOrder, baseVisible);
    props.set(prop.id, { spec: prop, actor: placed, index, basePos, baseScaleVec, baseRot, baseZOrder, baseVisible });
  });
  const actors = buildCast(stage, pack, timeline);
  const fixtures = buildFixtures(stage, pack, timeline);
  const { partBases, zoneBases } = collectTrackBases(rooms, actors, props, timeline);
  return { ...base, room, rooms, actors, props, fixtures, partBases, zoneBases };
}

function cutTo(world: ComixWorld, letters: LetterNodes, to: string, at: number): void {
  const stage = world.stage;
  if (world.current) {
    const outRt = world.panels.get(world.current);
    if (outRt && outRt.holdAt === null) {
      const before = Math.max(0, at - 1e-3);
      if (stage) poseComix(world, before);
      drawLetterNodes(world, letters, before);
      captureSettledPose(world, world.current, before);
    }
    if (outRt && outRt.machine.can('settle')) outRt.machine.send('settle');
  }
  const inRt = world.panels.get(to);
  if (inRt && inRt.machine.can('enter')) inRt.machine.send('enter');
  world.page.show(to);
  if (stage) world.page.mount(to, stage.canvas);
  world.current = to;
  world.page.root.dataset.activePanel = to;
  if (stage && world.current) fitPanelStage(stage, world.page, world.current);
}

function captureSnapshot(world: ComixWorld, letters: LetterNodes, id: string, at: number, t: number): void {
  if (world.current !== id) return;
  if (world.stage) poseComix(world, t);
  drawLetterNodes(world, letters, t);
  captureSettledPose(world, id, at);
}

function stepWorld(world: ComixWorld, letters: LetterNodes, t: number, dt: number, live: boolean): void {
  if (live && !world.ambientLoopsStarted) {
    world.ambientLoopsStarted = true;
    for (const cue of world.pack.manifest.stage.ambient?.loops ?? []) {
      if (isLoopCue(cue)) world.sound.loop(cue, true);
    }
  }
  const panels = world.timeline.panels;
  for (let i = 1; i < panels.length; i++) {
    const panel = panels[i]!;
    if (world.prev < panel.from && t >= panel.from) cutTo(world, letters, panel.id, panel.from);
  }
  for (const panel of panels) {
    if (panel.snapshotAt !== undefined && world.prev < panel.snapshotAt && t >= panel.snapshotAt && world.current === panel.id) {
      captureSnapshot(world, letters, panel.id, panel.snapshotAt, t);
    }
  }
  if (world.stage) stepBeats(world, t, live);
  if (live) cueComixAudio(world, letters, t);
  world.stage?.step(dt);
  world.prev = t;
  archiveTurnedPages(world, t);
}

function resetWorld(world: ComixWorld, letters: LetterNodes): void {
  for (const rt of world.panels.values()) resetPanelRuntime(rt);
  world.ambientLoopsStarted = false;
  world.audio.stopLoops();
  world.prev = 0;
  world.current = '';
  world.page.reset();
  world.stage?.clearEffects();
  resetLetterNodes(letters);
  for (const r of world.rooms.values()) r.animator.seek(0);
  for (const p of world.props.values()) p.actor.animator.seek(0);
  [...world.actors.values()].forEach((member, idx) => {
    member.actor.animator.setState('idle');
    const lookX = member.spec.look?.[0] ?? 0;
    const lookY = member.spec.look?.[1] ?? 0;
    member.currentLook = [lookX, lookY];
    member.actor.animator.setLook(lookX, lookY);
    member.actor.animator.seek(idx * 0.47);
  });
  const first = world.timeline.panels[0]!;
  cutTo(world, letters, first.id, first.from);
}

function makeScript(
  world: ComixWorld,
  letters: LetterNodes,
  bus?: AppBus,
  onDraw?: (world: ComixWorld, t: number) => void,
): CineScript {
  const { timeline } = world;
  return {
    end: timeline.durationSec,
    holdAtEnd: timeline.holdAtEnd,
    step: (t, dt, live) => stepWorld(world, letters, t, dt, live),
    draw: (t) => {
      renderSettledPanels(world, t);
      poseComix(world, t);
      world.stage?.render(t);
      drawLetterNodes(world, letters, t);
      onDraw?.(world, t);
    },
    layout: () => {
      world.page.layout();
      markSettledDirty(world);
      if (world.stage && world.current) fitPanelStage(world.stage, world.page, world.current);
    },
    skipTo: (t) => resolveSkipTarget(timeline, t),
    acceptsKey: timeline.acceptsKeyFrom !== undefined ? (t) => t >= timeline.acceptsKeyFrom! : undefined,
    onPause: (paused) => world.audio.setPaused(paused),
    onKeyUi: (kind) => bus?.emit(kind === 'pause' ? { kind: 'menu', action: 'move' } : { kind: 'menu', action: 'close' }),
    reset: () => resetWorld(world, letters),
  };
}

function openStage(timeline: ResolvedTimeline): { stage: CinematicStage | null; skip: boolean } {
  try {
    return { stage: new CinematicStage(), skip: false };
  } catch (err) {
    const hasStatsCard = timeline.letters.some((l) => l.spec.kind === 'stats_card');
    console.warn(
      hasStatsCard ? '[cinematic] no WebGL, showing stats card without 3D stage' : `[cinematic] no WebGL, skipping comix "${timeline.id}"`,
      err,
    );
    return { stage: null, skip: !hasStatsCard };
  }
}

export interface PlayOpts {
  skippable?: boolean;
  muted?: boolean;
  /** Shared with the play page so mute, volume and music stay one graph. */
  bus?: AppBus;
}

export interface ComixPlayResult {
  completed: boolean;
  finalTime: number;
  showedOverlay: boolean;
}

/** Play any declarative `ComixPack` on `host`. */
export function startComix(
  host: HTMLElement,
  pack: ComixPack,
  opts: PlayOpts = {},
  debug: DebugOptions = {},
  stats?: ComixStats,
): Promise<ComixPlayResult> {
  const timeline = compileTimeline(pack);
  const page = buildPageDom(host, timeline);
  const opened = openStage(timeline);
  if (opened.skip) {
    page.dispose();
    return Promise.resolve({ completed: false, finalTime: 0, showedOverlay: false });
  }
  const audio = new CineAudio(!!opts.muted || debug.freezeAt !== undefined, opts.bus ?? null);
  try {
    const world = buildWorld(pack, timeline, page, opened.stage, audio);
    const letters = buildLetters(world, stats);
    const first = timeline.panels[0]!;
    cutTo(world, letters, first.id, first.from);
    const cleanup = (): void => {
      world.stage?.dispose();
      world.audio.dispose();
      world.page.dispose();
    };
    const runner = runCinematic(world.page.root, makeScript(world, letters, opts.bus, debug.onDraw), {
      skippable: opts.skippable !== false,
      freezeAt: debug.freezeAt,
      inputGraceMs: timeline.inputGraceMs,
      editor: debug.editor,
    }, cleanup);
    debug.onRunner?.(runner);
    debug.onWorld?.(world);
    if (debug.onDraw) debug.onDraw(world, runner.time);
    return runner.done.then(() => {
      const finalTime = runner.time;
      const showedOverlay = timeline.overlays.some((ov) => finalTime >= ov.at + 0.1);
      return { completed: finalTime >= timeline.durationSec - 1e-3, finalTime, showedOverlay };
    });
  } catch (err) {
    opened.stage?.dispose();
    audio.dispose();
    page.dispose();
    throw err;
  }
}
