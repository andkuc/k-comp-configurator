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
| `#06` | `P2` | Headless Core | Extract SVG DOM creation from `src/core/breadboard.ts` and `src/core/carrier-breadboard.ts` into `src/ui/workbench/`, making both core modules 100% DOM-free (and add them to `architecture.test.ts`). | `open` |
| `#07` | `P2` | Modularity | Incrementally split and strict-type remaining large files: `src/ui/workbench/wire-layer.ts`, `component-cards.ts`, `src/workspaces/views/device-plotter.ts`, and `src/main.ts`. | `open` |
| `#08` | `P2` | Manifest / Sync | Once `andkuc/k-comp-next` is promoted to `andkuc/k-comp` (`v2.0.0`), switch `KCOMP_INDEX_URL` in `server/compile-service/Dockerfile` & `docker-compose.yml` and refresh `src/catalog/kcomp-manifest.json`. | `open` |
| `#09` | `P1` | Hardware / Docer | Compiling a ESP32 sample code fails. | `open` |

---

## New Findings & Notes (Append Rows Here During Testing)

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#10` | `P1` | *(Area)* | *(Record new real-hardware observations, UI glitches, or ideas here…)* | `open` |
| `#11` | `P1` | Modularity | Consider integration of a real signal analyzer communicating via usb and show a plot widget.  | `open` |
| `#12` | `P1` | Code Blocks | Only leave Show Blocks and only make Blocks available via the already existing popup. | `done` |
| `#13` | `P1` | Code Blocks | Develop a sound pedagogical concept for block categories and block types. | `open` |
| `#14` | `P1` | UI | Show auto reset in the 'Device' UI only when supported by browser and display some info about it. | `done` |
| `#15` | `P1` | UI | Restructure the 'Device' UI. Right now it is hard to understand even for a professional. | `done` |
| `#16` | `P1` | UI | Update the Module information according to the new v2 library. | `open` |
| `#17` | `P1` | Documentation / UI | Develop a concept for transforming the current .docx/.pdf library documentation to a maintainable format/structured system and integrate it seamlessly into k-comp-configurator. | `open` |
| `#18` | `P1` | Hardware / Docker | Add MicroPython support for the ESP32. | `open` |
| `#19` | `P1` | Documentation / UI | Check, whether multiple modules of a kind really are supported by the k-comp libraries (e.g. DS18B20) | `open` |
