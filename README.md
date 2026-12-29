# K-Comp Configurator

**Version `0.5.0`** — A browser-based interactive multi-board hardware configurator, pin-constraint solver, discrete-circuit & Shield PCB designer (with interactive 3D preview), C/C++ & MicroPython scaffold generator, USB serial monitor/plotter, and browser flasher for the **K-Comp** ecosystem (**K-Comp V2 / ATmega328P**, **ESP32-S3 DevKitC-1 N16R8**, and **TinyArcBuddy / ATtiny85**), built with **TypeScript, Vite, and Vitest**.

The web application runs **100% client-side** with zero required backend (hardware wiring, code generation, Shield PCB & 3D layout, Gerber/KiCad export, local `.hex`/`.bin`/`.py` browser flashing, Web Serial monitor, live plotter, and FFT all work directly in Chrome/Edge), plus an optional locally-built Docker compile server for 1-click **Verify** and **Build & Flash**.

> **Companion Repositories:**
> - Stable hardware schematics, libraries & manuals: [andkuc/k-comp](https://github.com/andkuc/k-comp)
> - Staging v2 libraries & driver packs (`kcomp-driver-pack/3`): [andkuc/k-comp-next](https://github.com/andkuc/k-comp-next)

---

## Quick Start (3 Ways to Try It)

### 1. Instant Browser Use (Zero Installation)
Open the live GitHub Pages deployment directly in **Chrome** or **Edge** (for Web Serial / WebUSB / WebHID hardware access) — or any modern browser for hardware wiring, discrete circuits, Shield PCB & 3D design, code generation, lab sheets, and the built-in Demo Stream:
- `https://andkuc.github.io/k-comp-configurator/`

### 2. Run Locally from This Repository (Node.js 22 LTS)
```bash
git clone https://github.com/andkuc/k-comp-configurator.git
cd k-comp-configurator
npm ci
npm run doctor      # Checks Node, dependencies, Docker & ports with clear hints
npm run dev:full    # Starts local compile server (if built) + Vite dev server
```
Open the URL printed by Vite (default `http://localhost:5173`). If Docker is not installed or stopped, `npm run dev:full` automatically starts in **serverless mode**.

### 3. Optional: Enable Local 1-Click Verify & Build & Flash (Docker)
Start **Docker Desktop** (Linux containers) or Docker Engine, then build the local compile container once from the repository root:
```bash
npm run compiler:avr     # Fast build (~1 min): AVR boards (K-Comp V2 & TinyArcBuddy)
# OR
npm run compiler:build   # Full build (~5–10 min once): AVR + ESP32-S3
```
Then open **Project ▾ → ⚙ Settings → Build & Compile Servers**, select **Local (Docker)** (`http://localhost:8787`), and click **Test**. See [`server/compile-service/README.md`](server/compile-service/README.md) for full details.

---

## Common Commands (Repo Root)

All commands work identically in Windows PowerShell, macOS Zsh, and Linux Bash (and are also available via **VS Code → Tasks: Run Task**):

| Command | Purpose |
| :--- | :--- |
| `npm run doctor` | Verify Node version, installed packages, Docker daemon, ports & compile server health |
| `npm run dev:full` | 1-command local start (starts local compile container if built, then Vite) |
| `npm run dev` | Start Vite frontend dev server only |
| `npm run check` | Full local CI gate: `check:arch` → `test:all` → `build` (100% strict TS + production bundle) |
| `npm run test:all` | Run all frontend Vitest suites + zero-dep Node backend & CLI script tests |
| `npm run check:arch` | Verify layer boundaries, acyclic module DAG, DOM-free core, 100% SPDX, LOC, complexity & markup limits, Content-Security-Policy, and that old debt gets smaller when it is changed (`-- --lower` writes the new numbers) |
| `npm run i18n:check` | Verify 100% EN / DE / SQ key & placeholder parity |
| `npm run l10n:stale` | Check external module documentation (`guide.{en,de,sq}.md`) for stale `sourceHash` entries |
| `npm run pack:inspect -- --summary` | Inspect installed `kcomp-driver-pack/3` driver packs without reading mega-JSON files |
| `npm run sync` | Sync upstream driver packs and standalone board bundles (`sync-sources.json` + SHA-256 lock) |
| `npm run boards:sync-server` | Regenerate `server/compile-service/boards.json` declaratively from `src/boards/*/board.json` |
| `npm run compiler:avr` | Fast local Docker build & start (AVR toolchains only) |
| `npm run compiler:build` | Full local Docker build & start (all board toolchains) |
| `npm run compiler:up` / `down` / `logs` | Start, stop, or tail logs of the local compile container |

---

## Key Features

### 1. Multi-Board Interactive Vector Workbench (`src/boards/`, `catalog/modules/`, `src/ui/workbench/`)
- **Declarative `board-v1` Packages (`src/boards/<id>/`):** Auto-discovered self-contained board packages (`board.json`, `board.svg`, `presets.json`, lazy `l10n.{de,sq}.json`) — currently shipping **K-Comp V2 (ATmega328P, 5V)**, **ESP32-S3 DevKitC-1 (N16R8, 3.3V)**, and **TinyArcBuddy (ATtiny85)** with zero board-specific core branches.
- **Modular 50-Module Hardware Catalog (`catalog/modules/<id>/`):** Self-contained sensor, display, actuator, and RF modules with Inkscape-safe SVGs, right-click `90°` rotation, interactive Manhattan routing (`src/core/routing/`), live drag re-routing, unified structured EN/DE/SQ Info sheets (including onboard peripherals), and pluggable `kcomp-driver-pack/3` APIs & loop-cadence guards.
- **Hardware Physics Transparency:** Real-time SRAM & 5V/3.3V power budgets, AVR Timer1/Timer2 & ESP32-S3 strapping-pin / `ADC2`+Wi-Fi conflict rules with **1-click Quick-Fix** buttons, I²C dash-dot bus wires, and Inkscape-safe SVG export (Dark & WCAG-AA Light Mode, zero `<filter>` tags).

### 2. Discrete Circuits & Shield PCB Editor *(Preview Workspace)* (`src/core/circuit/`, `src/core/shield/`, `src/workspaces/views/shield/`)
- **Standard 5-Category Discrete Parts Catalog (22 Parts):** 5-band metal-film resistors (configurable tolerance, live color-ring SVG & 3D preview), capacitors, inductors, LEDs & RGB LEDs, NPN/PNP transistors & MOSFETs, multi-type switches & relays, LM324 / LM78xx / LM317 / DIP-ICs, configurable pin headers/sockets (`1×2`..`1×16`, vertical/90°), screw terminals, and test points — with drag-to-wire, live rubberband snapping, and global net highlighting.
- **4-Phase Shield PCB Editor (`Place → Route → Check → Export`):**
  - Automatic live sync from Hardware modules & discrete circuits into a board-matched plug-in Shield PCB (`K-Comp V2` & `ESP32-S3`).
  - Interactive 45° routing + A* assist, integer polygon copper pours & thermal reliefs (lazy-loaded `clipper2-ts`), and IPC-2221 / DRC / ERC / Z-collision preflight coach.
  - **Interactive 3D PCB Viewer (lazy-loaded `three`, `chunk-shield-3d`):** Extruded Baseboard + Shield PCBs with cutouts & mounting holes, camera presets (`Iso`/`Top`/`Front`/`Side`), interactive **Explode slider**, procedural 3D THT/SMD parts, and physically accurate breakout modules supporting **Socket**, **Direct Solder**, and **Dupont Cable Harness** mount modes (see [`docs/SHIELD_MODULES_STATUS.md`](docs/SHIELD_MODULES_STATUS.md) & [`docs/howto/model-shield-module-3d.md`](docs/howto/model-shield-module-3d.md)).
  - **Manufacturing Export:** Gerber RS-274X, Excellon drill, BOM/CPL, interactive HTML BOM (iBOM), CNC isolation SVG, printable 1:1 paper template, KiCad `.kicad_pcb`, and ISO-18004 vector silkscreen QR codes.

### 3. Device Workspace — Monitor, Live Plotter/FFT, Browser Flasher & Multi-Server Compile (`src/services/`, `src/workspaces/views/device/`)
- **Web Serial Monitor & Demo Simulator:** Exclusive port state machine, fixed-capacity ring buffers, line filtering, timestamps, quick-send parser chips, and `.txt`/`.csv` export.
- **HiDPI Canvas 2D Live Plotter & FFT:** Real-time multi-channel plotting (`key:value` & CSV), timebase/cursor Δt & BPM measurement, opt-in Radix-2 FFT spectrum with 50 Hz guide, and `.png` export.
- **Direct Browser Upload:** Native STK500v1 flasher for K-Comp V2 (with MCP2221 WebHID GP3 auto-reset), lazy-loaded `esptool-js` flasher for ESP32-S3, serverless Web Serial **MicroPython Raw-REPL** upload & self-test (`_kcomp_selftest.py`), and **WebUSB USBasp** direct flashing / bootloader & fuses for ATtiny85 / ATmega328P.
- **Layer-0 Hardware Self-Test (`@KTEST`):** Standalone zero-library diagnostic sketch with deadman-guarded actuator pulse, I²C bus scan, alternate-address mismatch hints, and live pin readings.
- **Optional Multi-Server Compile Client:** `HttpCompilerProvider` (`/api/v1/health`, `/api/v1/compile`) with `localStorage`-only server profiles, optional Bearer auth, explicit `?compiler=<url>` confirmation, LRU cache, Flash/RAM meters, and sanitized structured diagnostics.

### 4. Lab Workflow, Persistence & Internationalization
- **Lab Sheet, Fillable Project Charter & Persistence (`src/ui/modals/`, `src/ui/charter.ts`, `src/core/format/`):** Board-aware BOM, tie-point checklist, fillable team proposal saved in canonical `kcomp-project/1` `.kcomp.json` files and Deflate-compressed `#cfg=` links.
- **Themes, Skill Presets & Lazy-Loaded i18n:** Dark Mode + WCAG-AA White Mode, scalable UI/Code typography, Beginner/Intermediate/Professional feature presets, and 3 locales (English default + lazy-loaded German & Albanian).

---

## URL Parameters

| Parameter | Values | Effect |
| :--- | :--- | :--- |
| `board` | `kcomp-v2` (default), `esp32-s3-devkit`, `tinyarcbuddy` | Initial target microcontroller board |
| `carrier` | `breadboard` (default on ESP32), `standalone` | Initial breadboard carrier mode |
| `workspace` | `hardware` (default), `program`, `device`, `shield` | Initial top-level workspace view |
| `lang` | `en` (default), `de`, `sq` | Initial interface language |
| `theme` | `dark` (default), `light` / `white` | Initial color theme |
| `level` | `professional` (default), `intermediate`, `beginner` | Initial skill-level feature preset |
| `autosave` | `0` (default), `1` | Initial browser Auto-Save state |
| `compiler` | `http(s)://...` | Pre-fills a compile server URL (requires explicit user confirmation) |
| `doc-editor` | *(present)* | Opens the lazy-loaded split-screen Module Guide Editor |
| `#cfg=...` | Deflate + Base64URL `kcomp-project/1` payload | Restores wiring, board, circuit, Shield & filled Project Charter |

---

## Repository Structure

```text
k-comp-configurator/
├── .github/workflows/
│   ├── ci.yml                        # Full quality gate on every PR (npm run check + sync/l10n/i18n gates + mobile audit)
│   └── deploy.yml                    # Calls ci.yml, then builds & deploys GitHub Pages on push to main
├── .devcontainer/devcontainer.json   # Optional GitHub Codespaces setup
├── .vscode/tasks.json                # 1-click VS Code tasks (Doctor, Dev Full, Check All, Docker)
├── catalog/modules/<id>/             # 50 self-contained external modules (module.json, module.svg, guide.{en,de,sq}.md)
├── deploy/                           # Optional Nginx & Caddy self-hosting + allowlisted AI proxy templates
├── docs/                             # Architecture, roadmap, backlog (+ BACKLOG_DONE), schemas, howto/ playbooks, archive/
├── scripts/                          # Zero-dep CLI tools (check-boundaries, i18n-tool, inspect-pack, sync-sources, doctor)
├── server/compile-service/           # Optional local Zero-Dep Node 22 Docker compile server
├── src/
│   ├── boards/<id>/                  # Declarative board-v1 packages (kcomp-v2, esp32-s3-devkit, tinyarcbuddy)
│   ├── catalog/                      # Headless catalog loader, module validator & pluggable DriverPack registry
│   ├── core/                         # 100% DOM-free domain core (hardware, routing, codegen, circuit, shield)
│   ├── store/                        # Reactive state & derived workspace bus
│   ├── services/                     # Web Serial/USB/HID flashers, monitor, compiler client & MicroPython REPL
│   ├── workspaces/                   # Workspace modules (Hardware, Program, Device, Shield + lazy 3D Viewer)
│   ├── ui/                           # Workbench canvas, discrete circuit layer, inspector, modals & themes
│   └── __tests__/                    # Deterministic Vitest suites
└── LICENSE / NOTICE / THIRD_PARTY_LICENSES.md / CITATION.cff / CONTRIBUTING.md
```

For maintenance guides (adding modules, boards, physical 3D Shield models, syncing packs, or editing translations), see [`docs/howto/README.md`](docs/howto/README.md).  
For GitHub Pages, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.  
For self-hosting `dist/` behind Nginx or Caddy (including HTTPS requirements for Web Serial/WebUSB/WebHID), see [`docs/SELF_HOSTING.md`](docs/SELF_HOSTING.md).

---

## Author, License & Third-Party Notices

- **Author:** Copyright (c) 2025–2026 **Andreas Kucher**
- **License (K-Comp Configurator):** PolyForm Noncommercial License 1.0.0 (`PolyForm-Noncommercial-1.0.0`) — free for personal and noncommercial educational use; commercial use requires prior written permission. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
- **Third-Party Open-Source Libraries (Lazy-Loaded at Runtime):**
  - [`esptool-js`](https://github.com/espressif/esptool-js) (**Apache-2.0**, with transitive dependencies `pako` **MIT & Zlib**, `atob-lite` **MIT**, `tslib` **0BSD**) — ESP32-S3 Web Serial flashing (`chunk-esptool`)
  - [`clipper2-ts`](https://github.com/countertype/clipper2-ts) (**BSL-1.0**) — Shield PCB integer copper pours & offsets (`chunk-shield-clipper`)
  - [`three`](https://github.com/mrdoob/three.js) (**MIT**) — Interactive 3D Shield PCB viewer (`chunk-shield-3d`)
  - Full copyright notices, upstream URLs, optional Docker toolchain licenses, and verbatim license texts are maintained in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (automatically copied into `dist/` and linked from the in-app **About** modal).
- **Companion Hardware & Docs Repository:** [andkuc/k-comp](https://github.com/andkuc/k-comp)

Built by Andreas Kucher with AI-assisted coding and documentation support (Google Gemini).
