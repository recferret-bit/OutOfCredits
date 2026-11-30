# Dialog markdown and code formatting: design

Status: see requirements.md

Follows [requirements.md](./requirements.md) (`Status: requirements-approved`). Covers requirements 1–8 without modifying chapter/comix/lab JSON schemas, layer edges (`check-layers.mjs`), Three.js models (`quality:fingerprint`), audio catalogs, or out-of-scope UI surfaces.

## Overview & Flow

1. **Pure Lightweight Markdown Parser, Safe Clamp & ANSI Renderer (`src/contracts/dialog-markdown.ts`, new):**
   - **AST types:**
     - `DialogInline`: `{ kind: 'text'; text: string } | { kind: 'code'; text: string } | { kind: 'strong'; children: DialogInline[] } | { kind: 'em'; children: DialogInline[] }`
     - `DialogBlock`: `{ kind: 'paragraph'; lines: DialogInline[][] } | { kind: 'list'; items: DialogInline[][] } | { kind: 'code_block'; lang: string; lines: string[] }`
   - **`parseDialogMarkdown(raw: string): DialogBlock[]`:**
     - Normalizes `\r\n` / `\r` to `\n`.
     - Block pass:
       - Fenced code block: a line matching ```` ^```([a-zA-Z0-9_+-]*)\s*$ ```` opens a fence **only** when a matching closing ```` ^```\s*$ ```` exists later in the string; lines inside are preserved verbatim (no inline parsing). An unclosed fence degrades gracefully to ordinary paragraph text.
       - Unordered bullet list: consecutive lines matching `/^\s*-\s+(.+)$/` group into a single `list` block, with each item parsed via `parseInline`.
       - Paragraph / line breaks: blank lines split `paragraph` blocks; single `\n` lines within a paragraph stay separate entries in `lines[]` (rendered with `<br>`).
     - Inline pass (`parseInline`, O(n) linear scan, zero catastrophic backtracking):
       - Inline code `` `...` ``: matches up to the next `` ` `` on the same line (non-empty); inner text is literal (stars inside code never parse). Lone/empty backticks degrade to plain text.
       - Bold `**...**`: matches up to closing `**` outside backticks (non-empty), parsing nested inline spans (so `` **`cmd`** `` works). Unmatched `**` degrades to literal text.
       - Italic `*...*`: uses CommonMark flanking rules (opening `*` cannot be followed by whitespace; closing `*` cannot be preceded by whitespace, and single `*` never consumes `**`) so Unix globs like `rm *.log and *.tmp` stay literal while `*smoking a cigarette*` renders italic.
   - **`dialogPlainText(blocks: readonly DialogBlock[]): string`:**
     - Flattens AST blocks into clean delimiter-free plain text (preserving `\n` and `- ` markers) for `textContent` fallback and accessibility alignment.
   - **`clampDialogText(raw: string, maxLen: number): string`:**
     - Trims and passes strings `<= maxLen` unchanged.
     - On overflow, slices safely within budget, closes or trims any dangling fenced code block or unmatched inline backtick on the final line, and appends `…` so fuzz/oversized inputs never break Markdown syntax.
   - **`formatDialogAnsi(raw: string, baseSgr: string): string`:**
     - Walks `parseDialogMarkdown(raw)` once to produce clean ANSI-styled output for xterm.js:
       - Restores speaker colour (`\x1b[0;${baseSgr}m`) at the start of every line (so multi-line `\n` and `\n\n` continuations keep the speaker's colour).
       - Inline `` `code` ``: dark-surface terminal highlight (`\x1b[1;38;2;255;209;102;48;2;20;15;18m ${code} \x1b[0;${baseSgr}m`), stripping raw backticks.
       - Fenced code blocks: indented lines in dark-surface `--teal` mono highlight (`  \x1b[38;2;6;214;160;48;2;20;15;18m ${line} \x1b[0m`), stripping ```` ``` ```` fences.
       - `**bold**` -> `\x1b[1;${baseSgr}m...\x1b[0;${baseSgr}m`; `*italic*` -> `\x1b[3;${baseSgr}m...\x1b[0;${baseSgr}m`.
       - Bullet items -> `  • <formatted item>` in speaker colour.

2. **Pre-Sized Markdown Word-by-Word Reveal (`src/contracts/word-reveal.ts`):**
   - Replaces raw string-slicing with a single unified Markdown-aware `mountWordReveal(host, text)` powered by `parseDialogMarkdown(text)` and `el(...)` (zero `innerHTML`, zero `document.createTextNode` / `createDocumentFragment` so it works identically in Chrome, `fakeDom()`, and `withFakeDom()`):
     - Renders all blocks up front from frame 0: `<p class="md-p">`, `<ul class="md-list"><li class="md-li">`, `<pre class="md-pre"><code class="md-code-block">`, `<strong class="md-strong">`, `<em class="md-em">`, `<code class="md-code">`, `<br>`.
     - Collects an ordered list of reveal steps (`tokens: RevealStep[]`):
       - Prose/bold/italic/bullet words -> individual `<span class="wr-tok">` elements separated by `<span class="wr-sp"> </span>` (one step per word).
       - Inline `` `code` `` -> atomic `<code class="md-code wr-tok">` element (one step for the entire chip so its dark box never renders empty ahead of its text).
       - Fenced code block -> `<pre class="md-pre">` holds `<span class="md-code-line wr-tok">` lines (one step per line; the parent `<pre>` stays `visibility: hidden` until its first line step is reached while occupying full final height from frame 0!).
       - List items -> each `<li class="md-li">` stays `visibility: hidden` until its first token step is reached so bullet markers never float ahead of unrevealed text.
     - `showWords(count)` toggles `style.visibility = '' | 'hidden'`, `.wr-shown` / `.wr-ghost`, and `aria-hidden` cleanly across tokens and container gates (`<li>`, `<pre>`), with `wordCount = tokens.length`.
     - Preserves `WORD_REVEAL_STEP_MS = 120`, `MIN_POST_REVEAL_HOLD_MS = 900`, `planWordReveal(...)`, and `isReducedMotionPreferred()` unchanged.
     - Sets `host.textContent = dialogPlainText(blocks)` before `host.replaceChildren(...blockEls)` so plain-property `withFakeDom` stubs see readable text alongside the full child tree.

3. **Spoken Gameplay Surfaces & Orchestrator (`src/ui/`, `src/renderer/`):**
   - **Valid block container tags:** Switch `.dialog-text` in `src/ui/dialog-box.ts` (`<p>` -> `<div>`), `#hero-dialog-text` in `src/ui/hud.ts` (`<p>` -> `<div>`), and `.st-balloon-text` in `src/renderer/stage-overlay.ts` (`<span>` -> `<div>`) so nested `<p>`, `<pre>`, and `<ul>` are 100% valid HTML while keeping every CSS/test selector intact.
   - **Raised dialog text cap (`src/ui/dialog-orchestrator.ts`):** Raise `MAX_TEXT_LEN` from `240` to `720` and apply `clampDialogText(raw.text, MAX_TEXT_LEN)` so structured multi-line dialogs and fenced snippets are never sliced mid-syntax while keeping fuzz inputs bounded.
   - **xterm.js mirror (`src/ui/terminal-colour.ts`, `src/ui/tutorial.ts`):**
     - `taunt(ev)` in `src/ui/tutorial.ts` uses `formatDialogAnsi(ev.text, ink)` directly on `ev.text`.
     - `colourise(text, stderr)` in `src/ui/terminal-colour.ts` adds `old` / `dad` speaker colour (`[6, 214, 160]`) and groups multi-line speaker blocks starting at `[SPEAKER ...]` (continuing across non-bracket lines and open ```` ``` ```` fences until the next `[...]`, separator, ANSI line, or error line) and formats the speaker body via `formatDialogAnsi(body, ink)`.

4. **Taller, Wider, Left-Aligned Comic Dialog Styling (`src/styles/dialog.css`, `src/styles/game.css`, `src/renderer/stage-overlay.css`):**
   - **Right/left corner `.dialog-box` (`src/styles/dialog.css`):**
     - Widen to `width: min(440px, calc(100% - 24px))`, generous vertical space `max-height: min(48%, 420px)`, `align-items: flex-start` (avatar pinned top-left / top-right, never stretched), `padding: 8px 10px`, `gap: 10px`.
     - Left-align `.dialog-body` and `.dialog-text` on both sides (`text-align: left`), keeping `.dialog-box.side-right .dialog-name { text-align: right; }` anchored next to the right-side avatar.
     - Typography: `.dialog-text { margin: 4px 0 0; font-size: 13.5px; line-height: 1.45; }`.
     - Markdown block & inline styles (`.md-p`, `.md-list`, `.md-li`, `.md-code`, `.md-pre`, `.md-code-block`, `.md-code-line`, `.md-strong`, `.md-em`):
       - `.md-code`: dark `--void` background, `1.5px solid var(--ink)` border, `--yellow` `var(--mono)` `0.9em` text, `padding: 1px 5px`, `overflow-wrap: anywhere`, `box-decoration-break: clone`.
       - `.md-pre`: dark `--void` background, `2px solid var(--ink)` border, `2px 2px 0 var(--ink)` comic drop shadow, `--teal` `var(--mono)` `12px` text, `padding: 6px 8px`, `white-space: pre-wrap`, `overflow-wrap: anywhere`; `.md-code-line { display: block; min-height: 1em; }`.
       - `.md-list`: `padding-left: 16px; list-style: square;`, `4px` item gap; `7px` vertical gap between adjacent blocks.
     - Narrow viewports (`<= 820px` and `<= 560px`): keep `bottom: 70px` / `bottom: 86px`, cap `max-height: calc(100% - 140px)` / `calc(100% - 156px)` and `width: min(360px, calc(100% - 24px))` so `.dialog-box` (+ 5px shadow) grows upward and stays strictly clear above `#battle-callout` (`manual-smoke.mjs`).
   - **Vibecoder `#hero-dialog-drawer` (`src/styles/game.css`):**
     - Widen `.hero-dialog-inner` to `clamp(280px, 30vw, 380px)`, `padding: 8px 12px`, `gap: 5px`; allow `.hero-dialog-drawer` generous downward auto-height (`max-height: min(48vh, 420px)`), `.hero-dialog-inner .dialog-text { width: 100%; font-size: 13.5px; line-height: 1.45; }`.
     - Adapt at `<= 1100px` and `<= 820px` so the drawer never clips off the viewport edge.
   - **3D room socket `.st-balloon` (`src/renderer/stage-overlay.css`):**
     - Widen `max-width: max(280px, calc(var(--u) * 5.2))`, `.st-balloon-text { display: block; margin-top: 2px; text-align: left; }`.
     - Add matching `.st-balloon .md-*` dark terminal code chip/block rules (using relative `0.9em` sizing so `fitBalloonText`'s font shrink scales Markdown smoothly) plus high-contrast overrides for `.st-balloon.KERNEL_GLITCH .md-code` / `.md-pre` / `.md-em`.

5. **Chapter 1 Formatted Dialog Copy (`chapters/chapter-01-kiroween/`):**
   - Read each `level.spec.json` (Levels 1–11) and `story/dialogs.json` from disk, format commands, flags, filenames, paths, keys, and code snippets using inline `` `code` ``, fenced ```` ```...``` ```` blocks where multi-step commands or config/JS snippets shine (e.g. Level 5 YAML `JAVA_OPTS`, Level 6 `processPayment`, Level 8 `Dockerfile`, Level 9 `PAYMENT_URL`, Level 11 multi-phase boss plan), bullet lists where enumerating steps, bold/italic sparingly for dramatic clarity, and clean `\n` / `\n\n` breaks so every dialog reads like a crisp, scannable comic panel.
   - Preserve every `{pid:<id>}` placeholder, keep zero real AI brand names (`quality:brands`), save with canonical `stringifyChapterJson` (`scripts/harness/lib/chapter-json.mjs`), and regenerate `src/chapters/generated/` via `node scripts/harness/generate-chapter.mjs --verify`.

## Pieces

| File | Responsibility | Size impact | Owner |
|---|---|---|---|
| `src/contracts/dialog-markdown.ts` (new) | Pure lightweight Markdown parser (`parseDialogMarkdown`), `dialogPlainText`, `clampDialogText`, `formatDialogAnsi` | ~210 lines (`<= 600`) | `lead-dev` |
| `src/contracts/word-reveal.ts` | Unified Markdown-aware pre-sized `mountWordReveal` (atomic code chips, line-by-line code blocks, `<li>`/`<pre>` gating), `planWordReveal`, `isReducedMotionPreferred` | 109 -> ~185 lines (`<= 600`) | `lead-dev` |
| `src/ui/dialog-box.ts` | Use semantic `<div class="dialog-text">` container for Markdown blocks | 376 lines (`<= 600`) | `terminal-designer` |
| `src/ui/dialog-orchestrator.ts` | Raise `MAX_TEXT_LEN` (`240 -> 720`) with `clampDialogText` | 246 -> ~248 lines (`<= 600`) | `terminal-designer` |
| `src/ui/hud.ts` | Use semantic `<div class="dialog-text" id="hero-dialog-text">` container | 522 lines (`<= 600`) | `terminal-designer` |
| `src/ui/terminal-colour.ts` | Multi-line speaker & socket-banner grouping + Dad speaker colour + `formatDialogAnsi` | 45 -> ~115 lines (`<= 600`) | `terminal-designer` |
| `src/ui/tutorial.ts` | Format `taunt(ev)` via shared `formatDialogAnsi` | 121 -> ~125 lines (`<= 600`) | `terminal-designer` |
| `src/game/agents.ts` | Format `battleBanner(ev)` taunt & advice via shared `formatDialogAnsi` | 344 -> ~349 lines (`<= 600`) | `chapters-designer` |
| `src/chapters/script-locks.ts` | Sync headless `dialogBusyUntilTick` pacing with `countRevealSteps` | 121 lines (`<= 600`) | `chapters-designer` |
| `src/renderer/stage-overlay.ts` | Use semantic `<div class="st-balloon-text">` container | 565 lines (`<= 600`) | `artist` |
| `src/renderer/stage-overlay.css` | Wider `.st-balloon` + `.md-*` code/list/newline styles + `KERNEL_GLITCH` dark contrast | 199 -> ~245 lines | `artist` |
| `src/styles/dialog.css` | Wider/taller `.dialog-box`, top-pinned avatar, left-aligned body, dark terminal `.md-code`/`.md-pre`, narrow-viewport clearance | 221 -> ~315 lines | `lead-dev` |
| `src/styles/game.css` | Wider/taller `.hero-dialog-drawer` & `.hero-dialog-inner` responsive sizing | ~+20 lines | `lead-dev` |
| `chapters/chapter-01-kiroween/levels/*/level.spec.json` & `story/dialogs.json` | Format all 11 levels' spoken dialogs & taunts with Markdown code spans/blocks, bullets, and `\n` breaks (canonical JSON), recompile `src/chapters/generated/` | content specs | `chapters-designer` |
| `scripts/harness/architecture-unit.mjs` | Unit tests for `parseDialogMarkdown`, `clampDialogText`, `formatDialogAnsi`, `colourise`, and Markdown `mountWordReveal` | +75 lines | `lead-dev` |
| `scripts/harness/terminal-lab-unit.mjs` | DOM tests for formatted `.dialog-box` & `#hero-dialog-text` (inline code, fenced block, bullets, newlines, progressive token visibility, reduced motion, 720-char clamp) | +55 lines | `terminal-designer` |
| `scripts/harness/props/terminal-ui.mjs` | fast-check property tests for `parseDialogMarkdown` & `clampDialogText` (never throws, zero raw HTML tag injection, balanced clamp) | +35 lines | `terminal-designer` |

## Decisions

- **Pure parser & ANSI formatter in `src/contracts/dialog-markdown.ts` (covers Req 1, 2, 6, 8):** Follows `.kiro/steering/architecture.md` and `.kiro/specs/word-by-word-dialogs/design.md`. Placing the parser in `src/contracts/` lets `word-reveal.ts` (consumed by both `src/ui/` and `src/renderer/`), `src/ui/dialog-orchestrator.ts`, `src/ui/terminal-colour.ts`, and `src/ui/tutorial.ts` share one parser with zero clones (`jscpd`) and zero new layer edges (`check-layers.mjs`). *Rejected:* installing a third-party Markdown library (adds dependency weight, risks `innerHTML` or unwanted CommonMark tags like tables/links/headings) or duplicating backtick splitters across `ui/` and `renderer/`.
- **Single unified Markdown-aware `mountWordReveal` using per-token `visibility: hidden` (covers Req 1, 5, 8):** Replacing two-span string slicing with pre-mounted semantic Markdown DOM nodes and per-token visibility switches eliminates duplicate reveal paths (KISS, zero dead exports), guarantees zero height/width reflow from frame 0, keeps inline `` `code` `` chips atomic so empty dark pills never flash, and hides `<li>` bullets and `<pre>` frames until their first token arrives while still reserving exact final geometry. Using `document.createElement` exclusively ensures full compatibility with both real browsers and `withFakeDom` / `fakeDom`. *Rejected:* keeping two separate plain/Markdown reveal implementations or slicing raw strings into `innerHTML`.
- **Semantic `<div>` body hosts & top-pinned avatars (covers Req 3, 4, 8):** Changing `.dialog-text` / `#hero-dialog-text` / `.st-balloon-text` from `<p>`/`<span>` to `<div>` makes nested `<p>`, `<pre>`, and `<ul>` valid HTML without changing any element ID or CSS class hook. Pinning `.dialog-box` with `align-items: flex-start` and left-aligning `.dialog-body` keeps multi-line prose, bullet lists, and code blocks crisp on both sides while keeping the right-side `.dialog-name` anchored beside its avatar. *Rejected:* nesting `<pre>`/`<ul>` inside `<p>` (invalid HTML auto-closed by parsers) or right-aligning code blocks.
- **Preserving narrow-viewport `#battle-callout` clearance (covers Req 4, 8):** On viewports `<= 820px` and `<= 560px`, `.dialog-box` stays bottom-anchored (`bottom: 70px` / `86px`) with a viewport-relative `max-height`, so taller dialogs grow upward instead of colliding with `#battle-callout` (verified by `manual-smoke.mjs`). *Rejected:* top-anchoring on narrow viewports where tall dialogs would collide with bottom callouts or `#topbar`.
- **Canonical Chapter 1 copy formatting with zero schema changes (covers Req 7, 8):** Existing `dialog_box.text`, `say.text`, `dialogue.text`, and `dialogs.json` string fields already carry Markdown naturally (Levels 5–6 already used backticks), so zero `script-types.ts` / `schema.ts` vocabulary changes are needed. Editing specs from disk, writing via `stringifyChapterJson`, and running `generate-chapter.mjs --verify` guarantees 0-death playthroughs and `{pid:...}` / brand-guard safety.

## Layers and gates

- **Layer rules (`scripts/quality/check-layers.mjs`):** Unchanged (`contracts/` imports nothing outside `contracts/`; `ui/` and `renderer/` already import `contracts/`; `src/ui/` imports zero Three.js).
- **Agent ownership (`scripts/harness/agents-build.mjs`):** Unchanged (`src/contracts/dialog-markdown.ts` is covered by `src/contracts/**` owned by `lead-dev`).
- **Schemas, pages, and assets:** Zero changes to `script-types.ts`, `schema.ts`, `vite.config.ts`, `pages/*.html`, `public/sfx/`, or `src/procgen/` (`npm run quality:fingerprint` stays byte-identical).
- **Gates:** `node scripts/quality/check-specs.mjs`, `npm run quality`, `npm run test`, `node scripts/harness/generate-chapter.mjs --verify`, `node .kiro/skills/chapter-implementer/scripts/verify-chapter.mjs`, `node scripts/harness/manual-smoke.mjs`, `node scripts/harness/terminal-lab-smoke.mjs`, `node scripts/harness/editor-smoke.mjs`, `npm run quality:fingerprint`, `npm run build`, and headless Chrome `/play` visual verification across desktop and narrow viewports.
