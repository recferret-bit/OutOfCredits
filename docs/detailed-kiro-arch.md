# How Kiro is used in Out Of Credits

Out Of Credits is built in Kiro so that facts, procedures, and enforcement stay in separate places the machine can check. The layout is `.kiro/` at the repo root: 9 custom agents, 15 steering files, 65 skills, 18 workspace hooks, 61 spec folders (66 requirement documents once the five inventory item specs are counted), 3 powers, 2 agent MCP servers plus the Netlify server inside one power, and a fast-check property suite inside `npm run quality`.

Early scaffolding, from the first commit on 12 November 2026, was produced before the project moved onto Kiro. After the Kiro credits and subscription, the game and the whole `.kiro/` system were built in Kiro CLI and Kiro Crew.

## Kiro IDE, CLI, Web, and Crew

**Kiro CLI** is the daily build surface. You start with `kiro-cli --agent lead-dev`. Agent profiles set `"model": "auto"` so a long crew run does not stall on one model quota. Sonnet handled implementation waves (terminal polish, shaders, labs, fix rounds). Opus handled spec grilling, state machines, the MCP contracts, and the property invariants. Profiles were validated with `kiro-cli agent validate` through CLI 3.6.2. A few CLI behaviors are now gates: a profile with `permissions` and no `allowedTools` is dropped, so every agent sets `"allowedTools": []`; a command that matches no rule runs under auto-approve, so every shell allow-list is also a catch-all `deny *`; shell rules see command words only, so redirects and `git` on `main` are blocked by a `PreToolUse` hook.

**Kiro Crew** runs the same team. The desktop app (`/Applications/KiroCrew.app`, dashboard at `http://localhost:5476`) chats with the member "Out Of Credits Lead", which is `lead-dev` in this repo. `npm run crew:check` checks the workspace binding, branch protection on `main`, and that no agent has an `autoApprove` list (that list would skip `PreToolUse` hooks). On Crew 0.12.1 with CLI 3.4.0, an out-of-list command was refused with the profile's `deny shell *`, and an allowed command ran without a prompt. `kirocrew spawn` is the wrong entry: it starts in an empty scratch folder and cannot see the project.

**Kiro IDE.** Steering and hooks are in Kiro's native formats (always-on and `fileMatch` steering, `UserPromptSubmit` / `PreToolUse` / `PostFileSave` / `Stop` hooks), so an IDE session loads the same rules. Agents outside the IDE run the same scripts by hand.

**Kiro Web** is not a recorded development surface for this project.

## Custom agents

Nine agents in `.kiro/agents/`, generated from one table in `scripts/harness/agents-build.mjs`. Edit the table and regenerate. Each file has exactly one owner. `npm run quality:agents` fails otherwise. Each agent has an `fs_write` allow list plus `deny **`, a shell allow-list plus catch-all deny, secret-path read denies, and three lifecycle hooks (`SessionStart`, `PreToolUse` via `agent-shell-guard.mjs`, `Stop` via `agent-scope.mjs`). `lead-dev` is the only one that commits, and only on `agent/<task>`, never on `main`.

| Agent | What it owns in the game |
|---|---|
| `lead-dev` | Splits a request by owner, spawns only the eight specialists, sends the result to `qa` (at most two fix rounds), then commits. Owns specs, steering, contracts, play shell, hub, and the property-test runner. No direct MCP tools. |
| `terminal-designer` | The unix shell, virtual file system, `man` pages, terminal UI, and Terminal Lab. Can `write_lab` only after the lab validates and a headless run absorbs 0 damage. |
| `laptop-designer` | The in-game laptop: window state machine, apps, and the sandboxed JavaScript worker / iframe tasks. |
| `comix-designer` | Animated 3D intro, outro, and interludes, plus the Comix Editor. `write_comix` only after validation and a 60 fps simulation. |
| `chapters-designer` | The 11-level chapter, combat, inventory, Kiro cores, and the Chapter Editor. `write_level` refuses a draft that fails schema checks, fails a headless **0-death** solve, or has a stale etag. |
| `artist` | Every procedural model, room, shader, texture, animation, and particle effect. Read-only `list_assets`. |
| `sound-designer` | SFX, music beds, and voice lines. ElevenLabs runs only through `audio-gen.mjs`, capped at 15,000 credits a run with a 30,000 reserve. |
| `smm-agent` | X, YouTube, and TikTok specs, Steam research, and declarative video / screenshot / infographic jobs. |
| `qa` | Plays the game and writes `docs/qa/`. Zero writes under `src/`. Holds Chrome DevTools MCP and read-only forge tools. |

A sub-agent's write is also checked against the parent session, so `lead-dev`'s fence is the union of the team's paths. The specialist's own fence still keeps it in its lane. The `Stop` hook reports anything a shell command changed outside that lane.

## Hooks

18 workspace hooks in `.kiro/hooks/`, plus the three lifecycle hooks on every agent. `qa` also has `devtools-url-guard` on `@chrome-devtools`.

**When you type a prompt.** `spec-first-on-prompt` injects the spec-first check when the prompt reads like a feature or a refactor.

**Before a write.** `guard-spec-first` blocks a new `src/<area>/` or a new `pages/*.html` until a spec that names that path is `approved` or `done`, and asks before edits to the layer checker or `vite.config.ts`. `guard-chapter-files` blocks hand-edits of compiled `generated/` output and protects the four-place vocabulary rule (types, interpreter, editor schema, pack validator must change together).

**On save.** `typecheck-on-save` runs `tsc`. `static-analysis-on-save` reports ESLint, import cycles, layer violations, and the 600-line / 130-line size limits. `validate-chapters-on-save`, `validate-comix-on-save`, and `validate-labs-on-save` check the JSON the human just edited. `check-agents-on-save` and `check-brands-on-save` re-check the agent table and the parody-name guard. Four `asset-dryrun-*` hooks (model, texture, effect, character) dry-run an asset before it is accepted.

**When a turn ends.** `chapter-gates-on-stop` runs the chapter verifiers. `spec-status-on-stop` reports a bad spec status or an open question past draft. `property-tests-on-stop` runs the property suite. `quality-chain-on-stop` runs pinned deps, lint, cycles, dead code, and duplicates.

That is what stopped agents from inventing a second chapter, naming a level inside engine code, or saving a level that dies once.

## Specs

Every new command, mechanic, page, lab, vocabulary change, or multi-layer rework starts as `.kiro/specs/<name>/` with `requirements.md` (EARS: `WHEN / IF / WHILE …, THE SYSTEM SHALL …`), `design.md`, and `tasks.md`. Status moves `draft` → `requirements-approved` → `design-approved` → `approved` → `done`. Silence is not approval.

The `feature-spec-grill` skill asks in rounds of at most five questions. Each question has options, one recommended default, and a trade-off. Answers land under `## Decisions` as `**A (user, YYYY-MM-DD):**`. Unresolved items stay as `- [ ]` under `## Open questions`. `npm run quality:specs` fails on a bad status, an open question past draft, or a new source area with no approved spec.

There are 61 spec folders. The inventory spec adds five item specs (`lantern`, `laptop`, `manual`, `map`, `terminal`), so 66 requirement documents. The ones that define the product:

- **Playable chapter:** `declarative-chapter-runtime`, `chapter-editor`, `kiroween-level-details`, `tutorial-rework`, `tutorial-kiro-delivers-terminal`, `tensor-gpu-hub-ritual`, `command-preconditions-and-l2-tensor-quest`, `level-05-docker-vim-rework`, `level-06-laptop-payment-rework`.
- **Combat:** `turn-based-battles`, `battle-death-card`, `enemy-attack-countdown`. The player always acts first. One Enter is one action and one enemy turn. A 30-second turn timer. A death with no SSD backup holds on the death card.
- **Presentation:** `declarative-comix-runtime`, `comix-editor`, `intro-comix-rework`, `terminal-skins`, `dialog-box-sides-and-animation`, `word-by-word-dialogs`, `landing-tabs`, `landing-chapters-workshop`.
- **Items:** the `inventory` family above, plus `play-laptop-overlay` and `laptop-rework`.
- **How the repo governs itself:** `agent-team`, `property-based-tests`, `mcp-devtools-and-forge`, `netlify-deploy-power`, `release-tags-power`, `qa-visual-audit`, `parody-brand-guard`, `architecture-hardening`.
- **Ship:** `steam-launch-funnel`, `steamworks-store-release`, `production-build-hardening`.

Compared with vibe coding, the spec is the contract the validators check. A task is done when its named gates pass, and a new question stops implementation until the requirements change first. Specs written before this workflow are marked legacy in their status line and are not claimed as spec-first.

## Steering

Fifteen short files in `.kiro/steering/`. They hold facts, not design essays. Long design stays in `docs/`.

Eight are always on: `product.md` (one chapter, about 11 levels, every level clears headlessly with 0 deaths), `tech.md`, `structure.md`, `architecture.md` (dependencies point inward; 600 lines per file; 130 per function; no `any`; no cycles), `glossary.md` (one word per concept, so agents do not invent synonyms), `skills-map.md`, `spec-first.md`, and `team.md`.

Seven load only when the matching path is touched: `asset-pcg-rules.md`, `level-gen-rules.md`, `declarative-chapters.md`, `declarative-comix.md`, `chapter-editor-rules.md`, `comix-editor-rules.md`, `terminal-lab-rules.md`.

The rule that changed agent behavior the most is the declarative rule. Engine code may not name a chapter, a level, a level index, or a comic page. `npm run quality:declarative` rejects it. Levels and comix sequences are JSON. The engine only interprets the vocabulary.

Skills are the procedure layer next to steering: 65 tagged skills. `[WORKFLOW]` 3 (`feature-spec-grill`, `terminal-lab`, `laptop-lab`). `[ASSET PCG]` 14, starting with `credits-art-direction` (one palette, one cel light, no bloom or shadow maps). `[LEVEL GEN]` 9, in order: chapter intake, comic stills, level generator, implementer, editor, and the same chain for 3D comix. `[AUDIO]` 37, the house pipeline plus 36 ElevenLabs CLI skills. `[SOCIAL]` 2. An untagged skill fails `check-agents.mjs`. Level specs may reference existing model, room, and effect ids only.

## MCP

`.kiro/settings/mcp.json` is intentionally empty. Human sessions do not load specialist servers. Each agent lists exact `@server/tool` names, and `npm run quality:mcp` refuses every other tool. `node scripts/harness/mcp-probe.mjs` probes them in the real CLI.

**`credits-forge`** (`scripts/mcp/credits-forge/`, MCP SDK 1.32.2) is the project's own stdio server, 18 tools:

- Assets: `list_assets`.
- Chapters: `list_levels`, `get_level`, `validate_level`, `solve_level`, `write_level`, `get_chapter_file`, `validate_chapter`, `write_chapter_file`.
- Comix: `list_comix`, `get_comix`, `validate_comix`, `write_comix`.
- Terminal Lab: `list_labs`, `get_lab`, `validate_lab`, `run_lab`, `write_lab`.

Writers are fenced. Only `chapters-designer` has `write_level` and `write_chapter_file`. Only `comix-designer` has `write_comix`. Only `terminal-designer` has `write_lab`. `artist` has `list_assets`. `qa` has the read and validate tools and none of the writers. A write that fails validation, fails the 0-death (or 0-damage) run, or carries a stale etag is refused, then a successful write is canonical JSON plus a recompiled catalog. That is the workflow MCP made possible: an agent cannot save a level the solver cannot clear.

**Chrome DevTools MCP** (`chrome-devtools-mcp@1.13.0`) is bound only to `qa`, launched headless from `node_modules`. JavaScript evaluation is not in its tool list. `devtools-url-guard.mjs` allows only localhost, `127.0.0.1`, and `https://*.netlify.app`. `qa` can open the game, screenshot, read console and network, and click. A visual claim in a QA report comes from a screenshot the agent took.

**`@netlify/mcp@1.22.1`** is not a team-agent server. It ships inside the `credits-ship` power.

## Property-based testing

`node scripts/harness/property-tests.mjs` uses fast-check 4.10.2, seed `20261117`, 100 runs per property, and runs inside `npm run quality`. Suites are `terminal`, `laptop`, `comix`, `chapters`, and `gameplay`. A failure prints the shrunk counterexample and the seed. Async properties are refused (a returned Promise would look like a pass). A hang is killed after 20 seconds with the property named. Each feature's designer owns that suite. Spec: `.kiro/specs/property-based-tests/`.

What must always hold:

- **Terminal, both shells.** No line throws. `cp`, `mv`, `chmod`, and `rm` keep their unix meaning. `chmod` previews match modes 000–777. An unreadable file cannot be copied. Empty `sed` patterns are refused. Classic and chapter shells agree on the shared applets. UI state machines (dialog, map, Esc menu, manual) reach only valid states.
- **Laptop.** The state machine stays in known states if timers fire at any moment. One window per app. The loop guard names each loop's line and leaves loop-free code alone. Saved progress does not throw.
- **Comix.** Shipped sequences still simulate after random tuning. The Check tab reports a fixed set of breakages. The canonical writer reproduces every file.
- **Chapters.** Random play on all 11 levels does not throw, and the same play gives the same transcript. A 0-death solve holds for any PID seed. Preview sessions never leak achievement unlocks. Portable save import rejects prototype keys and merges monotonically.
- **Gameplay.** HP stays in range. Dead enemies stay dead. A pickup is collected once. A level is left only when its win rules hold. An unknown Kiro core is refused. Battles: the player acts first, and damage happens on the enemy turn. The 30-second timer's runout is one `timeout` enemy turn. `AppBus` and `PlayEventBus` keep publish order.

Example tests on 11 levels missed seven bugs these properties found:

1. `mv .. j` turned the virtual file system into a cycle, which crashed or hung the game.
2. `ls -l <file>` printed only the name in chapter levels.
3. `sed 's//x/g'` inserted `x` between every character.
4. `cp` copied a file that `cat` could not read.
5. A level-10 Kiro core alias was accepted by `kiro load` and rejected by the exit rule, so the door stayed locked.
6. The chapter and comix checkers crashed on a hand-edited draft.
7. A portable save whose `progress` map contained `toString` read `Object.prototype.toString`. Import now uses `Object.hasOwn` and a forbidden-key list.

Each kept counterexample lives in that property's `examples` array. A property that cannot fail is treated as a bug. Random play must still reach kills, pickups, attacks, and exits, or the suite fails.

## Powers

Three powers in `.kiro/powers/`. Every team agent's shell denies them. A person runs them.

**`credits-ship`** deploys to Netlify. It bundles `@netlify/mcp@1.22.1` and the `ship` skill. `ship.mjs preview` runs the quality gates, the 0-death chapter verify, and the production build, uploads a draft preview, then plays the 11-level chapter to the end in Chrome against that live URL. `prod` promotes that exact build, and only after an explicit yes. A build that was not the played preview is refused. The live site https://out-of-credits.netlify.app was shipped this way on 17 November 2026. Spec: `.kiro/specs/netlify-deploy-power/`.

**`credits-release`** cuts a version. It checks a clean `main`, a matching `package.json` version, and a free tag, runs the gates, and pushes `v<version>` so GitHub Actions builds the Tauri installers, then prepares the Netlify preview. Netlify production stays a second human yes. Spec: `.kiro/specs/release-tags-power/`.

**`credits-tauri-local`** builds an unversioned desktop app from the working tree into a git-ignored output folder and opens it. It does not tag, publish, or replace the production build.

## How the pieces fit

A request lands on `lead-dev` in the CLI or in Crew. Steering tells it the vocabulary and the one-chapter rule. If the change is a new mechanic, spec-first and the grill run before any source file. The owning agent edits only its paths, using its skills and, where it has them, forge tools that will not save a failing level. Hooks re-check on save and at the end of the turn. Property tests and the 16-gate `npm run quality` suite are the stop condition. Shipping is a power a person runs, which plays the preview before production exists.
