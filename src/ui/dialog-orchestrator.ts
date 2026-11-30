import { clampDialogText } from '../contracts/dialog-markdown.js';
import type { KernelEvent } from '../contracts/events.js';
import { createStateMachine, type StateMachine, type TransitionTable } from '../contracts/state-machine.js';
import {
  cleanSpeakerId,
  mountDialogBox,
  type DialogBox,
  type DialogLine,
  type DialogMood,
  type DialogPriority,
} from './dialog-box.js';
import type { DrawPortrait } from './dom-lite.js';
import { AGENTS, type TutorialCard } from './tutorial.js';

export type DialogSocketMode = 'free' | 'socket_locked';
export type DialogSocketEvent = 'LOCK' | 'UNLOCK' | 'CLEAR';

export const DIALOG_SOCKET_TRANSITIONS: TransitionTable<DialogSocketMode, DialogSocketEvent> = {
  free: { LOCK: 'socket_locked' },
  socket_locked: { UNLOCK: 'free', CLEAR: 'free' },
};

export function createDialogSocketMachine(): StateMachine<DialogSocketMode, DialogSocketEvent> {
  return createStateMachine({ initial: 'free', transitions: DIALOG_SOCKET_TRANSITIONS });
}

type AgentSpeakerId = Extract<KernelEvent, { type: 'AGENT_TAUNT' }>['agent'];

/** Canonical procgen model id per speaker for unified corner dialog portraits. */
const AGENT_MODELS: Record<AgentSpeakerId, string> = {
  clod: 'agent.clod',
  gork: 'agent.gork',
  codec: 'agent.codec',
  antigravy: 'agent.antigravy',
  kiro: 'npc.kiro_ghost',
};

export interface DialogOrchestratorOptions {
  tutorial?: TutorialCard;
  onRightDialogOpen?: () => void;
  onDialogOpen?: (line: DialogLine, side: 'left' | 'right') => void;
  onDialogIdle?: () => void;
  onClear?: () => void;
  reducedMotion?: () => boolean;
}

export interface DialogOrchestratorStats {
  shown: number;
  maxConcurrent: number;
  maxRightConcurrent: number;
  activeSide: 'left' | 'right' | null;
  pending: number;
  socketOpen: boolean;
}

export interface DialogOrchestrator {
  readonly box: DialogBox;
  handleEvent(ev: KernelEvent): void;
  enqueue(line: DialogLine): void;
  clear(): void;
  stats(): DialogOrchestratorStats;
}

const MAX_CHATTER_QUEUE = 3;
const MAX_TEXT_LEN = 720;
const SOCKET_DEFAULT_HOLD_MS = 6500;
const SOCKET_PRIORITY_HOLD_MS = 1800;
const SPEAKER_PREFIX_RX =
  /^(?:\[(?:KIRO(?:\s+GHOST|\.D)?|ADVISOR\s+KIRO(?:\.D)?|OLD\s+CODER(?:\s*\([^)]+\))?|DAD(?:\.TTY)?|ANTI-?GRAVY|CLOD|GORK|CODEC)\]|(?:ADVISOR\s+KIRO(?:\.D)?(?:\s*\([^)]+\))?|KIRO(?:\s+GHOST|\.D)?(?:\s*\([^)]+\))?|OLD\s+CODER(?:\s*\([^)]+\))?|DAD(?:\.TTY)?|ANTI-?GRAVY|CLOD|GORK|CODEC))\s*:\s*/i;

/** Removes redundant leading speaker tags (`KIRO.D: "..."`, `CLOD: ...`) since the dialog box displays the speaker header. */
export function stripSpeakerPrefix(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  const stripped = trimmed.replace(SPEAKER_PREFIX_RX, '').trim();
  if (stripped.length >= 2 && stripped.startsWith('"') && stripped.endsWith('"')) {
    return stripped.slice(1, -1).trim();
  }
  return stripped;
}

/** How long each battle-intro line holds (extended 3x alongside dialog durations). */
const BATTLE_LINE_MS = 4800;

function toAgentDialogLine(ev: Extract<KernelEvent, { type: 'AGENT_TAUNT' }>): DialogLine | null {
  const agent: AgentSpeakerId = ev.agent in AGENT_MODELS ? ev.agent : 'clod';
  const text = stripSpeakerPrefix(ev.text);
  if (!text) return null;
  const mood: DialogMood = ['laugh', 'order', 'smug', 'annoyed'].includes(ev.mood) ? ev.mood : 'smug';
  const priority: DialogPriority = agent === 'kiro' || mood === 'order' || mood === 'annoyed' ? 'prompt' : 'chatter';
  return {
    speaker: agent,
    name: AGENTS[agent]?.name ?? agent.toUpperCase(),
    model: ev.model || AGENT_MODELS[agent],
    text,
    holdMs: (2600 + Math.min(900, text.length * 12)) * 3,
    mood,
    priority,
  };
}

function countOpenDialogs(parent: HTMLElement, selector: string): number {
  if (typeof parent.querySelectorAll === 'function') {
    return parent.querySelectorAll(selector).length;
  }
  return parent.querySelector(selector) ? 1 : 0;
}

function trimQueueForPriority(box: DialogBox, priority: DialogPriority): void {
  if (priority === 'script' || priority === 'prompt') {
    box.filterQueue((q) => (q.priority ?? 'script') !== 'chatter');
    const activePrio = box.activeLine()?.priority;
    if (activePrio === 'chatter') box.shortenHold(320);
    return;
  }
  const chatterCount = box.queuedLines().filter((q) => (q.priority ?? 'script') === 'chatter').length;
  if (chatterCount < MAX_CHATTER_QUEUE) return;
  let toDrop = chatterCount - MAX_CHATTER_QUEUE + 1;
  box.filterQueue((q) => {
    if ((q.priority ?? 'script') === 'chatter' && toDrop > 0) {
      toDrop -= 1;
      return false;
    }
    return true;
  });
}

function isRightPriority(line: DialogLine): boolean {
  return cleanSpeakerId(line.speaker) !== 'vibecoder' && (line.priority ?? 'script') !== 'chatter';
}

interface SocketUnlockTimer {
  schedule(ms: number): void;
  clear(): void;
}

function createSocketUnlockTimer(onExpire: () => void): SocketUnlockTimer {
  let timer = 0;
  let deadline = 0;
  const clear = (): void => {
    if (timer) {
      globalThis.clearTimeout(timer);
      timer = 0;
    }
    deadline = 0;
  };
  return {
    clear,
    schedule(maxRemainingMs: number) {
      const delay = Math.max(0, maxRemainingMs);
      const nextDeadline = Date.now() + delay;
      if (timer && deadline > 0 && nextDeadline >= deadline) return;
      clear();
      deadline = nextDeadline;
      timer = globalThis.setTimeout(() => {
        timer = 0;
        deadline = 0;
        onExpire();
      }, delay) as unknown as number;
    },
  };
}

interface OrchestratorContext {
  box: DialogBox;
  socketFsm: StateMachine<DialogSocketMode, DialogSocketEvent>;
  socketTimer: SocketUnlockTimer;
  battleIntroLines: WeakSet<DialogLine>;
  tutorial?: TutorialCard;
  onClear?: () => void;
}

function dismissBattleIntroLines(ctx: OrchestratorContext): void {
  ctx.box.filterQueue((q) => !ctx.battleIntroLines.has(q));
  const active = ctx.box.activeLine();
  if (active && ctx.battleIntroLines.has(active)) ctx.box.shortenHold(120);
}

function enqueueOrchestratorLine(ctx: OrchestratorContext, raw: DialogLine, isBattleIntro = false): void {
  const text = clampDialogText(String(raw.text ?? ''), MAX_TEXT_LEN);
  if (!text) return;
  const priority: DialogPriority = raw.priority ?? 'script';
  const line: DialogLine = { ...raw, text, priority };
  if (isBattleIntro) ctx.battleIntroLines.add(line);

  const queued = ctx.box.queuedLines();
  const last = queued[queued.length - 1] ?? ctx.box.activeLine();
  if (last && cleanSpeakerId(last.speaker) === cleanSpeakerId(line.speaker) && last.text === line.text) {
    return;
  }
  trimQueueForPriority(ctx.box, priority);
  ctx.box.show(line);
  if (ctx.socketFsm.state === 'socket_locked' && isRightPriority(line)) {
    ctx.socketTimer.schedule(SOCKET_PRIORITY_HOLD_MS);
  }
}

function unlockOrchestratorSocket(ctx: OrchestratorContext): void {
  ctx.socketTimer.clear();
  ctx.socketFsm.send('UNLOCK');
  ctx.box.wake();
}

function clearOrchestrator(ctx: OrchestratorContext): void {
  ctx.socketTimer.clear();
  ctx.socketFsm.send('CLEAR');
  ctx.box.clear();
  ctx.onClear?.();
}

function dispatchOrchestratorEvent(ctx: OrchestratorContext, ev: KernelEvent): void {
  switch (ev.type) {
    case 'DIALOG_BOX':
      dismissBattleIntroLines(ctx);
      enqueueOrchestratorLine(ctx, {
        speaker: ev.speaker,
        name: ev.name,
        model: ev.model,
        text: ev.text,
        holdMs: ev.holdMs,
        priority: 'script',
      });
      break;
    case 'AGENT_TAUNT': {
      const line = toAgentDialogLine(ev);
      if (line) enqueueOrchestratorLine(ctx, line);
      break;
    }
    case 'BATTLE_STARTED':
      // The battle intro (INTRO_SEC, 10 s): the agent's taunt, then Kiro's advice, ahead of any chatter.
      enqueueOrchestratorLine(ctx, { speaker: ev.agent, name: AGENTS[ev.agent]?.name ?? ev.agent.toUpperCase(), model: ev.model, text: ev.taunt, holdMs: BATTLE_LINE_MS, maxHoldMs: BATTLE_LINE_MS, mood: 'laugh', priority: 'script' }, true);
      enqueueOrchestratorLine(ctx, { speaker: 'kiro', name: AGENTS.kiro?.name ?? 'KIRO.D', model: AGENT_MODELS.kiro, text: ev.advice, holdMs: BATTLE_LINE_MS, maxHoldMs: BATTLE_LINE_MS, priority: 'script' }, true);
      break;
    case 'BATTLE_ENDED':
      dismissBattleIntroLines(ctx);
      break;
    case 'TUTORIAL_STEP':
      ctx.tutorial?.step(ev);
      break;
    case 'OBSTACLE_DIALOGUE_RENDERED': {
      ctx.socketFsm.send('LOCK');
      if (ctx.box.activeSide() === 'right') {
        ctx.box.shortenHold(ctx.box.activeLine()?.priority === 'chatter' ? 200 : 120);
      } else if (ctx.box.activeLine()?.priority === 'chatter') {
        ctx.box.shortenHold(200);
      }
      const hasQueuedRightPriority = ctx.box.queuedLines().some(isRightPriority);
      ctx.socketTimer.schedule(hasQueuedRightPriority ? SOCKET_PRIORITY_HOLD_MS : SOCKET_DEFAULT_HOLD_MS);
      break;
    }
    case 'PUZZLE_DOOR_RESOLVED':
    case 'ROOM_TRANSITION':
      unlockOrchestratorSocket(ctx);
      break;
    case 'FLOOR_ENTERED':
      clearOrchestrator(ctx);
      break;
    default:
      break;
  }
}

/**
 * Single orchestrator for all in-game corner dialogs (`DIALOG_BOX`, `AGENT_TAUNT`), coordinating left/right
 * turn-taking (`maxConcurrent <= 1`), `#tutorial-card` pass-through,
 * and right-side mutual exclusion while an in-room 3D socket speech balloon is open.
 */
export function mountDialogOrchestrator(
  parent: HTMLElement,
  drawPortrait: DrawPortrait,
  opts: DialogOrchestratorOptions = {},
): DialogOrchestrator {
  const socketFsm = createDialogSocketMachine();
  let shown = 0;
  let maxConcurrent = 0;
  let maxRightConcurrent = 0;

  const box = mountDialogBox(parent, drawPortrait, {
    ...(opts.reducedMotion ? { reducedMotion: opts.reducedMotion } : {}),
    canStartLine: (line, side) =>
      !(socketFsm.state === 'socket_locked' && (side === 'right' || (line.priority ?? 'script') === 'chatter')),
    onOpen: (line, side) => {
      shown += 1;
      opts.onDialogOpen?.(line, side);
      if (side === 'right') opts.onRightDialogOpen?.();
      const openAll = Math.max(1, countOpenDialogs(parent, '.dialog-box.open'));
      const openRight = side === 'right'
        ? Math.max(1, countOpenDialogs(parent, '.dialog-box.side-right.open') + countOpenDialogs(parent, '.st-balloon'))
        : 0;
      maxConcurrent = Math.max(maxConcurrent, openAll);
      maxRightConcurrent = Math.max(maxRightConcurrent, openRight);
    },
    onClose: () => {
      if (box.pending() === 0) opts.onDialogIdle?.();
    },
  });

  const ctx: OrchestratorContext = {
    box,
    socketFsm,
    socketTimer: createSocketUnlockTimer(() => unlockOrchestratorSocket(ctx)),
    battleIntroLines: new WeakSet<DialogLine>(),
    tutorial: opts.tutorial,
    onClear: opts.onClear,
  };

  return {
    box,
    enqueue: (raw) => enqueueOrchestratorLine(ctx, raw, false),
    clear: () => clearOrchestrator(ctx),
    handleEvent: (ev) => dispatchOrchestratorEvent(ctx, ev),
    stats: () => ({
      shown,
      maxConcurrent,
      maxRightConcurrent,
      activeSide: box.activeSide(),
      pending: box.pending(),
      socketOpen: socketFsm.state === 'socket_locked',
    }),
  };
}
