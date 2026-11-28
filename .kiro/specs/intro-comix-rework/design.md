# Intro Comix Rework: design

Status: see requirements.md

## Pieces

```text
src/
  procgen/
    archetypes/cinematic/intro-room.ts    # R3: cool night-blue denim wall + pcbBlue stripes, rubber monitor contrast (<= 8 zones)
    runtime/portrait-raster.ts            # R2: shared pure CPU model + pixel-art rasterizer & quantizePixelCanvas helper
    runtime/index.ts                      # R2: re-export shared portrait/sprite rasterizer & canvas quantizer
  renderer/
    portrait.ts                           # R2: thin re-export / adapter over procgen/runtime/portrait-raster.ts (0 clones)
  cinematic/
    spec-types.ts                         # R1, R2, R4: StageFixtureSpec 'terminal', SceneTrack 'fixture' (session/typeDur/outputStep/fadeOut), TierRowSpec.model
    terminal-screen.ts                    # R1: 3D CanvasTexture terminal plane inside CinematicStage.scene (pixel-art + CRT pass)
    set.ts                                # R4: axis-centered makeComicBolt & setBoltFade(opacity, widthScale) for smooth bolt disappear
    reel.ts                               # R1, R4: ComixFixture union ('terminal' + bolt fade handle)
    play-pack.ts                          # R1: construct 'terminal' stage fixtures and dispose cleanly
    tracks.ts                             # R1, R4: deterministic resetBaseline + applyFixture for 'terminal' sessions & 'bolt' fadeOut
    letters-build.ts                      # R2: tier_stack pixel-art quantized row/ray canvas + animated model sprite canvas
    letters-draw.ts                       # R2: 12fps stepped model sprite frame updates on visible tier_stack rows
    page.ts                               # R2: .htc-brain pixelated canvas layer + crisp badge/doctrine typography styles
    editor-select.ts                      # R1: 3D raycast & bounding-box selection support for 'terminal' stage fixtures
    simulate.ts                           # R1, R2, R4: 60fps validation for 'terminal' fixture, fixture track fields & TierRowSpec.model
  comix-editor/
    schema-tracks.ts                      # R1, R4, R5: exhaustive FIXTURE_VARIANTS.terminal + TRACK_VARIANTS.fixture fields
    schema-letters.ts                     # R2, R5: TierRowSpec.model field (suggest: 'models')
    check.ts                              # R1, R2, R4, R5: ModelCatalog check on TierRowSpec.model, point/session checks on 'terminal' & fadeOut
comix/
  intro/
    README.md                             # R1, R4: updated 44.9s timeline & panel summary
    comix.manifest.json                   # R1, R4: durationSec 44.9, 'terminal' fixture, single 'comic' bolt (drop duplicate 'strike' bolt)
    pages/page-01-desk-storm/page.spec.json    # R1, R4: 10s sequential 4-agent terminal showcase (2.5s each), power:0 lightning, smooth bolt fadeOut, post-fade snapshotAt
    pages/page-02-agents-awaken/page.spec.json # R1, R2: +5s contiguous window, tier_stack rows with agent.clod/gork/codec/antigravy models
    pages/page-03-upload-vortex/page.spec.json # R1: +5s contiguous window (36.9s..44.9s)
  cinematic/generated/catalog-data.ts     # Compiled output via node scripts/harness/generate-comix.mjs (never hand-edited)
```

## Decisions

- **3D `CanvasTexture` terminal plane inside `CinematicStage.scene` (`terminal-screen.ts`).** Follows Q1: placing an unlit `PlaneGeometry(w, h)` with a `NearestFilter` `CanvasTexture` right on the monitor screen face (`z = 0.44`, behind the enlarged 3D `agent.*` actor at `z = 0.36`) means both the terminal window (header dots, session title, prompt, live typed command, blinking cursor, progressive output lines) and the 3D agent naturally share orthographic framing, panel cuts/snapshots, the WebGL `pixelPass` (`3.5px`), and `crtPass` scanlines. Rejected a DOM overlay because DOM sits above WebGL and would bypass CRT scanlines and depth ordering behind the 3D agent.
- **Sequential 4-agent choreography in `agents_screen` (`7.5s..17.5s`, `2.5s` each).** Follows Q1: `CLOD` (`7.5–10.0s`), `ANTI-GRAVY` (`10.0–12.5s`), `GORK` (`12.5–15.0s`), and `CODEC` (`15.0–17.5s`) appear one at a time at larger readable scale (`~0.30`) with stepped `cast`/`attack` states, subtle screen-space motion, `fx.agent-*` / `key_clicks` beats, and their `label_tag`, while `fixture` tracks switch `session: 0..3` on the monitor terminal. Downstream cues (`TOWER`, `STRIKE`, Page 2, Page 3) shift by `+5.0s` (`durationSec: 44.9`) with zero gaps.
- **Shared CPU pixel-art rasterizer in `src/procgen/runtime/portrait-raster.ts`.** Follows Q2 & Clean Architecture: `src/cinematic/` may import `['contracts/', 'procgen/', 'shaders/']` (`check-layers.mjs`), whereas `portrait.ts` lived in `src/renderer/`. Moving the pure CPU model raster + `DEFAULT_PIXEL_PARAMS` Bayer-dither quantizer into `procgen/runtime/portrait-raster.ts` (which already may import `procgen/` and `shaders/`) lets `renderer/portrait.ts` and `cinematic/` share one implementation (`0` `jscpd` clones, `0` layer rule changes).
- **Pixel-quantized `tier_stack` row/ray canvas + crisp text (`letters-build.ts`, `letters-draw.ts`).** Follows Q2: each `tier_stack` row paints its configured `bg` colour/gradient and tier burst rays (`glow: 1..3`) onto a coarse pixel-art canvas (`quantizePixelCanvas`, matching the stage's `3.5px` Bayer-dithered cel/CRT look), animates the row's `agent.*` sprite across `PORTRAIT_FRAMES` at stepped timing (`image-rendering: pixelated`), and renders `<small>WHO</small>` + `<b>WHAT</b>` crisp on top.
- **Cool night-blue `room.intro` wall (`denim` + `pcbBlue` stripes).** Follows Q3: `realRoomShell(b, rng, 'denim', 'silicon')` with `pcbBlue` wallpaper stripes and `silicon` curtains gives `room.intro` visual continuity with `room.outro` (`denim` wall at dawn) while separating the dark `rubber` monitor casing cleanly from the wall. Total counted non-emissive/non-neutral zones in `room.intro` = `7` (`denim`, `pcbBlue`, `silicon`, `hair`, `heatsink`, `plastic`, `rubber`), staying within the `<= 8` room budget and `real-world` palette rules.
- **Single `comic` zig-zag bolt with impact flash & smooth `fadeOut` (`set.ts`, `tracks.ts`).** Follows Q4: setting `power: 0` on `lightning` beats suppresses `LightningStrikeSystem`'s in-game 3D multi-bolts and Lichtenberg floor webs while preserving shader `uFlash` and thunder audio; dropping the duplicate `strike` (`style: "bolt"`) fixture and `fx.lightning-strike` vertical bolt (using `fx.reveal` starburst/sparks + `fx.rm-ash` smoke instead, while `fx.lightning-strike` stays referenced in `renderer/fx-player.ts` so `asset-usage.mjs` stays 100% used) leaves one clean drawn `comic` bolt. `makeComicBolt` supports `setBoltFade(node, fade)` (scaling material `uOpacity`/`opacity` and transverse ribbon width around the bolt axis to `0` over `fadeOut: 0.55`, reset to `1` every frame in `resetBaseline`), and `tower_strike.snapshotAt` moves after `STRIKE+0.7` so the bolt smoothly disappears and never freezes on screen.

## Layers and gates

- **Layer rules (`scripts/quality/check-layers.mjs`):** Zero changes required (`procgen/runtime/` already imports `procgen/` + `shaders/`; `cinematic/` already imports `contracts/`, `procgen/`, `shaders/`).
- **Agent ownership (`scripts/quality/check-agents.mjs`):** Zero changes required (`artist` owns `src/procgen/**` and `src/renderer/**`; `comix-designer` owns `src/cinematic/**`, `src/comix-editor/**`, and `comix/**`; `lead-dev` owns `.kiro/specs/**`).
- **Four-place comix vocabulary rule (`guard-chapter-files.mjs`):** Coordinated update across `src/cinematic/spec-types.ts`, `src/cinematic/{terminal-screen,set,reel,play-pack,tracks,letters-build,letters-draw,editor-select}.ts`, `src/comix-editor/{schema-tracks,schema-letters}.ts`, and `src/cinematic/simulate.ts` + `src/comix-editor/check.ts`.
- **Hard size & hygiene limits:** Every touched source file stays `<= 600` lines and every function `<= 130` lines (`check-size.mjs`), `0` clones (`jscpd`), `0` dead exports (`check-deadcode.mjs`), `0` cycles (`check-cycles.mjs`), strict TS + ESLint (`quality:lint`), canonical JSON formatting via `stringifyComixJson`.
- **Fingerprint impact (`npm run quality:fingerprint`):** Only `room.intro` changes hashes (wall `rubber` -> `denim`, stripes `silicon` -> `pcbBlue`, curtains `denim` -> `silicon`); all other models, textures, and FX remain byte-identical.
- **Verification gates:** `verify-comix.mjs`, `editor-unit-test.mjs`, `comix-editor-smoke.mjs`, `validate-model.mjs --all --strict`, `check-tags.mjs --all`, `asset-usage.mjs`, `screenshot-lab.mjs` freeze-frame visual checks, `npm run quality:fingerprint`, and `npm run quality`.
