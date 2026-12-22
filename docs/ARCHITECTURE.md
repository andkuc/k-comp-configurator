# K-Comp Configurator — Architecture & Codebase Guide

This guide explains how **K-Comp Configurator** is organized today so maintainers, contributors, and LLM assistants can navigate the repository confidently within minutes.

> **Related Maintenance Docs:**
> - [`docs/howto/README.md`](./howto/README.md) — Short, task-focused English playbooks for recurring maintenance jobs (syncing driver packs, editing translations, updating module docs, adding modules/boards, Docker/offline builds).
> - [`docs/BACKLOG.md`](./BACKLOG.md) (open tickets) · [`docs/BACKLOG_DONE.md`](./BACKLOG_DONE.md) (closed tickets) · [`docs/ROADMAP.md`](./ROADMAP.md) (milestones).
> - [`docs/archive/`](./archive/README.md) — Implemented blueprints kept for background: the SSOT consolidation target (`#44`–`#48`) and the `v0.5.0` Shield PCB editor concept. This guide wins where they differ.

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
│     src/core/         Pin solver · 14 rules · Netlist · Codegen ·       │
│                       23 Structure Patterns · Routing · Persistence ·   │
│                       L0 Self-Test (@KTEST & MicroPython)               │
│     src/services/     Web Serial · Demo Simulator · Flashers (STK500v1/ │
│                       MCP2221-WebHID/esptool/MicroPython Raw-REPL) ·    │
│                       HTTP Compiler · FFT                               │
├─────────────────────────────────────────────────────────────────────────┤
│  1. Declarative Data & Contracts (Single Source of Truth — DOM-Free)    │
│     catalog/          modules/<id>/ (module.json, module.svg, guide.*)  │
│     src/boards/       Board profiles (K-Comp V2, ESP32-S3 DevKitC-1)    │
│     src/catalog/      Modular catalog/guide loaders · Driver Packs v3   │
│                       (packs/) · validators & registries                │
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
| **`src/types/`** | Shared strict TypeScript contracts (`BoardProfile`, `ComponentDef`, `ElectricalNetlist`, `ProjectDocument`, `PatternSpec` / `PatternContribution`). | Define new data fields before adding domain or UI logic. |
| **`src/boards/`** | **Purely declarative `kcomp-board/1` packages**, one folder per board (`<id>/board.json` + `board.svg` + `presets.json` + optional `l10n.*.json`, `sync.lock` for synced bundles), auto-discovered via Vite globs in `index.ts`: pins, electrical limits, DIPs, `flashProfile`, `compile` pins and `mechanical` (mm geometry for Shield PCB). | Add or update a board (`docs/howto/add-or-update-board.md`) without adding engine branches. |
| **`catalog/`** | Board- & language-agnostic external module SSOT: 50 self-contained folders under `catalog/modules/<id>/` (`module.json` + `$schema`, `module.svg`, EN-first `guide.{en,de,sq}.md` with `sourceHash`), board-specific presets live in `src/boards/<id>/presets.json` (since `#47`), and preserved `catalog/accessories/*.svg`. *Why outside `src/`:* this is board-agnostic content maintained like documentation (Markdown guides, translations) and read both by the app (Vite globs in `src/catalog/`) and by Node tools (`l10n:stale`, `docs:export-rag`); board packages and driver packs stay under `src/` because they are partly synced and SHA-256-locked from upstream repos. Moving either would touch globs, sync scripts, tests and docs for no functional gain. | Add/update external hardware modules (`docs/howto/add-or-update-module.md`) or refine EN-first guides (`npm run l10n:stale`, `?doc-editor`). |
| **`src/catalog/`** | Headless Vite-glob loaders (`module-catalog.ts`, `module-guides.ts`, `module-guide-parser.ts`, `module-validator.ts`) and Pluggable Driver Packs (`packs/kcomp-avr-v2/` via `driver-pack-registry.ts` & `driver-pack-validator.ts`). | Sync driver packs (`npm run pack:sync`), register new language/driver packs, or extend catalog validators. |
| **`src/core/hardware/`** | Wiring engine: `pin-allocator.ts` (automatic pin assignment), `resources.ts` (DIPs, SRAM, 5V USB budget), `catalog-queries.ts` (effective Option-B cardinality), `mutations.ts` (add/rewire/remove), and **`rules/`** (14 pluggable constraint rules: hardware physics + driver cardinality, MCU resources, loop cadence). | Add or refine a hardware or driver constraint rule as a self-contained plugin under `rules/`. |
| **`src/core/`** | Core algorithms: `netlist.ts` (`ElectricalNetlist`), `routing.ts` + `routing/`, `breadboard.ts` & `carrier-breadboard.ts`, `codegen.ts` + `codegen/` (C++/MicroPython emitters + `codegen/patterns/`), **`patterns/`** (23 declarative Structure Patterns, `PatternNameScope`, `config-normalizer.ts`, `guide-snippets.ts`), `code-profiles.ts`, `selftest.ts` & `selftest-micropython.ts`, `document.ts` & `persistence.ts` (`.kcomp.json` & `#cfg=`). | Sketch templates, structure patterns, wire routing, persistence schema, L0 self-test generation. |
| **`src/core/circuit/` · `src/core/shield/`** | Lazy-loaded, DOM-free engines for Discrete Circuits (parts registry, resistor colors, circuit ops, `syncHardwareAndCircuitToShield()`) and the 2-layer Shield PCB (routing, `clipper2-ts` pours, ERC/DRC, Gerber/Excellon/iBOM/KiCad export, CLI). See §3.D. | Shield PCB and Discrete Circuit features. |
| **`src/store/`** | `projectStore` (single-pass `DerivedWorkspace` computation), `appBus` (typed event & command bus), `settingsStore` (skill presets + local-only compile server profiles in `localStorage`), `uiSessionStore`, `nodes.ts` (multi-node foundation). | Reactive state, feature flags, or cross-module bus events. |
| **`src/services/`** | Headless hardware & protocol layer (100% DOM-free): `web-serial-transport.ts`, `simulator-transport.ts`, `device-session.ts` (persistent session + exclusive port lease), `signal-dsp.ts` (Radix-2 FFT), `compiler-provider.ts` & `compiler-http.ts`, `selftest-runner.ts`, `program-ir.ts`, and **`flash/`** (`stk500v1-flasher.ts`, `esptool-flasher.ts`, `micropython-repl-flasher.ts`, `reset-strategies.ts` incl. MCP2221 WebHID). | USB protocols, browser flashers, MicroPython Raw-REPL deploy, compile HTTP client, signal processing. |
| **`src/workspaces/`** | Top-level workspace switcher (`shell.ts`, `registry.ts`) and views under `views/`: `device-view.ts` + `device/` (+ `device/plotter/`), the Shield PCB editor `shield/` (+ lazy `shield/viewer3d/`), and the preview `program-view.ts` (`v0.6`, behind `previewWorkspaces`). | Device, Shield PCB, or Program (`v0.6`) workspace development. |
| **`src/ui/`** | Hardware workspace UI: `dom-utils.ts`, `chrome-prefs.ts`, `project-actions.ts`, `code-preview.ts`, `topbar-chrome.ts`, `lazy-modals.ts`, `board-switcher.ts`, `shortcuts.ts`, `app-events.ts`, `workbench/` (board SVG, component cards (`card-render.ts` look, `card-chrome.ts` controls), `wires/`, `placement/` click-to-place session, SVG export), `inspector/` (catalog, wiring panel, warnings), `code-blocks-panel.ts` (declarative config editor), **`patterns/`** (`guide-modal.ts`, `diagram-primitives.ts`, `diagrams*.ts`, lazy-loaded via `block-guide.ts`), `api-browser.ts`, `charter.ts`, and `modals/` (`settings/` section modules, `labsheet.ts`, `component-info.ts`, `about.ts`). | Visual polish, interactive controls, pattern guide & diagrams, modals, printable sheets. |
| **`src/extensions/`** | Optional, clean-eject extensions (currently the frozen `ai-assistant/`, `#32`). No other layer may import them (`check-boundaries.mjs`); `VITE_ENABLE_AI_ASSISTANT=false` drops it from the build. | Only when resuming `#32` (`docs/AI_ASSISTANT_RESUME.md`). |
| **`src/i18n/`** | Internationalization: `en.ts` (bundled default), `de.ts` & `sq.ts` (lazy-loaded). 100% key and placeholder parity is verified by Vitest. | Keep UI strings synchronized across EN, DE, and SQ. |
| **`server/compile-service/`** | Standalone zero-dependency Node 22 HTTP server (`/api/v1/health`, `/api/v1/compile`) with declarative `boards.json` whitelist, single-flight + SHA-256 LRU cache, and local multi-stage `Dockerfile` (`kcomp:avr@2.0.0` + optional ESP32-S3). | Build targets, Docker toolchain, backend tests. |
| **`scripts/`** | Zero-dependency automation: `check-boundaries.mjs` (layers, DAG, SPDX, strict/DOM/LOC ratchets) + `boundary-rules.mjs` (`core/state`, `core ↛ store` and headless browser-global ratchets), `sync-sources.mjs` (single pinned sync path for packs & board bundles), `sync-server-boards.mjs` (`boards:sync-server`), `verify-compile-smoke.mjs` (`verify:compile-smoke`), `mobile-audit.mjs` + `mobile-audit/` (`audit:mobile`, browser-driven mobile viewport audit), `inspect-pack.mjs`, `l10n-stale.mjs`, `export-rag-docs.mjs`, `i18n-tool.mjs`, `doctor.mjs`, `dev-full.mjs`, `pack-snapshot.mjs`. | Local developer workflow, pack inspection/sync, guide staleness & i18n CLIs, and architectural guards. |

---

## 3. Data Flow in Practice

### A. Placing & Wiring a Module (Hardware Workspace)
1. The user adds a module from the catalog (e.g., `BMP280`).
2. `src/core/hardware/mutations.ts` calls `pin-allocator.ts` to assign compatible free pins on the active `BoardProfile`.
3. `projectStore.recompute()` computes a single consistent `DerivedWorkspace` snapshot: `dipStates`, `uartAssignments`, all 14 `rules/` warnings, `sram`, `usbCurrent`, and `ElectricalNetlist`.
4. All subscribed views (`workbench/`, `inspector/`, `codegen.ts`, active workspace) render deterministically from that snapshot.

### B. Compiling & Flashing Firmware (Device Workspace)
1. The user clicks **Build & Flash** (or **Self-Test → Flash Self-Test**).
2. `device-view.ts` fetches the sketch (via `appBus.invoke('codegen:getSketch')` or `generateSelfTestSketch`) and sends canonical `boardId` + source files to `HttpCompilerProvider` (`src/services/compiler-http.ts`).
3. `server/compile-service` validates the board whitelist and `#include` paths, applies single-flight coalescing + SHA-256 caching, compiles against `kcomp:avr:kcomp_v2` (or ESP32-S3), and returns a `FirmwareArtifact`, real Flash/RAM usage, and sanitized diagnostics.
4. `DeviceSessionController.flashArtifact()` suspends any active Serial Monitor via the exclusive **port lease** (no second browser port picker), runs the board's `ResetStrategy` (e.g., MCP2221 WebHID GP3), flashes via `Stk500v1Flasher` or lazy-loaded `EsptoolFlasher` (or uploads `.py` directly over Web Serial Raw-REPL via `MicroPythonReplFlasher` with zero backend), and automatically resumes monitoring afterward.

### C. Extending the System Cleanly (Task → Files Routing)

| Task | Start Here (Primary Files / Commands) | Verification |
| :--- | :--- | :--- |
| **Add a Board** | `src/boards/<id>/{board.json,board.svg,presets.json}` (`docs/howto/add-or-update-board.md`) → `npm run boards:sync-server` | `npm run check` |
| **Add a Hardware / Driver Rule** | `src/core/hardware/rules/<rule>.ts` → `rules/index.ts` → `src/__tests__/driver-pack-contract.test.ts` | `npm run check` |
| **Sync a K-Comp Library Release** | bump `ref` in `sync-sources.json` + `kcomp-v2/board.json` `compile` pins → `npm run pack:sync` (= `npm run sync -- --source kcomp-avr-v2`) → `npm run boards:sync-server` → `npm run pack:inspect -- --diff-catalog` | `npm run check` |
| **Inspect Driver API / Cardinality** | `npm run pack:inspect -- <driverId\|componentId> [--lang=de] [--full]` (avoid reading `pack-*.json` directly) | — |
| **Add / Update External Module** | `catalog/modules/<id>/{module.json,module.svg,guide.en.md}` → `npm run l10n:stale` | `npm run check` |
| **Place New Items on the Workbench (Click-to-Place)** | `src/ui/workbench/placement/` (`session.ts` state machine incl. repeat mode, `types.ts` contracts, `targets.ts` registry + `module` adapter, `target-discrete.ts` + its host `placement-host.ts` in `src/ui/circuit/`, `geometry.ts`, `ghost.ts`, `hint-bar.ts`, touch / keyboard: `input.ts`, `focus.ts`, touch routing in `events.ts`, arrow keys in `shortcuts.ts`) → planning in `src/core/hardware/instance-planner.ts`, commit via `placePlannedComponent()` in `mutations.ts`; entry point is the `placement:request` bus event ([`PLACEMENT_CONCEPT.md`](./PLACEMENT_CONCEPT.md)) | `src/__tests__/placement.test.ts`, `placement-discrete.test.ts`, `placement-touch-keys.test.ts`, `npm run check` |
| **Discrete Part Wires on the Workbench** | pin anchors & exit directions under rotation: `src/ui/circuit/part-svg.ts` (`getWorldCircuitPartPins`); body-aware routing (DOM-free): `src/core/routing/circuit-route.ts` (`routeCircuitWire`, `buildCircuitCurvedPathD`); rendering: `src/ui/circuit/wire-renderer.ts` + `canvas-layer.ts` | `npx vitest run src/__tests__/circuit-wire-routing.test.ts` |
| **Shield 2D View Transform (pan / zoom / solder-side mirror)** | `src/workspaces/views/shield/session-viewport.ts` (`worldToScreenPx`, `screenToWorldUm`, `zoomViewportAt`, `setViewportMirror`, `worldRectToScreenPx`); layer order & dimming from below: `src/workspaces/views/shield/view-side.ts`. Copper / ratsnest / DRC overlays are drawn by `overlay-renderer.ts` with colors from `overlay-palette.ts`; standoff symbols by `standoff-renderer.ts`. The store is split into `session-view-state.ts` (session fields, viewport facade, hit-testing, tool / phase switching) and `session-store.ts` (document lifecycle, undo / redo, editing commands), which delegates to `session-actions.ts` (silkscreen, package / module mode, snapped placement), `session-mounting.ts` (holes, jumpers, standoffs) and `session-outline.ts` (outline resize, keep-out cutouts); the workspace module `index.ts` delegates chrome event binding to `chrome-events.ts` and the lazy 3D viewer to `viewer3d-host.ts`. Renderers and pointer code must map x through these helpers, never via `viewport.panXUm` directly | `npx vitest run src/__tests__/shield-solder-side-view.test.ts` |
| **Automatic Silkscreen Labels (RefDes, values, pinout)** | DOM-free generator `src/core/shield/auto-silkscreen.ts` (`buildAutoSilkscreenLabels` / memoised `getAutoSilkscreenLabels`, memoised `getAutoSilkscreenLayout` = placed + omitted labels, `autoSilkscreenLabelToGraphic`, `getAutoSilkscreenLabelBoundsUm`); shortening rules & option defaults in `auto-silkscreen-text.ts`; pin labels for every footprint with `electrical.modelKind === 'connector'` plus module bridges (`#78`), placed by `auto-silkscreen-pins.ts` just past the part's own silkscreen body from `auto-silkscreen-body.ts` (`#76`, module sockets keep the 1.9 mm offset); labels omitted for space become `info` cards in the pre-flight coach via `drc/silkscreen.ts` (`#79`); glyphs (incl. lowercase) in `vector-font.ts`. Consumers render the same labels through `flattenGraphicItem`: `export/gerber.ts`, `export/kicad-pcb.ts` (`gr_text`; footprint Reference / Value on `F.Fab` / `B.Fab`), `export/paper-template.ts` (`<g data-silk-label>`), 2D `src/workspaces/views/shield/graphics-renderer.ts`, 3D `viewer3d/pcb-texture.ts`. Switches: `ShieldDocument.silkscreenOptions` via `cmdSetSilkscreenOptions` / `store.setSilkscreenOption`, checkboxes in `layer-popover.ts` | `npx vitest run src/__tests__/shield-auto-silkscreen.test.ts src/__tests__/shield-auto-silkscreen-body.test.ts src/__tests__/shield-silkscreen-preflight.test.ts` |
| **Shield Outline Geometry (auto-cutouts, minimum web, corner radius)** | auto-cutout outline & header protection: `src/core/shield/outline-editor.ts` (`rebuildShieldOutlineFromRect`, `getHeaderProtectRectsUm`, `getHeaderFilletProtection`); material & minimum web (opening of outline minus keep-outs, `MIN_WEB_UM` 2 mm): `shield-material.ts` (`enforceMinimumWebUm`, `findThinMaterialWebsUm`), DRC warning `DRC_MIN_WEB` for presets / user cutouts / custom Edge.Cuts: `src/core/shield/drc/` (`checkMinimumMaterialWebs`); corner fillets (`cornerRadiusUm` → line/arc contours + flattened polygons, cached; inspector input via `setOutlineCornerRadius`): `outline-fillet.ts`, applied centrally in parametric mode by `edge-cuts.ts` (`resolveEffectiveOutline` → `outline` + `contours`; `convertOutlineToCustomEdgeCuts` freezes outline + cutouts as Edge.Cuts loops). Gerber (`G75`/`G02`/`G03`) and KiCad (`gr_arc`) emit the exact arcs; 2D, 3D, CNC, paper, iBOM, DRC & pours use the flattened polygon | `npx vitest run src/__tests__/shield-outline-web-fillet.test.ts src/__tests__/shield-outline-followups.test.ts src/__tests__/shield-3d.test.ts` |
| **Shield 3D: Baseboard Body Models & Mating Headers (render-only details & instancing)** | Collision geometry stays `mechanical.baseBoardBody3d` in `src/boards/<id>/board.json` → `base_body_<idx>` in `src/core/shield/assembly-ir.ts` (keep-outs, collisions); details never change it. Label → model rules (first match wins, else the plain primitive; colliding bodies as plain red primitive): `src/workspaces/views/shield/viewer3d/base-details.ts` (`DETAIL_RULES`, `buildBaseboardDetailParts`); parts in board mm, clamped into the primitive's AABB by `PartSink` in `base-detail-kit.ts`; models in `base-detail-passives.ts` (resistor bands, diodes, capacitors, LED, TO-92, crystal) and `base-detail-mechanics.ts` (headers / sockets, DIP, TO-220 tab, switches, breadboard, buzzer, screws, transducer, RF can, USB-C). Rendering: `base-instancing.ts` (shared unit geometries `getDetailGeometry`, one material per finish `getDetailMaterial`, one `InstancedMesh` per geometry × finish with `instanceColor`; `disposeObjectTree` skips shared resources; `buildInstancedPartMeshes` is shared). Mating headers between the boards: `mating-headers.ts` (`computeMatingHeaderLayout` with the datasheet `MALE_PIN_HEADER_MM` from `src/core/shield/pin-headers.ts`: insulator under the upper PCB, socket = gap − insulator); the gap itself is `matingStackHeightMm` in `board.json`. Shield part models stay in `component-meshes.ts` | `npx vitest run src/__tests__/shield-3d-baseboard-details.test.ts src/__tests__/shield-3d-mating-headers.test.ts src/__tests__/shield-3d.test.ts` |
| **Shield 3D: Breakout Module Header Stack (socket, 90° header, straight leads, direct solder, cable)** | Datasheet headers & socket height: `src/core/shield/pin-headers.ts` (`FEMALE_SOCKET_HEIGHT_MM`, `MALE_PIN_HEADER_MM`, `RIGHT_ANGLE_PIN_HEADER_MM`). The core derives the module PCB height from `physicalMm.standoffHeightMm` (= socket) in `src/core/shield/module-footprint.ts` (`modulePcbBottomMm`, `computeUprightModuleLayout`, `uprightLeads`); footprint `body3d` (collisions) and the 3D view share it. Render-only parts: `viewer3d/module-headers.ts` (flat socket via `computeMatingHeaderLayout`, instanced through `buildInstancedPartMeshes`), assembled in `viewer3d/module-meshes.ts` (incl. the cable breakout) | `npx vitest run src/__tests__/shield-3d-module-headers.test.ts src/__tests__/shield-3d.test.ts` |
| **Add / Update a UI String** | `node scripts/i18n-tool.mjs set <key> --en ... --de ... --sq ...` | `npm run i18n:check` |
| **Check the Mobile UI (Phones & Tablets)** | `npm run audit:mobile` drives a local Chrome/Edge through the viewport matrix of `docs/MOBILE_UI_CONCEPT.md` §1 and writes `report.json` + screenshots to the git-ignored `mobile-audit-report/`. CLI: `scripts/mobile-audit.mjs`; helpers in `scripts/mobile-audit/` (`scenarios.mjs` matrix & views, `probe.mjs` in-page metrics, `evaluate.mjs` thresholds & report diff, `png.mjs` screenshot signature, `browser.mjs` browser + DevTools protocol + dev server, `driver.mjs`). Narrow with `--only=<regex>`, compare with `--baseline=<report.json>` | `npm run audit:mobile -- --baseline=<report.json> --strict` & `npm run test:scripts` |
| **Add a Second Language Pack (e.g. MicroPython)** | `docs/schemas/kcomp-driver-pack-v3.schema.json` → `src/catalog/packs/<packId>/` → `src/catalog/driver-pack-registry.ts` | `npm run check` |
| **Modify Sketch Generation** | `src/core/codegen.ts` + `src/core/codegen/` (`registry.ts`, `cpp-emitter.ts`, `micropython-emitter.ts`, `hardware-emitter.ts`, `patterns/`, `cpp-highlighter.ts`, `python-highlighter.ts`) + `src/core/code-profiles.ts` | `npm run check` |
| **Add / Modify a Structure Pattern** | `src/types/patterns.ts` (`PATTERN_IDS`) → `src/core/patterns/` (`defs-*.ts`, `registry.ts`, `guide-snippets*.ts`) → `src/core/codegen/patterns/{cpp,python}/` → `src/ui/patterns/` (`diagrams*.ts`) → `node scripts/i18n-tool.mjs` → `src/__tests__/patterns-contract.test.ts` | `npm run i18n:check` & `npm run check` |

### D. Discrete Circuits & Shield PCB (Hardware → Shield)

Decisions that still hold since the `v0.5.0` Shield PCB editor (details in the archived [`SHIELD_EDITOR_ARCHITECTURE.md`](./archive/SHIELD_EDITOR_ARCHITECTURE.md)):

1. **Electrical vs. physical:** the Hardware workspace is the only electrical source of truth (board, breakout modules and opt-in Discrete Circuits: parameterized circuit patterns plus standard parts). The Shield workspace is a pure physical layout and manufacturing editor and never creates electrical parts.
2. **Automatic live sync:** `syncHardwareAndCircuitToShield()` (`src/core/circuit/shield-sync.ts`) mirrors every wired module and circuit part into the `ShieldDocument`. It keeps positions, rotations, sides, packages, mount modes, traces, vias, pours and mechanics; changed values and nets update in place, removed parts are cleaned up.
3. **Part ≠ footprint:** an electrical part (`kcomp-part/1`, `src/types/circuit.ts`: logical pins, parameters, `supportedPackages[]`) is separate from its physical footprint (`kcomp-footprint/1`). Projects can embed `customParts[]` / `customFootprints[]` with the same schemas.
4. **Opt-in by skill preset:** Beginner gets neither (`discreteCircuits`, `shieldWorkspace` off), Intermediate gets the Shield workspace, Professional also gets Discrete Circuits (`src/store/settings-types.ts`).
5. **Bundle isolation:** `src/core/circuit/` and `src/core/shield/` (and their UI under `src/ui/circuit/`, `src/workspaces/views/shield/`) are lazy-loaded; `check-boundaries.mjs` (`[LAZY-BOUNDARY]`) rejects any import of the engines (and of `clipper2-ts`) from outside these modules, so the always-loaded workbench uses `src/types/{shield,circuit}.ts` and the `src/core/{shield,circuit}-summary.ts` projections and pays 0 KB while they are off.

---

## 4. Known Structural Debt (Tracked in `docs/BACKLOG.md`)

- **Oversized Runtime Modules (`#07`):** `api-browser.ts` (735 LOC) and 3 other legacy modules (`MAX_LINES_BASELINE`) are locked by the LOC ratchet in `scripts/check-boundaries.mjs` and targeted for incremental splits. *(Note: `main.ts` (~250 LOC), `device-view.ts` `#04`, `codegen.ts` `#30`, `device-plotter.ts` `#07a`, `wire-layer.ts` `#07b`, `routing.ts`, and `block-guide.ts` `#13` are already split into focused strict submodules.)*
- **100% Strict TypeScript (`tsconfig.json`):** `strict: true`, `noImplicitAny: true`, and `strictNullChecks: true` apply globally across all runtime modules and test suites (**0 legacy non-strict exceptions**; enforced by `scripts/check-boundaries.mjs`).
- **100% Headless Domain Core (`src/core/`, `src/store/`, `src/services/`, `src/catalog/`, `src/boards/`, `src/types/`):** **0 legacy DOM files left** — all headless layers are enforced 100% free of `document.*` by `scripts/check-boundaries.mjs` (`LEGACY_DOM_IN_CORE_FILES = []`); `window.`, web storage and `HTML*Element`/`SVG*Element` are held at an explicit per-file baseline by `[HEADLESS+]` (`scripts/boundary-rules.mjs`). Browser DOM utilities live strictly in `src/ui/{dom-utils,chrome-prefs,project-actions,code-preview}.ts` and are notified via typed `appBus` events.
