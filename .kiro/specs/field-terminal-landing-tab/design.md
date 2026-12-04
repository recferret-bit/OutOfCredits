# Field Terminal landing tab: design

Status: see requirements.md

## Pieces

- `pages/index.html` — Home keeps the marketing view in `#home-marketing` and adds `#field-terminal` / `#manual-mount` in the same `<main>`. An early script sends `/manual` to `/?terminal=1`.
- `pages/manual.html` — a redirect document. `/manual`, `/manual/`, and `/manual.html` land on `/?terminal=1`, keeping `page`, `cmd`, `q`, and the hash.
- `src/hub/tabs.ts` — Field Terminal href is `/?terminal=1`. `isTerminalView` is true when `terminal`, `page`, `cmd`, or `q` is set. `terminalClickSearch` keeps an open spread when the header item is clicked again.
- `src/hub/nav.ts` — the brand is current on the marketing view. Field Terminal is current on the book view.
- `src/hub/router.ts` — a plain click on `/?terminal=1` (and `page` / `cmd` / `q` on `/`) stays in the landing document. `/?wishlist=1` still does a normal navigation.
- `src/hub/home-view.ts` — shows one Home view, hides the parody footer on the book, moves `#main-heading`, and mounts the book. Leaving Home clears it.
- `src/hub/boot.ts` — `setHubDispose` runs that cleanup from `clearRefresh`.
- `src/ui/manual-landing.ts` — locked card or the book. Page turns call `history.replaceState` on `/` and emit sounds through a callback. The hub passes `hubBus()`, so the title theme is unchanged.
- `src/styles/landing.css` — the book view tightens the header and gives the book the space under it.
- `scripts/quality/check-layers.mjs` — `hub/` may import `ui/` so the landing can mount the book. Hub still does not import `three`.

## Decisions

- **One Home document, two views.** The book is not a seventh fetched tab. The router already preloads `/`. A click swaps to that document if needed, then `showHomeView` toggles the two blocks that were already in it.
- **`/?terminal=1` is the book view.** `page`, `cmd`, and `q` also open it, so a spread link does not fall back to the hero. The marketing view is `/` with none of those keys. `/?wishlist=1` is unchanged.
- **The book stays in `ui/`.** `hub/` cannot import `game/`. `src/ui/manual-landing.ts` owns the card and the book. Hub only calls it and forwards the landing bus. That is why `check-layers.mjs` allows `hub/` → `ui/`.
- **Title theme.** The landing never calls `startPageAudio('manual')`. Page turns and search dismissals emit on the hub bus. Pointer ids that already stay silent (`mb-corner-right`, `mb-tab-btn`, and the rest) still do, so a click does not double-play.

## Layers and gates

`hub/` may import `ui/` in addition to contracts, chapters, `cinematic/catalog`, and audio. No new page, route, or vocabulary. `pages/manual.html` stays in the Vite input and the desktop bundle as the redirect. In-game F1 is untouched.
