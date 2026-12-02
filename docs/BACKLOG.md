# K-Comp Configurator — Backlog (`v0.4.6` Consolidation)

Central working list for bugfixes, UX improvements, and core refactoring.  
**Working Rule:** Keep iterations small and single-purpose (either bugfixes/UX **or** one behavior-preserving refactoring), verify `npm run check` passes, and mark completed tickets `done`.

---

## Open Tickets — Real-Hardware QA & UX (`P0` / `P1`)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#01` | `P0` | Hardware / Docker | End-to-end verification on real **K-Comp V2** with `kcomp:avr:kcomp_v2` (OLED + START + LED + BMP280 + BMI160): test `Verify`, `Build & Flash`, `@KTEST` self-test, and live serial monitor; log any findings as sub-tickets below. | `open` |
| `#02` | `P0` | Hardware / Docker | End-to-end verification on **ESP32-S3 DevKitC-1** (full Docker build with `INSTALL_ESP32_CORE=true`): test multi-segment flashing, native USB re-enumeration (`0x303A`), and `@KTEST` (`Wire.begin(8, 9)`). | `open` |
| `#03` | `P1` | UI / Themes / i18n | Visual sweep across **Dark Mode & WCAG-AA Light Mode** and **EN / DE / SQ** (toolbar wrapping, self-test panel, compile diagnostics, and Settings modal on compact 1024 px laptop screens). | `open` |

---

## Open Tickets — Core System & Architecture Hardening (`P1` / `P2`)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#04` | `P1` | Modularity | **Behavior-preserving split of `src/workspaces/views/device-view.ts` (~72 KB)** into focused submodules under `src/workspaces/views/device/` (`shared.ts`, `device-shell-template.ts`, `device-compile-panel.ts`, `device-selftest-panel.ts`, `device-flash-controls.ts`, `device-flash-info-modal.ts`, `device-monitor-panel.ts`) orchestrated by a lean `device-view.ts`. | `done` |
| `#05` | `P1` | Strict TS | Bring **`src/core/codegen.ts`** and **`src/core/routing.ts`** under `tsconfig.strict.json` (`strict: true`) to prepare a clean foundation for `v0.5.0` ProgramIR & CodeMirror 6. | `done` |
| `#06` | `P2` | Headless Core | Extract SVG DOM creation from `src/core/breadboard.ts` and `src/core/carrier-breadboard.ts` into `src/ui/workbench/` (`breadboard-svg.ts`, `carrier-breadboard-svg.ts`), making both core modules 100% DOM-free & `strict: true` (and verified in `architecture.test.ts`). | `done` |
| `#07` | `P2` | Modularity | Incrementally split and strict-type remaining large files: `component-cards.ts` and `src/main.ts`. *(`#07a`: `device-plotter.ts` split into `src/workspaces/views/device/plotter/`; `#07b`: `wire-layer.ts` split into strict submodules under `src/ui/workbench/wires/` & removed from `MAX_LINES_BASELINE` + `LEGACY_NON_STRICT_FILES`; `routing.ts` split into `src/core/routing/` & removed from `MAX_LINES_BASELINE` alongside Routing/Rendering Audit fixes `R1`–`R8` + `routing-geometry.test.ts`.)* | `open` |
| `#08` | `P2` | Manifest / Sync | Once `andkuc/k-comp-next` is promoted to `andkuc/k-comp` (`v2.0.0`), switch `KCOMP_INDEX_URL` in `server/compile-service/Dockerfile` & `docker-compose.yml` and refresh `src/catalog/kcomp-manifest.json`. *(Currently pinned cleanly to `andkuc/k-comp-next@v2.0.0-rc4` in Docker & `kcomp-manifest.json`.)* | `open` |
| `#09` | `P1` | Hardware / Docker | Compiling a ESP32 sample code fails. *(Resolved: 1) honest installed-core partitioning in `config.mjs`/`server.mjs` + Device UI/doctor hints when AVR-only image lacks `esp32:esp32`, 2) explicit `exec` mount on `/tmp/kcomp-builds` tmpfs & `INSTALL_ESP32_CORE` arg in `docker-compose.yml` fixing PyInstaller `esptool` `libz.so.1: failed to map segment` under `read_only: true`, verified live with full 4-segment ESP32-S3 build + `node:test` regressions.)* | `done` |
| `#29` | `P1` | Tooling / DX | **Maintainability & Token-Efficiency Toolkit** — Add zero-dependency CLI tools (`scripts/inspect-pack.mjs`, `scripts/i18n-tool.mjs`) + regression suite (`scripts/scripts.test.mjs`), upgrade `scripts/check-boundaries.mjs` with Strict-TS, DOM-free core, and LOC (450 soft / 550 hard) ratchets, and update `AGENTS.md` & `docs/ARCHITECTURE.md` with Token/Context Navigation rules and Task→Files routing. | `done` |
| `#30` | `P1` | Modularity | **Behavior-preserving split of `src/core/codegen.ts` (973 LOC)** into focused strict-TS submodules under `src/core/codegen/` (`types.ts`, `hardware-emitter.ts`, `block-emitter.ts`, `cpp-highlighter.ts`) orchestrated by a lean `src/core/codegen.ts` barrel, tightening the LOC ratchet (`MAX_LINES_BASELINE`). | `done` |

---

## New Findings & Notes (Append Rows Here During Testing)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#10` | `P1` | *(Area)* | *(Record new real-hardware observations, UI glitches, or ideas here…)* | `open` |
| `#11` | `P1` | Modularity | Consider integration of a real signal analyzer communicating via usb and show a plot widget.  | `open` |
| `#12` | `P1` | Code Blocks | Only leave Show Blocks and only make Blocks available via the already existing popup. | `done` |
| `#13` | `P1` | Code Blocks | Develop a sound pedagogical concept for block categories and block types. *(Concept in [`docs/CODE_BLOCKS_CONCEPT.md`](./CODE_BLOCKS_CONCEPT.md); **P1–P3 shipped**: strict 23-pattern registry (`19 universal + 4 hw_context`), pure `PatternEvalContext`, `PatternNameScope`, `PatternContribution` assembler, C++/MicroPython emitters, declarative config editor, language-adaptive guide with Anti-Patterns, tier filter & Inkscape-safe SVGs, EN/DE/SQ "Struktur-Muster" i18n, and Python-AST contract gate. P4 `ProgramIR` bridge scoped for `v0.5.0`.)* | `done` |
| `#14` | `P1` | UI | Show auto reset in the 'Device' UI only when supported by browser and display some info about it. | `done` |
| `#15` | `P1` | UI | Restructure the 'Device' UI. Right now it is hard to understand even for a professional. | `done` |
| `#16` | `P1` | UI | Update the Module information according to the new v2 library. *(Resolved via SSOT Driver-Pack v3 Epic `#20`–`#28`, synced from `k-comp-next@v2.0.0-rc4`.)* | `done` |
| `#17` | `P1` | Documentation / UI | Develop a concept for transforming the current .docx/.pdf library documentation to a maintainable format/structured system and integrate it seamlessly into k-comp-configurator. *(Resolved via Markdown → HTML/CSS → PDF + `pack-l10n.{en,de,sq}.json` pipeline in `#20`, `#23`, `#26`.)* | `done` |
| `#18` | `P1` | Hardware / Docker | Add MicroPython support for the ESP32. *(M1 done: pluggable `CodeEmitter` registry, `micropython-esp32` profile, Python highlighter & `.py` export; M2 done: zero-dependency serverless Web Serial Raw-REPL `MicroPythonReplFlasher` + standalone `selftest.py` (`_kcomp_selftest.py` without touching `main.py`) + Device Workspace `Upload & Run .py` & `Run Self-Test (.py)` controls; M3 intentionally parked as `#31` pending classroom alignment — see `docs/MICROPYTHON_M3_DECISIONS.md`.)* | `open` |
| `#19` | `P1` | Documentation / UI | Check, whether multiple modules of a kind really are supported by the k-comp libraries (e.g. DS18B20). *(Resolved via full 39-library audit in `#21` + dynamic `driver-cardinality.ts` rule in `#25`.)* | `done` |

---

## Epic — Library SSOT, Pluggable Driver Packs (`kcomp-driver-pack/3`) & Structured Docs (`k-comp-next` ↔ `k-comp-configurator`)

Cross-repository architecture rework keeping **Hardware Physics** (`components.json` + SVGs), **Board/MCU Physics** (`BoardProfile`), and **Pluggable Driver/Language Packs** strictly separated. `andkuc/k-comp-next` serves as the machine-readable **Single Source of Truth (SSOT)** for the primary student **Driver Pack (`kcomp-avr-v2`)** and structured module documentation, while keeping the configurator cleanly open for future packs (`micropython-esp32`, `avr-gcc-baremetal`, `avr-asm-baremetal`, etc.) without hardcoded per-language engine branches.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#20` | `P1` | Architecture / Schema | **Define Pluggable Driver-Pack Contract (`kcomp-driver-pack/3`)** — Specify a versioned JSON Schema separating library/language facts from hardware physics, shared by `k-comp-next` (reference pack `kcomp-avr-v2`) and future packs (`micropython`, `avr-gcc`, `avr-asm`). Covers: pack metadata (`packId`, `codeProfileId`, `language`, `supportedMcus`), target-language API (`functions`, `params`, `returns`, `phase`, `structs`, `macros`), **driver-level cardinality & multi-instance support** (`maxInstances`, `multiInstanceMode`), **mutual exclusions & MCU resource claims** (`conflictsWith`, AVR timers, buses, DIPs), **driver pin constraints**, **runtime update-loop contracts** (`updateFn`, `maxPeriodMs` / `minCallHz`, blocking/delay sensitivity), **additive driver pitfalls**, and structured doc references. *(Schemas under `docs/schemas/`, strict TS contract `src/types/driver-pack.ts`, headless validator `src/catalog/driver-pack-validator.ts`, and multi-pack contract test suite.)* | `done` |
| `#21` | `P1` | `k-comp-next` / Libraries | **Audit & Annotate K-Comp v2 Driver Libraries** — Inspect every library in `andkuc/k-comp-next` for true multi-instance vs. singleton safety (static buffers/state, e.g. DS18B20, servos, UARTs — `#19`), mutually exclusive resource usage, pin/voltage restrictions, required `update*()` polling rates, and common student pitfalls; author per-library metadata (`kcomp.meta.json` / structured header annotations) right alongside each `.h`/`.cpp`. *(All 39 driver libraries audited & shipped in `k-comp-next@v2.0.0-rc4`.)* | `done` |
| `#22` | `P1` | `k-comp-next` / Tooling | **Upgrade `tools/generate_manifest.py` + CI Drift Validator** — Extend `generate_manifest.py` in `andkuc/k-comp-next` to parse C headers (functions, parameters, structs, enums, `#define`s), merge per-library metadata into `kcomp-driver-pack/3`, validate against the JSON Schema, and fail CI on undocumented public APIs, stale signatures, or invalid constraint tags. *(Shipped in `k-comp-next@v2.0.0-rc1`..`rc4`.)* | `done` |
| `#23` | `P1` | `k-comp-next` / Docs | **Migrate Word (`.docx`) Docs to Structured Markdown + Automated PDF Pipeline** — Convert the 2–3-page module sheets into structured, Git-diffable Markdown/frontmatter documents (separating Hardware/Physics from Driver API, Pitfalls & Lab Tasks) with a single build pipeline generating both printable 2–3-page PDFs and structured JSON/HTML fragments for the configurator (`#17`). *(All 39 drivers + 43 physics guides EN/DE/SQ shipped in `k-comp-next@v2.0.0-rc4`.)* | `done` |
| `#24` | `P1` | Configurator / Catalog | **Pluggable Driver-Pack Registry & Sync Pipeline (`src/catalog/manifest.ts`)** — Upgrade `src/types/` and `src/catalog/manifest.ts` into a generic `DriverPack` registry keyed by `CodeProfileId` (strict TS, 100% DOM-free, graceful generic fallback for uncovered modules), load `kcomp-avr-v2` as pack #1, add a reproducible sync script (`scripts/sync-manifest.mjs`), and validate schema parity in `src/__tests__/integrity.test.ts`. *(Implemented: `driver-pack-registry.ts`, `scripts/sync-manifest.mjs`, synced `v2.0.0-rc4` + SHA-256 `pack-lock.json` gate.)* | `done` |
| `#25` | `P1` | Configurator / Rules | **Driver-Pack-Driven Constraint Rules (`src/core/hardware/rules/`)** — Keep hardware-physics rules universal while evaluating software rules dynamically against the active `DriverPack`: enforce driver `maxInstances` / singleton restrictions (`#19`), flag mutually exclusive modules & shared MCU resource conflicts (timers, buses, pins), and emit advisories when blocking calls or combinations threaten required `update*()` polling cadences. *(Implemented: `driver-cardinality.ts`, `driver-resources.ts`, `driver-loop-cadence.ts`.)* | `done` |
| `#26` | `P1` | Configurator / UI | **Layered Module Info, `ƒx API` Browser & Pitfalls UI** — Render Hardware/Physics sections unconditionally from layer 1 while driving Programming/API, Pitfalls, **Update-Cadence badges** (e.g. `update*() ≤ 20 ms`), and localized in-app guides (EN/DE/SQ) directly from the active `DriverPack` (`#16`, `#17`), retiring hand-duplicated entries in `library-api-data.ts` and `component-guide-data.ts`. *(All 39 K-Comp drivers + 43 physics guides served live from `kcomp-avr-v2@v2.0.0-rc4`; `library-api-data.ts` & `component-guide-data.ts` pruned to only the 9 non-K-Comp fallback modules with 0-overlap CI gate.)* | `done` |
| `#27` | `P2` | Configurator / Codegen | **Driver-Pack-Aware Code Generation & Loop-Cadence Hints (`src/core/codegen.ts`)** — Leverage the active `DriverPack`'s `loopContract` and `pitfalls` in `codegen.ts` (and future `v0.5.0` ProgramIR / multi-language profiles like MicroPython `#18` or bare-metal AVR) to emit required non-blocking `update*()` calls, contextual timing hints, and verified API signatures. *(Wired into `codegen.ts`, `code-profiles.ts`, and `resources.ts` SRAM with Dual-Read fallback.)* | `done` |
| `#28` | `P2` | QA / CI | **Cross-Repo Contract Test Suite & Multi-Pack Proof** — Add deterministic contract tests in `k-comp-next` (Python) and `k-comp-configurator` (Vitest) guaranteeing zero drift between headers, `kcomp-driver-pack/3`, structured docs, and UI/rules, plus a lightweight mock second pack (e.g. MicroPython / bare-metal) proving zero engine coupling before promoting `k-comp-next` → `k-comp` (`#08`). *(Verified across real `kcomp-avr-v2@v2.0.0-rc1`, `micropython-esp32`, and `avr-gcc-baremetal` in `driver-pack-contract.test.ts` & `integrity.test.ts`.)* | `done` |

---

## Parked / Decision-Gated — MicroPython Driver-Pack v3 (`M3`)

> **Deliberately parked until classroom requirements are clarified** — see full decision log & practitioner checklist in [`docs/MICROPYTHON_M3_DECISIONS.md`](./MICROPYTHON_M3_DECISIONS.md).  
> M1 (Codegen + Highlighter + `.py` Export) and M2 (Serverless Web Serial Raw-REPL + `_kcomp_selftest.py`) are already shipped and independently productive.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#31` | `P2` | MicroPython / Driver-Pack | **MicroPython `micropython-esp32` Driver-Pack v3 (`M3`) — Parked Pending Clarification:** Before authoring Python module drivers, clarify with practitioners: **(Q1)** driver distribution strategy (stock MicroPython built-ins only vs. curated MIT Pure-Python `/lib/*.py` with Raw-REPL auto-deploy vs. matching existing Thonny/`mip` package names — **no C-wrapper / custom firmware** around AVR `kcomp_*.h`), **(Q2)** idiomatic OOP Python API style, **(Q3)** concrete Wave-1 module list (6–12 classroom modules + check for missing catalog modules like external SSD1306 OLED, DHT22, standalone HC-SR04), and **(Q4)** SSOT repo location (in-repo pilot vs. companion repo). Full analysis, trade-offs & ready-to-wire touchpoints documented in [`docs/MICROPYTHON_M3_DECISIONS.md`](./MICROPYTHON_M3_DECISIONS.md). | `on-hold` |

---

## Parked / Decision-Gated — Optional Local-LLM AI Assistant & RAG Export (`#32`)

> **Deliberately gated pending cluster API/CORS clarification & Phase-0 RAG pilot** — full concept, Clean-Eject isolation architecture, RAG export plan & checklist in [`docs/AI_ASSISTANT_CONCEPT.md`](./AI_ASSISTANT_CONCEPT.md).  
> Designed as a **100% optional, vendor-/school-neutral, lazy-loaded extension (`src/extensions/ai-assistant/`)** with a build-time kill-switch (`VITE_ENABLE_AI_ASSISTANT=false`), runtime default-off, `sessionStorage`-default token handling, zero core imports, and clean removal in minutes.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#32` | `P2` | Extension / AI / Docs | **Optional OpenAI-Compatible AI Assistant Console & SSOT RAG Exporter:** **(Phase 0 — done)** Zero-dep `scripts/export-rag-docs.mjs` (`npm run docs:export-rag -- --lang=de --flat`) + regression tests in `scripts/scripts.test.mjs` exporting chunk-optimized Markdown + `SYSTEM_PROMPT.txt`; **(Phase 1 — done)** Clean-Eject isolated extension (`src/extensions/ai-assistant/`) with build-time kill-switch (`VITE_ENABLE_AI_ASSISTANT=false`), runtime default-off, `sessionStorage`-default tokens + logout, skill-preset-adaptive prompting, deterministic live workspace context chips & preview (`context-builder.ts`), OpenAI-compatible SSE streaming client + `<think>` filter (`http-client.ts`), lazy Side-Drawer UI (`drawer-view.ts`), EN/DE/SQ i18n, and unit tests (`src/__tests__/ai-assistant.test.ts`); **(Phase 2, `v0.5.0+` — on-hold)** optional editor context hook & configurable user-confirmed snippet suggestions + live cluster CORS/SSE/student-token verification. | `open` |
