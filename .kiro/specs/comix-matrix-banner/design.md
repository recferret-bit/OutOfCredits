# Comix matrix banner: design

Status: see requirements.md

## Architecture & Layer Fit

The capability spans two existing inner layers plus the comix editor, requiring zero new layers, zero new dependencies, and zero additional WebGL contexts:

- `src/shaders/matrix-text.ts` (`shaders/` layer, imports `three` only, owned by `artist`): procedural GLSL Matrix-rain text `ShaderMaterial` + uniform helper.
- `src/cinematic/` (`cinematic/` layer, imports `contracts/`, `procgen/`, `shaders/`, `three`, owned by `comix-designer`):
  - `spec-types.ts`: adds the generic `matrix_banner` variant to `PanelLetter`.
  - `stage.ts`: adds a generic per-frame `addCrispHook` callback invoked inside `render(t)` right after `updateCamera(t)` and before `composer.render()`, enabling crisp post-pixel overlays to stay synced on live frames, frozen `?t=` frames, and `cutTo`/`snapKept` panel snapshots.
  - `matrix-banner.ts`: `MatrixBanner` crisp-scene renderer (channel-packed high-res 2D glyph mask + `createMatrixTextMaterial` quad positioned in `stage.crispScene`) and exported pure helper `decodeMatrixText(target, progress, tick)`.
  - `letters-build.ts`, `letters-draw.ts`, `page.ts`: wires `matrix_banner` into panel lettering, DOM hitbox for `/comix-editor` click selection, and no-WebGL DOM fallback.
  - `simulate.ts`: validates `matrix_banner` time expressions, non-empty `text`, `decodeDur`, and `x/y/w/h` panel-fraction bounds.
- `src/comix-editor/` (`comix-editor/` layer, three-free, owned by `comix-designer`):
  - `schema-letters.ts`: exhaustive `LETTER_VARIANTS` form table entry for `matrix_banner`.
  - `selection.ts`: `letterWindow` entry so Inspector selection jumps into the banner's visible window.
  - `check.ts`: static validation in `checkPanelLetters` and `'letters'` tab routing in `routeSimError`.
- `comix/outro/pages/page-04-run-splash/page.spec.json` + compiled `src/cinematic/generated/catalog-data.ts`: places the bottom-center `"TO BE CONTINUED..."` `matrix_banner` (and adjusts `final_splash` camera framing slightly if needed to expose the dark wooden floor apron cleanly beneath the cast's feet).

No engine file names any comix slug, page id, or banner copy (`npm run quality:declarative`).

## 1. Declarative Schema (`PanelLetter` — Req 1)

Add to `PanelLetter` in `src/cinematic/spec-types.ts`:

```ts
  | {
      kind: 'matrix_banner';
      text: string;
      at: TimeExpr;
      until?: TimeExpr;
      decodeDur?: number;
      x: number;
      y: number;
      w: number;
      h: number;
      activePanelOnly?: boolean;
    }
```

Coordinate semantics (consistent with `sfx` `anchor: 'frac'` and `bubble` `anchor: 'panel'`):
- `(x, y)`: center of the banner in panel fractions (`0..1`, top-left origin).
- `(w, h)`: bounding box width and height in panel fractions (`(0, 1]`).
- `decodeDur`: optional scramble/decode duration in seconds (`>= 0`, default `0.8`).
- `at`, `until?`: `TimeExpr` visibility window; omitting `until` holds through `holdAtEnd`.

## 2. GLSL Matrix-Rain Text Shader (`src/shaders/matrix-text.ts` — Req 2)

`createMatrixTextMaterial(mask: THREE.Texture): THREE.ShaderMaterial` creates a transparent, `depthTest: false`, `depthWrite: false`, `toneMapped: false` shader rendered in `CinematicStage.crispScene` (between `pixelPass` and `crtPass`, outputting sRGB directly to match the post-`OutputPass` render target):

- **Uniforms:**
  - `uMask: sampler2D` — channel-packed high-res letter mask (`CanvasTexture`, `LinearFilter`, `generateMipmaps = false`, `THREE.NoColorSpace`):
    - `R`: bold uppercase letter interior fill (`0..1`)
    - `G`: thick comic ink outline (`0..1`)
    - `B`: offset comic drop shadow (`0..1`)
    - `A`: combined coverage alpha (`0..1`)
  - `uTime: float` — cinematic time `t` in seconds
  - `uReveal: float` — decode progress in `[0, 1]`
  - `uAspect: float` — banner rendered aspect ratio (`worldW / worldH`)
  - `uCols: float` — Matrix rain column density across the banner width (default `128.0`)

- **Fragment shader design:**
  1. Discard pixels with `mask.a < 0.01`.
  2. Quantize time to stepped comic twos: `float tick = floor(uTime * 12.0);`.
  3. Build a falling column grid `vec2 grid = vec2(uCols, max(7.0, floor(uCols / max(uAspect, 1.0) * 0.85)));`.
  4. For each column `colId`: compute deterministic fall speed (`0.65..1.45`) and phase from `hash(colId)`. Rain travels downward (`rowY = 1.0 - vUv.y`, `dist = fract(headPos - rowY)`).
  5. Inside each cell, quantize local coordinates to a crisp `5x5` micro-glyph bitmap (with a 1-unit cell gutter) whose active strokes mutate deterministically at 6 fps (`floor(tick * 0.5)`).
  6. Band the Matrix rain color into crisp palette-matched cel steps (no muddy gradients):
     - Base interior floor: `#0b3d24` (ensures every letter silhouette stays readable even in dark rain gaps)
     - Mid trail (`dist < 0.68`): `#16a352`
     - Hot upper trail (`dist < 0.34`): `#39ff88` (exact project terminal phosphor green)
     - Leading head glyph (`dist < 0.11`): `#e4fff0` (bright white-mint spark)
     - Crisp inner phosphor rim near `fill`/`outline` boundary so letter contours pop cleanly over any background.
  7. While `uReveal < 0.999`, brighten cells along the moving left-to-right decode frontier (`abs(vUv.x - uReveal) < 0.035`) with hot `#e4fff0` / `#39ff88` flash highlights.
  8. Composite in sRGB: drop shadow (`#0a0814`), comic ink outline (`#110e1b`), and Matrix-rain letter interior (`mix(outlineCol, matrixCol, fill)`), outputting `vec4(col, mask.a)`.

`updateMatrixTextUniforms(mat, time, aspect, reveal, cols)` updates uniforms without allocations.

## 3. Deterministic Decode-In & Crisp Stage Integration (`src/cinematic/matrix-banner.ts`, `stage.ts` — Req 2, 3, 4)

- **`decodeMatrixText(target: string, progress: number, tick: number): string`:**
  - Pure, deterministic function over `target.toUpperCase()`.
  - Uses ASCII/Latin/code glyph pool (`0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ#$%&*@+=<>/?![]`) guaranteed present in bundled `Chakra Petch` / `IBM Plex Mono` (zero missing-glyph boxes across OS/Tauri).
  - If `progress >= 1`, returns `upper`.
  - For each non-space character `i` of length `L`:
    - `start = (i / Math.max(1, L)) * 0.35`
    - `lock = 0.25 + (i / Math.max(1, L)) * 0.75`
    - `progress < start` -> `' '` (not yet materialized)
    - `progress < lock` -> deterministic glyph via `hash(i * 19.3 + tick * 7.1)`
    - `progress >= lock` -> `upper[i]`
  - `MatrixBanner` precomputes each character's horizontal center from the final `upper` string measured at a font size fitted to `94%` of mask width and `74%` of mask height, so characters never jitter horizontally while decoding.
  - Mask redraw is keyed on `(displayText, maskW, maskH, fontsReady)`. Once `progress >= 1` and web fonts are loaded, the 2D mask canvas never redraws again — only shader uniforms update per frame.

- **`CinematicStage.addCrispHook` (`src/cinematic/stage.ts`):**
  - `updateCamera(t)` returns the camera's active world frustum `{ x: view.x + sx, y: view.y + sy, w: view.w, h: view.h }` (including shake and `effectiveView()`).
  - `render(t)` runs `crispMirrors`, then invokes each `crispHook(t, frustum, this.width, this.height)`, setting `this.crispPass.enabled = hasCrisp` before `this.composer.render()`.
  - Because `crispHook` runs inside `stage.render(t)`, the Matrix banner renders on the exact same frame for live playback, frozen `?t=` previews, `cutTo`, and `snapKept` snapshots, and incurs zero crisp-pass cost when hidden (`crispPass.enabled = false`).

- **Panel-fraction to world-space mapping:**
  - Camera sits at `(camX, camY, -8)` looking down `+z` (`+x` is screen-left).
  - `mesh` uses `PlaneGeometry(1, 1)` rotated `rotation.y = Math.PI` (faces `-z`, `u=0` screen-left, `u=1` screen-right), positioned at `z = -2`, `renderOrder = 10`.
  - `worldX = frustum.x + (0.5 - spec.x) * frustum.w`
  - `worldY = frustum.y + (0.5 - spec.y) * frustum.h`
  - `mesh.scale.set(spec.w * frustum.w, spec.h * frustum.h, 1)`
  - WebGL mesh is visible iff `world.current === item.panelId && t >= at && t < until`.

- **DOM Hitbox & No-WebGL Fallback (`letters-build.ts`, `letters-draw.ts`, `page.ts`):**
  - Every `matrix_banner` creates a `.htc-matrix-banner` element in `panel.overlay` positioned at `left: (x - w/2)*100%`, `top: (y - h/2)*100%`, `width: w*100%`, `height: h*100%`, tagged with `tagLetterEl(el, item)`.
  - When `world.stage` exists: the DOM element is transparent (`pointer-events: none` in play mode, `pointer-events: auto` in `.htc-editor` via `editor-select.ts`) so preview clicking and marquee framing work cleanly.
  - When `world.stage === null`: adds `.htc-matrix-fallback` rendering bold uppercase `#39ff88` text with `#110e1b` comic stroke/shadow updated with `decodeMatrixText(...)`.
  - To keep `addPanelLetter` in `src/cinematic/letters-build.ts` well under the 130-line function limit (currently 129 lines), extract `buildMatrixBannerNode(...)` and `buildTierStack(...)` as helper functions.

## 4. Editor & Validation (Four-Place Rule — Req 1, 6)

- **`src/comix-editor/schema-letters.ts`:** add `matrix_banner` to `LETTER_VARIANTS()` with fields `text`, `at`, `until?`, `decodeDur?`, `x`, `y`, `w`, `h`, `activePanelOnly?`.
- **`src/comix-editor/selection.ts`:** add `case 'matrix_banner':` to `letterWindow` returning `[from, until ?? Math.max(pUntil, from + (letter.decodeDur ?? 0.8) + 0.4)]` so selecting the banner in the Inspector jumps into its visible window even when `at > panel.until` during `holdAtEnd`.
- **`src/cinematic/simulate.ts` & `src/comix-editor/check.ts`:**
  - Validate `resolveTime(at)`, optional `until > at`, non-empty trimmed `text`, optional finite `decodeDur >= 0`, `x, y` in `[0, 1]`, and `w, h` in `(0, 1]`.
  - Include `matrix_banner` in `routeSimError`'s `'letters'` tab regex.
- **`scripts/harness/props/comix.mjs`:** add `'decodeDur'` to `DURATIONS` and add a `matrix_banner` invalid-bounds/empty-text case to `BREAKAGES`.

## 5. Outro Placement (`comix/outro/pages/page-04-run-splash/page.spec.json` — Req 5)

- Add a `matrix_banner` entry to `final_splash.letters`:
  - `text: "TO BE CONTINUED..."`
  - `at: "SPLASH+0.35"` (`46.15 s`)
  - `decodeDur: 0.8`
  - `x: 0.5`, `y: 0.915`, `w: 0.92`, `h: 0.145` (tuned visually against Landscape 1280×800 / 1600×950 and Portrait screenshots so `"TO BE CONTINUED..."` is huge, razor-sharp, and unobstructed).
- If visual QA shows the bottom strip overlapping Vibecoder/Kiro feet at `camera.from.y = 2.45`, lower `final_splash.camera.from.y` slightly (e.g. `2.05`, keeping `EXIT CODE 0.`, bookshelf, `THE END?` scorecard, and cast cleanly framed above the dark wooden floor apron).
- Recompile `src/cinematic/generated/catalog-data.ts` via `node scripts/harness/generate-comix.mjs --format && node scripts/harness/generate-comix.mjs --verify`.

## File Size & Quality Guardrails

- All modified/new files stay strictly `<= 600` lines and every function `<= 130` lines (`check.ts` ~573 lines, `spec-types.ts` ~566 lines, `page.ts` ~548 lines, `matrix-text.ts` ~115 lines, `matrix-banner.ts` ~155 lines).
- Zero clones (`jscpd`), zero cycles, zero dead exports, strict TS + ESLint, no `any`, no `innerHTML`.
- All new files fall under existing single-agent ownership globs (`artist` owns `src/shaders/**`, `comix-designer` owns `src/cinematic/**`).
