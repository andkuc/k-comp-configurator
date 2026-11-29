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

## Current Milestone — `v0.4.6` (Consolidation, Bugfixes & Core Hardening)

Goal: Polish real-world reliability (K-Comp V2 + ESP32-S3 + local Docker) and tighten the core codebase before starting `v0.5.0`.

1. **Real-Hardware QA & UX Fixes:** Systematic pass across K-Comp V2, ESP32-S3, Dark & Light Mode, EN/DE/SQ, serverless & Docker modes — track every finding in `docs/BACKLOG.md` and pair each fix with a regression test.
2. **Modularize Large Views:** Behavior-preserving split of `src/workspaces/views/device-view.ts` into small submodules under `src/workspaces/views/device/`, followed by `device-plotter.ts` and `wire-layer.ts`.
3. **Close Strict TypeScript Coverage:** Migrate `src/core/codegen.ts` and `src/core/routing.ts` (and gradually remaining legacy UI files) into `tsconfig.strict.json` (`strict: true`).
4. **Finish Headless `src/core/` Isolation:** Move remaining SVG DOM helpers out of `src/core/breadboard.ts` and `src/core/carrier-breadboard.ts` into `src/ui/workbench/`.
5. **K-Comp v2 Production Promotion (once `k-comp-next` is finalized):** Switch `KCOMP_INDEX_URL` in `server/compile-service/Dockerfile` to the stable `andkuc/k-comp` `v2.0.0` release.

---

## Upcoming Major Milestones

### `v0.5.0` → `v0.5.x` — Program Workspace (C-Honest Embedded IDE)
- Shared typed **`ProgramIR` (AST)** as single source of truth across hardware wiring, visual blocks, and C++ source.
- **CodeMirror 6** (strictly lazy-loaded): C/C++ editor with autocomplete & hover sourced from `library-api-data` / `kcomp-manifest.json` and red inline compiler diagnostic markers directly from `parseCompilerDiagnostics()`.
- **C-Honest Blockly** (strictly lazy-loaded): strict C scalar types (`int32`, `uint16`, `uint8`, `float`, `bool`, `char`), dynamic module toolbox driven by placed hardware, source-map highlighting, and inline C++ escape blocks.
- Optional direct `avr-gcc` runner in `server/compile-service/boards.json` for `codeProfile: "bare-metal"` (Level 4).

### `v0.6.0` — 2-Layer Plug-In Shield PCB Editor
- Geometrically accurate plug-in shields derived from `BoardProfile.mechanical` (mm outline, 2.54 mm headers, mounting holes, keep-out zones) + `ElectricalNetlist` (ratsnest) + basic discrete parts (resistor, LED, button, capacitor, transistor).
- Lazy-loaded Canvas 2D editor, DOM-free DRC, and JLCPCB-ready Gerber/Excellon export.

### Future Boards & Long-Term Vision (`v0.7.0+`)
- **K-Comp ESP32-S3:** Purely declarative `BoardProfile` + `boards.json` target once the final pinout is locked.
- **Multi-Node AI-Computing Systems:** Expand `document.nodes[]` & typed `InterNodeLink` contracts (e.g., Linux/LLM host + ESP32 nodes).
- **Browser Hardware Emulator (Interfaces Kept Open):** Virtual MCU core coupled cleanly to `ElectricalNetlist`, `FirmwareArtifact` (including optional `elf`/`symbols`), and `DeviceTransport`/`SimulatorTransport`.
