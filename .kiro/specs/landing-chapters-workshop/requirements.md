# Landing current chapter and workshop: requirements

Status: done (requirements, design, and tasks approved by the user 2026-11-28; all tasks done 2026-11-28)

Capability: Turn the standalone `/chapters.html` page (`Chapters & Workshop`) into two first-class landing tabs — `Current Chapter` (`/chapters.html`) and `Workshop` (`/workshop.html`) — sharing the landing header (`src/hub/nav.ts`), waitlist dialog, `'title'` music bed, and instant in-page tab router (`src/hub/router.ts`), just like `Desktop Builds`, `Achievements`, and `Comix`. `Current Chapter` focuses directly on the playable chapter's sector grid and level dossier (without a multi-chapter issue rack), and `Workshop` houses Silicon Scrap `~/.bashrc` Rig Perks plus the Command Grimoire and Malware Dossier binder (without duplicating the sibling `Achievements` tab).

## Requirements

### Shared header, tabs, and audio

1. THE SYSTEM SHALL render one shared header from `src/hub/nav.ts` across all six landing tab pages (`/`, `/desktop.html`, `/achievements.html`, `/comix.html`, `/chapters.html`, and `/workshop.html`) with the items `Play Free Demo`, `Steam Coming Soon`, `Desktop Builds`, `Achievements`, `Comix`, `Current Chapter`, and `Workshop` (replacing the standalone `Chapters & Workshop` link). (Q1)
2. WHILE `/chapters.html` or `/workshop.html` is open, THE SYSTEM SHALL mark its own header tab with `aria-current="page"` and the `.active` class, render the skip link targeting `#main-heading`, and mount the shared Steam waitlist dialog (`src/hub/waitlist-dialog.ts`) so `Steam Coming Soon` opens it in place without navigating. (Q1)
3. WHILE the user views or switches between any of the six landing tabs (including `Current Chapter` and `Workshop`), THE SYSTEM SHALL keep the shared `'title'` music surface (`music/title_theme`) playing without restarting or crossfading to `level-select`, and SHALL keep `F11` fullscreen toggling active via `src/hub/app.ts`. (Q4)

### Instant in-page routing and deep links

4. WHEN a landing page is shown, THE SYSTEM SHALL preload all six hub tab documents in the background, and WHEN a plain click activates a same-origin link to any hub tab (`/`, `/desktop.html`, `/achievements.html`, `/comix.html`, `/chapters.html`, `/workshop.html`), including links carrying query parameters (`?chapter=`, `?level=`, `?chaos=1`, `?tab=`) or a hash (`#...`), except `/?wishlist=1`, THE SYSTEM SHALL swap `<main>` and `footer.hub-footer-wrap` in the same document without a full page reload, update `location` (`pathname`, `search`, `hash`) and `document.title`, mount the target tab, and support browser Back and Forward (`popstate`). (Q1, Q5)
5. WHEN `/chapters.html` is opened or navigated to with legacy Workshop/Achievements parameters (`?tab=achievements`, `?tab=grimoire`, `?tab=bestiary`, or `#metagame-deck`), THE SYSTEM SHALL route `?tab=achievements` to `/achievements.html` and route `?tab=grimoire`, `?tab=bestiary`, or `#metagame-deck` to `/workshop.html` (preserving `?tab=bestiary` when present). (Q3, Q5)
6. WHEN the player confirms `Back to main menu` in the in-game Esc menu (`src/play/menu.ts`) or clicks `Chapters` in the play masthead (`src/play/boot.ts`) or `Chapters & Levels` in `/manual.html`, THE SYSTEM SHALL navigate to `/chapters.html` (opening the `Current Chapter` landing tab). (Q5)

### Current Chapter tab (`/chapters.html`)

7. WHEN `/chapters.html` opens, THE SYSTEM SHALL display the first playable chapter from `CHAPTER_MANIFESTS` (or a `chapter` query match when playable, naming zero chapter or level IDs in code) with `<h1 id="main-heading">Current Chapter</h1>`, chapter summary metadata, the sector grid (`#level-grid`), and the live sector dossier (`#level-dossier`: personal best record, directory/room/mechanic/ally/boss metadata, teaches and threats chips, `Chaos Contract` checkbox `#dossier-chaos`, `Deploy To Level` button `#deploy-fast-btn`, Level 1 `With Cinematic Intro` link, and chapter comix page strip). (Q2)
8. THE `/chapters.html` page SHALL NOT render a multi-chapter issue-rack selector (`#issue-rack`), Rig Perks (`#workshop-rack`), or the Grimoire/Dossier/Achievements binder (`#binder-content`). (Q1, Q2)
9. WHEN the player selects a sector card or toggles `#dossier-chaos` on `/chapters.html`, THE SYSTEM SHALL update `#level-grid`, `#level-dossier`, and the URL query (`?level=<id>` and optional `chaos=1`) via `history.replaceState` on `/chapters.html`, emit `sfx/menu_move` through the hub `AppBus`, preserve keyboard focus across redraws, and refresh when save storage changes. (Q2, Q5)

### Workshop tab (`/workshop.html`)

10. WHEN `/workshop.html` opens, THE SYSTEM SHALL display `<h1 id="main-heading">Workshop</h1>`, Silicon Scrap and metagame telemetry (`#scrap-counter-pill`, `#metagame-summary`), the `~/.bashrc` Rig Perks grid (`#workshop-rack`), and a two-tab reference binder (`#tab-grimoire` for `De-Vibed Command Grimoire` and `#tab-bestiary` for `Hardware Spirit & Malware Dossier` inside `#binder-content`). (Q1, Q3)
11. THE `/workshop.html` page SHALL NOT render a `Local Achievements` binder sub-tab or duplicate save export/import buttons, leaving trophies and portable save bundles exclusively on `/achievements.html`. (Q3)
12. WHEN the player installs or toggles a `~/.bashrc` Rig Perk on `/workshop.html`, THE SYSTEM SHALL update `readMetagame()`, forward any newly unlocked achievement (`ACH_BASHRC_ARTISAN`) to the Tauri Steam bridge and hub `AppBus`, emit command/achievement SFX on the hub `AppBus`, preserve keyboard focus across redraws, and refresh when save storage changes; WHEN the player switches between `#tab-grimoire` and `#tab-bestiary`, THE SYSTEM SHALL sync `?tab=bestiary` on `/workshop.html` via `history.replaceState`. (Q3, Q5)

### Cross-page links, bundling, and verification gates

13. THE Home page (`pages/index.html` `#entry-doors`) and Developer page (`pages/dev.html`) SHALL link sector-selection actions to `/chapters.html` and Rig Workshop / Grimoire / Dossier actions to `/workshop.html` (e.g., `/workshop.html` and `/workshop.html?tab=bestiary`). (Q1, Q5)
14. THE Vite build (`vite.config.ts`, including `hub-render-blocking` and `rollupOptions.input`), offline desktop bundle verifier (`scripts/desktop/verify-desktop-bundle.mjs`), and desktop unit suite (`scripts/desktop/desktop-unit.mjs`) SHALL include `workshop.html` alongside `chapters.html` with zero external CDN URLs. (Q1)
15. THE automated test and visual-audit suites SHALL verify the new six-tab landing: `hub-unit.mjs` (7 header items, 5 `kind: 'tab'` entries + Home), `landing-smoke.mjs` (shared header on all 6 pages, instant in-page switching across all 6 tabs and deep links, `Current Chapter` without `#issue-rack`, `Workshop` perks + `ACH_BASHRC_ARTISAN` bridge + 2-tab binder without duplicate Achievements), `audio-smoke.mjs` (`title_theme` across `chapters.html` and `workshop.html`, level/chaos/perk/binder SFX), and `scripts/harness/visual/screens.json` (`chapters` and `workshop` hub screens at all 4 sizes). (Q1–Q5)

## Out of scope

- Trimming other existing sections on Home (`pages/index.html`).
- Adding Chapters 2–5 playable content (Kiroween ships one chapter; locked roadmap tiles stay on `/comix.html`).
- Changing the in-game Motherboard Map (`#chapter-map-dialog`), standalone `/comic.html` reader header, or standalone `/manual.html` book layout.
- Updating `docs/qa/baselines/` PNGs without human approval (`--update` is user-only).

## Decisions

- **Q1:** How should Current Chapter and Workshop appear in the landing navigation?
  **A (user, 2026-11-28):** Two separate header tabs — `Current Chapter` (`/chapters.html`) and `Workshop` (`/workshop.html`), giving each a focused tab like `Comix` and `Achievements` while adding one header button.
- **Q2:** What should the Current Chapter view show for chapter selection?
  **A (user, 2026-11-28):** Current playable chapter only (11-sector grid + level dossier, no chapter picker rack), avoiding a redundant 1-card picker since `Comix` already shows the chapter roadmap.
- **Q3:** What content should Workshop include now that Achievements has its own landing tab?
  **A (user, 2026-11-28):** Rig Perks (`~/.bashrc`) + Command Grimoire + Malware Dossier only, dropping the duplicate Achievements binder sub-tab since `Achievements` is already a sibling header tab.
- **Q4:** Which music bed should play when viewing Current Chapter / Workshop on the landing?
  **A (user, 2026-11-28):** Keep the shared `'title'` music bed across all landing tabs, so clicking between tabs never restarts or crossfades music.
- **Q5:** How should URLs, deep links, and in-game 'Back to main menu' behave?
  **A (user, 2026-11-28):** Keep `/chapters.html` as the `Current Chapter` tab URL and `/workshop.html` as the `Workshop` tab URL, with instant in-page switching on `?level=` / `?tab=` deep links, keeping Esc `'Back to main menu'` on sector select.

## Open questions

## Verification

- Req 1–6: `node scripts/harness/hub-unit.mjs`, `node scripts/desktop/landing-smoke.mjs`, `node scripts/harness/audio-smoke.mjs`.
- Req 7–9: `node scripts/desktop/landing-smoke.mjs`, `node scripts/harness/audio-smoke.mjs`, `npm run quality:declarative`.
- Req 10–12: `node scripts/desktop/landing-smoke.mjs` (perk purchase -> `ACH_BASHRC_ARTISAN` IPC, 2 binder tabs, no duplicate export/import), `node scripts/harness/audio-smoke.mjs`.
- Req 13–15: `npm run quality`, `npm run build`, `npm run desktop:test`, `npm run desktop:verify`, `node scripts/harness/visual-audit.mjs --selftest`.
