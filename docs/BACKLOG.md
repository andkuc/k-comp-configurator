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
| `#08` | `P2` | Manifest / Sync | Once `andkuc/k-comp-next` is promoted to `andkuc/k-comp` (`v2.0.0`), point `sync-sources.json` (`kcomp-avr-v2` `repo`/`ref`) and `src/boards/kcomp-v2/board.json` `compile.coreVersion`/`packageIndexUrl` at the `andkuc/k-comp` `v2.0.0` release, re-sync via `npm run pack:sync`, regenerate `server/compile-service/boards.json` via `npm run boards:sync-server`, and rebuild the local Docker image. *(Currently pinned to `andkuc/k-comp-next@v2.0.0-rc8` in `sync-sources.json`, `pack-lock.json`, `kcomp-v2/board.json` `compile` and `server/compile-service/boards.json`, kept in step by the "Upstream Version-Pin Consistency" test since `#52` part 2; legacy `kcomp-manifest.json` retired in `#44`. Prep done 2026-12-18: removed the `kcomp:avr`-only `KCOMP_INDEX_URL`/`KCOMP_AVR_VERSION` overrides from `install-toolchains.mjs`, `Dockerfile` and `docker-compose.yml`, so the image installs exactly the `boards.json` pins and the switch needs no Docker edits; `node:test` regression in `server.test.mjs`.)* | `open` |

---

## New Findings & Notes (Append Rows Here During Testing)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#10` | `P1` | *(Area)* | *(Record new real-hardware observations, UI glitches, or ideas here…)* | `open` |
| `#11` | `P1` | Modularity | Consider integration of a real signal analyzer communicating via usb and show a plot widget.  | `open` |
| `#18` | `P1` | Hardware / Docker | Add MicroPython support for the ESP32. *(M1 done: pluggable `CodeEmitter` registry, `micropython-esp32` profile, Python highlighter & `.py` export; M2 done: zero-dependency serverless Web Serial Raw-REPL `MicroPythonReplFlasher` + standalone `selftest.py` (`_kcomp_selftest.py` without touching `main.py`) + Device Workspace `Upload & Run .py` & `Run Self-Test (.py)` controls; M3 intentionally parked as `#31` pending classroom alignment — see `docs/MICROPYTHON_M3_DECISIONS.md`.)* | `open` |
| `#49` | `P2` | Pedagogy / Exercises / AI | **Declarative Programming Exercises & Optional AI Peer / Solution Reviewer *(Future Idea, `v0.5.0+`)*:** Explore storing curated, declarative programming exercises inside the configurator (or external exercise packs) that students can select and solve directly on real boards (e.g. K-Comp V2). Background: first-year learners work through many classic standard exercises from introductory programming scripts — these can be transformed, extended, or adapted into tangible embedded tasks (combining loops, state machines, arrays, and I/O with onboard OLED/buttons/LEDs/sensors) with optional matching hardware presets and acceptance criteria. Builds cleanly on the optional AI assistant (`#32`) in two distinct opt-in pedagogical modes: **(1) Restrained Peer / Socratic Coach** during solving (gentle hints and guiding questions without spoiling full solutions) and **(2) Solution Review / Check Instance** for completed student code (identifying bugs, hardware/timing/SRAM pitfalls, edge cases, and concrete improvement suggestions). | `open` |
| `#50` | `P1` | Shield PCB / 3D / Catalog | **Physical 2D/3D Breakout Module Models (`v0.5.0`):** Bring Shield-mountable catalog modules to exact physical footprints, uniform-scale `module.svg` artwork (`svgCropRect` ↔ `pinAnchors` zero-drift), mounting holes, and lightweight 3D bodies. Live per-module tracker & golden checklist: [`docs/SHIELD_MODULES_STATUS.md`](./SHIELD_MODULES_STATUS.md) *(34/50 done: `bmi160`, `bmp280`, `aht10`, `oled-ssd1306`, `ina219`, `gy302`, `vl53l1x`, `tcs34725`, `max30102`, `hx711`, `tb6612fng`, `hc-sr04`, `joystick-2axis`, `ad8232`, `as7331`, `as7343`, `drv2605l`, `paj7620u2`, `pn532`, `gy-neo6m`, `hc12`, `rf433-rx`, `rf433-tx`, `ld2410c`, `ld2450`, `mq2`, `mq3`, `mq7`, `mq135`, `ky039`, `ir-rx`, `ir-tx`, `buzzer-passive`, `potentiometer`; `soil-moisture` reclassified as a cable-only probe)*. | `open` |
| `#98` | `P2` | UI / i18n | **Raw i18n keys in the patterns guide:** `src/ui/patterns/guide-modal.ts:123` builds `bguide.filterL1`–`L3`, which do not exist (invisible to `i18n:check` because of the template literal). Add the keys via `i18n-tool` (EN/DE/SQ) or reuse existing tier labels; test that no `bguide.` key renders raw. | `open` |
| `#99` | `P2` | Program / Workspaces | **Program placeholder shows the wrong target version:** `src/workspaces/views/program-view.ts:23` hard-codes `v0.5`; read `targetVersion` from the workspace descriptor (`v0.6`). Test: the view renders the registry value. | `open` |
| `#101` | `P1` | Board / Mechanics / Field check | **K-Comp V2 caliper check & one body source per onboard part:** Measure the 2026-12-22 audit list `M1`–`M17` on a real board. It covers the pot (axis 12.6 mm, can top / Ø16.4, rear/face/bushing/shaft positions vs. the south edge, nut fitted, tab side), the electrolytic caps vs. the 11 mm stack (`M10`, `ELECTROLYTIC_CAPS` is an allow-list entry in `shield-3d.test.ts`), the stack height, the HC-05 / ESP-01 position and top, the HC-SR04 top and PCB length (Eagle 44.13 × 18 vs. catalog 45 × 20), the USB-B overhang (Eagle −4.055 vs. `board.json` −4.55), the onboard OLED (25 × 25, holes 21 × 21 vs. catalog 27.3 × 27.8 / 22.4 × 23), the KY-023 holes (21.0 × 26.5 Ø2.5 vs. catalog 20 × 27 Ø3.2) and the 5 mm LED top. Then derive the onboard joystick / OLED / HC-SR04 bodies from their catalog modules like the pot (transform + guard test). | `open` |
| `#102` | `P2` | Board / Mechanics / Shield | **K-Comp V2 wireless-slot bodies:** Model the HC-05 and ESP-01 modules as base bodies gated by `onboard_wireless` (today only the socket exists, so `WIRELESS_SLOT` is the second allow-list entry of the keep-out height test). Set `componentHeightMm` from `#101` (`M12`) and re-check `CUTOUT_WIRELESS` of the `full-cutout` preset against the real module. | `open` |
| `#119` | `P1` | Shield PCB / Mechanics / Field check | **HLK-LD2450 on the 2.0 mm header family, real-board check (follow-up of `#117` / `#118`):** (1) Measure the module PCB bottom on a real LD2450 in the Würth 62000821821 socket (modeled 6.3 mm: socket 4.3 + SMD header insulator 2.0 mm; 2.0 mm soldered directly) and correct `standoffHeightMm` / `maxHeightMm` in `catalog/modules/ld2450/module.json` if needed. (2) Test-mill a Shield with the LD2450 on the `lab-cnc-mill` profile: is a Ø0.90 mm drill bit available (new Excellon tool), are the Ø1.50 mm pads cleanly isolated at the 0.50 mm gap, does the 0.30 mm annular ring survive drilling and soldering? (3) Look at the LD2450 pads in the Shield 2D and 3D view in a browser (only covered by tests so far). | `open` |
| `#120` | `P2` | Shield PCB / DRC | **Library footprints not checked inside the part under `lab-cnc-mill` (found during `#118`):** Since `#118`, `runShieldDrc` checks copper and drill spacing inside `ModSock_` / `ModSolder_` module footprints only; every other footprint still counts as verified internals (`drc.ts`, intra-part skip). Whether the library parts (`footprints-data.ts`, `footprints-extra.ts`, parametric footprints, e.g. SOT-23 / fine-pitch SMD) keep the 0.45 mm Lab-CNC clearance between their own pads is unchecked. Proposed: a sweep test over all placeable footprints against both presets; then per footprint either fix the pads, mark it as not millable (preflight hint under `lab-cnc-mill`), or extend the DRC check. | `open` |
| `#123` | `P2` | UI / Shield PCB / CSS | **Buttons without a color variant fall back to the browser default (found in the `M-D7` WebKit trial, 2026-12-23):** `.btn` (`01-base-layout.css`) sets neither background nor text color nor font, and at least 43 buttons use it without `btn-ghost` / `btn-primary` (all but one in the Shield view, e.g. "← Hardware", "Outline & Keep-Outs", "Place on: Top", the panel ✕). They are therefore gray instead of theme-colored: in Chrome white on `#6b6b6b` (5.3:1, readable), in WebKit on Windows white on `#c0c0c0` (1.8:1, hard to read; not checked in Safari). Most buttons also show the browser default font (Arial on Windows; 44 of 49 visible buttons in Shield) instead of the UI font. Proposed: `.btn` gets the ghost colors and `font-family: inherit` as defaults. This changes desktop pixels on purpose, and the width of the UI font can move toolbars, so check it with `npm run audit:mobile` incl. 1024 and 1440 px. Test: CSS assertion that `.btn` sets background, color and font. | `open` |
| `#125` | `P2` | Catalog / Multi-Board | **SPI as a bus of its own & a correct `tft-gc9a01`:** The real 1.28" round TFT is an SPI board with 7 pins (VCC, GND, SCL = SCK, SDA = MOSI, DC, CS, RST), but the catalog still models it as I²C with 4 pins; until this ticket is done the guide and the card say "in progress" and the module emits no code. (1) Interface `SPI` with its own pin roles, badge and wire style, SCK / MOSI capabilities in the board profiles, and a pin allocator that shares both lines and gives every module its own CS. (2) `tft-gc9a01` with 7 pins, **ESP32-S3 first** (3.3 V logic, enough SRAM); decide on the driver. (3) K-Comp V2 later: SCK = D13, MOSI = D11, which is also the ECHO line of the onboard HC-SR04 (no DIP switch), so the sensor has to be unplugged and a rule must warn; 5 V signals need level shifting; 2 KB SRAM cannot hold an image (115 KB). I²C stays the preferred bus for new modules. | `open` |

---

## Epic — Architecture & Multi-Repo Hardening (2026 Dual-Agent Audit)

> **Audit Sources:** [`docs/ARCH_AUDIT_CROSS_REPO.md`](./ARCH_AUDIT_CROSS_REPO.md) · [`docs/ARCH_AUDIT_2026.md`](./ARCH_AUDIT_2026.md)  
> **Execution Model:** Small single-purpose feature branches with Maker–Checker cross-reviews (`CLAUDE.md` + `AGENTS.md`) and full `npm run check` gating before merge.

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#54` | `P1` | Core / State | **Paket C — Incremental `state` Decoupling (3 Small PRs):** **(C1)** Introduce `projectStore.commit(label, mutator)` encapsulating undo snapshot, mutation, and recompute (migrating `mutations.ts` first, then remaining emitters) + add recompute & persistence roundtrip invariant tests; **(C2)** split `WorkbenchState` into typed slices (`DocumentState & UiSessionState & InteractionState & RuntimeCaches`), migrate the 9 remaining duplicated UI fields to `uiSessionStore` only (`mobileView` and `needsMobileFit` moved in `#88`), and move `boardSvgEl`/`svgCache` out of `src/core/` into UI; **(C3)** pass explicit snapshots into `deriveWorkspace(snapshot)` / hardware resource calculators and make `WorkspaceDescriptor` self-contained (`featureKey`, `load()`) to eliminate hardcoded switches in `src/workspaces/shell.ts`. *(**C3, descriptor half done 2026-12-23** (ahead of `#91`, no visible change): every row in `WORKSPACES` carries `featureKey`, `load()` (Program and Device synchronous, Shield behind a dynamic `import()`) and, for Device, `isLive()`; `shell.ts` has no per-workspace case left. This is prerequisite `R1` of `#80`. Test: `workspace-descriptor.test.ts`. **Still open in C3:** explicit snapshots into `deriveWorkspace(snapshot)` and the hardware resource calculators.)* | `open` |
| `#55` | `P2` | Cross-Repo / Multi-Board | **Paket D — Cross-Repo Producer Validation, `l10n` Freshness & Board #4 Readiness:** Publish/validate canonical JSON Schemas in `k-comp-next` and `TinyArcBuddy` CI, standardize `codeProfileId: "board-driver-cpp"` (removing the `kcomp-avr` alias), clean up legacy `kcomp-manifest.json`/`kcomp-board-profile.json` and any plaintext hygiene regexes, extend `sourceHash` staleness checks to `k-comp-next` docs and board `l10n.*.json`, and — **only when preparing Board #4 (e.g. RP2040 / ESP32-C6)** — replace remaining `mcu.family`/`onboard_*` literals with declarative board capabilities and evaluate exporting `kcomp-v2` as a `board-bundle`. | `open` |

---

## Epic — Enclosure & 3D-Print Workspace (Concept Stage)

> **Concept:** [`docs/ENCLOSURE_3D_PRINT_CONCEPT.md`](./ENCLOSURE_3D_PRINT_CONCEPT.md) (draft 2026-12-21, no code yet).  
> **Gate:** Maintainer decisions `D1`–`D10` (concept §11) before `M0`; `manifold-3d` is only added for `M1`, after explicit approval (`D1`, AGENTS §2.5).

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#80` | `P2` | Enclosure / 3D Print / Pedagogy | **Enclosure & 3D-Print Workspace (`M0`–`M3`):** A 5th lazy workspace `enclosure` (plus a read-only lens in the Shield view) that derives printable and laser-cuttable enclosures from `kcomp-assembly/1`. Only the sparse design intent `kcomp-enclosure/1` is persisted, and printer compensation stays local and is calibrated with a coupon. Kernel: dual-track. A declarative 17-node CSG graph feeds Manifold-3D (lazy, in a worker) for the preview, STL/3MF and geometric DFM, and pure-TS emitters for OpenSCAD `.scad` and DXF/SVG. A Print-DFM coach with ~40 rules. **Prerequisites (separate behavior-preserving iterations):** `R1` = `#54` C3 (self-contained `WorkspaceDescriptor`), `R2` lift the base-board assembly to `src/core/assembly/` (`base-only` topology), `R3` lift `zip.ts`/`vector-font.ts` to `src/core/fab-common/`, `R4` shared three.js stage. **Data follow-ups found while writing the concept:** K-Comp V2 `ENC_ULTRASONIC` is not gated by `onboard_distance` (it needs `onboardId` on `EnclosureFeatureHint`; its Z range now matches the transducers, 12–28 mm); TinyArcBuddy `MH2` x = 49.9 vs. `MH4` x = 50.9 mm (also upstream; verify on a real PCB); K-Comp V2 TO-220 tabs (19.5 mm) vs. joystick cap (23.0 mm) leave only ≈ 0.5–1.3 mm under a 1.6 mm lid, and the onboard WH148 pot can (top 20.8 mm) does not fit under the flat lid at all (concept §1.3). | `open` |

---

## Epic — Mobile UI (Phones & Tablets)

> **Concept:** [`docs/MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md) (draft 2026-12-22, analysis + plan; `#81`, `#82`, `#83`, `#84`, `#85`, `#86`, `#87`, `#88`, `#89` done 2026-12-22, `#90`, `#91`, `#92`, `#93`, `#94`, `#95`, `#96`, `#97`, `#122`, `#124`, `#131` done 2026-12-23; open: phone tests of concept §11).  
> **Decisions:** `M-D1`–`M-D12` decided 2026-12-22 (concept §8.9); all follow the recommendation except `M-D4` (full Shield editing on phones, `#96`). No new dependencies (`M-D7`, confirmed 2026-12-23 after a WebKit trial: no Playwright, the CDP audit runs in CI since `#122`).

*No open tickets.*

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

---

## Parked / Decision-Gated — Hardware Workspace UI (`HU`)

> **Parked 2026-12-22 by the maintainer** until there is time to decide `H-D1`–`H-D10`. Concept, external review and resume notes in [`docs/HARDWARE_UI_CONCEPT.md`](./HARDWARE_UI_CONCEPT.md) (resume checklist §13.7); clickable mockup source and its checks in [`docs/mockups/hardware-ui/`](./mockups/hardware-ui/README.md).  
> Analysis and concept only: nothing is implemented, and no new dependencies are planned (concept §6.10).

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#121` | `P2` | UI / Hardware / Pedagogy | **Hardware Workspace UI Rework (`HU-0`–`HU-10`) — Parked Pending Decisions:** A selection-driven right panel replaces today's *Modules* / *Board Pins* sub-tabs: *Modules* as a list grouped by connection kind ⇄ a detail with the complete wiring (power, GND and bus lines included); *Board* as resources (pins by capability, buses, timers, power, SRAM, DIP S1) linked to highlights on the board picture; *Checks* with the why and a fix for every finding plus a pre-flight list; *Code* unchanged. Depth follows the skill level. **Gate:** decide `H-D1`–`H-D10` and answer `Q1`–`Q4` (concept §7, §11, review §12.7); current recommendation `H-D1` (b), `H-D5` (a+). **Before the UI work:** settle the data findings of concept §13.5 (joystick `VRX`/`VRY` order, OLED buffer 1024/160 B vs. 1030/136 B, lab sheet counts unconnected optional pins as wires: `HF-22`). On resume, add the steps of concept §9 as rows (`HU-0` first). | `on-hold` |
