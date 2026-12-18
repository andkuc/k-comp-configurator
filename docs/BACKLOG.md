# K-Comp Configurator — Backlog

Open, parked and on-hold tickets only. Closed tickets (with their full resolution notes) live in [`BACKLOG_DONE.md`](./BACKLOG_DONE.md); ticket numbers stay stable across both files.  
**Working Rule:** Keep iterations small and single-purpose (either bugfixes/UX **or** one behavior-preserving refactoring), verify `npm run check` passes, and when a ticket is closed move its row (status `done`) to the same section in `BACKLOG_DONE.md`.

---

## Open Tickets — Real-Hardware QA & UX (`P0` / `P1`)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#01` | `P0` | Hardware / Docker | End-to-end verification on real **K-Comp V2** with `kcomp:avr:kcomp_v2` (OLED + START + LED + BMP280 + BMI160): test `Verify`, `Build & Flash`, `@KTEST` self-test, and live serial monitor; log any findings as sub-tickets below. | `open` |
| `#02` | `P0` | Hardware / Docker | End-to-end verification on **ESP32-S3 DevKitC-1** (full Docker build via `npm run compiler:build`, i.e. `INSTALL_GROUPS=all`): test multi-segment flashing, native USB re-enumeration (`0x303A`), and `@KTEST` (`Wire.begin(8, 9)`). | `open` |
| `#03` | `P1` | UI / Themes / i18n | Visual sweep across **Dark Mode & WCAG-AA Light Mode** and **EN / DE / SQ** (toolbar wrapping, self-test panel, compile diagnostics, and Settings modal on compact 1024 px laptop screens). | `open` |

---

## Open Tickets — Core System & Architecture Hardening (`P1` / `P2`)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#07` | `P2` | Modularity | Incrementally split and strict-type remaining large files: `component-cards.ts` and `src/main.ts`. *(`#07a`: `device-plotter.ts` split into `src/workspaces/views/device/plotter/`; `#07b`: `wire-layer.ts` split into strict submodules under `src/ui/workbench/wires/` & removed from `MAX_LINES_BASELINE` + `LEGACY_NON_STRICT_FILES`; `routing.ts` split into `src/core/routing/` & removed from `MAX_LINES_BASELINE` alongside Routing/Rendering Audit fixes `R1`–`R8` + `routing-geometry.test.ts`.)* | `open` |
| `#08` | `P2` | Manifest / Sync | Once `andkuc/k-comp-next` is promoted to `andkuc/k-comp` (`v2.0.0`), point `sync-sources.json` (`kcomp-avr-v2` `repo`/`ref`) and `src/boards/kcomp-v2/board.json` `compile.coreVersion`/`packageIndexUrl` at the `andkuc/k-comp` `v2.0.0` release, re-sync via `npm run pack:sync`, regenerate `server/compile-service/boards.json` via `npm run boards:sync-server`, and rebuild the local Docker image. *(Currently pinned to `andkuc/k-comp-next@v2.0.0-rc7` in `sync-sources.json`, `pack-lock.json`, `kcomp-v2/board.json` `compile` and `server/compile-service/boards.json`, kept in step by the "Upstream Version-Pin Consistency" test since `#52` part 2; legacy `kcomp-manifest.json` retired in `#44`. Prep done 2026-12-18: removed the `kcomp:avr`-only `KCOMP_INDEX_URL`/`KCOMP_AVR_VERSION` overrides from `install-toolchains.mjs`, `Dockerfile` and `docker-compose.yml`, so the image installs exactly the `boards.json` pins and the switch needs no Docker edits; `node:test` regression in `server.test.mjs`.)* | `open` |

---

## New Findings & Notes (Append Rows Here During Testing)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#10` | `P1` | *(Area)* | *(Record new real-hardware observations, UI glitches, or ideas here…)* | `open` |
| `#11` | `P1` | Modularity | Consider integration of a real signal analyzer communicating via usb and show a plot widget.  | `open` |
| `#18` | `P1` | Hardware / Docker | Add MicroPython support for the ESP32. *(M1 done: pluggable `CodeEmitter` registry, `micropython-esp32` profile, Python highlighter & `.py` export; M2 done: zero-dependency serverless Web Serial Raw-REPL `MicroPythonReplFlasher` + standalone `selftest.py` (`_kcomp_selftest.py` without touching `main.py`) + Device Workspace `Upload & Run .py` & `Run Self-Test (.py)` controls; M3 intentionally parked as `#31` pending classroom alignment — see `docs/MICROPYTHON_M3_DECISIONS.md`.)* | `open` |
| `#49` | `P2` | Pedagogy / Exercises / AI | **Declarative Programming Exercises & Optional AI Peer / Solution Reviewer *(Future Idea, `v0.5.0+`)*:** Explore storing curated, declarative programming exercises inside the configurator (or external exercise packs) that students can select and solve directly on real boards (e.g. K-Comp V2). Background: first-year learners work through many classic standard exercises from introductory programming scripts — these can be transformed, extended, or adapted into tangible embedded tasks (combining loops, state machines, arrays, and I/O with onboard OLED/buttons/LEDs/sensors) with optional matching hardware presets and acceptance criteria. Builds cleanly on the optional AI assistant (`#32`) in two distinct opt-in pedagogical modes: **(1) Restrained Peer / Socratic Coach** during solving (gentle hints and guiding questions without spoiling full solutions) and **(2) Solution Review / Check Instance** for completed student code (identifying bugs, hardware/timing/SRAM pitfalls, edge cases, and concrete improvement suggestions). | `open` |
| `#50` | `P1` | Shield PCB / 3D / Catalog | **Physical 2D/3D Breakout Module Models (`v0.5.0`):** Bring Shield-mountable catalog modules to exact physical footprints, uniform-scale `module.svg` artwork (`svgCropRect` ↔ `pinAnchors` zero-drift), mounting holes, and lightweight 3D bodies. Live per-module tracker & golden checklist: [`docs/SHIELD_MODULES_STATUS.md`](./SHIELD_MODULES_STATUS.md) *(5/50 done: `bmi160`, `bmp280`, `aht10`, `oled-ssd1306`, `ina219`)*. | `open` |

---

## Epic — Architecture & Multi-Repo Hardening (2026 Dual-Agent Audit)

> **Audit Sources:** [`docs/ARCH_AUDIT_CROSS_REPO.md`](./ARCH_AUDIT_CROSS_REPO.md) · [`docs/ARCH_AUDIT_2026.md`](./ARCH_AUDIT_2026.md)  
> **Execution Model:** Small single-purpose feature branches with Maker–Checker cross-reviews (`CLAUDE.md` + `AGENTS.md`) and full `npm run check` gating before merge.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#53` | `P1` | Architecture / Tests | **Paket B — Boundary Ratchets & `architecture.test.ts` Split:** Extend `scripts/check-boundaries.mjs` with rule-based ratchets (`[STATE-RATCHET]` counting `core/state` imports, `core ↛ store` with the 3-file baseline, and `[HEADLESS+]` for `window.`/`localStorage`/`HTML*Element`/`SVG*Element` with explicit baseline); remove duplicated hardcoded-path boundary checks from `src/__tests__/architecture.test.ts` (1241 LOC) and split UI regression checks into focused test files (`ui-catalog.test.ts`, `ui-onboard.test.ts`, `settings-presets.test.ts`), pruning brittle CSS regex assertions where no real invariant is guarded. | `open` |
| `#54` | `P1` | Core / State | **Paket C — Incremental `state` Decoupling (3 Small PRs):** **(C1)** Introduce `projectStore.commit(label, mutator)` encapsulating undo snapshot, mutation, and recompute (migrating `mutations.ts` first, then remaining emitters) + add recompute & persistence roundtrip invariant tests; **(C2)** split `WorkbenchState` into typed slices (`DocumentState & UiSessionState & InteractionState & RuntimeCaches`), migrate the 10 duplicated UI fields to `uiSessionStore` only, and move `boardSvgEl`/`svgCache` out of `src/core/` into UI; **(C3)** pass explicit snapshots into `deriveWorkspace(snapshot)` / hardware resource calculators and make `WorkspaceDescriptor` self-contained (`featureKey`, `load()`) to eliminate hardcoded switches in `src/workspaces/shell.ts`. | `open` |
| `#55` | `P2` | Cross-Repo / Multi-Board | **Paket D — Cross-Repo Producer Validation, `l10n` Freshness & Board #4 Readiness:** Publish/validate canonical JSON Schemas in `k-comp-next` and `TinyArcBuddy` CI, standardize `codeProfileId: "board-driver-cpp"` (removing the `kcomp-avr` alias), clean up legacy `kcomp-manifest.json`/`kcomp-board-profile.json` and any plaintext hygiene regexes, extend `sourceHash` staleness checks to `k-comp-next` docs and board `l10n.*.json`, and — **only when preparing Board #4 (e.g. RP2040 / ESP32-C6)** — replace remaining `mcu.family`/`onboard_*` literals with declarative board capabilities and evaluate exporting `kcomp-v2` as a `board-bundle`. | `open` |
| `#62` | `P2` | Cross-Repo / Flashing | **USBasp on Windows with one driver (WinUSB) for avrdude and WebUSB:** Both board packages pin `avrdude 6.3.0-arduino17` (`k-comp-next:package_kcomp_index.json`, `TinyArcBuddy:scripts/build_package.py` → `package_tinyarcbuddy_index.json`). avrdude 6.3 talks libusb-0.1 on Windows, so a USBasp needs the `libusbK`/`libusb-win32` driver (as `TinyArcBuddy:docs/booklet/tutor_guide_content.json` instructs via Zadig), while the configurator's WebUSB USBasp flasher (`src/services/flash/usbasp-protocol.ts`) needs `WinUSB`; one device can hold only one driver. Fix: (1) bump the `avrdude` `toolsDependencies` in both repos to an Arduino build ≥ 7.x (libusb-1.0, works with WinUSB; check the exact version in the Arduino tools index and that the `platform.txt` patterns still work); (2) switch the Zadig step in the TinyArcBuddy tutor guide from `libusbK` to `WinUSB` (Zadig itself stays); (3) release both, then bump the pins here (`sync-sources.json`, board `compile` pins, `npm run boards:sync-server`); (4) verify on real Windows hardware that `avrdude -c usbasp` and the configurator's direct USBasp flash both work with WinUSB. Not affected: the normal K-Comp V2 upload (MCP2221 serial + Optiboot, HID reset, no Zadig). | `open` |

---

## Parked / Decision-Gated — MicroPython Driver-Pack v3 (`M3`)

> **Deliberately parked until classroom requirements are clarified** — see full decision log & practitioner checklist in [`docs/MICROPYTHON_M3_DECISIONS.md`](./MICROPYTHON_M3_DECISIONS.md).  
> M1 (Codegen + Highlighter + `.py` Export) and M2 (Serverless Web Serial Raw-REPL + `_kcomp_selftest.py`) are already shipped and independently productive.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#31` | `P2` | MicroPython / Driver-Pack | **MicroPython `micropython-esp32` Driver-Pack v3 (`M3`) — Parked Pending Clarification:** Before authoring Python module drivers, clarify with practitioners: **(Q1)** driver distribution strategy (stock MicroPython built-ins only vs. curated MIT Pure-Python `/lib/*.py` with Raw-REPL auto-deploy vs. matching existing Thonny/`mip` package names — **no C-wrapper / custom firmware** around AVR `kcomp_*.h`), **(Q2)** idiomatic OOP Python API style, **(Q3)** concrete Wave-1 module list (6–12 classroom modules + check for missing catalog modules like external SSD1306 OLED, DHT22, standalone HC-SR04), and **(Q4)** SSOT repo location (in-repo pilot vs. companion repo). Full analysis, trade-offs & ready-to-wire touchpoints documented in [`docs/MICROPYTHON_M3_DECISIONS.md`](./MICROPYTHON_M3_DECISIONS.md). | `on-hold` |

---

## Parked / Frozen — Optional Local-LLM AI Assistant & RAG Export (`#32`)

> **Deliberately frozen after Phase 0 & Phase 1** pending external cluster/CORS/SSE/student-token clarification — full concept & Clean-Eject architecture in [`docs/AI_ASSISTANT_CONCEPT.md`](./AI_ASSISTANT_CONCEPT.md), resume checklist in [`docs/AI_ASSISTANT_RESUME.md`](./AI_ASSISTANT_RESUME.md).  
> Built as a **100% optional, vendor-/school-neutral, lazy-loaded extension (`src/extensions/ai-assistant/`)** with a build-time kill-switch (`VITE_ENABLE_AI_ASSISTANT=false`), runtime default-off, `sessionStorage`-default token handling, zero core imports, and clean removal in minutes.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#32` | `P2` | Extension / AI / Docs | **Optional OpenAI-Compatible AI Assistant Console & SSOT RAG Exporter *(Frozen — Resume Later)*:** **(Phase 0 — done)** Zero-dep `scripts/export-rag-docs.mjs` (`npm run docs:export-rag -- --lang=de --flat`) + regression tests in `scripts/scripts.test.mjs` exporting chunk-optimized Markdown + `SYSTEM_PROMPT.txt`; **(Phase 1 — done, frozen pending live cluster rollout)** Clean-Eject isolated extension (`src/extensions/ai-assistant/`) with build-time kill-switch (`VITE_ENABLE_AI_ASSISTANT=false`), runtime default-off, `sessionStorage`-default tokens + logout, skill-preset-adaptive prompting, deterministic live workspace context chips & preview (`context-builder.ts`), OpenAI-compatible SSE streaming client + `<think>` filter (`http-client.ts`), lazy Side-Drawer UI (`drawer-view.ts`), optional `.env.local` Vite dev proxy (`/_dev-ai`), EN/DE/SQ i18n, and unit tests (`src/__tests__/ai-assistant.test.ts`); **(Phase 2, `v0.5.0+` — on-hold)** live cluster CORS/SSE/student-token verification, optional editor context hook & configurable user-confirmed snippet suggestions. | `on-hold` |
