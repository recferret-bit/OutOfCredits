# Dialog markdown and code formatting: requirements

Status: done (2026-11-30; requirements, design, tasks approved by the user 2026-11-30; all tasks ticked and gates run)

Capability: Render a safe, lightweight Markdown subset — inline code (`` `cmd` ``), fenced code blocks (```` ```...``` ````), explicit line and paragraph breaks (`\n` / `\n\n`), `**bold**`, `*italic*`, and bullet lists (`- item`) — across all spoken gameplay dialogs (`#hero-dialog-drawer`, `.dialog-box`, `.st-balloon`) plus matching ANSI code/multiline formatting in the xterm.js mirror, with dark terminal-styled code chips/blocks, taller and wider left-aligned comic dialog boxes, preserved pre-sized word-by-word reveal (zero reflow, zero `innerHTML`), and reformatted Chapter 1 dialog copy across all 11 levels and `story/dialogs.json`.

User's words, 2026-11-30: "lets work better on code formatting during the dialog, its now just plain text, lets do it like parts of .md rendered or something like this, also, dont by shy to have better new lines formatting and makeing bigger by height dialogs"

## What exists today (read from the code, 2026-11-30)

- **Plain-text word reveal (`src/contracts/word-reveal.ts`):** `mountWordReveal(host, text)` slices raw text into two plain text spans (`.word-reveal-shown` and hidden `.word-reveal-ghost`), rendering backticks (already present in Chapter 1 Levels 5–6 and `story/dialogs.json`) as literal `` `...` `` characters.
- **Dialog containers & CSS (`src/ui/dialog-box.ts`, `src/ui/hud.ts`, `src/styles/dialog.css`, `src/styles/game.css`):**
  - Right-side `.dialog-box.side-right` uses `width: min(360px, calc(100% - 24px))`, `text-align: right`, `align-items: stretch`, `<p class="dialog-text">` (`13px`, `line-height: 1.3`, `white-space: normal` collapsing `\n`).
  - Left-side Vibecoder `#hero-dialog-drawer` uses `.hero-dialog-inner` (`width: clamp(240px, 26vw, 320px)`, `padding: 6px 10px`, `white-space: normal`).
  - `src/ui/dialog-orchestrator.ts` truncates incoming dialog text at `MAX_TEXT_LEN = 240` (existing Level 2/3 lines already reach 228–236 chars).
- **In-room 3D socket speech balloons (`src/renderer/stage-overlay.ts`, `src/renderer/stage-overlay.css`, `src/renderer/stage-fit.ts`):** `.st-balloon` uses `mountWordReveal`, `white-space: normal`, and `fitBalloonText` to clamp height between the HUD and speaker.
- **Terminal mirror (`src/chapters/script.ts`, `src/ui/terminal-colour.ts`, `src/ui/tutorial.ts`):** `dialog_box` and `AGENT_TAUNT` lines also print to xterm.js, coloured only on lines starting with `[SPEAKER]` (so continuation lines after `\n` lose speaker colour and raw Markdown delimiters print verbatim).
- **Chapter 1 content (`chapters/chapter-01-kiroween/`):** Levels 5–6 and `story/dialogs.json` already include inline backticks (and `*...*` in `hankRungs`), while Levels 1–4 and 7–11 write commands and file paths as single-line plain prose with no `\n` breaks.

## Requirements

1. **Safe lightweight Markdown parser & DOM renderer (zero `innerHTML`):**
   WHEN spoken dialog text contains lightweight Markdown constructs — inline code (`` `...` ``), fenced code blocks (```` ```[lang]\n...\n``` ````), single line breaks (`\n`), paragraph breaks (`\n\n`), bold (`**...**`), italic (`*...*`), or unordered bullet lines (`- item`) — THE SYSTEM SHALL parse them via a pure, layer-safe parser in `src/contracts/` and render semantic DOM nodes (`<code>`, `<pre><code>`, `<p>`, `<br>`, `<strong>`, `<em>`, `<ul><li>`) built exclusively with safe text nodes (zero `innerHTML`, zero raw HTML injection).
   IF a delimiter is unmatched or malformed (e.g. a lone backtick, unclosed fence, or stray `*`), THEN THE SYSTEM SHALL degrade gracefully and render the unmatched characters as plain text without throwing or dropping content.

2. **Unified rendering across all spoken gameplay surfaces + xterm mirror:**
   WHEN a spoken dialog line is displayed in Vibecoder's drawer (`#hero-dialog-drawer`), right-side NPC/agent/battle-intro corner boxes (`.dialog-box`), or 3D in-room socket speech balloons (`.st-balloon`), THE SYSTEM SHALL render the lightweight Markdown DOM structure and preserve explicit newlines.
   WHEN a spoken dialog or taunt line is mirrored to xterm.js (`src/ui/terminal-colour.ts`, `src/ui/tutorial.ts`), THE SYSTEM SHALL preserve speaker colour across multi-line (`\n`) continuations, style inline `` `code` `` and fenced code blocks with crisp ANSI terminal highlighting (stripping raw Markdown delimiters cleanly), and style `**bold**` / `*italic*` emphasis via ANSI SGR codes.

3. **Dark terminal Comix Zone code styling:**
   WHILE inline `` `code` `` chips or fenced ```` ```...``` ```` code blocks are rendered inside `#hero-dialog-drawer`, `.dialog-box`, or `.st-balloon`, THE SYSTEM SHALL style them as dark terminal surfaces (`--void` background, crisp `--ink` border, monospace `var(--mono)` font, high-contrast `--yellow` / `--teal` code ink matching the Field Manual and tutorial command badge) with clean wrapping (`overflow-wrap: anywhere` for long commands/paths and scrollable/wrapped preformatted lines inside fenced blocks) so code stands out unmistakably on cream comic paper (and remains legible on `KERNEL_GLITCH` dark balloons).

4. **Taller, roomier, left-aligned comic dialog boxes:**
   WHILE a corner dialog (`.dialog-box`) or Vibecoder drawer (`#hero-dialog-drawer`) is open on desktop viewports, THE SYSTEM SHALL allow generous auto-height growth up to ~48% of the stage height with top-pinned avatars (`align-items: flex-start` so avatars never stretch vertically), roomier vertical rhythm (comfortable `line-height`, paragraph spacing, bullet indentation, and padding), wider readable widths (~440px max for `.dialog-box`, ~380px max for `.hero-dialog-inner`), and left-aligned body text (`text-align: left`) on both left and right sides (keeping right-side speaker header alignment clean).
   WHILE on narrow viewports (`<= 820px` and `<= 560px`), THE SYSTEM SHALL adapt widths and cap vertical height so `.dialog-box` (including its comic drop shadow) continues to stay clear above `#battle-callout` without overlapping HUD controls.

5. **Pre-sized word-by-word reveal preserved over formatted Markdown:**
   WHILE a formatted dialog reveals progressively in `#hero-dialog-drawer`, `.dialog-box`, or `.st-balloon`, THE SYSTEM SHALL keep the container pre-sized to its full final Markdown layout from frame 0 (zero width/height jumps, zero `.st-balloon` tail shift), revealing prose/bold/italic/bullet words step by step at the existing ~120 ms pacing, revealing each inline `` `code` `` chip atomically on its turn (never showing an empty dark chip before its text), and revealing fenced code blocks line by line (hiding the `<pre>` frame until its first line arrives while still reserving its full height).
   WHILE `prefers-reduced-motion: reduce` (or `stage.reducedMotion.on`) is active, THE SYSTEM SHALL render the entire formatted dialog immediately on frame 0.

6. **Dialog text length budget & safe clamping:**
   WHEN a multi-line or code-formatted dialog line enters `DialogOrchestrator` (`src/ui/dialog-orchestrator.ts`), THE SYSTEM SHALL raise the dialog text length cap above the previous 240-character limit (to 720 characters) so structured multi-line dialogs and fenced code snippets are never prematurely truncated, while keeping runaway/fuzz inputs safely bounded without breaking Markdown delimiters.

7. **Formatted Chapter 1 dialog copy (all 11 levels + `story/dialogs.json`):**
   THE SYSTEM SHALL update spoken dialog text across all 11 levels in `chapters/chapter-01-kiroween/levels/*/level.spec.json` (`dialog_box`, `say`, `dialogue`, and `tutorial.steps[].doneText`) and `chapters/chapter-01-kiroween/story/dialogs.json` (`agentTaunt`, etc.) to format commands, filenames, flags, keys, and code snippets with Markdown inline code / fenced code blocks, emphasis where helpful, and intentional `\n` / `\n\n` line breaks — formatted with canonical `stringifyChapterJson`, preserving every `{pid:<id>}` placeholder, keeping zero real AI brand names (`quality:brands`), recompiling `src/chapters/generated/`, and clearing headlessly with 0 deaths.

8. **Existing invariants, architecture & zero regressions:**
   THE SYSTEM SHALL preserve all `DialogOrchestrator` queue invariants (`maxConcurrent === 1`, `maxRightConcurrent === 1`, priority preemption, duplicate suppression, `.hint-note` mutual exclusion, socket chatter yielding), non-blocking terminal input (`pointer-events: none`), Skip Dialog / battle-intro `Enter` / `clear()` teardown, `src/ui/` freedom from Three.js imports, `0` `jscpd` clones, `<= 600` lines/file, `<= 130` lines/function, no chapter/comix/lab JSON schema changes, and byte-identical `npm run quality:fingerprint`.

## Out of scope

- Full CommonMark features: tables, hyperlinks `[a](b)`, images `![a](b)`, headings (`#`), blockquotes (`>`), nested lists, or raw HTML.
- `#tutorial-card` prompt chrome (`src/ui/tutorial.ts` card body), `#hint-dialog` modal checklist (`src/ui/hint-dialog.ts`), stage FX onomatopoeia lettering (`.st-word`, `.st-say`), and 3D Comix cutscene pages (`src/cinematic/page.ts`).
- Adding interactive click-to-copy buttons inside non-blocking gameplay dialogs (`pointer-events: none` stays untouched so dialogs never intercept stage/terminal focus).
- Changes to chapter/comix/Terminal Lab JSON schemas (`script-types.ts`, `schema.ts`), 3D models (`src/procgen/`), or audio assets.

## Decisions

- **Q1 (Markdown subset):** Which Markdown constructs should in-game dialogs render (built safely with DOM nodes, zero `innerHTML`, preserving pre-sized word-by-word reveal)?
  **A (user, 2026-11-30):** Inline code (`` `cmd` ``), fenced code blocks (```` ```...``` ````), line/paragraph breaks (`\n` / `\n\n`), `**bold**`, `*italic*`, and bullet lists (`- item`) — covers commands, snippets, and scannable steps cleanly without full-Markdown bloat (`Recommended`).
- **Q2 (Surfaces):** Which surfaces should render this Markdown and newline formatting?
  **A (user, 2026-11-30):** All spoken gameplay dialogs + xterm mirror: Vibecoder drawer (`#hero-dialog-drawer`), right-side boxes (`.dialog-box`), 3D socket balloons (`.st-balloon`), and ANSI code/multiline styling in xterm — consistent everywhere a character speaks (`Recommended`).
- **Q3 (Code styling):** How should inline code and fenced code blocks look on the cream comic-paper dialog cards?
  **A (user, 2026-11-30):** Dark terminal chips and blocks (`--void` background, crisp ink border, warm `--yellow`/`--teal` mono text matching Field Manual & tutorial cmd badge) — high contrast and unmistakably terminal code in the Comix Zone palette (`Recommended`).
- **Q4 (Sizing & alignment):** How should dialog box height, width, and text alignment adapt for taller multi-line & code-formatted dialogs?
  **A (user, 2026-11-30):** Generous auto-height (up to ~48% of stage height, top-pinned avatar, roomier padding/line-height), wider boxes (~440px right / ~380px hero drawer), and left-aligned body text on both sides — multi-line prose, bullets, and code blocks read cleanly without cramped wrapping or right-ragged edges (`Recommended`).
- **Q5 (Chapter 1 copy):** Chapter 1 Levels 5–6 already contain backticks while Levels 1–4 and 7–11 are single-line plain text. Should this spec also format existing Chapter 1 dialog copy?
  **A (user, 2026-11-30):** Yes — update all 11 Chapter 1 levels (and `dialogs.json` taunts/lines) to format commands/files/snippets in Markdown with clean `\n` breaks, then recompile and verify 0-death playthrough — players see the new formatting from Level 1 onward (`Recommended`).
- **Requirements approval (user, 2026-11-30):** Explicit approval of `requirements.md` as written.
- **Design approval (user, 2026-11-30):** Explicit approval of `design.md` as written.
- **Tasks approval (user, 2026-11-30):** Explicit approval of `tasks.md` as written.

## Open questions

## Verification

- Spec gate: `node scripts/quality/check-specs.mjs`
- Project-wide quality & property gates: `npm run quality` (including `tsc --noEmit`, `quality:lint`, `quality:size`, `quality:layers`, `quality:cycles`, `quality:deadcode`, `quality:declarative`, `quality:specs`, `quality:dup`, `quality:brands`, `quality:props`)
- Unit & DOM suites: `node scripts/harness/architecture-unit.mjs`, `node scripts/harness/terminal-lab-unit.mjs`, `node scripts/harness/classic-unit.mjs`
- Chapter compilation & 0-death headless verification: `node scripts/harness/generate-chapter.mjs --verify` and `node .kiro/skills/chapter-implementer/scripts/verify-chapter.mjs`
- Narrow-viewport & UI smoke checks: `node scripts/harness/manual-smoke.mjs`, `node scripts/harness/terminal-lab-smoke.mjs`, `node scripts/harness/editor-smoke.mjs`
- Asset & build integrity: `npm run quality:fingerprint` (byte-identical), `npm run build`
- Visual QA: headless Chrome captures of `/play` across desktop (`1600x950`, `1280x820`) and narrow (`<= 820px`) viewports verifying inline code chips, fenced code blocks, bullets, newlines, taller auto-height dialogs, word-by-word reveal stability, `.st-balloon` rendering, and xterm ANSI mirror output.
