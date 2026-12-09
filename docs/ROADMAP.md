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

## Current Milestone — `v0.4.6` (Consolidation, SSOT Hardening & Maintainability)

Goal: Polish real-world reliability (K-Comp V2 + ESP32-S3 + local Docker) and complete the 5-step SSOT & Board-Contract consolidation ([`docs/ARCHITECTURE_TARGET.md`](./ARCHITECTURE_TARGET.md), `#44`–`#48`) so maintenance stays effortless before starting major new workspaces.

1. **Real-Hardware QA & UX Fixes:** Systematic pass across K-Comp V2, ESP32-S3, Dark & Light Mode, EN/DE/SQ, serverless & Docker modes — track every finding in `docs/BACKLOG.md` and pair each fix with a regression test.
2. **SSOT & Maintainability Consolidation (`#44`–`#48`):**
   - Retire legacy `kcomp-manifest.json`, `manifest.ts`, and live GitHub scraper `docs-discovery.ts`; enforce automatic EN fallback for board/module/pack locales and SVG XSS checks (`#44`).
   - Switch codegen to `DriverPack.codeTemplates` and migrate driver docs to the uniform 5-field structured model while keeping existing `k-comp-next` PDFs active during the transition (`#45`).
   - Migrate hardware physics & didactic guides into modular `catalog/modules/<id>/` (`module.json` + `module.svg` + `guide.{en,de,sq}.md` with EN-first `sourceHash` sync, `#46`).
   - Harden the declarative 1-folder `board-v1` contract (`src/boards/<id>/board.json`), decouple Core/UI/i18n/patterns, and auto-generate `server/compile-service/boards.json` + Docker `toolchains[]` (`#47`).
   - Validate the full cross-repo workflow on **TinyArcBuddy** (`ATtiny85`, `USBasp`, 3 buttons + buzzer + 128×64 OLED) as a live litmus test and add `npm run verify:compile-smoke` (`#48`).
3. **K-Comp v2 Production Promotion (once `k-comp-next` is finalized):** Switch `KCOMP_INDEX_URL` in `server/compile-service/` to the stable `andkuc/k-comp` `v2.0.0` release (`#08`).

---

## Upcoming Major Milestones

### `v0.5.0` — 2-Layer Plug-In Shield PCB Editor (v1, Before Program Workspace)
- Deliberately scoped as a **Plug-In Shield Builder** (not a KiCad clone) built before Program Workspace so discrete shield circuits clearly inform what hardware signals programming needs.
- Geometrically accurate plug-in shields derived from `BoardProfile.mechanical` (mm outline, 2.54 mm headers, mounting holes, keep-out zones) + `ElectricalNetlist` (ratsnest) + core discrete parts (resistor, LED, button, capacitor, transistor/MOSFET, pin header/terminal, basic IC socket).
- Lazy-loaded Canvas 2D editor, DOM-free DRC, JLCPCB-ready Gerber/Excellon export, and clean logical-signal propagation back into `ElectricalNetlist`.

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
