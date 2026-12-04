import { DEFAULT_SKIN, type TerminalSkinId } from '../contracts/terminal-skins.js';
import type { ChapterManifest } from '../chapters/types.js';
import { isChapterSession } from '../chapters/chapter-session.js';
import type { LabConfig } from '../chapters/session-lab-types.js';
import type { ExecRecord } from '../contracts/exec-record.js';
import type { KernelEvent } from '../contracts/events.js';
import type { Session } from '../game/session.js';
import type { CommandResult, GameSnapshot, TickResult, TutorialState } from '../game/types.js';
import type { ComicStage } from '../renderer/comic-stage.js';
import type { ChapterMapDialog } from '../ui/chapter-map.js';
import type { CodeEditor } from '../ui/code-editor.js';
import type { DialogBox } from '../ui/dialog-box.js';
import type { DialogOrchestrator } from '../ui/dialog-orchestrator.js';
import type { EscMenu } from '../ui/esc-menu.js';
import type { HintDialog } from '../ui/hint-dialog.js';
import type { DeathCard } from '../ui/death-card.js';
import type { Hud } from '../ui/hud.js';
import type { ManualBook } from '../ui/manual-book.js';
import type { Shell } from '../ui/terminal.js';
import type { TutorialCard } from '../ui/tutorial.js';
import { createPlayBus, type PlayEventBus } from './events.js';
import { createPlayLifecycle, type PlayLifecycle } from './lifecycle.js';

const STORY_DEV_KEYS = import.meta.env.DEV ? ' F2 dev panel, F8 shaders, F9 CRT, F10 pixel.' : '';

export const STORY = [
  '\x1b[1;93mOUT OF CREDITS\x1b[0m',
  'Midnight. Your AI agents decided they needed a pair of hands.',
  '\x1b[1;96mKRAKOOM.\x1b[0m They pulled you into your own machine and put you to work.',
  'Five floors of malware stand between you and the desk. A clean \x1b[1;93mexit\x1b[0m takes you home.',
  `Type \x1b[1;93mhelp\x1b[0m.  \x1b[2m? Hint if stuck.${STORY_DEV_KEYS}\x1b[0m`,
  '',
].join('\n');

export const FLOOR_NAMES: Record<number, string> = {
  1: 'The Storage Attic',
  2: 'The Firewall Crypt',
  3: 'The Mirror Bus Maze',
  4: 'The CPU Furnace',
  5: 'The Kernel Core',
};

/** How long a floor title card holds the clock and the keyboard. */
export const CARD_MS = 1600;

/** Total length of the 3-phase Comix Zone level-exit transition (`exit_walk` + `gutter_pan` + `entry_walk`). */
export const LEVEL_TRANSITION_MS = 1760;

/** How long the welcome banner takes to type itself out after the terminal powers on. */
export const BANNER_MS = 520;

const SKIP_KEY = 'credits.skipIntro';

/** Optional: end the floor-1 tutorial early. The "skip tutorial" link appears only if the session has it. */
export type SkipTutorial = () => TickResult | GameSnapshot | void;

export interface PlayDom {
  mount: HTMLElement;
  stageWrap: HTMLElement;
  termDockEl: HTMLElement | null;
  editorPaneEl: HTMLElement | null;
  termEl: HTMLElement;
  hudEl: HTMLElement;
  statsEl: HTMLElement;
  captionEl: HTMLElement;
  cineEl: HTMLElement;
  mastheadSubEl: HTMLElement | null;
  manualBtnEl: HTMLElement | null;
  manualModalEl: HTMLElement | null;
}

export function chapterBanner(session: Session, manifest: ChapterManifest | undefined): string {
  if (!isChapterSession(session)) return STORY;
  const level = session.getCurrentLevel();
  return [
    `\x1b[1;93m${manifest?.badge ?? 'ISSUE #1'}: ${manifest?.title ?? 'FREELANCE NIGHTMARE'}\x1b[0m`,
    `${manifest?.subtitle ?? ''}`,
    `Level ${level.index}/${session.getLevels().length}: \x1b[1;96m${level.title}\x1b[0m (${level.cwd})`,
    `Goal: ${level.summary}`,
    'Type \x1b[1;93mhank\x1b[0m for Socratic hints, \x1b[1;93medit <file>\x1b[0m for Split Code Editor, or \x1b[1;93mhelp\x1b[0m.',
    '',
  ].join('\n');
}

export function readSkipPref(): boolean {
  const params = new URLSearchParams(location.search);
  if (params.has('nointro') || params.get('skipIntro') === '1') return true;
  try {
    return sessionStorage.getItem(SKIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSkipPref(on: boolean): void {
  try {
    sessionStorage.setItem(SKIP_KEY, on ? '1' : '0');
  } catch {
    /* storage blocked: remembered in memory only */
  }
}

export class Play {
  readonly lifecycle: PlayLifecycle;
  readonly events: PlayEventBus = createPlayBus();
  cardTimer = 0;
  transitionTimer = 0;
  deferredPostTransition: (() => void)[] = [];
  /** FLOOR_ENTERED that arrived while the intro was running; shown once it ends. */
  stashedFloorCard: Extract<KernelEvent, { type: 'FLOOR_ENTERED' }> | null = null;
  hud: Hud | null = null;
  /** Chapter death card (`#death-card`). Null until the play HUD mounts. */
  deathCard: DeathCard | null = null;
  /** Unified corner dialog orchestrator (`DIALOG_BOX`, `AGENT_TAUNT`). */
  dialogs: DialogOrchestrator | null = null;
  /** The corner dialog box owned by `dialogs`; mounted with the HUD. */
  dialogBox: DialogBox | null = null;
  /** Centered Tasks & Goals hint popup (`src/ui/hint-dialog.ts`). */
  hintDialog: HintDialog | null = null;
  /** Motherboard Chapter Map popup dialog (`src/ui/chapter-map.ts`). */
  chapterMap: ChapterMapDialog | null = null;
  /** The visor boot has played this run. Later power-ons use the plain CRT. */
  termBooted = false;
  /** Session command count at entry to the current level (detects unsaved progress before map jumps). */
  levelEntryCommands = 0;
  codeEditor: CodeEditor | null = null;
  /** The Esc menu (`src/play/menu.ts`). It never adds a pause reason and never holds the turn timer. */
  menu: EscMenu | null = null;
  /** While a comix plays, the play scene does not replace its bed. */
  holdMusic = false;
  unmountAudio?: () => void;
  manualBook: ManualBook | null = null;
  /** The in-game laptop overlay while it is open (`src/play/laptop.ts`), else null. It never holds the turn timer. */
  laptopOverlay: {
    close(immediate?: boolean): void;
    state(): string;
    showTask?(id: string): void;
    setCode?(js: string): void;
    runTask?(id: string): Promise<boolean>;
    send?(event: 'OPEN' | 'POWER' | 'CLOSE'): boolean;
    setSpeed?(speed: number): void;
  } | null = null;
  /** True once the in-game laptop has booted to `'desktop'` in the current level; cleared on power-off or level change/restart. */
  laptopBooted = false;
  /** Every event the session produced, newest last (capped). The chapter editor reads it through `__game.events()`. */
  eventLog: KernelEvent[] = [];
  /** The lab's config in a Terminal Lab game (`?lab=1` on a draft), else null. */
  terminalLab: LabConfig | null = null;
  /** A chapter editor preview (`?draft=1` or `?preview=1`): it records nothing, not even the terminal skin. */
  preview = false;
  /** True when mounted inside Chapter Editor Stage Studio (`?editor=1`): stage-only, no terminal dock, pointer selection/drag enabled. */
  editorMode = false;
  /** Pauses enemy ticks & turn clock in Stage Studio while keeping animations/dialogs responsive. */
  aiPaused = false;
  /** Invoked at the end of `paint()` so Stage Studio keeps gizmo bounds and room state synced. */
  onPaint: ((snap: GameSnapshot) => void) | null = null;
  /** Previewed tutorial step card in Stage Studio (`playBeat` / `Script` play) preserved across `paint()`. */
  previewTutorialOverride: TutorialState | null = null;
  /** The terminal skin on screen (spec .kiro/specs/terminal-skins/). */
  skin: TerminalSkinId = DEFAULT_SKIN;
  /** Lab games only: the newest lines the terminal ran with what the session answered (capped), and how many ran in all. */
  execLog: ExecRecord[] = [];
  execCount = 0;
  /** While a typed command runs, agent taunts are appended after its output instead of printed above it. */
  execTaunts: string[] | null = null;
  /** Incremented every time the session is swapped in place (`window.__lab.swap`). */
  sessionSeq = 1;
  shell!: Shell;
  tutorial!: TutorialCard;
  onExec: ((line: string, res: CommandResult) => void) | null = null;
  /** Monotonic counter invalidating stale enemy-turn stagger timers from earlier event batches. */
  applySeq = 0;

  constructor(
    readonly dom: PlayDom,
    readonly stage: ComicStage,
    public session: Session,
    public activeBanner: string,
    public skipTutorial: SkipTutorial | undefined,
    public skipIntroPref: boolean,
  ) {
    this.lifecycle = createPlayLifecycle(document.hidden);
    stage.stormPaused = true;
    session.setPaused(true);
  }
}

export type OverlayId = 'menu' | 'manual' | 'map' | 'hint' | 'editor' | 'laptop' | 'vim';

function isOverlayOpen(play: Play, id: OverlayId): boolean {
  switch (id) {
    case 'menu':
      return Boolean(play.menu?.isOpen());
    case 'manual':
      return Boolean(play.manualBook?.isOpen());
    case 'map':
      return Boolean(play.chapterMap?.isOpen());
    case 'hint':
      return Boolean(play.hintDialog?.isOpen());
    case 'editor':
      return Boolean(play.codeEditor?.isOpen());
    case 'laptop':
      return Boolean(play.laptopOverlay);
    case 'vim':
      return Boolean(play.shell?.isVimOpen?.());
  }
}

export function anyModalOpen(play: Play, exclude: readonly OverlayId[] = []): boolean {
  const ids: OverlayId[] = ['menu', 'manual', 'map', 'hint', 'editor', 'laptop', 'vim'];
  return ids.some((id) => !exclude.includes(id) && isOverlayOpen(play, id));
}

export function closeOtherModals(play: Play, keep?: Exclude<OverlayId, 'editor' | 'vim'>): void {
  if (keep !== 'menu' && play.menu?.isOpen()) play.menu.close();
  if (keep !== 'manual' && play.manualBook?.isOpen()) play.manualBook.close();
  if (keep !== 'map' && play.chapterMap?.isOpen()) play.chapterMap.close();
  if (keep !== 'hint' && play.hintDialog?.isOpen()) play.hintDialog.close();
  if (keep !== 'laptop') play.laptopOverlay?.close(true);
}
