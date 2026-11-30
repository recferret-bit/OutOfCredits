# Comix live settled panels: requirements

Status: done (implemented and verified 2026-11-30)

Capability: Keep every finished panel on the active comic page live-animated in its settled end pose (idle/ambient animations running without looping the panel's timeline or clearing its dialogs/effects) via a per-panel finite state machine across all declarative 3D comix sequences (`src/cinematic/`).

## Requirements

1. **Per-panel finite state machine (`hidden -> active -> settled -> archived`).** WHEN a declarative comix sequence (`comix/<slug>/`) loads in `src/cinematic/`, THE SYSTEM SHALL track each panel's lifecycle with a declarative finite state machine (`createStateMachine` from `src/contracts/state-machine.ts`) having states `hidden`, `active`, `settled`, and `archived` (and events `enter`, `settle`, `archive`, `reset`):
   - `hidden`: panel has not started yet (`t < panel.from`) and is not shown.
   - `active`: panel is currently playing its timeline (`panel.from <= t < panel.until`, or the last active panel during `holdAtEnd`).
   - `settled`: panel has finished its own timeline while its page is still visible on screen (`t >= panel.until` and its page turn has not completed); it holds its end pose and continues live ambient animation.
   - `archived`: the panel's page has finished turning away (`turn >= 1`); the panel stops redrawing and incurs zero per-frame render cost.
   - `reset`: seeking or replaying resets every panel machine cleanly to `hidden` before deterministic fast-forward.

2. **Always-on across all comixes with zero schema changes.** WHEN any existing or future `comix/<slug>/` sequence (`intro`, `outro`, or future issues) plays in `/play`, `/cinematic.html`, or `/comix-editor`, THE SYSTEM SHALL automatically apply the `hidden -> active -> settled -> archived` lifecycle to every panel without requiring any new JSON vocabulary fields in `ComixPanelSpec` and without naming any specific comix slug, page, or panel ID in engine code.

3. **Held end pose and preserved lettering/dialogs.** WHEN an `active` panel transitions to `settled`, THE SYSTEM SHALL record its hold timestamp (`holdAt = panel.snapshotAt ?? Math.max(panel.from, cutAt - 1e-3)`) and each actor's animator state and look vector at `holdAt`, and WHILE the panel remains `settled`, THE SYSTEM SHALL hold its camera framing, room selection, actor positions/scales/rotations/visibility/rigs, part visibility, material tints, and DOM lettering (captions, speech/thought bubbles, label tags, SFX kept via `freezeOnCut`, prompt queues, glitch/tier DOM) at `holdAt` without looping the panel's timeline, removing dialogs, or re-triggering one-shot beats or audio cues.

4. **Live ambient animation on settled panels (single shared WebGL context, stepped 12 fps).** WHILE one or more panels on the current page are in the `settled` state during live playback (including during `holdAtEnd`), THE SYSTEM SHALL redraw each `settled` panel at a stepped 12 fps comic cadence using the single existing `CinematicStage` WebGL context (creating zero extra WebGL contexts) and blit the result into that panel's 2D canvas:
   - 3D model, room, and prop idle `AnimTag` loops (e.g., breathing, bobbing, typing hands, cigarette smoke, cat tail/breath, dawn sun & sunbeams, blinking LEDs/cursors) and comic/CRT shader `uTime` SHALL continue advancing with the live clock.
   - Ambient stage fixtures active at `holdAt` (rain, terminal cursor/screen, vortex) SHALL continue advancing with the live clock.
   - One-shot `FxEmitter` bursts, camera shakes, lightning strikes, and audio cues SHALL NOT re-fire on `settled` panels.
   - Active-panel rendering, `/comix-editor` scene zoom/pan, and 3D click-picking SHALL remain strictly scoped to the `active` panel (restored and rendered last on every frame).

5. **Pause, freeze-frame (`?t=`), editor scrub, resize, and page turns.**
   - WHILE playback is paused (`Space` / Pause button), frozen at `?t=`, or scrubbed in `/comix-editor`, THE SYSTEM SHALL freeze all `settled` panels alongside the `active` panel so paused frames and `?t=` screenshots remain deterministic.
   - WHEN a panel resizes while `settled`, THE SYSTEM SHALL re-render and blit its settled canvas at the new panel dimensions so settled panels stay sharp and properly framed.
   - WHEN a page completes its 3D page turn (`turn >= 1`), THE SYSTEM SHALL transition all panels on that page to `archived` and stop redrawing them.
   - IF WebGL (`world.stage`) is unavailable, THEN THE SYSTEM SHALL still run the panel state machines cleanly without throwing errors.

## Out of scope

- Refactoring the chapter comic-book issue reader (`/comic.html`, `src/play/comix-read.ts` and `src/play/comix-panel.ts`), whose panels already remain live-animated.
- Adding new `ComixPanelSpec` JSON fields (such as per-panel opt-out `settleMode`) or changing `/comix-editor` form schemas.
- Creating multiple concurrent WebGL contexts per page.
- Re-firing or isolating one-shot `FxEmitter` particles across panel cuts or looping a panel's story beats/audio.

## Decisions

- **Q:** How should multiple live panels on the same comic page be rendered?
  **A (user, 2026-11-29):** Single shared WebGL renderer with stepped 12 fps redraw-and-blit to each settled panel's 2D canvas — avoids multi-context WebGL limits on 4-panel pages and keeps memory low, at the cost of extra render passes per step.
- **Q:** Which animations should stay live after a panel finishes?
  **A (user, 2026-11-29):** Run 3D actor/room/prop idle animators + ambient fixtures (rain, CRT/terminal blink, vortex, sun/sunbeams, shader `uTime`); hold camera, actor transforms, bubbles/captions/tags, and finished beats at the panel's end/`snapshotAt` pose — keeps panels alive without re-triggering audio or looping story tracks.
- **Q:** How should settled panels behave on Pause, `?t=` freeze-frames, and page turns?
  **A (user, 2026-11-29):** Freeze settled panels on Pause, `?t=` freeze-frames, and `/comix-editor` scrub; stop and archive them once their page finishes turning — preserves deterministic screenshots and true Pause while staying live during playback and `holdAtEnd`.
- **Q:** Should live settled panels require any new JSON vocabulary field in comix specs?
  **A (user, 2026-11-29):** Always-on by default for every panel via a per-panel state machine (`hidden -> active -> settled -> archived`) using `snapshotAt` or `panel.until` automatically — works across all comixes immediately with zero JSON schema changes.
- **Q:** Should this spec also refactor the chapter issue reader (`/comic.html`), whose panels already stay animated?
  **A (user, 2026-11-29):** Scope to the animated 3D comix engine (`src/cinematic/`: `intro`, `outro`, future `comix/<slug>/`, `/cinematic.html`, `/comix-editor`); leave `/comic.html` (`src/play/comix-panel.ts`) untouched since its panels already stay live-animated — focused scope with no redundant churn.

## Open questions

(none)

## Verification

- `node scripts/quality/check-specs.mjs` (spec gate at every phase).
- Unit tests for the panel lifecycle state machine (`createStateMachine` reachability & transitions `hidden -> active -> settled -> archived` and `reset`) in `scripts/harness/architecture-unit.mjs` and `scripts/harness/editor-unit-test.mjs`.
- `node .kiro/skills/comix-implementer/scripts/verify-comix.mjs` (timeline simulation, declarative gate, catalog sync, editor unit tests).
- `node scripts/harness/comix-editor-smoke.mjs` (preview scrub, 3D click-pick, multi-panel rendering in `intro` and `outro` without WebGL errors).
- `npm run quality` (typecheck, lint, layers, cycles, deadcode, declarative, specs, dup, agents, brands, mcp, property tests).
- Headless browser verification (`scripts/harness/screenshot-lab.mjs` or custom probe) on `/cinematic.html?play=outro` (Page 2 & Page 3 2x2 grid) and `/cinematic.html?play=intro` (Page 1 rain/desk panels) confirming settled panels' 2D canvases update across live animation frames while dialogs remain intact and 0 extra WebGL contexts are created.
