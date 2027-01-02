# AGENTS.md — K-Comp Configurator Engineering Guide

> **Read this file first** whenever starting a new development session or reviewing changes in `andkuc/k-comp-configurator`.
> Also read `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, and `docs/BACKLOG.md` (open tickets only; closed ones are in `docs/BACKLOG_DONE.md`, read on demand).

---

## 1. Project Identity & Pedagogical Vision

- **Project:** K-Comp Configurator (`https://github.com/andkuc/k-comp-configurator`)
- **Author & License:** Copyright (c) 2025–2026 **Andreas Kucher** — **PolyForm-Noncommercial-1.0.0** (school-neutral: **never** put school names anywhere in the repository).
- **Companion Hardware & Library Repos:**
  - Stable classroom repo: `https://github.com/andkuc/k-comp`
  - Staging v2 libraries & board package (`kcomp:avr@2.0.0` + `kcomp-driver-pack/3`): `https://github.com/andkuc/k-comp-next`
- **Pedagogical Core ("Opt-In Scaffolding" & "Sliding Scale of Abstraction"):**
  - Make real hardware physics transparent (SRAM, clock, 3.3V/5V logic levels, I²C/UART buses, AVR Timer1/Timer2, ESP32-S3 strapping pins & ADC2/Wi-Fi conflicts) instead of hiding them behind black-box magic.
  - Scaffolding stays strictly opt-in and vendor-neutral — scaling smoothly from visual blocks → scaffolded Flat-C → standard C/C++ → bare-metal, guided by skill presets (`Beginner` / `Intermediate` / `Professional`).
  - Keep every release independently usable and productive (including **100% serverless mode** in the browser).

---

## 2. Non-Negotiable Rules & Guardrails

**Guiding principle: quality before quick wins.** Code quality, architecture and maintainability come before fast results.

- **Solve the cause, do not build around it.** If the code a ticket touches is not solved really well (duplicated logic, a second rule for the same thing, hidden dependencies, scattered special cases), refactor it as part of the ticket.
- **Name it first.** The plan lists the weak spot and the proposed refactoring. Tests that guard the current behavior come before the change.
- **Outside the ticket:** file a row in `docs/BACKLOG.md` instead of a silent work-around.
- **If a stopgap cannot be avoided,** the maintainer decides, and a backlog row records what the clean solution is.

1. **Automated CI Gates Must Always Pass (`npm run check`):** enforced on every pull request by `.github/workflows/ci.yml` (`npm run check` + `npm run boards:sync-server -- --check` + `npm run l10n:stale -- --strict` + `npm run i18n:check`), plus the jobs `mobile-audit` (`npm run audit:mobile` in Chrome against the checked-in list of known violations, `#122`), `browser-flows` (`npm run test:browser`: place, drag, undo, reload and more with a real mouse against the production build, `#210`) and `compare-designs` (`npm run compare:designs`: 500 random designs, before and after; a wanted difference has an entry in `scripts/compare-designs/intended.json`, `#210`); none of the three is part of `npm run check`. `deploy.yml` calls the same workflow before publishing GitHub Pages on `push: main`.
   - `npm run check:arch` (`scripts/check-boundaries.mjs`): enforces strict layer boundaries, acyclic runtime module DAG, 100% SPDX headers, zero legacy `window.KCOMP_*` globals, **global `strict: true` guard**, **100% DOM-free headless core**, rule-based ratchets in `scripts/boundary-rules.mjs` (`[STATE-RATCHET]`, `[HEADLESS+]`, `[HIDDEN-STATE]`: no module-level variables in `src/types/`, `src/boards/`, `src/catalog/` and `src/core/`, board and design are always handed in, and `[PROJECT-WRITE]`: the project changes only through the actions in `src/store/project/`, everybody else reads it), **LOC budget** (450 soft / 550 hard for new runtime files), **at most 25 branches per function** (`[COMPLEXITY]`), and **markup only through `html` and `setHtml()`** (`[MARKUP]` in `scripts/markup-rules.mjs`). What was above one of these three limits before stands with its number in `scripts/baselines.json` and gets smaller with every change (`[BETTER]`, §5.1). The **Content-Security-Policy** in `index.html` runs scripts only as files of the app, and the templates in `deploy/` send the same one (`[POLICY]` in `scripts/policy-rules.mjs`): no `<script>` and no `onclick="…"` in markup, bind with `addEventListener()`.
   - `npm run test:all`: runs all Vitest frontend suites (`src/__tests__/`), the zero-dependency Node 22 compile-service suite (`server/compile-service/server.test.mjs`), and the CLI tooling suites (`scripts/**/*.test.mjs`).
   - `npm run build`: `tsc --noEmit` (100% strict) + `vite build`.
2. **Strict TypeScript & Modularity:**
   - The entire repository compiles under `strict: true`, `noImplicitAny: true`, and `strictNullChecks: true` in `tsconfig.json` (0 non-strict exceptions), and under `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride` and `useUnknownInCatchVariables`. Fix a finding, do not switch its check off. `any` and `@ts-ignore` are forbidden, in tests, too (`[ANY]` in `npm run check:arch`): say the type, or take `unknown` and check it.
   - Favor small, single-responsibility files (< 350–450 lines) with explicit typed contracts and declarative registries (`BoardProfile`, `HardwareConstraintRule`, `FlashStrategy`, `ResetStrategy`, `CompilerProvider`, `WorkspaceModule`, `boards.json`) instead of scattered board-specific `if/else` switches.
3. **Headless Domain Core (100% DOM-Free):**
   - `src/types/`, `src/boards/`, `src/catalog/`, `src/store/`, `src/services/`, and `src/core/` must remain 100% free of `document.*` / DOM access and deterministically unit-testable.
4. **UI, SVG & Licensing Hygiene:**
   - **Zero "Arduino" mentions** in the configurator UI, generated `.ino` sketches, and SVG assets.
   - **Inkscape-safe SVGs:** zero `<filter>` elements; UI chrome stripped cleanly on SVG export.
   - **SPDX headers** on all code/script/workflow files:
     ```ts
     // SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
     // SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
     ```
   - **No school names** anywhere in code, docs, comments, or tests.
   - Keep the quiet attribution line at the very bottom of `README.md`:
     `Built by Andreas Kucher with AI-assisted coding and documentation support (Google Gemini).`
5. **Dependencies, Lazy Loading & Docker Compliance:**
   - Never change `package.json` `dependencies` or `devDependencies` without explicit approval from the maintainer.
   - Heavy modules (`esptool-js`, future CodeMirror 6, Blockly, PCB editor) must be strictly lazy-loaded via dynamic `import()` so the Hardware Workbench pays 0 KB overhead.
   - `server/compile-service/` must remain **zero external npm dependencies** (Node 22 built-ins only). Docker images are built **locally only** (no automated public GHCR image publishing).
   - Server profiles and optional Bearer tokens live **only** in browser `localStorage` (`settingsStore`) — never in `.kcomp.json` or `#cfg=` share links.
6. **Clean Modernization (No Legacy Baggage):**
   - **No backwards compatibility for now** (decision of the maintainer, 2026-12-29). It becomes a topic some day in the more distant future, and only the maintainer says when. Until then project files, share links, drafts, schemas, IDs and internal interfaces may change freely: choose the design that is best today, without migrations, aliases, shims or special cases for older data.
   - Schemas stay clean and canonical (`kcomp-project/1`, `kcomp-ir/1`, `kcomp-driver-pack/3`). A format shared with a companion repo changes there, too, in a step of its own (§3.1).
   - What can no longer be read gets a clear message, never a crash (§5.6).
   - Every `kcomp_*.h` header emitted by the configurator must exist verbatim (exact lowercase) in a registered `DriverPack` under `src/catalog/packs/` (verified by `src/__tests__/integrity.test.ts`).
7. **Modules Are Checked, Parts of a Circuit Are Placed and Wired** (decision of the maintainer, 2027-01-01, `#276`)**:**
   - The app checks the modules (pins, voltage, conflicts, current at USB), a battery or an adapter with a plain lead, and on the Shield the board itself. Whether the other parts of a circuit work together it does not judge, and it says so at the part. What exactly is checked: `docs/ARCHITECTURE.md` §3.D 6. *(`src/__tests__/parts-not-checked.test.ts`.)*
   - A new check for circuits needs a circuit from a lesson. One that only a random test or a review came up with is no reason for it. *(Review.)*

---

## 3. Collaboration Workflow (Human + LLM)

1. **One Chat = One Focused Milestone or Ticket Batch** (e.g., `v0.5.x` stabilization vs. `v0.6.0` Program Workspace; `andkuc/k-comp-next` stays in its own chat).
2. **Plan Before Patching:** Inspect affected files first, state a concise change plan, then implement.
3. **Small, Focused Iterations:** Do not mix unrelated refactorings, bugfixes, and new features in the same patch. "Small" means focused, not makeshift: a refactoring the ticket needs belongs to the ticket, as its own step before the fix or feature. Deliver compact **Changed-Files-ZIPs** by default (full ZIP only on explicit request).
4. **Regression Test Rule:** Every real-world bug fix should add or extend a deterministic Vitest or `node:test` case so it cannot regress.
5. **Keep Living Docs Current:** When closing a ticket, move its row (status `done`, with the resolution note) from `docs/BACKLOG.md` to the same section in `docs/BACKLOG_DONE.md`; update `docs/ROADMAP.md` when completing milestones. Implemented plans and concepts go to `docs/archive/`.

---

## 4. Token & Context Navigation (LLM + Human Efficiency)

To preserve deep reasoning quality without wasting context tokens on megabyte data dumps:

1. **Never Read Mega-Data Files Wholesale:** Do **not** read `src/catalog/packs/**/*.json` (230–640 KB each) or full `src/i18n/{en,de,sq}.ts` (75 KB each) into context. Individual external modules live compactly under `catalog/modules/<id>/`. Use the zero-dependency CLI tools for packs and translations:
   - **Inspect a driver pack or single driver:**
     - `npm run pack:inspect -- --summary`
     - `npm run pack:inspect -- <driverId|componentId> [--lang=de] [--full]`
     - `npm run pack:inspect -- --diff-catalog`
     - `npm run pack:inspect -- --list [--cardinality=singleton|multi] [--loop-required]`
   - **Check outdated module guide translations (`sourceHash`):**
     - `npm run l10n:stale` (or `--strict` for CI)
   - **Inspect or edit UI translations atomically across EN/DE/SQ:**
     - `npm run i18n:check`
     - `node scripts/i18n-tool.mjs get <keyOrSubstr>`
     - `node scripts/i18n-tool.mjs set <key> --en "..." --de "..." --sq "..." [--after <key>]`
     - `node scripts/i18n-tool.mjs remove <key>`
     - `node scripts/i18n-tool.mjs unused [--strict]` (keys no source references; enforced in `npm run test:scripts`)
   - **Sync server compile-service `boards.json` from `src/boards/*/board.json`:** `npm run boards:sync-server` (or `--check` for CI drift verification).
   - **Sync driver packs & board bundles (pinned in `sync-sources.json`):** `npm run sync` (all enabled sources) or `npm run sync -- --source <id> [--dry-run] [--local=<path>]`. `npm run pack:sync` is a shortcut for `--source kcomp-avr-v2`. To move to a new upstream release, bump `ref` in `sync-sources.json` (and matching board `compile` pins) first; `--ref=<tag>` without that bump only warns and fails the version-pin test.
2. **Always Read Real Logic & Schemas Thoroughly:** The rule above applies **only** to tabular/generated data files — never skip reading actual application code (`src/core/`, `src/services/`, `src/ui/`, `src/workspaces/`) or JSON Schemas (`docs/schemas/`).
3. **Scope Code Searches Cleanly:** Exclude `src/catalog/packs/` when grepping for TypeScript symbols so search output stays clean and noise-free. See the **Task → Files** table in `docs/ARCHITECTURE.md` for fast entry points.

---

## 5. Definition of Done

A gate guarantees, a text only reminds. Each point says what checks it: a script in CI, or the reviewer until the ticket named there brings the script.

1. **Leave it better, measurably.** Whoever changes a file or function that stands in `scripts/baselines.json` (lines per file, branches per function, markup by hand) lowers its number in the same ticket. Changed names, comments, imports and exports do not count. An exception stands with ticket and reason in `scripts/baseline-exceptions.json`, and the maintainer decides on it. *(`[BETTER]` in `npm run check:arch`; `-- --lower` writes the new numbers.)*
2. **One commit, one purpose,** in this order: tests that guard the current behavior, refactoring that changes no behavior, fix or feature. A mechanical change across many files is a commit of its own. Whoever does not commit hands the steps over one by one. *(Review.)*
3. **Every new rule gets a gate.** What no script can check becomes a question of the review, not one more rule. Text that only repeats what a gate reports is removed. *(Review.)*
4. **No legacy baggage.** Whoever changes a format, an ID or an interface changes everything in the repo that uses it and removes the old way in the same ticket: presets, tests, golden files, docs. Nothing stays behind for older data (§2.6). *(Review.)*
5. **Everything from outside is untrusted:** project files, share links, serial data, answers of servers. Validate it where it comes in, escape it where it goes into the page (`docs/ARCHITECTURE.md` §3.H). *(Fields of a project: `tsc` and `project-format.test.ts`. The way into the page: `[MARKUP]` in `npm run check:arch`. What the page may run: `[POLICY]` there and the flow `policy` in `npm run test:browser`. All else: review.)*
6. **No silent failure.** A swallowed error says in a comment why it does no harm. For all others the user learns what happened and what to do. *(An empty `catch` without a reason, and copying past `copyOrSay()`: `[SILENT]` in `npm run check:arch`. All else: review.)*
7. **Checks are part of the product.** A script that proved a change belongs into the repo if it would prove the next one, too. *(Review. Three to build on: `test:browser`, `design-golden` and `compare:designs`, see `docs/ARCHITECTURE.md` §3.C.)*
8. **Decisions are written down:** context, choice, rejected alternatives. They stand in the resolution note of the ticket until `#217` gives them a place of their own. *(Review.)*
9. **A fresh session reviews.** `/review-diff` runs before the commit, in a session that did not write the code. The author does not approve their own change. *(Maintainer.)*
10. **Explainable to a student.** If it takes more than a paragraph to say what a module does and why, it is not simple enough yet. *(Review.)*
