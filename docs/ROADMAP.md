# K-Comp Configurator — Roadmap

Every release remains independently usable, productive, and verified by `npm run check`.

---

## Completed — `v0.4.5` (Device Pipeline & K-Comp v2 Manifest Sync)

- **Multi-Board Hardware Workbench:** K-Comp V2 (ATmega328P, 5V, DIP S1, AVR Timer1/Timer2 guards, breadboard rail toggle, automatic 4+ I²C hub) and ESP32-S3 DevKitC-1 (3.3V, centered breadboard carrier, strapping & ADC2+Wi-Fi guards with 1-click Quick-Fix, HW/SW UART routing).
- **Flexible Pins & Skill Presets:** Optional signal pins, I²C address selector, manual 3.3V/5V rail switching, and Settings modal (`Beginner` / `Intermediate` / `Professional`).
- **Device Workspace:** Persistent Web Serial monitor, Demo Simulator (including 200 Hz ECG + 50 Hz mains-hum lab), HiDPI Canvas 2D Live Plotter & Radix-2 FFT, direct browser flasher (Beta: zero-dep STK500v1 + MCP2221 WebHID GP3 auto-reset and lazy-loaded `esptool-js`), and browser compatibility info modal (`ⓘ`).
- **Multi-Server Compile & Local Docker:** `HttpCompilerProvider` (`/api/v1/health`, `/api/v1/compile`, LRU cache, `localStorage`-only server profiles, explicit `?compiler=` confirmation), zero-dependency Node 22 compile server (`server/compile-service/`, local Docker build targeting `kcomp:avr:kcomp_v2` via `k-comp-next`), unified root npm scripts (`doctor`, `check`, `dev:full`, `compiler:*`), and `THIRD_PARTY_LICENSES.md`.
- **Layer-0 Hardware Self-Test (`@KTEST`):** Standalone diagnostic sketch with zero `kcomp_*.h` dependencies featuring I²C bus scanning, alternate-address mismatch hints, live pin readings, and deadman-guarded actuator pulse testing.
- **K-Comp v2 Library Manifest Sync:** `src/catalog/kcomp-manifest.json` (`2.0.0`, 40 drivers cleanly separated from 9 example collections), 328 synchronized API functions (EN/DE/SQ), and an automated manifest integrity gate in Vitest.

---

## Completed — `v0.4.6` (Consolidation, SSOT Hardening & Maintainability)

Goal reached: real-world reliability polish (K-Comp V2 + ESP32-S3 + local Docker) and the 5-step SSOT & Board-Contract consolidation ([`docs/archive/ARCHITECTURE_TARGET.md`](./archive/ARCHITECTURE_TARGET.md), `#44`–`#48`), so maintenance stays effortless for the new workspaces.

1. **Real-Hardware QA & UX Fixes (`#33`–`#43`):** SSOT CSS typography scale, Project Menu & catalog "By Bus" fix, bottom-bar removal, I²C dash-dot wires & bus legend, passive board USB-Serial anchors, Light-Mode onboard dots, onboard peripherals in catalog & info modal, 7 board-aware base modules, unified 61/61 structured info pages, responsive catalog previews and the redesigned Modules tab — each paired with a regression test.
2. **SSOT & Maintainability Consolidation (`#44`–`#48`):**
   - Retired legacy `kcomp-manifest.json`, `manifest.ts` and the live GitHub scraper `docs-discovery.ts`; automatic EN fallback for board/module/pack locales and SVG XSS checks (`#44`).
   - Codegen driven by `DriverPack.codeTemplates` and driver docs on the uniform 5-field structured model (`#45`).
   - Hardware physics & didactic guides in modular `catalog/modules/<id>/` (`module.json` + `module.svg` + `guide.{en,de,sq}.md` with EN-first `sourceHash` sync, `#46`).
   - Declarative 1-folder `board-v1` contract (`src/boards/<id>/board.json`), decoupled Core/UI/i18n/patterns, and auto-generated `server/compile-service/boards.json` + Docker `toolchains[]` (`#47`).
   - Full cross-repo workflow validated on **TinyArcBuddy** (`ATtiny85`, `USBasp`) as a live litmus test, plus `npm run verify:compile-smoke` (`#48`).
3. **Safety Net & PR-CI (`#52`):** pinned sync parity, PR-CI (`.github/workflows/ci.yml`), doc-drift linter, and tightened `check-boundaries.mjs` LOC ratchets.

**Carried over (still open in [`docs/BACKLOG.md`](./BACKLOG.md)):**
- **K-Comp v2 Production Promotion (`#08`, once `k-comp-next` is finalized):** point the `kcomp-avr-v2` sync source and the `kcomp-v2` `compile` pins at the stable `andkuc/k-comp` `v2.0.0` release; the Docker image follows via `boards.json` with no Docker edits.
- End-to-end real-hardware verification (`#01`–`#03`) continues as ongoing QA.

---

## Current Release — `v0.5.0` (2-Layer Plug-In Shield PCB Editor & Manufacturing Pipeline)

- **Mechanically Verified Board Presets (`Pre-a` / `v0.5.0-a`):** Verified CAD header/hole/keep-out/3D-envelope specs on K-Comp V2 (`Compact Header Shield` keeping OLED/Joystick/USB/Buttons clear + `Full Cutout Shield`), ESP32-S3 DevKitC-1 (`Wing/Carrier Baseboard` with 2.4 GHz `ANTENNA_KEEPOUT`), and graceful non-shield handling on Tiny Arc Buddy; lazy-loaded Canvas 2D workspace with a linked section view of the stack (`#163`) (`0 KB` Hardware Workbench overhead, enforced by `scripts/check-boundaries.mjs`), transactional Command-Pattern Undo/Redo, `UniformSpatialGrid`, and canonical `MechanicalAssemblyIR` (`kcomp-assembly/1`) 3D collision & enclosure-feature seam.
- **Intent-First Circuit Patterns, Breadboard Bridge & Logical Signals (`v0.5.0-b`):** 6 physics-calculated Circuit Patterns (Status LED + E24, N-MOSFET Low-Side Power Stage, Scaled ADC Voltage Divider, Debounced Button, I²C Bus Tap, Protected Power Input) with 1-click Opt-In Explode; 1-click Breadboard-to-Shield module graduation (`socket-on-shield`, `cable-breakout`, `replace-with-discrete`); bidirectional `ShieldLogicalSignal` propagation into `ElectricalNetlist`, DIP/USB/pin rules, C++/MicroPython codegen, and Layer-0 `@KTEST` self-tests.
- **2-Layer Routing, Copper Pours (`clipper2-ts`), ERC/DRC & Pre-Flight Coach (`v0.5.0-c`):** 45°-snap interactive router with knee flip (`Space`/`/`), Via + Layer Flip (`V`), Prim MST Ratsnest, live clearance halo, optional single-net 2-layer A* assist; lazy `clipper2-ts` integer GND Copper Pour engine with Thermal Reliefs and Dead-Copper filter (derived polygons never persisted); pure DOM-free ERC, DRC (`fab-standard-2layer` & `lab-cnc-mill`), IPC-2221 trace-heating overlay with 1-click net-width fix, and didactic Pre-Flight Coach.
- **Serverless Manufacturing & Lab Documentation (`v0.5.0-d`):** 7-layer Gerber RS-274X (`%FSLAX46Y46*%`, `G36`/`G37`, `%LPD*%`/`%LPC*%`), Excellon PTH/NPTH, BOM/CPL CSV, offline interactive single-file iBOM HTML, Inkscape-safe CNC Isolation SVGs, calibrated 1:1 Paper Test-Fit template (`50.0 mm` rulers + Pin-1 anti-mirror markers), and zero-dependency PKZIP 1-click manufacturing bundle verified by golden CRC-32 tests.
- **Virtual DC Multimeter, Auto-Schematic, Silkscreen QR & KiCad Escape Hatch (`v0.5.0-e`):** Pure DC/Logic operating-point solver (live voltages, LED/MOSFET currents & scaled MCU ADC readouts), single-graph Inkscape-safe Auto-Schematic view (`0%` sync drift), zero-dependency ISO/IEC 18004 vector Silkscreen QR codes, zero-dependency KiCad `.kicad_pcb` S-Expression exporter, and automatic 6 KB `#cfg=` share-link routing-geometry guard.
- **Shield PCB UX, 15-Tool Workbench, 5-Layer Vector Graphics, Eagle CLI & Preview Graduation (`v1a`–`v3`):** Clean ECAD separation (Hardware = electrical SSOT with opt-in Discrete Circuits & Auto-Schematic; Shield = pure layout/fabrication editor with automatic `Hardware → Shield` live-sync), 4-phase stepper, contextual options bar, 15-tool vertical icon rail (`Select`, `Group`, `Rotate`, `Name`, `Value`, `Route`, `Ripup`, `Via`, `Polygon`, `Wire`, `Arc`, `Circle`, `Text`, `SVG/Logo`, `Ruler/MARK`), 3-tier skill capabilities matrix, DOM-free 5-layer graphics & XSS-safe SVG importer, Hybrid `Edge.Cuts`, headless Eagle-style Command Line (`cli-parse.ts`/`cli.ts` with `mm`/`mil`, `@dx dy`, Tab autocomplete & history), and graduation of `shieldWorkspace` (Intermediate + Pro) and `discreteCircuits` (Pro) out of the preview gate.

---

## Upcoming Major Milestones

### `v0.6.0` → `v0.6.x` — Program Workspace (C-Honest Embedded IDE)
- Shared typed **`ProgramIR` (AST)** as single source of truth across hardware wiring, discrete shield signals, visual blocks, and C++ source.
- **CodeMirror 6** (strictly lazy-loaded): C/C++ editor with autocomplete & hover sourced directly from registered `DriverPack`s and red inline compiler diagnostic markers from `parseCompilerDiagnostics()`.
- **C-Honest Blockly** (strictly lazy-loaded): strict C scalar types (`int32`, `uint16`, `uint8`, `float`, `bool`, `char`), dynamic module toolbox driven by placed hardware, source-map highlighting, and inline C++ escape blocks.
- Optional direct `avr-gcc` runner in `server/compile-service/boards.json` for `codeProfile: "bare-metal"` (Level 4).

### Future Boards & Long-Term Vision (`v0.7.0+`)
- **Expanded Curated Board Portfolio -> Open Community Board Platform:** Additional ESP32 dev boards used in classrooms, **K-Comp ESP32** (for advanced multi-subject projects), and eventually community-contributed `board-v1` folders without Core edits.
- **USB Hardware Logic Analyzer (`#11`):** Pluggable Device Workspace widget/transport for capturing, analyzing, and plotting real digital/analog signals alongside Serial Plotter & FFT.
- **Browser Board & Component Emulator:** Clean-eject virtual MCU plugin coupled strictly to `ElectricalNetlist`, `FirmwareArtifact` (including optional `elf`/`symbols`), and `DeviceTransport` so students can develop and test without physical hardware.
- **Boards as Data Providers & Actuators (MQTT / Protocol Definitions & Multi-Node):** Expand Structure Patterns (`src/core/patterns/`) and `document.nodes[]` / `InterNodeLink` contracts to define telemetry/command schemas (e.g., JSON/MQTT topics) connecting boards to larger computer-science projects.
