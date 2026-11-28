# Production build hardening: design

Status: see requirements.md

## Pieces

```
vite.config.ts                       Switch to `defineConfig(({ command }) => ...)`:
                                     - `rollupOptions.input` builds only the 10 player HTML entries (`index`, `hub`, `play`,
                                       `chapters`, `comic`, `comix`, `achievements`, `desktop`, `cinematic`, `manual`), omitting
                                       the 7 dev/internal pages (`dev`, `storybook`, `chapter-editor`, `comix-editor`,
                                       `terminal-lab`, `laptop-lab`, `audio-lab`).
                                     - `play-paths` keeps full dev rewrites in `configureServer`, while `configurePreviewServer`
                                       rewrites only player paths (`/play`, `/play/*`, `/manual`, `/manual/`).
                                     - New `strip-dev-html` plugin strips `<!-- dev-only:start -->...<!-- dev-only:end -->`
                                       blocks from HTML only when `command === 'build'`.
public/_redirects                    Keep only player SPA rewrites (`/play`, `/play/*`, `/manual`); remove `/laptop-lab`,
                                     `/editor`, `/editor/*`, `/comix-editor`, `/comix-editor/*`, `/terminal-lab`, `/terminal-lab/*`
                                     (Vite dev server uses `playPaths()`, never `_redirects`).
pages/index.html                     Wrap the inline `/editor`, `/comix-editor`, `/terminal-lab`, `/laptop-lab`, and `?dev=`
                                     redirects and the `/dev.html` "Creator Studios & Asset Storybook" `.door-card` in
                                     `<!-- dev-only:start -->...<!-- dev-only:end -->` markers.
pages/play.html                      Remove `#sandbox-toggle-btn` from inline `<style>`, and wrap `#sandbox-toggle-btn` +
                                     `#dev-inspector` in `<!-- dev-only:start -->...<!-- dev-only:end -->`.
pages/cinematic.html                 Player title (`Out Of Credits — Comix`); wrap `#menu` ("Declarative Comix Studio",
                                     query hint, `/comix-editor` link) in `<!-- dev-only:start -->...<!-- dev-only:end -->`.
src/styles/dev-inspector.css         NEW. Holds `#sandbox-toggle-btn`, `#dev-inspector`, `.insp-*`, `.asset-badge`,
                                     `body.stage-only`, and `body.editor-hud-off` rules moved out of `src/styles/game.css`,
                                     imported only by `src/play/dev.ts`.
src/styles/game.css                  Player-only styles (zero `#dev-inspector`, `#sandbox-toggle-btn`, or `stage-only` rules).
src/play/dev.ts                      NEW. Dev-only `/play` wiring loaded dynamically via `if (import.meta.env.DEV)` in
                                     `src/play/start.ts`: imports `../styles/dev-inspector.css`, mounts `mountDevInspector`
                                     (`#sandbox-toggle-btn` + `F2`), mounts `mountVisualLab` (`F8`/`F9`/`F10`), wires
                                     `play.onExec` to `recordExec`, and calls `exposePlayHooks` (`window.__game`, `window.__term`,
                                     `window.__editor`, `window.__menu`, `window.__hint`, `window.__manual`, `window.__map`,
                                     `window.__laptopOverlay`), `exposeLabHooks` (`window.__lab`), and `exposeStageEditorHooks`
                                     (`window.__stageEditor`).
src/play/start.ts                    In `runPlay()`, dynamically `await import('./dev.js')` inside `if (import.meta.env.DEV)`
                                     before `armPlayClock(play)` and `run-start`.
src/play/state.ts                    Make `inspectorEl` and `toggleBtn` `HTMLElement | null` on `PlayDom`; replace `lab: VisualLab`
                                     requirement with optional `onExec?: (line: string, res: CommandResult) => void`.
src/play/boot.ts                     Gate `editorMode` (`?editor=1`), `?dev=1`, `?preview=1`, dynamic `readDraftPack` (`?draft=1`),
                                     dynamic `labConfigFor` (`?lab=1`), and dynamic `readInitialShaderState` behind
                                     `import.meta.env.DEV`; apply fixed comic defaults (`DEFAULT_PIXEL_PARAMS`,
                                     `DEFAULT_CRT_PARAMS`, `{ outline: 1, halftone: 0.85 }`, `storm = 0.65`, `zoom = 1`) in prod.
src/play/input.ts                    Remove `mountDevInspector`, `mountVisualLab`, `F2`/`F8`/`F9`/`F10` handlers, and
                                     `mountPlayDev` (moved to `src/play/dev.ts`); omit `dev:` in `buildPlayUrl` when `!DEV`;
                                     call `play.onExec?.(line, res)` instead of importing `./lab.js`.
src/play/loop.ts                     Remove `exposePlayHooks`, `exposeLabHooks`, and `exposeStageEditorHooks` (moved to
                                     `src/play/dev.ts`); `armPlayClock` only starts the 1 s session interval.
src/ui/term-boot.ts                  Use `DEFAULT_PIXEL_PARAMS` when `!import.meta.env.DEV` and call `readInitialShaderState()`
                                     only when `import.meta.env.DEV` (pure module, zero top-level side effects -> tree-shaken).
src/renderer/comic-stage.ts          Guard `installStageDevHook(this)` behind `if (import.meta.env.DEV)` so `stage-selfcheck.ts`
                                     and `window.__stage` are tree-shaken to 0 bytes in prod while staying synchronous in dev.
src/cinematic/index.ts               Guard `readDraftComixPack(id)` behind `import.meta.env.DEV && debug.draft` so
                                     `src/cinematic/draft.ts` is tree-shaken out of prod.
src/play/cinematic-page.ts           Branch on `import.meta.env.DEV`:
                                     - Dev: dynamic `await import('../cinematic/preview.js')` -> full Comix Studio (`#menu`,
                                       `?t=`, `?draft=1`, `?editor=1`, `window.__cinematic`).
                                     - Prod: play compiled `playable` manifest from `?play=<slug>` and `location.replace('/comix.html')`
                                       when finished or when `?play` is missing/invalid (zero `preview.ts` or `editor-select.ts`).
package.json                         Set `"build": "tsc && vite build && node scripts/desktop/verify-desktop-bundle.mjs --dist-only"`.
scripts/desktop/desktop-config.mjs   Add `--dist-only` boolean flag (`distOnly`) to `parseDesktopFlags`.
scripts/desktop/generate-tauri-steam.mjs
                                     `materializePlayStaticRoutes` emits only `/play`, `/play/floor/*`, `/play/<chapter>/<level>`,
                                     and `/manual` static routes (zero `/editor`, `/comix-editor`, `/terminal-lab`, `/laptop-lab`).
scripts/desktop/verify-desktop-bundle.mjs
                                     Extend `verifyDistOffline` with `verifyDistProdHygiene` (required 10 player HTML files,
                                     forbidden 7 dev HTML files + dev route dirs, clean `_redirects`, forbidden dev chunk names,
                                     zero `<!-- dev-only:` remnants or dev hrefs in HTML, zero forbidden `window.__*` globals or
                                     dev/cheat/draft/lab markers in `.js`/`.css`/`.html`); support `--dist-only`; assert
                                     `Cargo.toml` omits `devtools` in `verifyTauriDir`.
scripts/desktop/verify-live-url.mjs  NEW. Deterministic post-deploy verifier for a live Netlify URL (`--url <url>`, `--selftest`):
                                     checks HTTP 200 on player routes, HTTP 404 on all 7 dev routes (`/dev.html`, `/storybook.html`,
                                     `/editor`, `/comix-editor`, `/terminal-lab`, `/laptop-lab`, `/audio-lab`), and headless Chrome
                                     boot on `/` and `/play/chapter-01-kiroween?nointro=1` with 0 runtime/console/stage errors,
                                     live WebGL canvas + xterm mount, and `window.__game` / `window.__term` / `#dev-inspector` absent.
scripts/desktop/desktop-unit.mjs     Update static-route expectations (player routes only) and add unit tests for
                                     `verifyDistProdHygiene` (catching planted dev HTML, dev `_redirects`, `window.__game`,
                                     `#dev-inspector`, `ht-comix-draft`, and `Cargo.toml` `devtools` regressions) +
                                     `verify-live-url.mjs` pure helpers.
.kiro/powers/credits-ship/skills/ship/scripts/ship.mjs
                                     Add pre-build `node scripts/harness/play-browser.mjs --nointro` to `GATES` (full 0-death
                                     chapter playthrough on dev server before building) and switch post-deploy `play(url)` to
                                     `node scripts/desktop/verify-live-url.mjs --url <url>`; update `SKILL.md` to match.
```

## Flow

```
Local dev (`npm start` / `startPageServer()`)
  command === 'serve', import.meta.env.DEV === true
  -> All 17 pages served, `dev-only` HTML kept, `src/play/dev.ts` & `src/cinematic/preview.ts` loaded
  -> `F2`, `F8/F9/F10`, `?dev=1`, `?draft=1`, `?lab=1`, `?editor=1`, and `window.__*` active for all harnesses

Production build (`npm run build`)
  tsc -> vite build (command === 'build', import.meta.env.DEV === false)
    -> Only 10 player HTML inputs built; `strip-dev-html` removes `dev-only` blocks
    -> Dead `if (import.meta.env.DEV)` branches prune `src/play/dev.ts`, `sandbox/`, `storybook/`, `*-editor/`,
       `*-lab/`, `visual-lab*`, `stage-selfcheck.ts`, `cinematic/{preview,draft,editor-select}.ts`, `chapters/{draft,lab-config}.ts`
  -> `verify-desktop-bundle.mjs --dist-only` scans `dist/` and fails on any leaked file, route, chunk, or symbol

Tauri desktop (`npm run desktop:build` / `tauri-local.mjs` / `desktop-release.yml`)
  npm run build -> generate-tauri-steam.mjs + materializePlayStaticRoutes (/play/* & /manual only)
  -> verifyDesktopBundle (offline + prod hygiene + Cargo.toml no-devtools + ACH_* parity) -> Tauri bundler

Netlify deploy (`credits-ship` `ship.mjs preview` / `prod`)
  npm run quality -> generate-chapter.mjs --verify -> play-browser.mjs --nointro (dev server) -> npm run build
  -> netlify deploy --dir dist --no-build -> verify-live-url.mjs --url <deployUrl> (200 player, 404 dev, 0 console errors, no __* globals)
```

## Decisions

- **Single `src/play/dev.ts` boundary loaded under `if (import.meta.env.DEV)` (Req 2, 3, 4, 6).** Moving `mountDevInspector`, `mountVisualLab`, `F2`/`F8`/`F9`/`F10`, `exposePlayHooks`, `exposeLabHooks`, and `exposeStageEditorHooks` into `src/play/dev.ts` and dynamically importing it inside `if (import.meta.env.DEV)` in `runPlay()` before `armPlayClock` keeps dev boot order synchronous-before-run-start while letting Rollup prune the entire dev subgraph (`sandbox/`, `visual-lab*`, `play/lab.ts`, `chapters/lab-config.ts`, `chapters/validate-pack.ts`, `play/stage-editor*.ts`, `styles/dev-inspector.css`) in one place. *Rejected:* scattering `if (import.meta.env.DEV)` around static imports of modules with top-level `new Set(...)` or CSS side effects (e.g. `lab-config.ts` dragged 200 KB of `validate-pack.ts` into `dist/`).
- **Synchronous `if (import.meta.env.DEV) installStageDevHook(this)` in `ComicStage` (Req 2, 4, 6).** `src/renderer/stage-selfcheck.ts` is pure (zero top-level side effects), so a static import guarded by `if (import.meta.env.DEV)` is tree-shaken to 0 bytes in `vite build` while attaching `window.__stage` synchronously during `new ComicStage()` in dev — required because `visual-audit.mjs` runs Chrome under paused virtual time where microtasks from a background `void import(...)` could race the first `__vaStep` call. *Rejected:* async dynamic import inside `ComicStage` constructor.
- **Player-only `cinematic.html` fallback to `/comix.html` in prod (Req 1, 6).** In dev, `cinematic-page.ts` dynamically imports `cinematic/preview.ts` so `#menu`, `window.__cinematic`, `?t=`, `?draft=1`, and `?editor=1` stay unchanged for `comix-editor-smoke.mjs`, `audio-smoke.mjs`, and `visual-audit.mjs`. In prod, `cinematic-page.ts` plays only compiled `playable` manifests (`?play=intro` / `?play=outro`) and calls `location.replace('/comix.html')` when done or when `?play` is missing/invalid, so players (especially in full-screen Tauri without browser Back controls) never land on a studio menu or blank screen.
- **HTML comment markers (`<!-- dev-only:start -->...<!-- dev-only:end -->`) + clean `public/_redirects` (Req 1, 3, 5).** Stripping marked dev blocks in a `command === 'build'` `transformIndexHtml` plugin keeps `pages/{index,play,cinematic}.html` readable single sources of truth with zero duplicated HTML templates. Because Vite's dev server uses `playPaths()` and never reads `public/_redirects`, removing dev rewrites from `public/_redirects` directly has zero impact on `npm start`.
- **Exact forbidden-global list in `verifyDistProdHygiene` (Req 4, 7).** `verify-desktop-bundle.mjs` checks for the exact 18 forbidden dev/automation globals (`__game`, `__term`, `__editor`, `__menu`, `__hint`, `__manual`, `__map`, `__laptopOverlay`, `__lab`, `__stageEditor`, `__stage`, `__cinematic`, `__storybook`, `__chapterEditor`, `__comixEditor`, `__terminalLab`, `__laptop`, `__audioLab`) plus forbidden dev storage keys, selectors, filenames, and routes, avoiding false positives on legitimate Tauri IPC (`__TAURI_INTERNALS__`) and the Laptop item's sandboxed Worker loop-guard internals (`self.__lg`, `self.__fmt`, `self.__send` in `src/laptop/runtime/bridge.ts`).
- **Pre-build full playthrough + post-deploy `verify-live-url.mjs` in `credits-ship` (Req 4, 7).** Because `window.__term` and `window.__game` are absent on deployed Netlify URLs, `ship.mjs` runs `play-browser.mjs --nointro` pre-build in `GATES` (proving full 0-death browser gameplay) and runs `verify-live-url.mjs --url <url>` after preview and production uploads (proving live routing, 404s on dev paths, WebGL + xterm boot, and absence of dev hooks on the CDN).

## Layers and gates

- **Layer rules (`scripts/quality/check-layers.mjs`):** Unchanged. `src/play/dev.ts` sits in `play/`, whose allowed imports (`chapters/`, `contracts/`, `game/`, `renderer/`, `sandbox/`, `ui/`, etc.) already cover every module moved from `input.ts` and `loop.ts`.
- **Dead-code & cycle gates (`check-deadcode.mjs`, `check-cycles.mjs`):** `check-deadcode.mjs` already traces dynamic `import('./...')` expressions and stylesheet basenames (`dev-inspector.css` in `src/play/dev.ts`), and `pages/*.html` on disk remain entry roots for static reachability of all dev editors/labs/storybook in source. Zero cycles introduced.
- **Team ownership (`check-agents.mjs`):** Unchanged. `lead-dev` owns `src/play/**` and `src/styles/**`; `scripts/desktop/*` and `.kiro/powers/*` are `INFRA`.
- **Asset fingerprint (`npm run quality:fingerprint`):** Unchanged (byte-identical; zero `src/procgen/` or shader math edits).
- **Gates:** `npm run quality`, `npm run test`, `npm run build`, `npm run desktop:generate`, `npm run desktop:verify`, `npm run desktop:test`, `node .kiro/powers/credits-ship/skills/ship/scripts/ship.mjs --selftest`, `node scripts/harness/play-browser.mjs --nointro`, and dev smoke checks (`editor-smoke.mjs`, `comix-editor-smoke.mjs`, `terminal-lab-smoke.mjs`, `laptop-lab-smoke.mjs`, `audio-lab-smoke.mjs`).
