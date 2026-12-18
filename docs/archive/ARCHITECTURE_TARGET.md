# K-Comp Configurator — Target Architecture, SSOT Contracts & Maintenance Model

> **Status:** Archived — implemented by the consolidation epic `#44`–`#48` (closed, see [`BACKLOG_DONE.md`](../BACKLOG_DONE.md)). The current layout is described in [`ARCHITECTURE.md`](../ARCHITECTURE.md).  
> **Guiding Principle:** Calm, low-friction maintenance for a solo maintainer (+ LLM assistance), strict Single Source of Truth ("1 fact = 1 place"), 100% offline capability, and clean extensibility across curated boards and future community contributions.

---

## 1. One-Page System Map (5 Layers, Zero Board Special Cases in Core)

```text
+-----------------------------------------------------------------------------+
| A. CORE APP  (repo: k-comp-configurator — zero knowledge of concrete boards)|
|    • Domain Core (100% DOM-free): Pin Solver, Generic Rules, Netlist,       |
|      Codegen, Self-Test, Structure Patterns, Persistence                    |
|    • Workspaces: Hardware | Shield-PCB (v1) | Program | Device              |
|    • Services: Web Serial, Flash Strategies, HTTP Compiler, Plotter/FFT     |
|    • Clean-Eject Extensions: AI Assistant, USB Logic Analyzer, Emulator     |
+--------------------+---------------------------+----------------------------+
                     | reads (board-v1 schema)   | reads (module-v1)          | reads (driver-pack v3+)
                     v                           v                            v
+--------------------------+  +--------------------------+  +---------------------------+
| B. BOARD PACKAGES        |  | C. HARDWARE CATALOG      |  | D. DRIVER PACKS           |
| src/boards/<boardId>/    |  | catalog/modules/<id>/    |  | src/catalog/packs/<id>/   |
| • board.json (+ $schema) |  | • module.json (+$schema) |  | • pack-core.json          |
| • board.svg              |  | • module.svg             |  |   (+ codeTemplates, API,  |
| • presets.json?          |  | • guide.en.md            |  |    cardinality, rules)    |
| • l10n.<lang>.json?      |  | • guide.<lang>.md?       |  | • pack-l10n.<lang>.json   |
| • sync.lock? (external)  |  |                          |  | • pack-lock.json          |
|                          |  | (Board- & language-      |  |                           |
| Origin:                  |  |  agnostic physics!)      |  | Origin:                   |
| • Native (DevBoards, PR) |  | Origin:                  |  | • andkuc/k-comp (-next)   |
| • Synced (k-comp,        |  | • Central in configurator|  | • andkuc/TinyArcBuddy     |
|   TinyArcBuddy, etc.)    |  |   (loaded via Vite glob) |  | • Future packs (e.g. mpy) |
+------------+-------------+  +--------------------------+  +---------------------------+
             | generated 1:1 via boards:sync-server (zero hand-editing)
             v
+-----------------------------------------------------------------------------+
| E. OPTIONAL RUNTIME STACK (Docker — local, classroom LAN, or 100% offline)  |
|    • server/compile-service/boards.json (generated incl. toolchains[])      |
|    • install-toolchains.mjs installs selected core groups (0 Dockerfile     |
|      edits per new board)                                                   |
|    • Static frontend + compile-service + optional bundled PDFs              |
+-----------------------------------------------------------------------------+
```

### Four Core Decisions

1. **Unified 1-Folder Board Contract (`src/boards/<boardId>/`):** External board repos (`k-comp`, `TinyArcBuddy`, future `k-comp-esp32`) and native dev boards without their own repo (ESP32-S3 DevKitC-1, colleague ESP32 boards, future community PRs) use the **exact same JSON + SVG folder format**. Core never distinguishes between local and synced boards.
2. **Board-Agnostic Hardware Catalog in Configurator (`catalog/modules/<id>/`):** Hardware physics, pin specifications, pin anchors, SVGs, and didactic module guides live once in the configurator — loaded directly via Vite `import.meta.glob` (including `?url` for SVGs, eliminating `public/assets/` duplicates and hand-edited mega-JSONs). No third separate modules repo is created.
3. **Drivers Own APIs, Code Templates & Constraints (`packs/<packId>/`):** Each board/language ecosystem ships its driver API, `codeTemplates` (`includes`/`defines`/`setup`/`loop`), cardinality, loop contracts, MCU resource claims, and driver pitfalls inside its `DriverPack`.
4. **Clean Pre-1.0 Schemas & Automatic English Fallback:** Until `v1.0.0` production release, **no backwards compatibility is required or desired** — schemas (`board-v1`, `module-v1`, `driver-pack`, `kcomp-project`) should stay canonical and free of legacy shims or migration baggage. Formal stability/compatibility guarantees begin only at `v1.0.0`. New optional capabilities (e.g., `mechanical` for Shield-PCB) use safe defaults, and missing translations automatically fall back to English (`en`).

---

## 2. Strict SSOT Matrix ("1 Fact = 1 Place")

| Concern | Canonical Source (SSOT) | Consumers | Retired / Replaced Layers |
| :--- | :--- | :--- | :--- |
| **App UI Strings** | `src/i18n/{en,de,sq}.ts` (+ future locales) via `scripts/i18n-tool.mjs` | UI & Workspaces | Board-specific `dipNames`, `onboard`, `pin.blocked*`, `info.onboard*` in global UI locale files |
| **Board Hardware, Pinmap, Onboards, Flasher, Compile Target, Mechanical** | `src/boards/<id>/board.json` + `board.svg` *(native or synced from board repo)* | Workbench, Solver, Rules, Self-Test, Shield-PCB, **generates** `server/compile-service/boards.json` | 1,400-line TS `pinmap.ts`, hand-maintained `compile-service/boards.json`, hardcoded `onboard_*` switches across 32 files |
| **Board Strings & Starter Presets** | `src/boards/<id>/board.json` (`en`) + optional `l10n.<lang>.json` + `presets.json` | Onboard strip, Inspector, Info modals, Preset loader | Hardcoded strings in `onboard-info.ts` & global `src/i18n/` |
| **External Module: Hardware Physics, Pins, SVG** | `catalog/modules/<id>/module.json` + `module.svg` | Catalog, Workbench, Pin Solver, Netlist, Shield-PCB, Info Modal | Monolithic `components.json`, `public/assets/components/*.svg` duplicates |
| **External Module: Didactic Guide (EN-first)** | `catalog/modules/<id>/guide.en.md` + `guide.<lang>.md` *(with `sourceHash`)* | Info Modal, Printable Module Handouts, RAG Export | `component-guide-data.ts`, `de/sq-components.ts`, `components.json.studentInfo` |
| **Driver API, Code Templates, Pitfalls, Loop/Resource Rules** | `src/catalog/packs/<packId>/pack-core.json` + `pack-l10n.<lang>.json` | Codegen, API Browser, Constraint Rules, SRAM Estimator, Info Modal | `components.json.code`, `library-api-data.ts`, `kcomp-manifest.json`, `manifest.ts`, `doc-sections.ts` HTML regex parser |
| **Printable Module PDFs (Transitional -> Target)** | **Transition:** `k-comp-next` keeps existing PDFs via `docRef.pdfPath` while students still use standalone `k-comp-next`.<br>**Target:** Board-aware printable Module Handouts rendered directly from Configurator SSOT | Info Modal & Offline Docker bundle | Live GitHub PDF scraper `src/core/docs-discovery.ts` |
| **App Version** | `package.json` (`version`) injected via Vite `__APP_VERSION__` | UI, persistence metadata, diagnostics | Manual duplicate `APP_VERSION` / `ASSET_VERSION` in `src/core/constants.ts` |
| **Structure Patterns** | `src/core/patterns/` *(scoped by `requiredDrivers` / language rather than hardcoded board profile)* | C++/Python Codegen, Pattern Guide | Hardcoded `codeProfile === 'kcomp-avr'` gates |

---

## 3. Uniform 5-Field Documentation & EN-First Authoring Model

To keep module documentation concise, high-quality, and easy to edit without fighting raw JSON or fragile HTML parsers:

### A. Module Folder Layout (`catalog/modules/<id>/`)

```text
catalog/modules/bmp280/
├── module.json     # Technical facts only (pins, voltage, I2C addr, SVG pinAnchors) — rarely edited
├── module.svg      # Inkscape-safe vector graphic (loaded directly via Vite ?url)
├── guide.en.md     # Canonical didactic source (YAML frontmatter + concise Markdown body)
├── guide.de.md     # German translation (carries sourceHash of guide.en.md)
└── guide.sq.md     # Albanian translation (carries sourceHash of guide.en.md)
```

### B. Fixed 5-Field Structure (No Free-Form `guideHtml` Essays)

1. **`summary`** *(1–2 sentences, ~220 chars max)*: What the module does and why students use it.
2. **`ideas`** *(3 concise bullets)*: Concrete classroom project ideas.
3. **`principle`** *(Markdown body, 3–5 concise sentences)*: Honest electrical/physical operating principle (sensing mechanism, signal type, logic voltage).
4. **`hardwarePitfalls`** *(0–3 crisp items with severity)*: Real hardware traps (e.g., 3.3 V logic limit, I²C address strap).
5. **100% Auto-Generated Sections (Zero Manual Prose):** Live board-specific pin table, voltage/current badges, signal flow, board conflict warnings, and — from the active `DriverPack` — click-to-copy API cards, a **CI-compiled** minimal example program, and 0–3 driver-specific pitfalls.

Example `guide.en.md`:

```markdown
---
docQuality: reviewed
summary: Measures barometric pressure and temperature over I2C — ideal for weather stations or altimeters.
ideas:
  - Mini weather station with pressure trend on OLED
  - Elevation estimator (approx. 8.5 m per hPa)
  - Classroom climate logger
hardwarePitfalls:
  - warning: 3.3 V sensor core — verify breakout regulator/level-shifter on 5 V boards.
  - tip: SDO to GND = 0x76 (default), SDO to VCC = 0x77.
---

The BMP280 measures air pressure using a piezo-resistive membrane and compensates
temperature drift internally using factory calibration coefficients.
```

### C. Authoring & Translation Workflow

- **Authoring Tools:** Because didactic text lives in plain Markdown + YAML frontmatter (`guide.en.md`), it can be edited comfortably right away in **Obsidian** (opening `catalog/modules/` as a local vault gives native frontmatter form fields + distraction-free writing) or **VS Code**. As an optional Phase-3 convenience booster, a tiny **dev-only split-screen preview editor** (`npm run dev` → `?doc-editor`, 0 KB in production builds, 0 external packages) can provide 1:1 live modal preview across boards while writing back to the exact same `guide.en.md` files.
- **EN-First + `sourceHash` Sync:** You refine didactic content **only in English (`guide.en.md`)**. Each sibling locale file stores an 8-char `sourceHash` of the English source. Running `npm run l10n:stale` lists every outdated translation so an LLM can update strictly the changed entries in DE/SQ (or any newly added language) without touching unrelated modules.
- **Transitional Dual-Track PDFs:** While students still work directly with `k-comp-next` before the configurator reaches production readiness, `k-comp-next` retains its existing PDFs (`docRef.pdfPath`). Once the configurator's board-aware printable module handouts are live, `k-comp-next` can retire its heavy PDF pipeline without disrupting classes.

---

## 4. Board Contract Litmus Test: K-Comp V2 + ESP32-S3 + **TinyArcBuddy**

**TinyArcBuddy** (`ATtiny85`, 8 KB Flash, 512 B SRAM, programmed exclusively via **USBasp**, 3 onboard buttons + buzzer + 128×64 OLED, small Flat-C library, schematics, PCB & board package in `andkuc/TinyArcBuddy`) validates that the board contract holds with zero Core special cases:

### External Board Repo Structure (100% Standalone)

```text
TinyArcBuddy/
├── hardware/               # KiCad schematics, PCB, BOM (standalone)
├── board-package/          # Board package + package_index.json (standalone)
├── library/                # Flat-C library (header comments + compiled minimal examples)
└── configurator/           # Lightweight, schema-validated export for k-comp-configurator
    ├── board.json          # "$schema": ".../board-v1.schema.json"
    ├── board.svg           # Inkscape-safe board graphic
    ├── presets.json        # Optional board-specific starter presets
    └── pack/
        ├── pack-core.json  # API + codeTemplates + resources for buttons/buzzer/OLED
        └── pack-l10n.en.json  # (+ optional de/sq; automatic EN fallback)
```

### Required Declarative Extensions in `board-v1.schema.json`

1. **Open MCU Descriptor (No 2-MCU Enum Switch):** `mcu: { id: "attiny85", family: "avr", adcBits: 10, adcRefV: 5 }` plus optional per-pin `mcuExpr` — eliminates `esp32s3` vs. `atmega328p` hardcoding in `selftest.ts` and `code-profiles.ts`.
2. **External Programmer Flash Profile:** `flashProfile.protocol: "external-programmer"` with `programmerName` (e.g., `"USBasp (ISP)"`), `acceptedFileExtensions: [".hex"]`, and `cliHint` (e.g., `"avrdude -c usbasp -p t85 -U flash:w:{file}:i"`). Device UI cleanly offers **Build -> Download `.hex` + copy CLI command** instead of showing unsupported Web Serial buttons.
3. **Self-Describing Onboard Peripherals & Capabilities:** Every onboard peripheral carries its own `driverId`, `pins[]`, `zone`, optional `modeVariants[]` (generalizing OLED Full/Paged), and structured 5-field `info`. Boards with `capabilities.supportsExternalModules: false` focus the workbench cleanly on onboard hardware.
4. **Declarative Compile Target & Toolchain Metadata:** Each `board.json` declares `defaultCodeProfile`, `defaultDriverPackId`, `author`, `license` (SPDX), and `compile` (`core`, `fqbn`, `packageIndexUrl`, `toolchainGroup`, `artifactFormat`, `flashMax`, `ramMax`, `timeoutMs`, `prewarmSketch`).

---

## 5. Production Safeguards & Hardening Rules

1. **Zero-Edit Docker Toolchain Scaling:** `boards:sync-server` derives `server/compile-service/boards.json` (including a deduplicated `toolchains[]` array) from all `src/boards/*/board.json`. A small `install-toolchains.mjs` script runs inside `Dockerfile` to install requested groups (`INSTALL_GROUPS=avr,tiny,esp32`) and prewarm them — adding a board requires **0 `Dockerfile` edits**. `packageIndexUrl` is accepted strictly at Docker build time (never over HTTP).
2. **Code Style vs. Driver Pack Separation:** Separate stable language/style profiles (`board-driver-cpp`, `generic-cpp`, `micropython`, `bare-metal-c`) from concrete `DriverPack`s (`kcomp-avr-v2`, `tinyarc-avr-v1`, `kcomp-esp32-v1`). Scope `hw_context` structure patterns by `requiredDrivers` / pack capability rather than hardcoded `kcomp-avr`.
3. **Clean Project & Share-Link Schemas (`.kcomp.json` & `#cfg=`):** Replace board-specific fields cleanly with canonical ones (e.g., `onboardVariants?: Record<string, string>` instead of `oledPaged` — **zero legacy compatibility shims pre-1.0**). Loading a document with an unknown `boardId` or `compId` displays an explicit warning instead of silently falling back to `kcomp-v2`. Formal ID-immutability & schema-migration guarantees are deferred until `v1.0.0`.
4. **SVG & Content Security (Community-Ready):** `npm run check` forbids `<script>`, inline `on*=` handlers, and `javascript:` URIs in all SVGs (in addition to zero `<filter>` and zero forbidden strings). Plain-text/escaped 5-field docs eliminate raw `innerHTML` injection surfaces. Every external `board.json` and `pack-core.json` requires `author` and SPDX `license`.
5. **100% Offline Classroom Bundle:** Removing `src/core/docs-discovery.ts` eliminates all runtime external GitHub API calls. Static hosting runs serverless from `dist/`; a single Docker Compose stack provides static frontend + local PDFs + compile service with preinstalled toolchains for classrooms or home offline use.
6. **End-to-End Compile Smoke Gate:** An optional pre-release script (`npm run verify:compile-smoke`) compiles one golden sketch + `@KTEST` per board against the local Docker compile service to verify real end-to-end compatibility across board packages, `codeTemplates`, codegen, and compiler config.

---

## 6. Human-First Maintenance Playbooks (`docs/howto/`)

All recurring maintenance tasks live in [`docs/howto/`](../howto/README.md) as short, single-task English playbooks designed for both a solo maintainer returning after months away and LLM coding assistants:

- [`docs/howto/README.md`](../howto/README.md) — Task index & quick routing
- [`docs/howto/sync-driver-pack.md`](../howto/sync-driver-pack.md) — Syncing driver packs & board packages from external repos
- [`docs/howto/add-or-update-module.md`](../howto/add-or-update-module.md) — Adding or updating an external hardware module
- [`docs/howto/edit-module-docs.md`](../howto/edit-module-docs.md) — Improving module documentation (EN-first) & syncing DE/SQ translations
- [`docs/howto/add-or-update-board.md`](../howto/add-or-update-board.md) — Adding a new dev board or syncing an external board repo (e.g., TinyArcBuddy)
- [`docs/howto/edit-ui-translations.md`](../howto/edit-ui-translations.md) — Adding or editing UI strings across EN/DE/SQ
- [`docs/howto/release-and-offline-docker.md`](../howto/release-and-offline-docker.md) — Running CI gates, Docker compile builds & offline classroom bundles

**Rule:** Whenever a consolidation step (`#44`–`#48`) simplifies a workflow, that same commit updates the corresponding `docs/howto/<task>.md` so documentation never drifts from reality.

---

## 7. Pragmatic 5-Step Consolidation Plan (Before Shield-PCB v1 & Program Workspace)

Each step is a self-contained, single-focus iteration keeping `npm run check` green:

1. **`#44` Step 1 — Retire Dead Layers & Enforce EN Fallback:** Remove `kcomp-manifest.json`, `src/catalog/manifest.ts`, and `src/core/docs-discovery.ts`; validate headers directly against registered `DriverPack`s; enforce automatic EN fallback for optional board/module/pack locales; inject `__APP_VERSION__` from `package.json`; add SVG XSS security checks to `integrity.test.ts`.
2. **`#45` Step 2 — Driver-Pack `codeTemplates` & Structured 5-Field Driver Docs:** Wire `hardware-emitter.ts` to read `codeTemplates` directly from `DriverPack` (retiring `components.json.code`); extend `k-comp-next` export with structured fields + CI-compiled minimal examples while keeping existing PDFs untouched for the transition; retire `doc-sections.ts` HTML regex scraping.
3. **`#46` Step 3 — Modular Hardware Catalog (`catalog/modules/<id>/`) & `guide.<lang>.md`:** Migrate `components.json`, `de/sq-components.ts`, `component-guide-data.ts`, and `library-api-data.ts` into `catalog/modules/<id>/` (`module.json` + `module.svg` + `guide.{en,de,sq}.md` loaded via Vite globs, zero `public/assets/components/` duplicates); add `npm run l10n:stale` (`sourceHash` checker) and optional dev-only `?doc-editor` preview.
4. **`#47` Step 4 — Declarative `board-v1` Contract, Core Decoupling & Docker Scaling:** Migrate `kcomp-v2` and `esp32-s3-devkit` to `src/boards/<id>/board.json` (+ `$schema`, `board.svg`, `presets.json`, optional `l10n.<lang>.json`); remove remaining hardcoded board/MCU/onboard branches across Core/UI/i18n/patterns; add `boards:sync-server` + `install-toolchains.mjs` so `compile-service/boards.json` and `Dockerfile` scale automatically; add graceful unknown-board/module handling in persistence.
5. **`#48` Step 5 — TinyArcBuddy Litmus Test & Compile-Smoke Gate:** Add `configurator/` export (`board.json` + `board.svg` + `tinyarc-avr-v1` pack) in `andkuc/TinyArcBuddy`, sync into configurator via `npm run sync` (`sync-sources.json`), add `npm run verify:compile-smoke`, and finalize `docs/howto/`.

Once `#44`–`#48` are complete, major feature development proceeds in the agreed order:
- **Shield-PCB Editor v1** *(lean plug-in shield builder — discrete parts feed logical signals into `ElectricalNetlist` before Program Workspace)*
- **Program Workspace (`v0.5`)** *(C-Honest IDE, `ProgramIR`, lazy CodeMirror 6 & Blockly)*
- **Long-Term CS Extensions** *(USB Logic Analyzer widget `#11`, headless Board/Component Emulator plugin, and Pattern-based MQTT / Telemetry Protocol definitions)*
