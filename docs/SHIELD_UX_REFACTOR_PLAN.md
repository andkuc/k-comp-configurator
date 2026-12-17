# K-Comp Configurator — Shield PCB & Discrete Circuit UX/Architecture Refactoring Plan

> **Status:** Completed & Graduated (`v0.5.0` Paket 1–4 + Shield Tooling `v1a` / `v1b` / `v2` / `v3`, Preview Gate activated)  
> **Related Docs:** [`AGENTS.md`](../AGENTS.md) · [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) · [`docs/SHIELD_EDITOR_ARCHITECTURE.md`](./SHIELD_EDITOR_ARCHITECTURE.md)

---

## 1. Core Architectural Decisions (Locked)

1. **Clean ECAD Separation (`Electrical Circuit` vs. `Physical PCB Layout`):**
   - **Hardware Workspace** is the sole electrical source of truth: Base Board + Breakout Modules + opt-in **Discrete Circuits** (6 parameterized Circuit Patterns + 8 curated standard discrete parts with editable values, dynamic SVG graphics such as live resistor color bands, combined Inspector + Canvas pin-to-pin wiring, and switchable **`Aufbau | Schaltplan & Multimeter`** stage view).
   - **Shield PCB Workspace** becomes a focused, pure **Physical PCB Layout & Manufacturing Editor**: no electrical part creation inside Shield. It automatically live-syncs all wired Hardware modules and discrete circuit parts, letting users arrange parts, switch module mount modes (`Socket` ↔ `Cable`), switch physical packages (`THT` ↔ `SMD`), add purely mechanical items (M3 holes, silkscreen text, QR code, testpoints), route 2 layers, run 2.5D/DRC/IPC-2221 checks, and export manufacturing files.

2. **3-Layer Extensible Component Contract (`PartDef` ≠ `FootprintDef`) + Custom Library Seam:**
   - **Layer A — Electrical Part Definition (`kcomp-part/1`):** Pure electrical/didactic definition (`id`, `modelKind`, logical pins, editable parameters, SVG graphic kind, `supportedPackages[]`, `defaultPackageId`, `pinPadMaps`).
   - **Layer B — Physical Package / Footprint (`kcomp-footprint/1`):** Reusable mechanical/copper geometry (`R_Axial_0.25W`, `R_0805`, `R_1206`, `TO-220`, `SOT-23`, `LED_5mm`, `JST_XH_*`, etc.). Package selection lives primarily in the **Shield Inspector** (defaulting to classroom-friendly THT).
   - **Layer C — Long-Term Self-Service Custom Library Seam:** `CircuitDocument` reserves optional project-embedded `customParts[]` & `customFootprints[]` using the exact same canonical schemas so `.kcomp.json` projects remain 100 % portable/offline-shareable. Future iterations can plug in a Parametric Part/IC Wizard, a zero-dep client-side `.kicad_mod` importer, or shareable `.kcomp-lib.json` packs with zero schema migration.

3. **Automatic Live-Sync (`Hardware → Shield`):**
   - Every wired external module and discrete circuit part synchronizes deterministically into `ShieldDocument` via `syncHardwareAndCircuitToShield()`.
   - Existing positions, rotations, sides, chosen packages, module mount modes, traces, vias, pours, and mechanical items are preserved; changed values/nets update live; removed electrical parts clean up automatically; newly added parts are placed collision-free on free board area.

4. **Progressive Skill Presets (`Beginner` / `Intermediate` / `Professional`) & Preview Gate:**
   - Target presets upon completion of all packages:
     - **`Beginner`:** `discreteCircuits = false`, `shieldWorkspace = false` (100 % calm, unchanged Hardware Workbench, `0 KB` overhead).
     - **`Intermediate`:** `discreteCircuits = false`, `shieldWorkspace = true` (Breakout modules from Hardware → 2-Layer Shield PCB layout, routing, 2.5D check, 1:1 paper, iBOM, Gerber ZIP).
     - **`Professional`:** `discreteCircuits = true`, `shieldWorkspace = true` (Full suite including Discrete Circuits, Schematic & DC Multimeter in Hardware + CNC profile, `0.10 mm` grid, Thermal Relief/Dead Copper details, IPC-2221 overlay, and KiCad `.kicad_pcb` in Shield).
   - **Preview Protection:** Until Paket 1–4 are complete and signed off, both `discreteCircuits` and `shieldWorkspace` remain gated under the existing `preview` status so classroom defaults are unaffected mid-refactoring.

5. **Shield PCB Editor 4-Phase UX & Canvas Visuals:**
   - Freely clickable **4-Phase Stepper** (`1. Place → 2. Route → 3. Check → 4. Fabricate`) with live status badges and a slim contextual mini-toolbar.
   - Left sidebar reduced to **Synced BOM (electrical parts from Hardware)** + **Mechanics & Silkscreen** (M3 holes, text, QR code, testpoints).
   - Right inspector becomes contextual (selected part/trace properties immediately at the top, including 1-click Package & Socket/Cable switching).
   - Floating **Canvas HUD** (`2D | 2.5D Stack-Up`, `CAD | Board Preview`, `X-Ray`, `Keep-Outs`, `Zoom/Fit`, Layer color legend).
   - **2D Canvas Upgrade:** Header pin names (`D2`, `5V`, `GND`, `SDA`…), hover net highlight & live tooltip, inactive-layer dimming while routing, localized human-readable keep-out labels, friendly empty-state guide, and a 1-click realistic **Board Preview** (soldermask green, copper under mask, ENIG gold pads, crisp white silkscreen).

---

## 2. Architecture & Bundle-Isolation Boundaries

```text
Always-Loaded Core (0 KB heavy overhead):
  src/types/circuit.ts          Canonical kcomp-circuit/1 & kcomp-part/1 contracts
  src/core/circuit-summary.ts   Lightweight O(N) projection -> ElectricalNetlist, Rules, Codegen, @KTEST
  src/core/shield-summary.ts    Existing lightweight Shield summary (merged seamlessly with circuit summary)

Strictly Lazy-Loaded Domain Core (DOM-free, enforced by check-boundaries.mjs):
  src/core/circuit/             Part catalog (8 core parts + customParts), E24/resistor color bands,
                                circuit mutations & pattern instantiation, Hardware->Shield Live-Sync engine
  src/core/shield/              2-Layer routing, clipper2-ts pours, ERC/DRC/IPC-2221, 2.5D AssemblyIR,
                                Auto-Schematic, DC Multimeter, Gerber/Excellon/iBOM/CNC/Paper/KiCad export

Strictly Lazy-Loaded UI:
  src/ui/circuit/               Opt-in Hardware Discrete Circuit sidebar, dynamic SVG cards, value/net editor,
                                Aufbau | Schaltplan & Multimeter stage view
  src/workspaces/views/shield/  Refactored 4-Phase Shield PCB Layout Editor + Canvas CAD/Board-Preview renderer
```

---

## 3. Delivery Packages (Each Independently Green under `npm run check`)

- **Paket 1 — Architecture Foundation, `CircuitDocument` & Hardware→Shield Live-Sync:**
  - `src/types/circuit.ts`, `ProjectNode.circuit`, `WorkbenchState.circuit`, persistence & `#cfg=` validation.
  - `src/core/circuit-summary.ts` integrated into `deriveElectricalNetlist`, Hardware Rules, Codegen & `@KTEST`.
  - `src/core/circuit/` (`parts-registry.ts`, `resistor-color.ts`, `circuit-ops.ts`, `shield-sync.ts`) + `scripts/check-boundaries.mjs` lazy-isolation guard + `FeatureSettings` flags (`discreteCircuits`, `shieldWorkspace`, kept preview-gated for now).
  - Comprehensive Vitest unit test suite covering part/package separation, custom parts/footprints seam, resistor color codes, netlist/codegen projection, and deterministic Hardware→Shield live-sync.
- **Paket 2 — Hardware Tab Opt-In „Diskrete Schaltung“, Graphic SVG Parts, Schematic & Multimeter:**
  - Lazy-loaded `src/ui/circuit/` controller mounted cleanly into Hardware Workbench only when enabled (`0 KB` when off).
  - Left sidebar source switch (`Modules | Discrete Circuit`), 6 patterns with live physics parameter editors, 8 graphic standard parts (dynamic 4-band resistor SVG, colored LED, cap, button, diode, MOSFET, pot, terminal), combined Inspector + Canvas pin-to-pin wiring, and floating `Aufbau | Schaltplan & Multimeter` stage toggle.
  - Complete EN/DE/SQ i18n parity, Dark & WCAG-AA Light Mode, Vitest regressions.
- **Paket 3 — Shield PCB Editor 4-Phase UX, Canvas Visuals, Board Preview & Guided Fabrication:**
  - Pure layout-only Shield UI driven by automatic `syncHardwareAndCircuitToShield()`.
  - 4-Phase workflow stepper, slim contextual toolbar, BOM + Mechanics left sidebar, contextual right inspector (with Package & Socket/Cable selectors), floating Canvas HUD, Header pin labels, hover net highlight & tooltip, layer dimming, 1-click realistic Board Preview, guided Pre-Flight Coach & Fabrication cards.
  - Complete EN/DE/SQ localization (eliminating hardcoded English strings), Dark & WCAG-AA Light Mode, 1024-px laptop responsiveness.
- **Paket 4 — QA Sweep & Preview Graduation:**
  - Full Dark/Light, EN/DE/SQ, 1024-px and board-matrix (K-Comp V2, ESP32-S3, TinyArcBuddy) sweep + regression tests.
  - Upon maintainer sign-off, activate target presets (`Beginner` / `Intermediate` / `Professional`) and update `docs/ROADMAP.md` & `docs/BACKLOG.md`.
