# Battle death card: requirements

Status: done (requirements, design, tasks approved by the user 2026-12-04; implemented and gates run 2026-12-04)

Capability: on the play screen, a lethal hit in a chapter battle with no SSD backup left holds the level and shows a paper card in the style of the post-outro overlay. The card names the killer, lists this attempt's stats, and its Restart level button reloads the level the way `restart-level` does. An SSD backup still restores him in place. A chapter session with no play screen still reboots at once.

## Requirements

### When the card shows

1. WHEN the vibecoder takes a lethal hit in a chapter battle and an SSD backup remains (at least 256 GB), THE SYSTEM SHALL restore him in place as today: spend one backup, set HP to 60% of his max, print the SSD snapshot line, emit `PLAYER_RESPAWNED` with `from: 'ssd_backup'`, and SHALL NOT show the death card.
2. WHEN the vibecoder takes a lethal hit in a chapter battle on the play screen (including the editor preview) and no SSD backup remains, THE SYSTEM SHALL hold the level, count that death once, and show the death card. THE SYSTEM SHALL NOT reload the level until Restart level is activated.
3. WHEN the same no-backup hit happens in a chapter session with no play screen attached (the headless solver and unit tests), THE SYSTEM SHALL reboot the level at once, as today, including the kernel-panic terminal line and `PLAYER_RESPAWNED` with `from: 'floor_restart'`.
4. IF the level is a hub or marked `safe`, OR the session is a Terminal Lab, OR the session is a classic floors session, THEN THE SYSTEM SHALL keep today's behaviour and SHALL NOT show the death card. The dev-panel damage control stays as it is and does not open the card.

### While the card is open

5. WHILE the death card is open, THE SYSTEM SHALL pause the game clock, including the turn timer and `script.timed`, and SHALL NOT take another enemy turn, apply further damage, or count another death.
6. WHILE the death card is open, THE SYSTEM SHALL refuse terminal input and SHALL NOT open or accept the Esc menu, the Field Manual, the Chapter Motherboard Map, the laptop, or the hint. Esc and a click outside the card SHALL NOT dismiss it.
7. WHEN the death card opens, THE SYSTEM SHALL end the current battle so combat stops, and SHALL NOT play the level-restart cue until the level actually reloads. The lethal hit keeps today's damage cue.
8. THE SYSTEM SHALL freeze the card's stats at the moment of the hit.

### The card

9. THE SYSTEM SHALL show the death card as a paper card in the same style as the post-outro overlay (`#outro`): a dim scrim over the play screen, an ink border, and display type. It SHALL be its own card and SHALL leave the campaign-end card unchanged.
10. THE SYSTEM SHALL title the card with the kicker `KERNEL PANIC`, the heading `SESSION WIPED`, and the line `{source} wiped your session.`, where `{source}` is the name of whatever landed the lethal hit.
11. THE SYSTEM SHALL list these stats, and no rank letter:
    - `Killed by`: the same source name
    - `Time`: seconds since this level loaded, in the same `m:ss` form as the outro card. This is the existing level clock (it counts wall time since the load, including time the game was paused earlier in the level).
    - `Commands`: commands typed this attempt (`levelCommands`)
    - `Deaths`: deaths this run, including this one
    - `Backups`: SSD backups left after the hit (0 on this path)
12. THE SYSTEM SHALL put one button on the card, labelled `Restart level`, and SHALL move focus to it when the card opens. THE SYSTEM SHALL NOT show a confirm step, a Home link, a wishlist link, or an export button.

### Restart level

13. WHEN the player activates Restart level, THE SYSTEM SHALL reload the current level the way a confirmed `restart-level` does: RAM, SSD, and inventory return to what he had on entry, pickups taken during this attempt come back, files and enemies reset, PIDs reroll, and trophies and levels reached stay. The death already counted SHALL NOT be counted again.
14. WHEN that reload finishes, THE SYSTEM SHALL close the card, resume the clock, print the same reload line and level arrival the Esc menu's Restart level prints, and return focus to the terminal.

## Out of scope

- A second chapter, a new `src/<area>/`, a new page, or a chapter, comix, or Terminal Lab vocabulary change.
- New models, rooms, textures, FX, music, or SFX cues.
- Per-level death copy in chapter specs.
- Changing the SSD in-place restore, classic floors death, Terminal Lab absorbed damage, hub and `safe` levels, or the dev-panel damage control.
- A Home link, a second button, or a confirm step on the death card.
- Changing the campaign-end card (`#outro` after the outro comix).

## Decisions

- **Q:** What should happen when the vibecoder dies in a battle?
  **A (user, 2026-12-04):** Show a dialog like the end of the outro comix. Put a Restart level button on it, and some stats. Clicking the button restarts the current level from scratch. Do it under a Kiro spec.
- **Q:** When a lethal hit lands in a battle and he still has an SSD backup (256 GB), what happens?
  **A (user, 2026-12-04):** The backup still restores him in place at 60% HP, and the card stays hidden. The card shows only when no backup is left.
- **Q:** What does the player see on that death?
  **A (user, 2026-12-04):** The paper card like the post-outro overlay (`#outro`): a short fixed line, the stats, and one Restart level button over the play screen. The 3D outro splash stays the campaign ending only.
- **Q:** Which stats go on the card?
  **A (user, 2026-12-04):** What killed him, time on this level, commands this attempt, deaths this run, and SSD backups left. No rank letter.
- **Q:** What does Restart level put back?
  **A (user, 2026-12-04):** How he entered this level, the same as `restart-level`: this level reloads, PIDs reroll, files and enemies reset, pickups from this attempt come back, and RAM, SSD, and inventory return to level entry. Trophies and levels reached stay.
- **Q:** Where does the card show, and can he leave without restarting?
  **A (user, 2026-12-04):** Chapter play only, including the editor preview. The terminal and the turn timer freeze until Restart level. Classic floors keep today's instant reboot. Terminal Lab still absorbs the hit and shows no card. No Home link. One click restarts; there is no confirm step.
- **Q:** What line sits above the stats on the death card?
  **A (user, 2026-12-04):** Kicker `KERNEL PANIC`, title `SESSION WIPED`, and one line naming the killer: `{source} wiped your session.` Fixed copy, not per-level text.
- **Q:** When a chapter session has no play screen and the lethal hit has no SSD backup, what happens?
  **A (user, 2026-12-04):** Reboot at once, as today. The card exists only on the play screen. The solver still requires 0 deaths, so a real solution never hits either path.

## Open questions

None.

## Verification

- A chapter-session unit check: with a play screen attached, a no-backup lethal hit holds the level, counts one death, and does not emit `PLAYER_RESPAWNED`; Restart level then reloads from entry and does not count a second death. With no play screen attached, the same hit still reboots at once. An SSD backup still restores in place and does not open the card. A further tick while the card is pending deals no more damage.
- `node scripts/harness/battle-unit.mjs` and `node scripts/harness/property-tests.mjs --only chapters,gameplay` stay green (they drive a session with no play screen).
- `node scripts/harness/generate-chapter.mjs --verify` stays a 0-death clear.
- A browser pass on `/play`: die in a battle with no backup, read the card, confirm the terminal and Esc do nothing, activate Restart level, and confirm the level reloads from entry.
