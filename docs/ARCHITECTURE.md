# K-Comp Configurator — Architecture & Codebase Guide

This guide explains how **K-Comp Configurator** is organized so maintainers, contributors, and LLM assistants can navigate the repository confidently within minutes.

---

## 1. The Core Idea in 30 Seconds

K-Comp Configurator is a **pure client-side TypeScript + Vite web application** with no required backend. An optional **local Docker compile service** (`server/compile-service/`) adds 1-click **Verify** and **Build & Flash** — everything else (interactive wiring, pin-constraint solving, code generation, lab sheets, Web Serial monitor, live plotter/FFT, and local `.hex`/`.bin` flashing) works 100% serverless directly in the browser.

The codebase follows a **strict one-way layered architecture** enforced automatically by `scripts/check-boundaries.mjs` (zero cycles, zero upward layer imports):

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  4. UI & Workspaces (Browser: HTML, SVG, Canvas 2D)                     │
│     src/workspaces/   Top-level tabs: Hardware | Program | Device | PCB │
│     src/ui/           Board canvas, catalog, inspector, modals, charter │
│     src/styles/       8 ordered modular CSS partials (Dark & Light)     │
├─────────────────────────────────────────────────────────────────────────┤
│  3. State & Event Bus (Single-Pass Reactive Store — 100% DOM-Free)      │
│     src/store/        projectStore · appBus · settingsStore · nodes     │
├─────────────────────────────────────────────────────────────────────────┤
│  2. Domain Core & Hardware Services (100% DOM-Free, Unit-Testable)      │
│     src/core/         Pin solver · 11 rules · Netlist · Codegen ·       │
│                       Routing · Persistence · L0 Self-Test (@KTEST)     │
│     src/services/     Web Serial · Demo Simulator · Flashers (STK500v1/ │
│                       MCP2221-WebHID/esptool) · HTTP Compiler · FFT     │
├─────────────────────────────────────────────────────────────────────────┤
│  1. Declarative Data & Contracts (Single Source of Truth — DOM-Free)    │
│     src/boards/       Board profiles (K-Comp V2, ESP32-S3 DevKitC-1)    │
│     src/catalog/      components.json · kcomp-manifest.json (v2.0.0) ·  │
│                       lazy-loaded API & guide datasets                  │
│     src/types/        Strict shared TypeScript interfaces               │
│     src/i18n/         EN default + lazy DE/SQ (100% key parity)         │
└─────────────────────────────────────────────────────────────────────────┘
               ▲ optional HTTP (/api/v1/health, /api/v1/compile)
               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Optional Zero-Dep Backend (Strictly Isolated from src/)                │
│  server/compile-service/   Node 22 LTS + Local Docker (kcomp:avr@2.0.0) │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Directory Map (Where Things Live)

| Path | Responsibility at a Glance | Typical Changes Made Here |
| :--- | :--- | :--- |
| **`src/main.ts`** | Application bootstrap: wires `projectStore`, `settingsStore`, `appBus`, `WorkspaceShell`, and global DOM shortcuts. | New global shortcuts, bus handlers, or startup hooks. |
| **`src/types/`** | Shared strict TypeScript contracts (`BoardProfile`, `ComponentDef`, `ElectricalNetlist`, `ProjectDocument`). | Define new data fields before adding domain or UI logic. |
| **`src/boards/`** | **Purely declarative board profiles** (`kcomp-v2/pinmap.ts`, `esp32-s3-devkit/pinmap.ts`) covering pins, electrical limits, DIPs, `flashProfile`, and `mechanical` (mm geometry for Shield PCB). | Add a new board (e.g., `kcomp-esp32-s3`) without adding engine branches. |
| **`src/catalog/`** | Board-agnostic module catalog (`components.json`), imported **`kcomp-manifest.json` (v2.0.0)** + filter (`manifest.ts`), and lazy-loaded reference data (`library-api-data.ts`, `component-guide-data.ts`). | Add modules, sync library manifests, update API docs or component guides. |
| **`src/core/hardware/`** | Wiring engine: `pin-allocator.ts` (automatic pin assignment), `resources.ts` (DIPs, SRAM, 5V USB budget), `mutations.ts` (add/rewire/remove), and **`rules/`** (11 pluggable constraint rules: I²C collision, 3.3V logic level, strapping pins, ADC2+Wi-Fi, AVR Timer1/2). | Add or refine an electrical constraint rule as a self-contained plugin under `rules/`. |
| **`src/core/`** | Core algorithms: `netlist.ts` (`ElectricalNetlist`), `routing.ts` (wire routing), `breadboard.ts` & `carrier-breadboard.ts`, `codegen.ts` / `code-profiles.ts` / `code-blocks.ts` (sketch generation), `selftest.ts` (L0 `@KTEST`), `document.ts` & `persistence.ts` (`.kcomp.json` & `#cfg=`). | Sketch templates, wire routing, persistence schema, L0 self-test generation. |
| **`src/store/`** | `projectStore` (single-pass `DerivedWorkspace` computation), `appBus` (typed event & command bus), `settingsStore` (skill presets + local-only compile server profiles in `localStorage`), `uiSessionStore`, `nodes.ts` (multi-node foundation). | Reactive state, feature flags, or cross-module bus events. |
| **`src/services/`** | Headless hardware & protocol layer (100% DOM-free): `web-serial-transport.ts`, `simulator-transport.ts`, `device-session.ts` (persistent session + exclusive port lease), `signal-dsp.ts` (Radix-2 FFT), `compiler-provider.ts` & `compiler-http.ts`, `selftest-runner.ts`, `program-ir.ts`, and **`flash/`** (`stk500v1-flasher.ts`, `esptool-flasher.ts`, `reset-strategies.ts` incl. MCP2221 WebHID). | USB protocols, browser flashers, compile HTTP client, signal processing. |
| **`src/workspaces/`** | Top-level workspace switcher (`shell.ts`, `registry.ts`) and views under `views/`: `device-view.ts`, `device-plotter.ts`, plus preview views `program-view.ts` and `shield-view.ts`. | Device, Program (`v0.5`), or Shield PCB (`v0.6`) workspace development. |
| **`src/ui/`** | Hardware workspace UI: `workbench/` (board SVG, component cards, wires, SVG export), `inspector/` (catalog, wiring panel, warnings), `code-blocks-panel.ts`, `api-browser.ts`, `block-guide.ts`, `charter.ts`, and `modals/` (`settings.ts`, `labsheet.ts`, `component-info.ts`, `about.ts`). | Visual polish, interactive controls, modals, printable sheets. |
| **`src/i18n/`** | Internationalization: `en.ts` (bundled default), `de.ts` & `sq.ts` (lazy-loaded). 100% key and placeholder parity is verified by Vitest. | Keep UI strings synchronized across EN, DE, and SQ. |
| **`public/assets/`** | 49 Inkscape-safe SVGs (2 boards + 47 external modules, strictly zero `<filter>` elements). | Add or refine board and component vector graphics. |
| **`server/compile-service/`** | Standalone zero-dependency Node 22 HTTP server (`/api/v1/health`, `/api/v1/compile`) with declarative `boards.json` whitelist, single-flight + SHA-256 LRU cache, and local multi-stage `Dockerfile` (`kcomp:avr@2.0.0` + optional ESP32-S3). | Build targets, Docker toolchain, backend tests. |
| **`scripts/`** | Zero-dependency automation: `check-boundaries.mjs`, `doctor.mjs`, `dev-full.mjs`, `pack-snapshot.mjs`. | Local developer workflow and architectural guards. |

---

## 3. Data Flow in Practice

### A. Placing & Wiring a Module (Hardware Workspace)
1. The user adds a module from the catalog (e.g., `BMP280`).
2. `src/core/hardware/mutations.ts` calls `pin-allocator.ts` to assign compatible free pins on the active `BoardProfile`.
3. `projectStore.recompute()` computes a single consistent `DerivedWorkspace` snapshot: `dipStates`, `uartAssignments`, all 11 `rules/` warnings, `sram`, `usbCurrent`, and `ElectricalNetlist`.
4. All subscribed views (`workbench/`, `inspector/`, `codegen.ts`, active workspace) render deterministically from that snapshot.

### B. Compiling & Flashing Firmware (Device Workspace)
1. The user clicks **Build & Flash** (or **Self-Test → Flash Self-Test**).
2. `device-view.ts` fetches the sketch (via `appBus.invoke('codegen:getSketch')` or `generateSelfTestSketch`) and sends canonical `boardId` + source files to `HttpCompilerProvider` (`src/services/compiler-http.ts`).
3. `server/compile-service` validates the board whitelist and `#include` paths, applies single-flight coalescing + SHA-256 caching, compiles against `kcomp:avr:kcomp_v2` (or ESP32-S3), and returns a `FirmwareArtifact`, real Flash/RAM usage, and sanitized diagnostics.
4. `DeviceSessionController.flashArtifact()` suspends any active Serial Monitor via the exclusive **port lease** (no second browser port picker), runs the board's `ResetStrategy` (e.g., MCP2221 WebHID GP3), flashes via `Stk500v1Flasher` or lazy-loaded `EsptoolFlasher`, and automatically resumes monitoring afterward.

### C. Extending the System Cleanly
- **Add a Board:** Create `src/boards/<id>/pinmap.ts`, register it in `src/boards/index.ts`, and optionally add a target entry in `server/compile-service/boards.json`.
- **Add an Electrical Rule:** Add a small plugin file in `src/core/hardware/rules/` and register it in `rules/index.ts`.
- **Sync a New K-Comp Library Release:** Update `src/catalog/kcomp-manifest.json` and run `npm run check` — `integrity.test.ts` immediately catches any mismatched or missing `kcomp_*.h` header.

---

## 4. Known Structural Debt (Tracked for `v0.4.6`)

- **Oversized UI Modules:** `src/workspaces/views/device-view.ts` (~72 KB) and `device-plotter.ts` (~48 KB) should be split into small, focused submodules under `src/workspaces/views/device/` without changing behavior.
- **Remaining Non-Strict Files:** 21 legacy files (notably `src/core/codegen.ts`, `src/core/routing.ts`, and `src/ui/workbench/*`) are not yet included in `tsconfig.strict.json`.
- **Completing Headless `src/core/`:** `breadboard.ts` and `carrier-breadboard.ts` still create a few SVG DOM elements directly and should move their rendering helpers into `src/ui/workbench/`.
