# Single tab audio: tasks

Status: see requirements.md

- [x] 1. Add `src/audio/tab-focus.ts`: `documentAudible` (`null` when the document has no focus API), `FOCUS_FADE_SEC` of 0.15, and `createFocusGate` (snap when created hidden, 150ms ramp then cut one-shots and suspend, cancel that end if focus returns, drop new one-shots while closing or closed). Cover those paths in `scripts/harness/audio-unit.mjs` with a fake sink and a fake audio-clock schedule. _Req 1, 2, 3, 5, 9, 10_. Gates: `node scripts/harness/audio-unit.mjs`
- [x] 2. Wire the gate in `src/audio/engine.ts`: focus gain after the mute gain, install the gate from `createGraph`, schedule the fade end on the audio clock, leave `hold`, mute, and volume alone, and keep `createGraph` and `makeSlots` within the line cap. Extend `audio-unit.mjs` so a focused fake document plays, a blur fades and pauses without restarting the bed, focus resumes that same bed, a mute stays mute, and a pause hold stays held. _Req 4, 5, 6, 7, 8, 11, 12_. Gates: `node scripts/harness/audio-unit.mjs`
- [x] 3. Docs: one sentence in `.kiro/steering/tech.md` that sound follows document focus, naming this spec and `audio-unit.mjs`. _All_. Gates: `node scripts/quality/check-specs.mjs`
- [x] 4. Run the project gate and fix anything this change broke. _All_. Gates: `npm run quality`
