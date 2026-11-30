# Comix matrix banner: requirements

Status: done (implemented and verified 2026-11-29)

Capability: Add a generic `matrix_banner` panel lettering primitive backed by a real WebGL/Three.js GLSL Matrix-rain text shader, and place a large bottom-center `"TO BE CONTINUED..."` Matrix banner on the final slide of `comix/outro` (`page-04-run-splash`) while keeping `"THE END?"` on the scorecard and all room characters unobstructed.

## Requirements

1. **Declarative comix vocabulary (four-place rule).** WHEN a comix panel declares a `PanelLetter` of `kind: 'matrix_banner'`, THE SYSTEM SHALL support it generically across all four required layers without hardcoding any sequence, page, or copy in engine code:
   - `src/cinematic/spec-types.ts`: `PanelLetter` variant `{ kind: 'matrix_banner'; text: string; at: TimeExpr; until?: TimeExpr; decodeDur?: number; x: number; y: number; w: number; h: number; activePanelOnly?: boolean }` (panel-fraction `x, y, w, h` in `0..1`, centered at `(x, y)` or bounding rect `[x, y, w, h]`).
   - `src/cinematic/` + `src/shaders/`: generic Three.js GLSL Matrix-rain text shader renderer and letter builder/drawer.
   - `src/comix-editor/schema-letters.ts` (and `selection.ts` / `editor-select.ts`): exhaustive editor form table, element label/routing, and 2D click-selection hitbox.
   - `src/cinematic/simulate.ts` & `src/comix-editor/check.ts`: time-expression, non-empty text, and numeric bounds validation.

2. **Matrix-style GLSL text shader.** WHILE a `matrix_banner` is visible on a WebGL `CinematicStage`, THE SYSTEM SHALL render a Three.js `ShaderMaterial` whose fragment shader clips falling phosphor-green Matrix code rain (stepped at 12 fps with bright leading glyph heads and darker trailing glyphs from the project palette) **inside** bold uppercase comic-outlined letterforms, rendered crisply **after** `pixelPass` and **before** `crtPass` (via `CinematicStage.crispScene` / `crispPass` on the existing WebGL context, adding zero extra WebGL contexts) so the letters stay razor-sharp while receiving subtle CRT scanlines.

3. **Deterministic decode-in & continuous hold animation.** WHEN cinematic time `t` reaches `at`, THE SYSTEM SHALL reveal `text` via a deterministic Matrix glyph scramble/decode-in left-to-right over `decodeDur` seconds (default `0.8 s`), and WHILE `t >= at + decodeDur` (including while held at the end of a `holdAtEnd` comix), THE SYSTEM SHALL continue animating the Matrix rain shader deterministically from `t` so any frozen `?t=` timestamp reproduces the exact same frame. IF `t < at` or (`until` is defined and `t >= until`), THEN THE SYSTEM SHALL hide the banner and incur zero crisp-pass render cost when no crisp overlay is visible.

4. **Responsive Landscape & Portrait layout and DOM fallback.** WHEN the panel resizes or switches between Landscape and Portrait aspect ratios, THE SYSTEM SHALL position and scale the `matrix_banner` from its panel-fraction rect `(x, y, w, h)` so the full string fits inside the banner bounds without clipping or overlapping the scorecard or room actors. IF `world.stage` (WebGL) is unavailable, THEN THE SYSTEM SHALL render a clean crisp DOM text fallback inside `panel.overlay`.

5. **Outro comix placement (`comix/outro`, `page-04-run-splash`).** WHEN `comix/outro` reaches its final slide (`page-04-run-splash`, `final_splash`), THE SYSTEM SHALL display a large bottom-center full-width `matrix_banner` reading `"TO BE CONTINUED..."`, starting at `SPLASH+0.35` with `decodeDur: 0.8`, while keeping `"THE END?"` on the `stats_card` and leaving the scorecard, bookshelf, Vibecoder, Kiro cat, and Old Coder unobstructed.

6. **Comix editor integration.** WHEN a human opens `comix/outro` in `/comix-editor` and navigates to `page-04-run-splash`, THE SYSTEM SHALL list, edit, validate, click-select in the preview, and round-trip save the `matrix_banner` letter with zero unexpected diffs (`stringifyComixJson`).

## Out of scope

- Adding a new Page 5 or extending the outro timeline duration.
- Changing `"THE END?"` on the `stats_card` or redesigning the scorecard layout.
- Adding `matrix_banner` to `comix/intro` or any gameplay chapter/level.
- Modifying procedural 3D models (`src/procgen/`), audio cues, save data, or creating a second WebGL context.

## Decisions

- **Q:** Where should the big Matrix "TO BE CONTINUED" text sit on the outro's last slide?
  **A (user, 2026-11-29):** Bottom-center full-width banner strip across the bottom of the slide — huge horizontal scale while keeping the scorecard, bookshelf, Vibecoder, Kiro, and Old Coder unobstructed.
- **Q:** What exact text should appear, and should the scorecard keep "THE END?"?
  **A (user, 2026-11-29):** `"TO BE CONTINUED..."` in the Matrix banner while keeping `"THE END?"` on the scorecard.
- **Q:** How should the Matrix-like shader look?
  **A (user, 2026-11-29):** Falling phosphor-green Matrix code rain clipped inside bold comic-outlined giant letters, rendered crisp post-pixel with subtle CRT scanlines.
- **Q:** When and how should the Matrix text reveal on the last slide?
  **A (user, 2026-11-29):** Matrix glyph decode-in right after the scorecard pops (`SPLASH+0.35` over ~`0.8 s`), then continuous 12 fps Matrix rain while held.
- **Q:** Which declarative comix vocabulary primitive should own this (following the four-place rule)?
  **A (user, 2026-11-29):** New `PanelLetter` kind `matrix_banner` backed by a real WebGL/Three.js GLSL shader using panel-fraction coordinates (`x`, `y`, `w`, `h`), editable in `/comix-editor` Letters tab.

## Open questions

(none)

## Verification

- `npm run quality` (typecheck, lint, layers, cycles, deadcode, declarative, specs, dup, agents, brands, mcp, 109+ property tests including comix schema round-trip).
- `node .kiro/skills/comix-implementer/scripts/verify-comix.mjs` (compiled catalog sync, 60 fps timeline sim, declarative gate, editor unit tests).
- `node scripts/harness/editor-unit-test.mjs` and `node scripts/harness/comix-editor-smoke.mjs` (exhaustive editor form, selection, preview click, save round-trip).
- `node scripts/harness/architecture-unit.mjs`.
- Visual QA via `scripts/harness/screenshot-lab.mjs` on `/cinematic.html?play=outro` at mid-decode (`t=46.55`), fully decoded (`t=47.5`), held animation frame (`t=48.2`), and portrait aspect, verifying giant crisp Matrix-rain `"TO BE CONTINUED..."` letters and unobstructed scorecard/cast.
