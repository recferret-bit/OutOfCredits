# Field Terminal landing tab: requirements

Status: approved (requirements approved by the user 2026-12-04; the user told the agent to write the design and build)

Capability: Field Terminal on the landing is a separate page (`/manual.html`) with its own header. Clicking it leaves the landing, and that page then loads the book. The user wants Field Terminal to be part of Home: two views in one document, the title theme staying put, the book locked until it is earned, and `/manual.html` only redirecting there.

## Requirements

### Two views in the Home document

1. THE Home page (`/`, `pages/index.html`) SHALL contain both views in the document from the start: the marketing view (hero, funnel, edition comparison, thesis, FAQ, and the parody footer) and the Field Terminal view (`#manual-mount`). Showing one SHALL hide the other. THE SYSTEM SHALL NOT fetch a separate Field Terminal document to show the book. (Q1, Q4, Q5)
2. WHEN the address is `/` with none of `terminal`, `page`, `cmd`, or `q` set, THE SYSTEM SHALL show the marketing view. The brand link SHALL be the current header item (`aria-current="page"` on the brand, not on Field Terminal). `/?wishlist=1` SHALL keep this view and SHALL still open the Steam waitlist dialog. (Q4, Q5)
3. WHEN the address on `/` has `terminal`, `page`, `cmd`, or `q` set, THE SYSTEM SHALL hide the marketing view and the parody footer and show Field Terminal. The Field Terminal header item SHALL be the current one (`.active` and `aria-current="page"`). The brand SHALL NOT be marked current. The visible view SHALL expose `#main-heading` for the skip link. (Q5)
4. WHEN Field Terminal is clicked on any landing tab (Home, Desktop Builds, Achievements, Comix, Current Chapter, Workshop), including a modified click that the browser should handle itself, a plain left click SHALL switch to the Field Terminal view in the same document without a full page load, set the address to `/?terminal=1` (keeping `page`, `cmd`, and `q` when they are already set), and support Back and Forward. IF the Home document is not fetched yet or the fetch fails, THE SYSTEM SHALL wait for it or fall back to a normal navigation, as it does for the other tabs. (Q1, Q4, Q5)
5. WHEN the brand link is clicked, or Back to Home on the locked card is clicked, THE SYSTEM SHALL show the marketing view and set the address to `/` with `terminal`, `page`, `cmd`, and `q` removed. (Q5)

### Address, deep links, and the old page

6. WHEN a visitor opens `/manual`, `/manual/`, or `/manual.html`, THE SYSTEM SHALL land on the Home Field Terminal view, preserving `page`, `cmd`, `q`, and the hash. `?page=` and `?cmd=` SHALL open that spread. `?q=` SHALL open that search. `pages/manual.html` SHALL remain a redirect document so existing links, the desktop bundle, and `/manual` keep resolving. (Q4)
7. WHILE the book is showing and the Field Manual is earned, WHEN the reader turns a page or opens a command page, THE SYSTEM SHALL update `page` and `cmd` on `/` with `history.replaceState` and SHALL stay on the Field Terminal view. (Q4)

### Lock, music, and sounds

8. WHILE the Field Manual is not earned (`isFieldManualAvailable()` is false), THE Field Terminal view SHALL show `#manual-locked-panel` (the locked card, the Play Campaign link, and Back to Home) and SHALL NOT mount the book. WHEN the save changes and the manual becomes available, THE SYSTEM SHALL replace the card with the book. It SHALL NOT mount a second book. (Q3)
9. WHILE the reader moves between landing tabs and between the two Home views, THE SYSTEM SHALL keep the shared `'title'` music surface playing and SHALL NOT start `manual_bed`. Page turns and search dismissals on the book SHALL still emit their sounds on the landing bus. (Q2)

### Unchanged neighbors

10. THE header order SHALL stay Play Free Demo, Current Chapter, Workshop, Comix, Achievements, Field Terminal, Desktop Builds, with Steam Coming Soon at the top right. Tauri SHALL still omit Desktop Builds. The other landing tabs SHALL keep their pages and in-page switching. (Q1)
11. THE in-game Field Manual (F1, the `manual` command, `#tty-manual-btn`, and the play modal, including Insert) SHALL stay as specified in `.kiro/specs/inventory/items/manual/`. (out of scope)

## Out of scope

- The in-game Field Manual (F1, the `manual` command, the play modal).
- Changing the unlock rule. The landing book stays behind `isFieldManualAvailable()`.
- Playing `manual_bed` on the landing.
- Updating `docs/qa/baselines/` PNGs. A person approves those.
- Rewriting the marketing copy on the hero view.

## Decisions

- **Q1:** Should Field Terminal stay a separate page that loads when its header item is clicked?
  **A (user, 2026-12-04):** No. It has to be part of the landing. Today it is a different page and loads its content on that navigation.
- **Q2:** While Field Terminal is the open landing tab, which music plays?
  **A (user, 2026-12-04):** The landing title theme. Switching tabs does not restart the music. Page turns still make their click sounds.
- **Q3:** Who sees the book on that tab?
  **A (user, 2026-12-04):** Locked until earned. The locked card stays until the player is handed the Field Manual at Server Hub #1. After that, the book.
- **Q4:** What address should the Field Terminal tab use?
  **A (user, 2026-12-04):** Fold it into Home. The book lives on the Home page. `/manual.html` redirects there. Deep links need a place on `/`.
- **Q5:** On Home, does the book replace the hero, or sit under it?
  **A (user, 2026-12-04):** Two views, one page. Field Terminal hides the hero, funnel, and FAQ and shows the book. The brand mark brings the hero back. Both views are already in the Home document. The header marks Field Terminal while the book is showing. `/manual` and `/manual.html` open that view, including `?page=` and `?cmd=`.

## Open questions

## Verification

- Req 1–7, 10: `node scripts/harness/hub-unit.mjs`, `node scripts/desktop/landing-smoke.mjs` (header mark, in-page switch from another tab to Field Terminal and back via the brand, no full load, `/manual.html?page=` and `?cmd=` land on Home).
- Req 8: `node scripts/harness/manual-smoke.mjs` (locked card, then the book after `ACH_FIELD_MANUAL`, spread, search, `?q=`).
- Req 9: `node scripts/harness/audio-smoke.mjs` (title theme stays across the Field Terminal view; page-turn sound still fires).
- Req 11: `node scripts/harness/manual-unit.mjs` and the play portion of `manual-smoke.mjs`.
- Req 6, 10: `npm run build`, `npm run desktop:test`, `node scripts/desktop/verify-desktop-bundle.mjs --dist-only`.
- All: `npm run quality`.
