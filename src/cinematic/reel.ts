import type * as THREE from 'three';
import type { ComicMaterial } from '../shaders/comic-material.js';
import type { CineAudio } from './audio.js';
import { resolvePoint } from './expr.js';
import type { ComicPage } from './page.js';
import type { PanelRuntime } from './panel-lifecycle.js';
import type { Runner } from './runner.js';
import { v3, type Rain } from './set.js';
import type { ComixActorSpec, ComixPack, PointRef, StagePropSpec, Vec3 } from './spec-types.js';
import type { Actor, CinematicStage } from './stage.js';
import type { TerminalScreen } from './terminal-screen.js';
import { activePanelAt, type ResolvedTimeline } from './timeline.js';

export interface ComixActor {
  spec: ComixActorSpec;
  actor: Actor;
  basePos: THREE.Vector3;
  baseScale: number;
  baseScaleVec: [number, number, number];
  baseRot: [number, number, number];
  baseRotZ: number;
  baseZOrder: number;
  baseVisible: boolean;
  currentLook: [number, number];
}

export interface ComixProp {
  spec: StagePropSpec;
  actor: Actor;
  index: number;
  basePos: THREE.Vector3;
  baseScaleVec: [number, number, number];
  baseRot: [number, number, number];
  baseZOrder: number;
  baseVisible: boolean;
}

export type ComixFixture =
  | { kind: 'rain'; id: string; rain: Rain }
  | { kind: 'bolt'; id: string; node: THREE.Object3D }
  | { kind: 'vortex'; id: string; mesh: THREE.Mesh; w: number; h: number }
  | { kind: 'terminal'; id: string; terminal: TerminalScreen };

export interface TrackedPartBase {
  mesh: THREE.Mesh;
  visible: boolean;
}

export interface TrackedZoneBase {
  material: ComicMaterial;
  hex: number;
}

/** Live runtime state for any declarative `ComixPack`. */
export interface ComixWorld {
  pack: ComixPack;
  timeline: ResolvedTimeline;
  page: ComicPage;
  stage: CinematicStage | null;
  room: Actor | null;
  rooms: Map<string, Actor>;
  audio: CineAudio;
  sound: CineAudio;
  actors: Map<string, ComixActor>;
  props: Map<string, ComixProp>;
  fixtures: Map<string, ComixFixture>;
  partBases: TrackedPartBase[];
  zoneBases: Map<string, TrackedZoneBase>;
  current: string;
  prev: number;
  panels: Map<string, PanelRuntime>;
  ambientLoopsStarted: boolean;
}

export interface DebugOptions {
  freezeAt?: number;
  /** Play `localStorage['ht-comix-draft']` when it holds a draft of this comix. */
  draft?: boolean;
  /** Embedded `/comix-editor` mode: hide in-page transport overlay and hold at `durationSec` instead of disposing WebGL. */
  editor?: boolean;
  /** Receives the live `Runner` handle for in-place seeking / replay in `/cinematic.html` and `/comix-editor`. */
  onRunner?: (runner: Runner) => void;
  /** Receives the live `ComixWorld` handle for editor camera inspection. */
  onWorld?: (world: ComixWorld) => void;
  /** Runs after every frame render so embedded editor selection overlays stay aligned with animated targets. */
  onDraw?: (world: ComixWorld, t: number) => void;
}

/** Run stats consumed by any `stats_card` panel letter. */
export interface ComixStats {
  rank: string;
  timeSec: number;
  commands: number;
  shortcuts: string[];
}

export function worldPoint(world: ComixWorld, ref: PointRef, offset?: Vec3): THREE.Vector3 {
  const p = resolvePoint(ref, world.timeline.points, offset);
  return v3(p.x, p.y, p.z);
}

export function panelAt(world: ComixWorld, t: number): string {
  return activePanelAt(world.timeline, t).id;
}
