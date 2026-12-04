# Single tab audio: design

Status: see requirements.md

## Pieces

```
src/audio/tab-focus.ts   NEW. The focus gate. documentAudible() reads hidden and hasFocus.
                         createFocusGate() fades a focus gain, then pauses the clock.
                         No BroadcastChannel and no hold() on the music graph.
src/audio/engine.ts      One focus GainNode after the mute gain. createGraph installs the gate.
                         One-shots that start while the gate is closed are dropped.
                         Beds and loops keep their place on the audio clock.
scripts/harness/audio-unit.mjs
                         Gate cases, plus one createGraph case with a document that reports focus.
.kiro/steering/tech.md   One sentence: sound follows document focus, spec path, audio-unit gate.
```

## Decisions

- **One gate inside `createGraph`.** Play, home, hub, comix, cinematic, laptop lab, terminal lab, and Audio Lab all build a graph there, so every page picks up the rule without its own listener (Req 8). Rejected: a listener per page, which would miss the next caller.
- **The document's own focus is the lock.** `audible` means `document.hidden === false` and `document.hasFocus() === true`. A background tab and an unfocused window are both silent (Req 1, Req 9). Two documents cannot both have focus, so there is no cross-tab channel. Clicking the browser DevTools blurs the page, so sound fades out until the page is focused again.
- **No focus API means the gate stays off.** The headless fake document has neither `hidden` nor `hasFocus`. `documentAudible` returns `null`, the focus gain stays at 1, and today's engine tests keep playing (Req 10).
- **A second gain, not mute and not `hold`.** Voices still connect to the mute gain. That gain connects to a focus gain, then to the destination. Player mute, `mute=1`, and volume stay on the mute gain (Req 6, Req 12). `graph.hold` stays the game pause. Focus never calls it, and gaining focus never clears it (Req 7).
- **Fade, then pause, on the audio clock.** Losing an audible tab ramps the focus gain to 0 in 150ms (`FOCUS_FADE_SEC = 0.15`), then cuts one-shots and suspends the context. The 150ms end is a muted buffer source stopped on the audio clock, not `setTimeout`, because a hidden tab clamps timers and the bed would otherwise play on in silence and skip ahead (Req 2, Req 4). Coming back resumes the context and ramps the focus gain to 1 in 150ms. The same bed and loop nodes continue, so the beat is the one that was paused (Req 3, Req 4). A graph created while already hidden snaps the focus gain to 0 and does not fade silence.
- **One-shots.** During the close, and while closed, `play()` returns without starting a voice. Voices already running fade with the focus gain and are stopped before suspend, so they do not continue on the way back (Req 5). `bed()` and `loop()` still update while closed, on the suspended clock, and are heard only after focus returns.
- **Unlock is unchanged.** The first click or key still resumes a suspended context. Focus does not. Once a tab has been unlocked, leaving and returning resumes on focus without another click (Req 11).
- **Mid-fade focus.** If the tab becomes audible again before the 150ms source ends, the end callback is cancelled, one-shots are left running, and the focus gain ramps back to 1. Full volume from two tabs still cannot overlap; the two fades may (Req 9).

## Layers and gates

- No new `src/<area>/`, page, route, layer rule, vocabulary, or save key. `src/audio/` may still import only `contracts/`. `tab-focus.ts` imports nothing.
- `createGraph` stays under 130 lines by calling `createFocusGate`. The one-shot stop loop moves out of `makeSlots` if that function would pass 130 lines.
- Gates: `node scripts/harness/audio-unit.mjs`, then `npm run quality`. A person checks two tabs, including Audio Lab, and checks that leaving the browser goes quiet.
- Not a fingerprint, chapter, or comix change.
