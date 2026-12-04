# Field Terminal landing tab: tasks

Status: see requirements.md

- [x] 1. Home document holds both views. `/manual.html` redirects onto `/?terminal=1`. Header, router, and active mark treat Field Terminal as the Home book view. _Req 1–7, 10_. Gates: `node scripts/harness/hub-unit.mjs`
- [x] 2. Locked card and book mount from the landing, title theme stays, page-turn sounds stay. _Req 8, 9, 11_. Gates: `node scripts/harness/manual-smoke.mjs`, `node scripts/harness/audio-smoke.mjs`
- [x] 3. Landing smoke: in-page switch from another tab, brand returns to the hero, old `/manual.html` URLs land on Home. _Req 1–8, 10_. Gates: `node scripts/desktop/landing-smoke.mjs`
- [ ] 4. Docs: architecture, tech, structure, AGENTS.md, CLAUDE.md. Layer rule `hub/` → `ui/`. _Req 10_. Gates: `npm run quality` (docs and the layer rule are in; `quality:size` still fails on `scripts/desktop/landing-smoke.mjs`, which was already over the limit in this working tree)
