import type * as THREE from 'three';
import type { ZoneId } from '../procgen/core/palette.js';
import {
  normalizeRotationRad, zOrderToRenderOrder, zOrderToZOffset,
} from '../contracts/room-view.js';
import type { ComicMaterial } from '../shaders/comic-material.js';
import { DEFAULT_PIXEL_PARAMS } from '../shaders/pixel-art.js';
import { cssHex, resolveTime } from './expr.js';
import { panelAt, worldPoint, type ComixActor, type ComixProp, type ComixWorld } from './reel.js';
import { applyActorRig, partsNamed, setBoltFade } from './set.js';
import type { EaseName, SceneTrack } from './spec-types.js';
import { easeIn, easeOut, easeOutBack, lerp, span, stepped, type Actor, type Shot } from './stage.js';
import type { SettledActorState } from './panel-lifecycle.js';
import type { ResolvedCamera, ResolvedTrack } from './timeline.js';

const EASE: Record<EaseName, (k: number) => number> = {
  linear: (k) => k,
  in: easeIn,
  out: easeOut,
  outBack: easeOutBack,
};

function lerpShot(a: Shot, b: Shot, k: number): Shot {
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) };
}

function evalCamera(world: ComixWorld, panelId: string, cam: ResolvedCamera, t: number): Shot {
  if (cam.portrait) {
    const { w, h } = world.page.panelSize(panelId);
    if (h > w) return cam.portrait;
  }
  if (!cam.to || cam.spanFrom === undefined || cam.spanTo === undefined) return cam.from;
  const k = EASE[cam.ease](span(t, cam.spanFrom, cam.spanTo));
  return lerpShot(cam.from, cam.to, k);
}

function scaledRatioVec(base: readonly [number, number, number], s: number): [number, number, number] {
  const bx = base[0];
  if (Math.abs(bx) <= 1e-4) return [s, s, s];
  return [s, s * (base[1] / bx), s * (base[2] / bx)];
}

function setMatColor(mat: ComicMaterial | undefined, color: string | number): void {
  const value = mat?.uniforms.uColor?.value as THREE.Color | undefined;
  if (!value) return;
  if (typeof color === 'number') value.setHex(color);
  else value.set(color);
}

function targetActors(world: ComixWorld, target: string): Actor[] {
  if (target === 'room') {
    const rooms = (world as Partial<ComixWorld>).rooms;
    return rooms ? [...rooms.values()] : world.room ? [world.room] : [];
  }
  const found = world.actors.get(target)?.actor ?? world.props.get(target)?.actor;
  return found ? [found] : [];
}

function trackedMember(world: ComixWorld, id: string): ComixActor | ComixProp | undefined {
  return world.actors.get(id) ?? world.props.get(id);
}

function resetMember(stage: NonNullable<ComixWorld['stage']>, member: ComixActor | ComixProp): void {
  const g = member.actor.model.group;
  g.position.set(member.basePos.x, member.basePos.y, member.basePos.z + zOrderToZOffset(member.baseZOrder));
  g.scale.set(member.baseScaleVec[0], member.baseScaleVec[1], member.baseScaleVec[2]);
  g.rotation.set(member.baseRot[0], member.baseRot[1], member.baseRot[2]);
  g.visible = member.baseVisible;
  const ro = zOrderToRenderOrder(member.baseZOrder);
  g.traverse((obj) => {
    obj.renderOrder = ro;
  });
  for (const mesh of member.actor.model.parts.values()) mesh.visible = true;
  stage.compensateInk(g);
}

function resetBaseline(world: ComixWorld): void {
  const stage = world.stage;
  if (!stage) return;
  stage.shake = 0;
  stage.flash = 0;
  stage.setPixelSize(DEFAULT_PIXEL_PARAMS.pixelSize);
  const setBg = (stage as { setBackground?: (hex: number) => void }).setBackground;
  if (typeof setBg === 'function') setBg.call(stage, world.timeline.backgroundHex);
  const rooms = (world as Partial<ComixWorld>).rooms;
  if (rooms) {
    const defaultRoom = world.pack.manifest.stage.room;
    for (const [id, r] of rooms) r.model.group.visible = id === defaultRoom;
    world.room = rooms.get(defaultRoom) ?? world.room;
  }
  for (const member of world.actors.values()) resetMember(stage, member);
  for (const prop of world.props.values()) resetMember(stage, prop);
  for (const pb of world.partBases) pb.mesh.visible = pb.visible;
  for (const zb of world.zoneBases.values()) setMatColor(zb.material, zb.hex);
  for (const fx of world.fixtures.values()) {
    if (fx.kind === 'rain') fx.rain.group.visible = false;
    else if (fx.kind === 'bolt') {
      setBoltFade(fx.node, 1);
      fx.node.visible = false;
    } else if (fx.kind === 'terminal') {
      fx.terminal.mesh.visible = false;
    } else {
      fx.mesh.visible = false;
    }
  }
}

function deathProgressOf(
  member: ComixActor | ComixProp,
  actorId: string,
  settledActors: ReadonlyMap<string, SettledActorState> | null,
): number {
  return settledActors ? (settledActors.get(actorId)?.deathProgress ?? 0) : member.actor.animator.deathProgress;
}

function applyMotion(
  world: ComixWorld,
  tr: ResolvedTrack,
  spec: Extract<SceneTrack, { kind: 'actor_motion' }>,
  t: number,
  settledActors: ReadonlyMap<string, SettledActorState> | null,
): void {
  const member = trackedMember(world, spec.actor);
  if (!member) return;
  const g = member.actor.model.group;
  if (spec.hideWhenDead && deathProgressOf(member, spec.actor, settledActors) >= 0.999) {
    g.visible = false;
    return;
  }
  const from = worldPoint(world, spec.fromPos);
  const to = spec.toPos ? worldPoint(world, spec.toPos) : from;
  const s0 = spec.span ? resolveTime(spec.span[0], tr.cues, tr.baseTime) : tr.from;
  const s1 = spec.span ? resolveTime(spec.span[1], tr.cues, tr.baseTime) : (tr.until ?? tr.from);
  const raw = spec.toPos ? span(t, s0, s1) : 0;
  const eased = EASE[spec.ease ?? 'linear'](raw);
  const k = spec.steps ? stepped(eased, spec.steps) : eased;
  const kc = Math.min(1, Math.max(0, k));
  const zo0 = spec.zOrderFrom ?? member.baseZOrder;
  const zo1 = spec.zOrderTo ?? zo0;
  const zo = lerp(zo0, zo1, kc);
  const ro = zOrderToRenderOrder(zo);
  g.traverse((obj) => {
    obj.renderOrder = ro;
  });

  if (spec.deform === 'stretch_to_target') {
    const dx = to.x - from.x;
    const dy = to.y - (from.y + 0.8);
    const len = Math.max(1e-5, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;
    const sy = lerp(1, 1.65, Math.min(1, k * 1.6)) * lerp(1, 0.08, span(k, 0.55, 1));
    const sx = lerp(1, 0.32, k) * lerp(1, 0.2, span(k, 0.55, 1));
    const reach = 1.25 * sy;
    g.position.set(lerp(from.x, to.x - ux * reach, k), lerp(from.y, to.y - uy * reach, k), lerp(from.z, 0.3, k) + zOrderToZOffset(zo));
    g.rotation.z = -(Math.PI / 2 - Math.atan2(uy, ux)) * Math.min(1, k * 2.2);
    g.scale.set(sx, sy, 1);
    world.stage?.compensateInk(g);
    return;
  }

  if (spec.deform === 'squash_land' && raw >= 1) {
    const land = t - s1;
    const squash = land < 0.08 ? 0.82 : land < 0.16 ? 1.06 : 1;
    const endSv = spec.scaleVecTo ?? (spec.scaleTo !== undefined ? scaledRatioVec(member.baseScaleVec, spec.scaleTo) : member.baseScaleVec);
    const endRot = spec.rotTo !== undefined ? normalizeRotationRad(spec.rotTo) : ([member.baseRot[0], member.baseRot[1], spec.rotZTo ?? member.baseRot[2]] as const);
    g.position.set(to.x, to.y, to.z + zOrderToZOffset(zo));
    g.scale.set((2 - squash) * endSv[0], squash * endSv[1], endSv[2]);
    g.rotation.set(endRot[0], endRot[1], endRot[2]);
    world.stage?.compensateInk(g);
    return;
  }

  const arcLift = spec.arc ? Math.sin(kc * Math.PI) * spec.arc : 0;
  g.position.set(lerp(from.x, to.x, k), lerp(from.y, to.y, k) + arcLift, lerp(from.z, to.z, kc) + zOrderToZOffset(zo));
  if (spec.stretchFrom && spec.stretchTo) {
    g.scale.set(lerp(spec.stretchFrom[0], spec.stretchTo[0], k), lerp(spec.stretchFrom[1], spec.stretchTo[1], k), 1);
  } else if (spec.scaleVecFrom || spec.scaleVecTo) {
    const sv0 = spec.scaleVecFrom ?? member.baseScaleVec;
    const sv1 = spec.scaleVecTo ?? sv0;
    const sk = Math.min(1.06, Math.max(0, k));
    g.scale.set(lerp(sv0[0], sv1[0], sk), lerp(sv0[1], sv1[1], sk), lerp(sv0[2], sv1[2], sk));
  } else {
    const sc0 = spec.scaleFrom ?? member.baseScaleVec[0];
    const sc1 = spec.scaleTo ?? sc0;
    const s = lerp(sc0, sc1, Math.min(1.06, Math.max(0, k)));
    if (spec.scaleFrom !== undefined || spec.scaleTo !== undefined) {
      const sv = scaledRatioVec(member.baseScaleVec, s);
      g.scale.set(sv[0], sv[1], sv[2]);
    } else {
      g.scale.set(member.baseScaleVec[0], member.baseScaleVec[1], member.baseScaleVec[2]);
    }
  }
  if (spec.rotFrom !== undefined || spec.rotTo !== undefined) {
    const r0 = spec.rotFrom !== undefined ? normalizeRotationRad(spec.rotFrom) : member.baseRot;
    const r1 = spec.rotTo !== undefined ? normalizeRotationRad(spec.rotTo) : r0;
    g.rotation.set(lerp(r0[0], r1[0], kc), lerp(r0[1], r1[1], kc), lerp(r0[2], r1[2], kc));
  } else {
    const rz0 = spec.rotZFrom ?? member.baseRot[2];
    const rz1 = spec.rotZTo ?? rz0;
    g.rotation.set(member.baseRot[0], member.baseRot[1], lerp(rz0, rz1, kc));
  }
  world.stage?.compensateInk(g);
}

function applyFixture(world: ComixWorld, tr: ResolvedTrack, spec: Extract<SceneTrack, { kind: 'fixture' }>, poseT: number, ambientT: number): void {
  const fx = world.fixtures.get(spec.fixture);
  if (!fx) return;
  if (fx.kind === 'rain') {
    fx.rain.group.visible = true;
    fx.rain.update(ambientT);
    return;
  }
  if (fx.kind === 'terminal') {
    fx.terminal.mesh.visible = true;
    fx.terminal.update(ambientT, Math.max(0, poseT - tr.from), spec.session ?? 0, spec.typeDur ?? 0.65, spec.outputStep ?? 0.42);
    return;
  }
  if (fx.kind === 'vortex') {
    fx.mesh.visible = true;
    const grow = spec.growDur ? easeOut(span(poseT, tr.from, tr.from + spec.growDur)) : 1;
    const snapped = spec.steps ? stepped(grow, spec.steps) : grow;
    fx.mesh.scale.set(fx.w * snapped, fx.h * snapped, 0.08);
    return;
  }
  const k = poseT - tr.from;
  const settled = spec.settleAfter !== undefined && k > spec.settleAfter;
  const flicker = spec.flickerHz
    ? Math.floor(k * spec.flickerHz) % (spec.flickerEvery ?? 4) !== (spec.flickerSkip ?? 3)
    : true;
  const fade = spec.fadeOut && spec.fadeOut > 0 && tr.until !== undefined && tr.until - poseT < spec.fadeOut
    ? Math.pow(Math.max(0, tr.until - poseT) / spec.fadeOut, 1.35)
    : 1;
  setBoltFade(fx.node, fade);
  fx.node.visible = fade > 0.01 && (settled || flicker);
}

function applyTrack(
  world: ComixWorld,
  tr: ResolvedTrack,
  poseT: number,
  ambientT: number,
  settledActors: ReadonlyMap<string, SettledActorState> | null,
): void {
  const spec = tr.spec;
  const stage = world.stage;
  if (!stage) return;
  switch (spec.kind) {
    case 'actor_visibility': {
      const member = trackedMember(world, spec.actor);
      if (!member) return;
      const alive = !spec.hideWhenDead || deathProgressOf(member, spec.actor, settledActors) < 0.999;
      member.actor.model.group.visible = spec.visible && alive;
      return;
    }
    case 'actor_motion':
      applyMotion(world, tr, spec, poseT, settledActors);
      return;
    case 'actor_rig': {
      const member = trackedMember(world, spec.actor);
      if (member) applyActorRig(member.actor, ambientT, spec.typing ?? 0, !!spec.restRightArm, spec.hideParts ?? []);
      return;
    }
    case 'part_visibility': {
      for (const actor of targetActors(world, spec.target)) {
        for (const prefix of spec.parts) {
          for (const mesh of partsNamed(actor, prefix)) mesh.visible = spec.visible;
        }
      }
      return;
    }
    case 'material_tint': {
      let color = spec.color;
      if (spec.glitchColors && spec.glitchColors.length > 0) {
        const frame = Math.floor(poseT * (spec.glitchHz ?? 12)) % 4;
        if (frame === 0 && spec.glitchColors[0]) color = spec.glitchColors[0];
        else if (frame === 2 && spec.glitchColors[1]) color = spec.glitchColors[1];
      }
      for (const actor of targetActors(world, spec.target)) {
        const mat = actor.model.materials.get(spec.zone as ZoneId);
        if (mat) setMatColor(mat, color);
      }
      return;
    }
    case 'fixture':
      applyFixture(world, tr, spec, poseT, ambientT);
      return;
    case 'stage_light': {
      if (settledActors !== null) return;
      const until = tr.until ?? world.timeline.durationSec;
      const raw = span(poseT, tr.from, until);
      const eased = spec.ease === 'quad' ? raw * raw : spec.ease === 'in' ? easeIn(raw) : spec.ease === 'out' ? easeOut(raw) : raw;
      const base = lerp(spec.intensity, spec.intensityTo ?? spec.intensity, eased);
      const blink = spec.blinkHz !== undefined ? (spec.blinkAmp ?? 0) * (Math.floor(poseT * spec.blinkHz) % 2) : 0;
      const val = base + blink;
      if (val > 0) stage.flashPos.copy(worldPoint(world, spec.anchor));
      stage.flash += val;
      return;
    }
    case 'camera_shake': {
      if (settledActors !== null) return;
      const until = tr.until ?? world.timeline.durationSec;
      const k = span(poseT, tr.from, until);
      stage.shake = Math.max(stage.shake, lerp(spec.amp, spec.ampTo ?? 0, k));
      return;
    }
    case 'pixelate': {
      const until = tr.until ?? world.timeline.durationSec;
      const eased = EASE[spec.ease ?? 'linear'](span(poseT, tr.from, until));
      const k = spec.steps ? stepped(eased, spec.steps) : eased;
      stage.setPixelSize(lerp(spec.sizeFrom, spec.sizeTo, k));
      return;
    }
    case 'stage_set': {
      const rooms = (world as Partial<ComixWorld>).rooms;
      if (rooms) {
        for (const [id, r] of rooms) r.model.group.visible = id === spec.room;
        const nextRoom = rooms.get(spec.room);
        if (nextRoom) world.room = nextRoom;
      }
      const setBg = (stage as { setBackground?: (hex: number) => void }).setBackground;
      if (spec.background && typeof setBg === 'function') setBg.call(stage, cssHex(spec.background));
    }
  }
}

function evaluatePose(
  world: ComixWorld,
  panelId: string,
  poseT: number,
  ambientT: number,
  settledActors: ReadonlyMap<string, SettledActorState> | null,
): void {
  const stage = world.stage;
  if (!stage) return;
  resetBaseline(world);
  const targetPanel = world.timeline.panels.find((p) => p.id === panelId);
  if (targetPanel) stage.shot = evalCamera(world, panelId, targetPanel.camera, poseT);
  for (const tr of world.timeline.tracks) {
    if (poseT >= tr.from && (tr.until === undefined || poseT < tr.until)) {
      applyTrack(world, tr, poseT, ambientT, settledActors);
    }
  }
}

/** Pure deterministic evaluation of the active panel shot and all active `SceneTrack`s at time `t`. */
export function poseComix(world: ComixWorld, t: number): void {
  evaluatePose(world, panelAt(world, t), t, t, null);
}

/** Evaluate a settled panel with geometry/camera held at `holdAt` while ambient fixture and typing clocks run at `ambientT`. */
export function poseSettledPanel(
  world: ComixWorld,
  holdAt: number,
  panelId: string,
  ambientT: number,
  settledActors: ReadonlyMap<string, SettledActorState>,
): void {
  evaluatePose(world, panelId, holdAt, ambientT, settledActors);
}
