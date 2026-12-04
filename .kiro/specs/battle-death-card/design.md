# Battle death card: design

Status: see requirements.md

The card is a play-screen overlay. The chapter session holds the level only when the play page opts in. Every other caller keeps today's instant reboot.

## Pieces

- `src/game/types.ts` — `DeathCardView` and an optional `GameSnapshot.deathCard`. Absent means no card. Classic snapshots omit it.
- `src/chapters/session-state.ts` — `ChapterSessionOptions.deathCard?: boolean` and `ChapterState.deathHold: DeathCardView | null`.
- `src/chapters/chapter-session.ts` — copies the option onto the state. Default false.
- `src/chapters/session-level.ts` — `hurt` branches, and `loadLevel` clears the hold.
- `src/chapters/session-flow.ts` — `exec` and `settle` do nothing while a hold is set, so a later tick cannot land another hit.
- `src/chapters/session-snapshot.ts` — copies `deathHold` onto the snapshot.
- `src/play/boot.ts` — passes `deathCard: true` for a chapter session that is not a lab. The editor preview is this path (`/play?draft=1`).
- `src/play/stage-editor.ts` — `buildEditorSession` passes `deathCard: true`, so a session swap inside the editor keeps the card.
- `src/play/lab.ts` — unchanged. A lab session does not opt in, and absorbed damage never reaches `hurt`.
- `src/play/lifecycle.ts` — pause reason `death`. It pauses the clock and the storm, blocks the shell, and blocks the Esc menu, the manual, the map, and the hint. It does not hide the HUD (the card covers the stage the way `#outro` does).
- `src/play/loop.ts` — `paint` shows or hides the card from `snap.deathCard` and adds or removes the `death` reason. Opening it closes other modals, the split editor, and in-terminal vim.
- `src/play/input.ts` — while the card is up, Esc is swallowed, a stage click does not focus the terminal, and a pending `edit` does not open.
- `src/play/menu.ts` — the Restart level button emits the existing `floor-restart` event. `canRestartFloor` stays true for the `death` reason, so the button uses the same reload as the Esc menu.
- `src/ui/death-card.ts` — builds the card with `dom()`. One button, focus on open, Esc and Tab swallowed.
- `src/styles/game.css` — the `#outro` card rules also cover `#death-card`. No new page node: the play page mounts the card into `#stage-wrapper`.
- `.kiro/steering/glossary.md`, `AGENTS.md`, `CLAUDE.md` — one **Death card** entry, next to Battle.

No new `src/<area>/`, no new page, no `vite.config.ts` change, no layer-rule change, no chapter vocabulary, no new event, no new SFX.

## Decisions

- **Opt in, don't detect a DOM.** `deathCard: true` on the session options is the play screen. The solver, unit tests, property tests, and Terminal Lab omit it, so Req 3 and Req 4 stay on today's `hurt` path with no test rewrites. The editor preview opts in because it is the play page.
- **Hold, then the existing reload.** A no-backup lethal hit on an opted-in session increments `deaths` and `levelDeaths` once, sets HP to 0, sets `deadNow`, stores the stats, and leaves `deathText` empty. It does not call `rebootLevel` and does not emit `PLAYER_RESPAWNED`. The killing turn still ends the battle with reason `respawn` (that reason plays no win sting and no respawn pose). `maybeBeginBattle` does not start another battle while `deathHold` is set, so the respawn end does not roll straight into a new intro. An SSD restore still may, because that path does not set the hold. The button emits `floor-restart`, which is `restartFloor` → `rebootLevel`: entry RAM, SSD, and inventory, new PIDs, `[RETRY]` plus the level arrival. `loadLevel` clears the hold. The death is not counted again.
- **SSD backup stays first.** `hurt` still spends a backup and emits `PLAYER_RESPAWNED` / `ssd_backup` before it considers the card.
- **The hold blocks the next step.** `settle` and `exec` return the current snapshot when `deathHold` is set, before they clear `deadNow`. A second `hurt` in the same enemy turn (another enemy in that step) sees the hold and returns without damage or a second death. `forceEnemyTurn` goes through `settle`, so it is covered.
- **Stats are a snapshot, not a live clock.** Captured inside `hurt`: `source` as passed in, `timeSec = max(0, floor((Date.now() - levelStartedAt) / 1000))`, `commands = levelCommands`, `deaths` after the increment, `backups = floor(ssd / 256)` which is 0 on this path. The card formats time with the same `m:ss` helper shape as the HUD.
- **Own overlay, shared chrome.** `#death-card` is a sibling of `#outro` inside `#stage-wrapper` (`z-index` 20, dim scrim, paper card). The campaign-end card is not reused, so Play Again, wishlist, and export cannot appear on a death. Copy is fixed: kicker `KERNEL PANIC`, heading `SESSION WIPED`, body `{source} wiped your session.`, rows `Killed by`, `Time`, `Commands`, `Deaths`, `Backups`, button `Restart level`. `role="dialog"` `aria-modal="true"`. Focus moves to the button. The scrim has no click handler.
- **Pause reason `death`.** Added to `MODAL_BLOCKERS` and `OVERLAY_STORM_BLOCKERS`. `closeOverlays` already closes the Esc menu, manual, map, hint, and laptop when any non-intro reason is set. The sync also closes the split editor and leaves vim, because a killing command can resolve before those holds exist. `hideHud` does not include `death`: the stage stays up under the scrim, and the terminal dock stays visible but `setBlocked` refuses input.
- **Cues.** The lethal `PLAYER_DAMAGED` already plays the heavy hit, `core_dump`, and the `SEGFAULT` tear. The card does not add a cue. `level_restart` plays when `restartChapterLevel` emits `{ kind: 'restart', step: 'go' }`, which is the button, not the hit.

## Layers and gates

No `check-layers.mjs` change. `ui/` imports `game/types` and `contracts` only. `play/` wires the card and does not import new areas. `chapters/` does not import `ui/` or `play/`.

Gates when this is implemented:

- `node scripts/harness/battle-unit.mjs` gains the session cases in Req Verification: opted-in hold (no `PLAYER_RESPAWNED`, one death, tick deals nothing), `restartFloor` reloads from entry without a second death, no opt-in still reboots at once, an SSD backup still restores in place.
- `node scripts/harness/property-tests.mjs --only chapters,gameplay` and `node scripts/harness/generate-chapter.mjs --verify` stay green because they do not opt in.
- `npm run quality`.
- A browser pass on `/play`: die in a chapter battle with no backup, read the five stats, confirm Esc and the terminal do nothing, activate Restart level, confirm the level reloads from entry.
