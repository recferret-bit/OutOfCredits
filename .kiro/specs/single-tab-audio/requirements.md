# Single tab audio: requirements

Status: done (requirements, design, and tasks approved by the user 2026-12-04)

Capability: sound plays only while an Out Of Credits tab is focused. A hidden tab, a background window, and a tab left behind when the player switches to another app stay silent. When focus comes back, music and loops continue from the beat where they paused.

## Requirements

1. WHILE a document is hidden or does not have focus, THE SYSTEM SHALL keep every audio graph in that document silent.
2. WHEN a document loses focus or becomes hidden, THE SYSTEM SHALL fade its audio output to silence in 150ms and then pause the audio clock.
3. WHEN a focused, visible document is the one the player is using, THE SYSTEM SHALL resume that clock and fade the output back to the player's current volume in 150ms.
4. WHEN a music bed or a loop was playing at the pause, THE SYSTEM SHALL resume it at that position. THE SYSTEM SHALL NOT restart it from the beginning, and SHALL NOT skip ahead by the time the tab was silent.
5. WHEN a one-shot is still playing as focus is lost, THE SYSTEM SHALL fade it out with the output. THE SYSTEM SHALL NOT replay it when focus returns.
6. IF the player has muted the page, or the page was opened with `mute=1` or `muted=1`, THEN THE SYSTEM SHALL stay silent when focus returns.
7. WHILE the game pause hold is on, THE SYSTEM SHALL keep beds and loops paused when focus returns. Gaining focus SHALL NOT clear that hold.
8. WHEN a page creates an audio graph, including the play session, home and hub, comix, cinematic, laptop lab, terminal lab, and Audio Lab, THE SYSTEM SHALL apply this focus rule to that graph.
9. WHEN two Out Of Credits tabs are open, THE SYSTEM SHALL play at full volume in at most the one tab that is focused and visible. During a switch, the outgoing fade and the incoming fade MAY overlap for at most 150ms.
10. WHEN the document has no focus API, as in the headless audio harness, THE SYSTEM SHALL keep today's playback so the existing engine checks still play.
11. WHEN a tab has never received a click or key, THE SYSTEM SHALL CONTINUE TO wait for that gesture before sound starts. Focus alone SHALL NOT bypass the browser autoplay rule.
12. WHEN a tab is silent because it lacks focus, THE SYSTEM SHALL CONTINUE TO run the page and publish app events. Mute, volume, the voice pool, and which cue a scene picks SHALL stay as they are.

## Out of scope

- Playing one tab's soundtrack inside a different tab.
- Sharing game progress or save data across tabs.
- A server lock, SharedWorker, or account-wide mute.

## Decisions

- **Q:** How many open tabs may play sound at once, and which one?
  **A (user, 2026-12-04):** Only a single opened tab. Catch that tab's focus, so the focused tab is the one that plays.
- **Q:** When no Out Of Credits tab is focused, what should the sound do?
  **A (user, 2026-12-04):** Go silent until a game tab is focused.
- **Q:** When a tab gets focus again, where should its music be?
  **A (user, 2026-12-04):** Resume on the paused beat.
- **Q:** Which pages should obey the single focused tab?
  **A (user, 2026-12-04):** Every page, including Audio Lab.
- **Q:** How should a tab go quiet when it loses focus?
  **A (user, 2026-12-04):** Short fade, then pause. The fade is 150ms out and 150ms back in.

## Open questions

None.

## Verification

- `node scripts/harness/audio-unit.mjs`: a document that is hidden or unfocused fades toward silence and pauses the clock; restoring focus resumes the bed at the saved offset; a player mute stays mute; a game pause hold stays held; a harness document with no focus API still plays, so the existing engine cases stay green.
- A person, with two tabs open: sound follows the focused tab, both tabs go quiet when the browser itself is not focused, and Audio Lab does the same. The first visit to a tab still needs a click or key before any sound.
