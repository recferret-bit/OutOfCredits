# Intro Comix Rework: requirements

Status: done (implemented and verified 2026-11-28)

Capability: Rework the `intro` 3D animated comix (`comix/intro/`, edited and verified via `/comix-editor` and the comix harness) so that: (1) the Page 1 monitor close-up (`agents_screen`) runs ~10s (~2.5s per agent) with a 3D terminal screen canvas inside the pixel-art/CRT pass alongside one enlarged animated 3D parody agent (`CLOD`, `ANTI-GRAVY`, `GORK`, `CODEC`) and badge at a time; (2) the Page 2 `agent_tiers` stack replaces smooth SVG brains with stepped 12fps pixel-art animated `agent.*` models and pixelated/quantized row & ray visuals while preserving exact row colours and crisp text; (3) `room.intro` uses a cool night-blue `denim` wall with `pcbBlue` stripes so the dark monitor silhouette pops clearly; and (4) the PC-tower lightning strike removes in-game `LightningStrikeSystem` 3D bolts/webs (`power: 0`) and duplicate `strike` bolt geometry, leaving the single drawn `comic` zig-zag bolt with an immediate flash and a ~0.55s smooth opacity/width fade-out before the panel snapshot.

## Requirements

1. **Sequential Agent-at-Work 3D Terminal Showcase (`agents_screen`)**
   - WHEN the `agents_screen` panel plays on Page 1 of `comix/intro` (~`10.0s` window, ~`2.5s` per agent), THE SYSTEM SHALL render a declarative 3D terminal screen canvas fixture on the monitor surface inside `CinematicStage.scene` (so it passes through the WebGL pixel-art quantizer and CRT scanline pass) showing a dark terminal prompt, live stepped command typing, and working output lines per active agent.
   - WHILE `agents_screen` cycles sequentially through `agent.clod`, `agent.antigravy`, `agent.gork`, and `agent.codec` (~`2.5s` each), THE SYSTEM SHALL display one enlarged 3D agent actor at a time inside/beside the monitor terminal with stepped 3D acting states (`attack` / `cast` / `idle`), subtle motion, key-click / particle cues, and its `label_tag` badge, shifting downstream Page 1–3 cues and page windows contiguously with zero timeline gaps.
   - WHEN extending the declarative comix schema for the 3D terminal fixture and track control, THE SYSTEM SHALL update all four comix vocabulary places (`src/cinematic/spec-types.ts`, `src/cinematic/`, `src/comix-editor/schema*.ts`, and `src/cinematic/simulate.ts` + `src/comix-editor/check.ts`) with zero scene-specific identifiers in `src/` (`npm run quality:declarative`).

2. **Pixel-Art Animated Agent Models & Quantized Row Visuals in `tier_stack` (`agent_tiers`)**
   - WHEN a `tier_stack` row specifies a `model` ID from `ModelCatalog` (`agent.clod`, `agent.gork`, `agent.codec`, `agent.antigravy`), THE SYSTEM SHALL replace `tierBrainSvg` with a stepped 12fps animated, pixel-art rasterized sprite of that model (via a shared pure CPU model + pixel-art rasterizer in `src/procgen/` reused by `src/renderer/portrait.ts` with zero duplication and zero layer violations) plus pixelated comic burst rays for higher `glow` tiers.
   - WHEN `tier_stack` renders its four rows, THE SYSTEM SHALL pixelate/dither-quantize the row background and ray visuals on a pixel-art canvas (preserving the exact configured `bg` colours/gradients: `#f4f1ea`, `#ffd166`, `#9b5de5`, and the dark cosmic radial gradient) while keeping the `who` badge and `what` doctrine text crisp and legible above it.
   - IF a `tier_stack` row sets `model` to an unknown `ModelCatalog` ID, THEN `src/comix-editor/check.ts` and `src/cinematic/simulate.ts` SHALL report a validation error.

3. **Night-Blue Wall Contrast Against Monitor Silhouette (`room.intro`)**
   - WHEN `room.intro` (`src/procgen/archetypes/cinematic/intro-room.ts`) builds the developer's room at night, THE SYSTEM SHALL build the room wall in cool night-blue `denim` (`#3a506b`) with `pcbBlue` (`#1d4e89`) wallpaper stripes and `silicon` skirting (matching `room.outro`'s `denim` room at night) against the dark `rubber` / `pcbBlack` monitor casing and stand, staying within the `<= 8` room zone budget and `real-world` palette family rules so the monitor silhouette reads distinctly in wide and close-up panels.

4. **Single Comic Lightning Bolt, Impact Flash & Smooth Disappear (`tower_strike`)**
   - WHEN `lightning` beats fire in `comix/intro` (`windowBolt` and `towerTop` at `STRIKE`), THE SYSTEM SHALL use `power: 0` so `LightningStrikeSystem` (`src/shaders/lightning.ts`) spawns zero in-game 3D forked bolts or Lichtenberg floor webs, and SHALL remove the duplicate `strike` (`style: "bolt"`) stage fixture from `comix/intro` so only the single drawn `comic` zig-zag ribbon bolt (`makeComicBolt`) + impact starburst/sparks appear on the PC tower.
   - WHEN the `comic` bolt fixture fires at `STRIKE`, THE SYSTEM SHALL trigger an immediate white/cyan impact flash (`panel_flash` + shader `uFlash`) and smoothly fade the bolt's opacity and lateral ribbon width to `0` over a configurable `fadeOut` duration (~`0.55s`, without `settleAfter` holding it frozen), taking `tower_strike`'s `snapshotAt` only after the bolt has fully disappeared so the frozen panel never keeps a stuck bolt on screen.

5. **Comix Lab (`/comix-editor`) & Verification Parity**
   - WHEN editing or inspecting `comix/intro` in `/comix-editor` or running headless comix/asset gates, THE SYSTEM SHALL expose every new manifest, fixture, track, and `tier_stack` field in `/comix-editor` Inspector forms with bidirectional selection, pass 60fps headless simulation (`verify-comix.mjs`) with zero errors/warnings, pass strict model/animation validators, document the intentional `room.intro` hash update in `npm run quality:fingerprint`, and pass `npm run quality`.

## Out of scope

- Changing in-game `/play` storm/SIGKILL lightning (`ComicStage` continues using `LightningStrikeSystem`).
- Reworking `comix/outro` choreography (shared schema additions remain backward-compatible).
- Adding extra Three.js scene lights, shadow maps, or bloom (`credits-art-direction` & `comic-lighting-and-lightning`).

## Decisions

- **Q1:** How should the monitor scene stage the 4 agents at work in a terminal one-by-one (~2.5s per agent, ~10s total)?
  **A (user, 2026-11-28):** Single zoomed monitor panel (~10s): 3D terminal screen canvas (prompt + live typing command/output inside the pixel-art/CRT pass) + one large animated 3D agent & badge cycling every 2.5s — keeps 3-panel page layout clean and integrates with CRT shaders.
- **Q2:** For the 4-row doctrine panel (`CLOD` / `GORK` / `CODEC` / `ANTI-GRAVY`), how should pixelation apply when replacing the brains with agent models?
  **A (user, 2026-11-28):** Pixel-art animated agent models (stepped 12fps poses + pixelated tier rays/dither) AND pixelate/CRT-quantize the row visuals while keeping exact row colours and crisp readable text — unifies the whole panel with the comix pixel-art style.
- **Q3:** Which wall colour should `room.intro` use so the dark monitor bezel silhouette stands out clearly?
  **A (user, 2026-11-28):** Cool night-blue wall (`denim` `#3a506b` wall + `pcbBlue` `#1d4e89` stripes, matching `room.outro` at night) against the dark `rubber`/`pcbBlack` monitor — strong silhouette contrast and visual continuity with the dawn outro room.
- **Q4:** For the PC-tower lightning strike, how should the old comic bolt flash and smoothly disappear?
  **A (user, 2026-11-28):** Remove in-game `LightningStrikeSystem` 3D bolts/webs (`power: 0` on `lightning` beats), keep the single drawn comic zig-zag bolt + impact sparks, hit with bright white/cyan flash at `STRIKE`, then smoothly fade opacity & narrow bolt width to 0 over ~`0.55s` (snapshot taken after fade completes).
- **Requirements approval (user, 2026-11-28):** Explicit approval of `requirements.md`.
- **Design approval (user, 2026-11-28):** Explicit approval of `design.md`.
- **Tasks approval (user, 2026-11-28):** Explicit approval of `tasks.md`.

## Open questions

(none)

## Verification

- Spec & brand gates: `node scripts/quality/check-specs.mjs`, `npm run quality:brands`
- Comix & Comix Editor gates: `node scripts/harness/generate-comix.mjs --verify`, `node scripts/harness/validate-comix.mjs`, `node .kiro/skills/comix-implementer/scripts/verify-comix.mjs`, `node scripts/harness/editor-unit-test.mjs`, `node scripts/harness/comix-editor-smoke.mjs`
- Asset PCG gates: `node .kiro/skills/model-geometry-validator/scripts/validate-model.mjs --all --strict`, `node .kiro/skills/procedural-animation-3d/scripts/check-tags.mjs --all`, `npm run quality:fingerprint`
- Visual QA in Comix Lab / `/cinematic.html`: deterministic freeze-frame screenshots via `scripts/harness/screenshot-lab.mjs` across all 4 sequential agent terminal turns, `agent_tiers`, `room.intro` wall/monitor contrast, and `STRIKE` flash -> smooth disappear frames
- Project-wide gate: `npm run quality`
