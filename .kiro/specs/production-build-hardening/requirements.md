# Production build hardening: requirements

Status: done (requirements, design, tasks approved by the user 2026-11-28: "i approve"; all tasks ticked 2026-11-28)

Capability: Ensure production builds (`npm run build`, Netlify web deploys via `credits-ship`, and Tauri desktop/offline bundles via `scripts/desktop/`) contain only player-facing pages, assets, routes, and runtime code, excluding `/dev.html` and all internal studios, labs, storybooks, draft/lab session hooks, in-game cheat/debug panels, and `window.__*` automation globals so internal tools and cheat surfaces cannot be accessed or abused in shipped builds, while preserving the full developer workflow under `npm start`.

## Requirements

1. **Production HTML entry exclusion & player-only `cinematic.html`:** WHEN `npm run build` runs in production mode, THE SYSTEM SHALL exclude the 7 internal HTML entry pages (`dev.html`, `storybook.html`, `chapter-editor.html`, `comix-editor.html`, `terminal-lab.html`, `laptop-lab.html`, `audio-lab.html`) from `dist/`, AND SHALL build `cinematic.html` as a clean player-only Comix viewer (stripping the Declarative Comix Studio menu overlay, the `/comix-editor` link, `?draft=1`, `?editor=1`, and interactive editor selection/drag controls) so `/comix.html` Intro/Outro Watch links continue to work with zero studio or editor code.
2. **Zero dev/internal TypeScript or CSS modules in production assets:** WHEN `npm run build` bundles `dist/assets/`, THE SYSTEM SHALL ensure no internal/dev modules (`src/sandbox/`, `src/storybook/`, `src/chapter-editor/`, `src/comix-editor/`, `src/terminal-lab/`, `src/audio-lab/`, `src/laptop/lab/`, `src/play/lab.ts`, `src/play/stage-editor*.ts`, `src/chapters/draft.ts`, `src/chapters/lab-config.ts`, `src/cinematic/draft.ts`, `src/cinematic/editor-select.ts`, `src/ui/visual-lab*.ts`, editor workstation CSS/chrome, or editor API code) are included in any emitted JS or CSS asset.
3. **Compile-time stripping of `/play` debug & cheat surfaces:** WHEN `npm run build` compiles the `/play` entry (`pages/play.html` and `src/play/**`), THE SYSTEM SHALL strip at compile time (`import.meta.env.DEV` and build-time HTML transform) the F2 Dev Inspector (`#sandbox-toggle-btn`, `#dev-inspector`, `F2` binding, `mountPlayDev`, `?dev=1`), unsaved draft injection (`?draft=1` `localStorage` pack loading), Terminal Lab mode (`?lab=1`), Chapter Editor Stage Studio mode (`?editor=1`), and the Visual Shader Lab (`F8`/`F9`/`F10` shortcuts and `mountVisualLab` / shader dock sliders while retaining default shader/renderer visuals).
4. **Compile-time stripping of `window.__*` globals & live-URL preview adjustment:** WHEN `npm run build` builds for web or Tauri desktop, THE SYSTEM SHALL strip all `window.__*` automation/debug globals (`window.__game`, `window.__term`, `window.__editor`, `window.__menu`, `window.__hint`, `window.__manual`, `window.__map`, `window.__laptopOverlay`, `window.__lab`, `window.__stageEditor`, `window.__stage`, `window.__cinematic`, `window.__storybook`, `window.__chapterEditor`, `window.__comixEditor`, `window.__terminalLab`, `window.__laptop`, `window.__audioLab`), AND `credits-ship` (`ship.mjs`) SHALL run the full headless 0-death playthrough (`play-browser.mjs`) pre-build against the dev server and verify production HTTP/boot/console health plus bundle hygiene against the deployed Netlify URL.
5. **Clean player links, redirects, Tauri static routes & WebView hardening:** WHEN building for production web or Tauri desktop, THE SYSTEM SHALL omit the `/dev.html` Creator Studios door card and dev route redirects (`/editor`, `/comix-editor`, `/terminal-lab`, `/laptop-lab`, `?dev=`) from `dist/index.html`, omit all dev/editor/lab rewrite rules from `dist/_redirects`, omit all `/editor`, `/comix-editor`, `/terminal-lab`, and `/laptop-lab` static routes from `materializePlayStaticRoutes` (`scripts/desktop/generate-tauri-steam.mjs`), and ensure Tauri release builds ship without WebView DevTools enabled (`devtools` feature omitted in `Cargo.toml`).
6. **Preserved local dev mode & verification harnesses:** WHILE running under `npm start` / Vite dev server (`startPageServer()`), THE SYSTEM SHALL keep `/dev.html`, all studios/labs/storybooks, `?dev=1` / `?draft=1` / `?lab=1` / `?editor=1`, `F2` / `F8` / `F9` / `F10`, and `window.__*` harness globals fully functional so `npm run quality`, `npm run test`, `play-browser.mjs`, `visual-audit.mjs`, and all editor/lab smoke tests pass unchanged.
7. **Deterministic production bundle hygiene gate:** WHEN `npm run build`, `npm run desktop:verify`, or `credits-ship` executes, THE SYSTEM SHALL run a deterministic production-bundle hygiene verifier asserting that `dist/` contains all required player HTML pages, zero excluded dev HTML pages or static dev route folders, zero dev/editor/lab rewrite rules in `_redirects`, zero bundled dev/cheat chunks or forbidden dev/global symbols in `dist/assets/`, and zero external CDN references.

## Out of scope

- Removing or refactoring dev-only tools (`pages/dev.html`, `src/chapter-editor/`, `src/comix-editor/`, `src/terminal-lab/`, `src/laptop/lab/`, `src/audio-lab/`, `src/storybook/`, `src/sandbox/`) from source or `npm start` development workflows.
- Obfuscating or encrypting shipped player JavaScript/chapter data beyond standard Vite/Rollup minification and dead-code tree-shaking.
- Adding Steam Workshop modding support or post-Kiroween Chapter 2+ content.
- Changing gameplay mechanics, level specs (`chapters/`), comix specs (`comix/`), or asset geometry/shader fingerprints (`npm run quality:fingerprint`).

## Decisions

- **Q:** Which HTML pages should be excluded from production builds (web dist/ and Tauri desktop)?
  **A (user, 2026-11-28):** Exclude all 7 internal pages (dev, storybook, chapter-editor, comix-editor, terminal-lab, laptop-lab, audio-lab); keep cinematic.html as a clean player-only Comix viewer (stripping Studio menu, /comix-editor link, ?draft=1 & ?editor=1) — preserves /comix.html Intro/Outro Watch buttons with zero editor/studio code.
- **Q:** How should in-game debug and cheat surfaces on /play (F2 Dev Inspector, ?dev=1, ?draft=1, ?lab=1, ?editor=1, and F8/F9/F10 Visual Shader Lab) be handled in production builds?
  **A (user, 2026-11-28):** Compile-time strip ALL of them in production (F2 cheat inspector, ?dev=1, ?draft=1 localStorage pack override, ?lab=1, ?editor=1 stage studio, and F8/F9/F10 shader lab) — eliminates every cheat, localStorage injection, and dev module from prod JS while keeping all of them in npm start.
- **Q:** How should window.__* automation/debug globals (window.__game, window.__term, window.__stage, window.__laptopOverlay, window.__cinematic) be handled in production builds?
  **A (user, 2026-11-28):** Strip ALL window.__* globals in production builds (web & Tauri), and update credits-ship live-URL check to verify prod HTTP/boot/bundle health while full 0-death playthrough runs pre-build — completely closes DevTools console cheating (e.g. window.__game.completeLaptopTasks()) everywhere.
- **Q:** How should the "/dev.html" Creator Studios door card on pages/index.html (and dev route redirects in index.html, public/_redirects, and Tauri static routes) be handled?
  **A (user, 2026-11-28):** Omit the /dev.html door card and dev redirects in production builds (kept in npm start dev mode), and strip all dev/editor/lab rewrites & static routes from prod _redirects and Tauri dist/ — zero dead links or dev routes in prod while keeping convenient Home links during local dev.
- **Q:** How should production builds and verification gates enforce that zero internal/dev code ships?
  **A (user, 2026-11-28):** Make npm run build strip dev pages/code by default, and add a deterministic prod-bundle hygiene check (used by both desktop:verify and web build/ship gates) asserting zero dev HTML/routes, zero dev chunks, and zero forbidden dev symbols in dist/ — protects both Netlify web deploys and Tauri installers automatically.

## Open questions

(none)

## Verification

| Requirement | Gate |
|---|---|
| 1, 2, 3, 4, 5, 7 | `npm run build` (runs production hygiene check over `dist/`), `npm run desktop:verify`, `npm run desktop:test` (`desktop-unit.mjs`, `landing-smoke.mjs` against prod preview/build) |
| 4 | `node .kiro/powers/credits-ship/skills/ship/scripts/ship.mjs --selftest` and `ship.mjs preview --dry-run` |
| 5 | `node scripts/desktop/generate-tauri-steam.mjs --check` & `npm run desktop:build -- --dry-run` |
| 6 | `npm run quality`, `npm run test`, `node scripts/harness/play-browser.mjs --nointro`, `node scripts/harness/editor-smoke.mjs`, `node scripts/harness/terminal-lab-smoke.mjs`, `node scripts/harness/laptop-lab-smoke.mjs`, `node scripts/harness/audio-lab-smoke.mjs` |
