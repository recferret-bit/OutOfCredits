/**
 * Pure finite state machine and runtime metadata for each comix panel lifecycle.
 * Kept DOM- and Three.js-free so transition tables and reset invariants run directly in Node tests.
 */
import { createStateMachine, type StateMachine, type TransitionTable } from '../contracts/state-machine.js';
import type { AnimState } from '../procgen/anim/states.js';

/** Stepped redraw cadence for settled comix panels, matching `ANIM_STEP_FPS`. */
export const SETTLED_FPS = 12;

export type PanelState = 'hidden' | 'active' | 'settled' | 'archived';
export type PanelEvent = 'enter' | 'settle' | 'archive' | 'reset';

export const PANEL_TRANSITIONS: TransitionTable<PanelState, PanelEvent> = {
  hidden: { enter: 'active', archive: 'archived' },
  active: { settle: 'settled', archive: 'archived', reset: 'hidden' },
  settled: { archive: 'archived', reset: 'hidden' },
  archived: { reset: 'hidden' },
};

export interface SettledActorState {
  state: AnimState;
  stateTime: number;
  deathProgress: number;
  look: [number, number];
}

export interface PanelRuntime {
  readonly id: string;
  readonly pageIndex: number;
  readonly machine: StateMachine<PanelState, PanelEvent>;
  holdAt: number | null;
  actorStates: Map<string, SettledActorState>;
  lastStepFrame: number;
}

/** Build one `PanelRuntime` entry per compiled panel, initialized in the `hidden` state. */
export function createPanelLifecycle(
  panels: readonly { id: string; pageIndex: number }[],
): Map<string, PanelRuntime> {
  const out = new Map<string, PanelRuntime>();
  for (const p of panels) {
    out.set(p.id, {
      id: p.id,
      pageIndex: p.pageIndex,
      machine: createStateMachine({ initial: 'hidden', transitions: PANEL_TRANSITIONS }),
      holdAt: null,
      actorStates: new Map(),
      lastStepFrame: -1,
    });
  }
  return out;
}

/** Transition a panel back to `hidden` and clear any captured settle pose and cached frame step. */
export function resetPanelRuntime(rt: PanelRuntime): void {
  if (rt.machine.state !== 'hidden') rt.machine.send('reset');
  rt.holdAt = null;
  rt.actorStates.clear();
  rt.lastStepFrame = -1;
}

/** Snapshot every panel's current FSM state keyed by panel id. */
export function panelStatesSnapshot(panels: ReadonlyMap<string, PanelRuntime>): Record<string, PanelState> {
  const out: Record<string, PanelState> = {};
  for (const [id, rt] of panels) out[id] = rt.machine.state;
  return out;
}
