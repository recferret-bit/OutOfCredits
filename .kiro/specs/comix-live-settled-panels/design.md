# Comix live settled panels: design

Status: see requirements.md

## Pieces

```
src/cinematic/
  panel-lifecycle.ts   Pure per-panel FSM (`PANEL_TRANSITIONS`, `createPanelLifecycle`, `PanelState`, `PanelEvent`, `PanelRuntime`, `SettledActorState`) built on `createStateMachine` (`src/contracts/state-machine.ts`); zero DOM/Three.js so it is directly Node-testable.
  settled-render.ts    Settled-panel capture (`captureSettledPose`), page-turn archiving (`archiveTurnedPages`), resize dirtying (`markSettledDirty`), and stepped 12 fps multi-pass redraw & blit (`renderSettledPanels`) using the single shared `CinematicStage`.
  tracks.ts            Extend `poseComix` with `poseSettledPanel(world, holdAt, panelId, ambientT, settledActors)` sharing `applyTrack` / `applyMotion` / `applyFixture` (zero duplicated logic): holds camera/motion/visibility/tints/command-progress at `holdAt` while advancing ambient fixture clocks (rain, terminal cursor/spinner, vortex, typing rig) at `ambientT` and using saved `settledActors` for `hideWhenDead`.
  stage.ts             Add `StageRenderOptions` (`{ hideLiveFx?: boolean; ignoreEditorView?: boolean }`) to `CinematicStage.render(t, opts)` so settled redraw passes hide active one-shot `fxs`/lightning and ignore `/comix-editor` scene zoom/pan without mutating editor view state.
  page.ts              In `ComicPage.snapshot`, only reallocate `still.width` / `still.height` when dimensions actually change so 12 fps blits reuse the existing 2D canvas buffer cleanly.
  reel.ts              Add `currentLook: [number, number]` to `ComixActor` and `panels: Map<string, PanelRuntime>` to `ComixWorld` (replacing `kept: Set<string>`).
  beats.ts             Record `member.currentLook = [beat.x, beat.y]` whenever `case 'look'` runs, keeping actor gaze capture inside `src/cinematic/` with zero edits to `src/procgen/`.
  play-pack.ts         Initialize `world.panels` in `buildWorld`; drive `enter` / `settle` / `archive` / `reset` transitions in `cutTo`, `stepWorld`, and `resetWorld`; invoke `renderSettledPanels` before the active panel pass in `makeScript.draw` and `markSettledDirty` in `makeScript.layout`.
  preview.ts           Expose `panelStates(): Record<string, PanelState>` on `window.__cinematic` for headless verification and debugging.
scripts/harness/
  architecture-unit.mjs  Add FSM reachability & transition tests for `PANEL_TRANSITIONS` / `createPanelLifecycle`.
  editor-unit-test.mjs   Add comix panel lifecycle tests (`hidden -> active -> settled -> archived`, `snapshotAt` capture, `reset`, `archiveTurnedPages`).
```

## Decisions

- **Pure FSM in `panel-lifecycle.ts` using `createStateMachine`.** Transitions: `hidden -> active` (`enter`), `active -> settled` (`settle`), `active | settled | hidden -> archived` (`archive`), and any non-`hidden` state `-> hidden` (`reset`). Rejected ad-hoc boolean flags (`kept: Set<string>`) because explicit FSM transitions guarantee invalid states (like redrawing an archived panel or double-entering) cannot occur and are directly verifiable with `reachableStates` in `architecture-unit.mjs`. Follows Req 1 & Decision 4.
- **Stepped 12 fps multi-pass redraw on the single shared `CinematicStage`.** `SETTLED_FPS = 12` (matching `ANIM_STEP_FPS`). Each settled panel stores `lastStepFrame` and redraws only when `Math.floor(t * 12 + 1e-6) !== panel.lastStepFrame` (or when marked dirty `-1` on settle, seek, or resize). Rejected per-panel `WebGLRenderer` contexts because 4-panel pages (`outro` Page 3) plus `/comix-editor` preview iframes risk WebGL context eviction and multiply GPU memory. Follows Req 4, Req 5 & Decisions 1, 3.
- **Zero-jitter pause, `?t=`, and editor scrub via time-stepped keying.** In `runner.ts`, `ctx.t` stops advancing while `paused` or `frozen` (`?t=` / `/comix-editor` scrub). Because `stepFrame` is derived purely from `t`, settled panels automatically freeze with zero redraws during pause/scrub, render once deterministically after `seek(t)` or `layout()` resize (via `markSettledDirty`), and keep ticking at 12 fps during live playback and `holdAtEnd`. Follows Req 5 & Decision 3.
- **Per-panel `SettledActorState` capture & restore without touching `src/procgen/`.** On `snapshotAt` (when defined) or at `cutTo`, `captureSettledPose` records `holdAt` and each actor's `{ state, stateTime, deathProgress, look }` (reading public `ModelAnimator` getters plus `ComixActor.currentLook`). During a settled redraw pass, actors whose `state` or `look` differs from the active panel are temporarily switched (dead/one-shot actors seeked to `stateTime`; looping actors kept at live wall clock `time` with their settled `look`), rendered, and restored before the active panel renders last. Rejected cloning 3D models per panel or mutating `src/procgen/` animator internals to keep memory flat and `quality:fingerprint` byte-identical. Follows Req 3, Req 4 & Decision 2.
- **Isolated active-panel FX and editor zoom/pan.** `CinematicStage.render(t, { hideLiveFx: true, ignoreEditorView: true })` temporarily hides active `this.fxs` emitters and `this.lightning` bolts and evaluates the camera at `sceneZoom = 1, scenePan = (0, 0)` during settled passes, then restores them before rendering the active panel last so one-shot particles never bleed into settled panels and `/comix-editor` zoom/pan/3D click-picking remain 100% bound to the active panel. Follows Req 4 & Decision 2.
- **DOM lettering stays preserved without re-triggering.** Existing `Caption`, `Bubble.keep`, `Sfx.keep`, `Tag`, `PromptQueue`, and `Glitch`/`Tier` DOM nodes in `letters-draw.ts` already preserve placed lettering on settled panels while only projecting live positions on the active panel; no dialogs or kept effects are cleared on `settle`. Follows Req 3 & Decision 2.
- **Zero schema or chapter-reader changes.** Every `comix/<slug>/` pack works automatically using existing `panel.from`, `panel.until`, `panel.snapshotAt`, and `turn` timings; `/comic.html` (`src/play/comix-panel.ts`) is untouched. Follows Req 2 & Decisions 4, 5.

## Layers and gates

- **Layer rules (`scripts/quality/check-layers.mjs`):** No changes needed. `cinematic/` already permits importing `contracts/`, `procgen/`, `shaders/`, and `three`.
- **Agent ownership (`scripts/harness/agents-build.mjs`):** No changes needed. New files `src/cinematic/panel-lifecycle.ts` and `src/cinematic/settled-render.ts` fall under `comix-designer` (`src/cinematic/**`).
- **Pages & build (`vite.config.ts`):** No new pages or entry points.
- **Vocabulary (`src/cinematic/spec-types.ts`, `src/comix-editor/schema*.ts`):** No changes; zero migration required for `comix/intro` or `comix/outro`.
- **Asset fingerprint (`npm run quality:fingerprint`):** Must remain 100% byte-identical (`src/procgen/` is untouched).
- **Hard limits:** Every edited/new file stays well below `600` lines and every function below `130` lines, with `0` cycles, `0` clones (`jscpd`), and `0` dead exports.
