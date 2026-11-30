import * as THREE from 'three';
import { zOrderToZOffset, type RoomSocketId } from '../contracts/room-view.js';
import { ModelCatalog } from '../procgen/index.js';
import { isComic } from '../shaders/comic-material.js';
import { eventEntityIds } from './event-fx.js';
import type { RoomActor, RoomView } from './room-view.js';
import { heroFaceTierForHp, type HeroFaceTier } from './portrait.js';
import {
  actorId, actorSocket, applyActorTransform, buildStageActor, pipState, restStateFor, setHeroFaceTier,
  type StageActor,
} from './stage-cast.js';
import { ACTOR_Z, lockedNames, themeFor } from './stage-const.js';
import { doorLocked, fade, pendingQueuedSpawn, queuedFor, removeActor, setRest } from './stage-actor.js';
import { isPowerDoorActor, syncDoorPowerImmediate } from './stage-door-rig.js';
import { clearBubble, playFx, say } from './stage-fx.js';
import { applyLantern, placeX, syncFlood, syncRoomModel } from './stage-layout.js';
import { closeDoor, kill, openDoor, playEntrance } from './stage-motion.js';
import { setBatsAmbient } from './stage-bats.js';
import { clearComposeOomActors } from './stage-compose.js';
import { prepareIncomingLevelRoom } from './stage-level-transition.js';
import { anchorPoint, roomSocket } from './stage-resolve.js';
import type { ComicStage } from './comic-stage.js';

function parseBackdropHex(backdrop?: string): number | null {
  if (!backdrop) return null;
  const clean = backdrop.trim().replace(/^#|^0x/i, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return Number.parseInt(clean, 16);
}

function applyStageAmbient(stage: ComicStage, view: RoomView, roomChanged: boolean): void {
  setBatsAmbient(stage, view.ambient?.bats);
  const key = JSON.stringify({ lm: view.ambient?.lightMode ?? null, st: view.ambient?.storm ?? null });
  if (!roomChanged && key === stage.lastAmbientKey) return;
  stage.lastAmbientKey = key;

  const lm = view.ambient?.lightMode;
  if (lm !== undefined) {
    stage.prevLightMode ??= stage.lightMode;
    stage.ambientLightOwned = true;
    stage.setLightMode(lm);
  } else if (stage.ambientLightOwned) {
    stage.ambientLightOwned = false;
    stage.setLightMode(stage.prevLightMode ?? 'lantern');
    stage.prevLightMode = null;
  }

  const st = view.ambient?.storm;
  if (st !== undefined) {
    stage.prevStorm ??= { on: stage.stormOn, intensity: stage.stormIntensity };
    stage.ambientStormOwned = true;
    const on = typeof st === 'boolean' ? st : (st.enabled ?? true);
    const intensity = typeof st === 'object' && typeof st.intensity === 'number'
      ? st.intensity
      : stage.prevStorm.intensity;
    stage.setStorm(on, intensity);
  } else if (stage.ambientStormOwned) {
    stage.ambientStormOwned = false;
    if (stage.prevStorm) stage.setStorm(stage.prevStorm.on, stage.prevStorm.intensity);
    stage.prevStorm = null;
  }
}

export function syncRoomInner(stage: ComicStage, view: RoomView): void {
  stage.view = view;
  if (!stage.built) return;
  const finishTransition = prepareIncomingLevelRoom(stage);
  stage.currentFloor = view.floor;
  const theme = themeFor(view.kind);
  const bgHex = parseBackdropHex(view.backdrop) ?? theme.bg;
  const color = stage.backdrop?.material;
  if (color && !Array.isArray(color) && isComic(color)) color.uniforms.uColor.value.setHex(bgHex);
  stage.scene.background = new THREE.Color(bgHex);
  syncRoomModel(stage, view.kind, view.roomSeed ?? 1);

  const roomChanged = view.path !== stage.lastPath;
  applyStageAmbient(stage, view, roomChanged);
  const layoutKey = `${stage.panelLeft.toFixed(3)}|${stage.panelRight.toFixed(3)}|${stage.feetY.toFixed(3)}`;
  const relayout = layoutKey !== stage.layoutKey;
  stage.layoutKey = layoutKey;

  const keepKiro = (view.actors ?? []).some((ra) => ra && actorId(ra) === 'kiro');
  if (roomChanged) {
    clearComposeOomActors(stage);
    // A new panel: everyone but the hero (and Kiro when present in the new room) leaves with the old room.
    for (const a of [...stage.actors.values()]) {
      if (a.kind !== 'vibecoder' && !(keepKiro && a.id === 'kiro')) removeActor(stage, a);
    }
    clearBubble(stage);
    if (!view.xray) stage.xrayProcs = [];
  }

  const listed = new Set<string>();
  const seen = new Set<string>();
  let index = 0;
  for (const ra of view.actors ?? []) {
    if (!ra || typeof ra.x !== 'number') continue;
    const id = actorId(ra);
    if (seen.has(id)) continue;
    seen.add(id);
    listed.add(id);
    let a = stage.actors.get(id);
    const wantModel = ra.model;
    if (a && !a.exiting && a.kind !== 'vibecoder' && wantModel && a.modelId !== wantModel && ModelCatalog.has(wantModel)) {
      removeActor(stage, a);
      a = undefined;
    }
    if (a && a.dead && ra.state !== 'death' && !ra.hidden && (ra.hp === undefined || ra.hp > 0)) {
      // Listed alive again (floor restart, respawn with the same id): a fresh actor.
      removeActor(stage, a);
      a = undefined;
    }
    let created = false;
    if (!a) {
      a = createActor(stage, ra);
      created = true;
    }
    (a as StageActor & { listed?: boolean }).listed = true;
    applyActor(stage, a, ra, index++, created || relayout || roomChanged);
    if (created) onActorCreated(stage, a);
  }
  for (const a of stage.actors.values()) {
    if (!listed.has(a.id)) (a as StageActor & { listed?: boolean }).listed = false;
  }

  stage.floodPercent = Math.max(0, Math.min(100, view.flood ?? 0));
  if (view.lantern) applyLantern(stage, 1);
  syncFlood(stage);
  if (!roomChanged && stage.floodPercent > stage.lastFlood + 4) playFx(stage, 'fx.flood-splash', anchorPoint(stage, 'flood', null), {}, 'flood');
  stage.lastFlood = stage.floodPercent;
  stage.lastPath = view.path;
  stage.xrayOn = !!view.xray || stage.xrayProcs.length > 0;
  if (!view.xray && stage.xrayProcs.length === 0) stage.xrayOn = false;
  syncOverlays(stage);
  finishTransition?.();
}

function createActor(stage: ComicStage, ra: RoomActor): StageActor {
  const a = buildStageActor(ra, stage.actorSeed++);
  stage.world.add(a.group);
  stage.applyInk(a.group);
  stage.actors.set(a.id, a);
  if (pendingQueuedSpawn(stage, a.id)) a.awaitingSpawn = true;
  return a;
}

function onActorCreated(stage: ComicStage, a: StageActor): void {
  const pending = stage.pendingSpawn.get(a.id);
  if (pending) {
    stage.pendingSpawn.delete(a.id);
    playEntrance(stage, a, pending.reason, pending.entrance, { x: pending.fromX, y: pending.fromY });
  } else if (stage.revealArmed > stage.clockMs && a.rest !== 'hidden') {
    a.animator.setState('revealed');
  }
}

/** Keeps the 3D `vibecoder` actor model synced to the active Doom/Quake HP or `'ouch'` face tier. */
export function syncHeroFace(stage: ComicStage, a: StageActor, wantModel = a.modelId): void {
  if (a.kind !== 'vibecoder' || a.disposed || a.exiting) return;
  const tier: HeroFaceTier = stage.heroOuchUntil > stage.clockMs
    ? 'ouch'
    : heroFaceTierForHp(a.hp ?? 100, a.maxHp ?? 100);
  setHeroFaceTier(a, tier, (g) => {
    stage.applyInk(g);
    if (stage.view?.lantern) applyLantern(stage, 1);
  }, wantModel);
}

/** Place, state, hp: idempotent, so main.ts may call it every frame. */
export function applyActor(stage: ComicStage, a: StageActor, ra: RoomActor, index: number, snap: boolean): void {
  if (a.exiting) return;
  if (a.dead) {
    a.group.visible = false;
    return;
  }
  a.label = ra.label;
  a.target = ra.target;
  a.portRole = ra.portRole;
  a.viewLocked = ra.locked;
  if (ra.pid !== undefined) a.pid = ra.pid;
  a.strikeIn = ra.strikeIn;
  if (ra.maxHp !== undefined) a.maxHp = ra.maxHp;
  if (ra.hp !== undefined && ra.hp !== a.hp) {
    if (a.kind === 'vibecoder' && a.hp !== undefined && ra.hp > a.hp) stage.heroOuchUntil = 0;
    a.hp = ra.hp;
    if (!stage.queue.some((q) => eventEntityIds(q.ev).includes(a.id))) a.displayHp = ra.hp;
  }
  const wantModel = a.kind === 'vibecoder' && ra.model && ModelCatalog.has(ra.model) ? ra.model : a.modelId;
  const deferModelSwap = a.kind === 'vibecoder'
    && wantModel !== a.modelId
    && stage.queue.some((q) => q.ev.type === 'PICKUP_COLLECTED' || q.ev.type === 'ITEM_GIVEN');
  if (a.kind === 'vibecoder') syncHeroFace(stage, a, deferModelSwap ? a.modelId : wantModel);
  applyActorTransform(a, ra);
  const y = Number.isFinite(ra.y) ? (ra.y as number) : 0;
  const zOrder = ra.zOrder ?? 0;
  const socketTagged = a as StageActor & { roomSocket?: RoomSocketId; viewZOrder?: number };
  if (ra.x !== a.viewX || y !== a.viewY || ra.socket !== socketTagged.roomSocket || zOrder !== socketTagged.viewZOrder || snap) {
    a.viewX = ra.x;
    a.viewY = y;
    socketTagged.roomSocket = ra.socket;
    socketTagged.viewZOrder = zOrder;
    let x = ra.socket ? (roomSocket(stage, ra.socket)?.x ?? placeX(stage, ra.x)) : placeX(stage, ra.x);
    // The plank bridges the room's own chasm socket.
    if (a.key === 'crate') {
      const bridge = roomSocket(stage, 'bridge');
      if (bridge && Math.abs(bridge.x - x) < 1.6) x = bridge.x;
    }
    const baseZ = ACTOR_Z - (a.kind === 'pickup' ? 0.12 : a.kind === 'vibecoder' ? 0.06 : (index % 4) * 0.015);
    const z = Math.min(ACTOR_Z + 0.86, baseZ + zOrderToZOffset(zOrder));
    a.home.set(x, stage.feetY + y, z);
    if (snap && !a.lock) a.base.copy(a.home);
  }
  (a as StageActor & { viewHidden?: boolean }).viewHidden = !!ra.hidden;
  const alpha = ra.hidden ? 0 : ra.alpha ?? 1;
  if ((a as StageActor & { viewAlpha?: number }).viewAlpha !== alpha) {
    (a as StageActor & { viewAlpha?: number }).viewAlpha = alpha;
    if (!ra.hidden) fade(a, Math.max(alpha, 0.04));
  }
  const rest = ra.state === 'death' ? 'death' : restStateFor(ra);
  // The event that explains this change is still queued (behind a hero walk): let it play first.
  // The deferred view is re-applied when the queue no longer names the actor.
  if (deferModelSwap || ((rest !== a.rest || ra.state !== a.viewState) && queuedFor(stage, a))) {
    (a as StageActor & { deferredRa?: RoomActor }).deferredRa = ra;
    return;
  }
  (a as StageActor & { deferredRa?: RoomActor }).deferredRa = undefined;
  if (rest !== a.rest || ra.state !== a.viewState) {
    const wasHidden = a.rest === 'hidden';
    a.rest = rest;
    a.viewState = ra.state;
    if (rest === 'death') {
      if (!a.exiting) kill(stage, a, 'other', 0, false);
    } else if (wasHidden && rest !== 'hidden' && stage.revealArmed > stage.clockMs) {
      a.animator.setState('revealed');
    } else if (!a.lock || rest === 'petrified' || rest === 'frozen') {
      const was = a.animator.state;
      setRest(a);
      if (rest === 'petrified' && was !== 'petrified' && !snap) say(stage, 'CHMOD -X // PETRIFIED!', actorSocket(a, 'fx'), '#adb5bd', 1.0);
    }
  }
}

/** Pips, PS_XRAY plates, lock plates and power/cable states for every actor. */
export function syncOverlays(stage: ComicStage): void {
  const procs = new Map(stage.xrayProcs.map((p) => [p.pid, p]));
  const lockedLabels = lockedNames(stage.view);
  for (const a of stage.actors.values()) {
    const b = a as StageActor & { badge?: { pips: { lit: number; cells: number } | null; plate: { pid: number; name?: string } | null; locked: boolean; strike: number | null } };
    const p = a.pid !== undefined ? procs.get(a.pid) : undefined;
    const plateOn = stage.xrayOn && a.pid !== undefined && !a.exiting && !a.dead && a.rest !== 'hidden' && (a.kind === 'enemy' || a.kind === 'boss' || p !== undefined);
    b.badge = {
      pips: pipState(a),
      plate: plateOn ? { pid: a.pid!, name: p ? `${p.name} ${Math.round(p.cpu)}%` : a.target ?? a.label } : null,
      locked: b.badge?.locked ?? false,
      strike: a.strikeIn !== undefined && a.rest !== 'frozen' && a.rest !== 'petrified' && a.rest !== 'hidden' ? a.strikeIn : null,
    };
    if (a.kind === 'door' || a.modelId === 'door.socket') {
      const locked = doorLocked(a, lockedLabels);
      const shown = a as StageActor & { lockedShown?: boolean };
      const hadTransition = shown.lockedShown !== undefined;
      if (shown.lockedShown === true && !locked && !a.exiting) {
        if (isPowerDoorActor(a)) syncDoorPowerImmediate(stage, a, locked);
        openDoor(stage, a);
        playFx(stage, 'fx.gate-open', actorSocket(a, 'fx'), {}, a.id);
        if (!stage.reducedMotion.on) {
          playFx(stage, 'fx.door-unlock', actorSocket(a, 'lock'), { text: ' ', noShake: true, scale: 0.68, flashMul: 0.2, lightMul: 0.2 }, `${a.id}:unlock`);
        }
      } else if (shown.lockedShown === false && locked && !a.exiting) {
        if (isPowerDoorActor(a)) syncDoorPowerImmediate(stage, a, locked);
        closeDoor(stage, a);
      } else if ((!hadTransition || !a.doorRig) && isPowerDoorActor(a)) {
        syncDoorPowerImmediate(stage, a, locked);
      }
      shown.lockedShown = locked;
      b.badge.locked = locked;
    }
  }
}
