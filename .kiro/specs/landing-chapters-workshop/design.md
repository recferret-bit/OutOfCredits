# Landing current chapter and workshop: design

Status: see requirements.md

## Pieces

```
pages/chapters.html                   Reworked into a hub tab entry: <header id="hub-header">, <main class="hub-shell"> with <h1 id="main-heading">Current Chapter</h1>, #selected-issue-subtitle, #level-grid, #level-dossier, and <script type="module" src="/src/hub/app.ts">
pages/workshop.html                   New hub tab entry: <header id="hub-header">, <main class="hub-shell"> with <h1 id="main-heading">Workshop</h1>, #scrap-counter-pill, #metagame-summary, #workshop-rack, 2-tab .binder-panel (#tab-grimoire, #tab-bestiary, #binder-content), and <script type="module" src="/src/hub/app.ts">
pages/index.html, pages/dev.html      Update #entry-doors and developer jump pills: sector links -> /chapters.html, Workshop / Grimoire / Dossier links -> /workshop.html and /workshop.html?tab=bestiary
vite.config.ts                        hub-render-blocking matches chapters.html and workshop.html; build.rollupOptions.input adds workshop: pages('workshop.html')
src/hub/tabs.ts                       HubTabId += 'chapters' | 'workshop'; TAB_PATHS adds /chapters.html and /workshop.html; hubItems() replaces 'Chapters & Workshop' link with 'Current Chapter' and 'Workshop' tabs
src/hub/boot.ts                       HUB_BED maps chapters: 'title' and workshop: 'title' so all 6 tabs keep music/title_theme
src/hub/router.ts                     MOUNT adds chapters and workshop; resolveHubTarget() maps same-origin hub URLs with query/hash and redirects legacy /chapters.html params (?tab=achievements -> /achievements.html, ?tab=grimoire|bestiary or #metagame-deck -> /workshop.html); go() and popstate preserve query/hash and re-mount on same-tab query changes
src/hub/app.ts                        Applies resolveHubTarget(location) before boot/mount so direct legacy /chapters.html?tab=... URLs land on the right tab
src/hub/focus.ts                      Shared captureActiveFocusSelector() and restoreActiveFocus() for Current Chapter and Workshop redraws
src/hub/page-chapters.ts              Current Chapter mount(): resolves playable chapter from CHAPTER_MANIFESTS (no hardcoded IDs), renders #level-grid + #level-dossier, syncs ?level= / chaos=1 via replaceState, registers refreshOnSaveChange
src/hub/chapters-dossier.ts           Renders sector cards (#level-grid) and live dossier (#level-dossier, #dossier-chaos, #deploy-fast-btn, Level 1 intro link, comix strip) with el() from src/hub/dom.ts
src/hub/page-workshop.ts              Workshop mount(): renders #scrap-counter-pill, #metagame-summary, #workshop-rack (RIG_PERKS + ACH_BASHRC_ARTISAN Steam/AppBus forwarding), wires 2-tab binder, syncs ?tab=bestiary via replaceState, registers refreshOnSaveChange
src/hub/workshop-binder.ts            Renders Command Grimoire (#tab-grimoire) and Hardware Spirit & Malware Dossier (#tab-bestiary) into #binder-content with el() from src/hub/dom.ts (no duplicate Achievements sub-tab)
src/pages/chapters-*.ts               Deleted (6 files: chapters-page.ts, chapters-page-model.ts, chapters-issue-rack.ts, chapters-level-grid.ts, chapters-workshop.ts, chapters-binder.ts); manual-page.ts stays in src/pages/
src/styles/hub.css                    Remove dead .issue-rack / .issue-tab / .issue-badge / .issue-status selectors; style .workshop-summary if needed
scripts/desktop/verify-desktop-bundle.mjs, scripts/desktop/desktop-unit.mjs   Add workshop.html to required offline dist pages
scripts/harness/hub-unit.mjs          Extend unit checks for 7 header items (5 tab items + Home) and resolveHubTarget() deep-link/legacy-redirect rules
scripts/desktop/landing-tabs-check.mjs, scripts/desktop/landing-smoke.mjs     Verify 6 hub pages, shared header, instant switching across all 6 tabs + query deep links, Current Chapter without #issue-rack, Workshop perks + ACH_BASHRC_ARTISAN + 2-tab binder
scripts/harness/audio-smoke.mjs       Verify /chapters.html and /workshop.html keep music/title_theme and emit menu_move / perk outcome SFX
scripts/harness/visual/screens.json   Add chapters and workshop hub screens and card selectors
.kiro/steering/{architecture,structure,tech,glossary}.md, AGENTS.md, CLAUDE.md   Sync landing tab documentation
```

All files stay well under 600 lines and all functions under 130 lines, with zero `innerHTML` and zero duplicated helpers.

## How pages load and route

1. **Six static Vite HTML entries, one shared `src/hub/app.ts` entry.** Direct loads of `/`, `/desktop.html`, `/achievements.html`, `/comix.html`, `/chapters.html`, and `/workshop.html` all render `<header id="hub-header">` synchronously (`blocking="render"` in `vite.config.ts`), mount the shared Steam waitlist `<dialog>`, start `'title'` page audio once (`bootHubPage`), and run `startHubRouter`.
2. **Query/hash-aware instant tab switching (`resolveHubTarget`).**
   - `resolveHubTarget(url)` returns `{ tab, search, hash }` for same-origin hub paths:
     - Excludes pure in-page hash links (`#main-heading`, same pathname+search with hash) so skip links and local anchors behave natively.
     - Excludes `/?...` on `/` so `/?wishlist=1` and play query redirects in `index.html` keep their existing behavior.
     - Maps legacy `/chapters.html` parameters: `?tab=achievements` -> `{ tab: 'achievements', search: '', hash: '' }`; `?tab=grimoire`, `?tab=bestiary`, or `#metagame-deck` -> `{ tab: 'workshop', search: tab === 'bestiary' ? '?tab=bestiary' : '', hash: ... }`.
   - When `go(target, push)` switches to another tab, it swaps `<main>` and `footer.hub-footer-wrap` from the cached `DOMParser` document, updates `history.pushState` with `${TAB_PATHS[target.tab]}${target.search}${target.hash}`, marks the active header tab, scrolls to `target.hash` (or `(0, 0)`), and calls `MOUNT[target.tab]()`, which reads `location.search` directly. When `target.tab === current` with a changed `search`/`hash`, `go` updates history and re-runs `MOUNT[current]()` in place.
   - On initial load, if `resolveHubTarget(location)` redirects a legacy `/chapters.html?...` URL to `achievements` or `workshop`, `startHubRouter` replaces the URL and swaps in the target tab's `<main>`.

## Current Chapter and Workshop views

- **Current Chapter (`src/hub/page-chapters.ts`, `src/hub/chapters-dossier.ts`):**
  - Selects `CHAPTER_MANIFESTS.find((c) => c.status === 'playable' && c.id === params.get('chapter')) ?? CHAPTER_MANIFESTS.find((c) => c.status === 'playable') ?? CHAPTER_MANIFESTS[0]` (declarative, zero chapter/level IDs in code).
  - Selects `chapter.levels.find((l) => l.id === params.get('level')) ?? chapter.levels[0]`.
  - Keeps `/chapters.html` clean when opened without query parameters; calls `history.replaceState` with `?level=<id>` (and `chaos=1` when checked) when the user picks a sector card or toggles `#dossier-chaos` (or when preserving an incoming `?level=` / `?chaos=1` deep link).
  - Clicks on `.level-card` and `#dossier-chaos` automatically emit `pointer` -> `sfx/menu_move` through `startPageAudio`'s capture listener in `src/audio/page.ts`.
- **Workshop (`src/hub/page-workshop.ts`, `src/hub/workshop-binder.ts`):**
  - Displays Silicon Scrap in `#scrap-counter-pill`, summary counts in `#metagame-summary`, `~/.bashrc` perks in `#workshop-rack`, and the two-tab binder (`#tab-grimoire`, `#tab-bestiary`) in `#binder-content`.
  - `.perk-action-btn` is in `SILENT_POINTER_IDS` (`src/audio/page.ts`), and its click handler emits `{ kind: 'kernel', event }` on `hubBus()` (plus `forwardSteamAchievement`) when unlocking `ACH_BASHRC_ARTISAN`, or `{ kind: 'command', result: res.ok ? 'ok' : 'fail' }` otherwise.
  - Binder sub-tab state defaults to `'grimoire'` (`?tab=bestiary` selects `'bestiary'`) and syncs `/workshop.html` vs `/workshop.html?tab=bestiary` via `history.replaceState`.

## Decisions

- **Move chapter/workshop view modules into `src/hub/` and delete `src/pages/chapters-*.ts`.** `src/hub/` already owns every landing tab (`page-desktop.ts`, `page-achievements.ts`, `page-comix.ts`) and builds DOM with `el()` (`src/hub/dom.ts`), avoiding any `ui/` import or `check-layers.mjs` relaxation while keeping `check-deadcode.mjs` at zero unreachable modules. (Follows Q1–Q3.)
- **Two HTML entry files (`pages/chapters.html`, `pages/workshop.html`) sharing `src/hub/app.ts`.** Matches `desktop.html`, `achievements.html`, and `comix.html` (`landing-tabs`), so direct loads, static Tauri bundles, and instant `router.ts` swaps all work identically without server rewrites. (Follows Q1, Q5.)
- **Keep `HUB_BED` on `'title'` for all six tabs.** Avoids restarting or crossfading music on tab clicks, while `src/audio/page.ts` pointer/bus wiring supplies `menu_move`, `cmd_ok`/`cmd_fail`, and `achievement` SFX with zero edits to `src/audio/`. (Follows Q4.)
- **Resolve legacy `/chapters.html` deep links in `resolveHubTarget()`.** Preserves old bookmarks (`?tab=achievements`, `?tab=bestiary`, `#metagame-deck`) after dropping the duplicate Achievements binder sub-tab and splitting Workshop into `/workshop.html`. (Follows Q3, Q5.)

## Layers and gates

- **Layer gate (`scripts/quality/check-layers.mjs`):** Unchanged. `src/hub/` already imports `contracts/`, `chapters/`, `cinematic/catalog`, and `audio/`.
- **New HTML footprint (`pages/workshop.html`) & `vite.config.ts`:** Named here and in `requirements.md`; created only after `Status: approved`. `check-root.mjs` stays unchanged (`pages/workshop.html` lives inside `pages/`).
- **Declarative gate (`npm run quality:declarative`):** Zero chapter or level IDs in `src/`.
- **Asset fingerprint (`npm run quality:fingerprint`):** Unchanged (no `procgen`/`shaders` edits).
- **Team ownership (`npm run quality:agents`):** `src/hub/`, `src/pages/`, `src/styles/`, `scripts/harness/hub-unit.mjs`, `scripts/harness/visual/`, and docs belong to `lead-dev`; `pages/`, `vite.config.ts`, `scripts/desktop/`, and `scripts/harness/audio-smoke.mjs` are edited in this main user session.
