/**
 * Stepped 12 fps multi-pass redraw & blit for settled comix panels on the shared `CinematicStage`.
 * Holds camera, geometry, and one-shot animator progress at `holdAt` while keeping ambient loops alive.
 */
import { ANIM_STATES, type AnimState } from '../procgen/anim/states.js';
import type { ModelAnimator } from '../procgen/index.js';
import { SETTLED_FPS, type PanelRuntime, type SettledActorState } from './panel-lifecycle.js';
import type { ComixWorld } from './reel.js';
import { fitPanelStage, span } from './stage.js';
import { poseSettledPanel } from './tracks.js';

interface ActiveActorSnapshot {
  state: AnimState;
  stateTime: number;
  time: number;
  look: [number, number];
}

function applyAnimatorPose(
  anim: ModelAnimator,
  state: AnimState,
  stateTime: number,
  liveTime: number,
  look: readonly [number, number],
): void {
  const def = ANIM_STATES[state];
  if (def.loop && anim.state === state) {
    anim.setLook(look[0], look[1]);
    anim.update(0);
    return;
  }
  const st = def.loop || state === 'death' ? stateTime : Math.min(stateTime, Math.max(0, def.duration - 1e-4));
  anim.time = Math.max(0, liveTime - st);
  if (def.timeScale === 0) anim.setState('idle');
  anim.setLook(look[0], look[1]);
  anim.setState(state);
  anim.update(st);
}

/** Snapshot a panel's hold timestamp and current actor animator states + gazes for settled redraws. */
export function captureSettledPose(world: ComixWorld, panelId: string, holdAt: number): void {
  const rt = world.panels.get(panelId);
  if (!rt) return;
  rt.holdAt = holdAt;
  rt.lastStepFrame = -1;
  rt.actorStates.clear();
  for (const [id, member] of world.actors) {
    const anim = member.actor.animator;
    rt.actorStates.set(id, {
      state: anim.state,
      stateTime: anim.stateTime,
      deathProgress: anim.deathProgress,
      look: [member.currentLook[0], member.currentLook[1]],
    });
  }
}

/** Archive every panel on a page whose turn transition has completed (`turn >= 1`). */
export function archiveTurnedPages(world: ComixWorld, t: number): void {
  for (const turn of world.timeline.turns) {
    if (span(t, turn.from, turn.to) < 1) continue;
    for (const rt of world.panels.values()) {
      if (rt.pageIndex === turn.pageIndex && rt.machine.can('archive')) {
        rt.machine.send('archive');
      }
    }
  }
}

/** Force all currently `settled` panels to redraw on the next draw pass (e.g., after container resize). */
export function markSettledDirty(world: ComixWorld): void {
  for (const rt of world.panels.values()) {
    if (rt.machine.state === 'settled') rt.lastStepFrame = -1;
  }
}

/**
 * Redraw any `settled` panel whose 12 fps step frame changed (or was marked dirty), then restore
 * active-panel actor poses and stage sizing so the active panel renders untouched afterwards.
 */
export function renderSettledPanels(world: ComixWorld, t: number): void {
  const stage = world.stage;
  if (!stage) return;
  const stepFrame = Math.floor(t * SETTLED_FPS + 1e-6);
  const dirty: PanelRuntime[] = [];
  for (const rt of world.panels.values()) {
    if (rt.machine.state === 'settled' && rt.holdAt !== null && rt.lastStepFrame !== stepFrame) {
      dirty.push(rt);
    }
  }
  if (dirty.length === 0) return;

  const activeActors = new Map<string, ActiveActorSnapshot>();
  for (const [id, member] of world.actors) {
    const anim = member.actor.animator;
    activeActors.set(id, {
      state: anim.state,
      stateTime: anim.stateTime,
      time: anim.time,
      look: [member.currentLook[0], member.currentLook[1]],
    });
  }

  try {
    for (const rt of dirty) {
      for (const [id, saved] of rt.actorStates) {
        const member = world.actors.get(id);
        const act = activeActors.get(id);
        if (!member || !act) continue;
        applyAnimatorPose(member.actor.animator, saved.state, saved.stateTime, act.time, saved.look);
      }
      fitPanelStage(stage, world.page, rt.id);
      poseSettledPanel(world, rt.holdAt!, rt.id, t, rt.actorStates as ReadonlyMap<string, SettledActorState>);
      stage.render(t, { hideLiveFx: true, ignoreEditorView: true });
      world.page.snapshot(rt.id, stage.canvas);
      rt.lastStepFrame = stepFrame;
    }
  } finally {
    for (const [id, act] of activeActors) {
      const member = world.actors.get(id);
      if (!member) continue;
      applyAnimatorPose(member.actor.animator, act.state, act.stateTime, act.time, act.look);
    }
    if (world.current) fitPanelStage(stage, world.page, world.current);
  }
}
