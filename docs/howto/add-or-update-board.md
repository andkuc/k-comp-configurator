# How To: Add or Update a Board

Use this guide when adding a new development board (e.g., an ESP32 board) or integrating an external standalone board repository (such as `andkuc/TinyArcBuddy` or future `k-comp-esp32`).

## Two Board Origins, One Contract (`kcomp-board/1`)

- **Native Dev Boards** *(e.g., ESP32-S3 DevKitC-1, standard ESP32 boards)* live directly under `src/boards/<boardId>/`.
- **Standalone Board Repos** *(e.g., `andkuc/k-comp`, `andkuc/TinyArcBuddy`)* stay 100% self-contained in their own repos (schematics, PCB, board package, library) and export a lightweight schema-validated `configurator/` bundle synced into `src/boards/<boardId>/` + `src/catalog/packs/<packId>/`.

Both use the **exact same 1-folder format** (`docs/schemas/board-v1.schema.json`), auto-discovered by Vite `import.meta.glob` in `src/boards/index.ts` — **0 Core, UI, i18n, or Dockerfile edits required**.

## Folder Layout (`src/boards/<boardId>/`)

```text
src/boards/<boardId>/
├── board.json          # Canonical kcomp-board/1 contract (+ $schema, mandatory author + SPDX license)
├── board.svg           # Inkscape-safe PCB SVG (loaded directly via Vite ?url — zero public/assets/ copy)
├── presets.json        # Optional board-specific starter presets
├── l10n.de.json        # Optional German board strings (automatic EN fallback from board.json)
└── l10n.sq.json        # Optional Albanian board strings (automatic EN fallback from board.json)
```

## Steps to Add or Update a Board

1. **Create `src/boards/<boardId>/board.svg`:** Inkscape-safe SVG (zero `<filter>`, zero `<script>`/`on*=`/`javascript:`, zero forbidden brand strings; visible pins `.kcomp-pin[data-pin]` and hit targets `.kcomp-pin-hit[data-pin]` matching `board.json` `pins`).
2. **Create `src/boards/<boardId>/board.json`:** Reference `"$schema": "../../../docs/schemas/board-v1.schema.json"` and `"schema": "kcomp-board/1"` for live editor validation:
   - Mandatory metadata: `id`, `name`, `shortName`, `badge`, `author`, `license` (SPDX), optional `aliases[]` (for `?board=<alias>` URL resolution).
   - Open MCU descriptor: `mcu: { id, family, adcBits, adcRefV, pinMaxMa }` plus optional per-pin `mcuExpr` (no closed MCU enum). `pinMaxMa` is the most current (mA) one signal pin can carry, from the data sheet: the absolute maximum rating, or the drive strength a pin has from the start when no such rating is named. The app warns of a motor or a lamp that draws more through a pin.
   - Electrical & capabilities: `electrical`, `capabilities` (set `supportsExternalModules: false` for onboard-only boards like `TinyArcBuddy`: the catalog then offers no modules, and a file that brings some opens without them), `mcuResources`, `powerPinPriority`, `powerInputs` (where an external supply is connected and which diode, regulator or switch follows; optional: `plug` size and polarity, `quiescentMa` and `rthKPerW` of a regulator, `minV`, `maxV` and `moduleMaxV` of the input, `limitedBy` = the part that sets the limit), `i2cHeaders`, `dipSwitches`, `onboardZones`, `boardAnchors`.
   - Self-describing `onboardPeripherals[]`: declare `driverId`, `selftestRole`, optional `dipIds[]`, optional `modeVariants[]` (generalizing multi-mode peripherals like OLED Full/Paged), and 5-field `info` (`summary`, `ideas`, `electrical`, `tips`, `signalFlow`).
   - Code & flash profiles: `defaultCodeProfile` (e.g., `"board-driver-cpp"` or `"generic-scaffold"`), `supportedCodeProfiles`, optional `defaultDriverPackId`, `flashProfile`:
     - Browser serial flashing (`"stk500v1"` / `"esptool"`), OR
     - **External programmer** (`"external-programmer"` with `programmerName`, e.g., `"USBasp (ISP)"`, and `cliHint`, e.g., `"avrdude -c usbasp -p t85 -U flash:w:{file}:i"`) so the Device Workspace cleanly offers **Build & Download** + copyable CLI command.
     - Optional `androidVerified` (`"YYYY-MM-DD"`): the day somebody uploaded to this board from a real Android device. Without it, Android shows an "Experimental on Android" note; no button depends on it.
   - Optional `compile` block: `core`, `coreVersion`, `packageIndexUrl`, `toolchainGroup`, `fqbn`, `artifactFormat`, `outputFilename`, `flashMax`, `ramMax`, `timeoutMs`, `espSegments?`, `prewarmSketch`.
   - `mechanical` geometry in mm (for Shield PCB v1) and `pins`.
3. **Optional `presets.json` and `l10n.<lang>.json`:** Add starter presets (`onboardVariants` instead of board-specific flags) and localized DIP/onboard/blocked-pin/preset overrides (`schema: "kcomp-board-l10n/1"`). Missing translations automatically fall back to English in `board.json`.
4. **Sync compile-server manifest (zero Dockerfile edits):**
   ```bash
   npm run boards:sync-server
   ```
   This regenerates `server/compile-service/boards.json` including its deduplicated `toolchains[]` array consumed by `server/compile-service/install-toolchains.mjs`.
5. **Verify everything:**
   ```bash
   npm run check
   ```

## Syncing an External Standalone Board Repository (e.g., `TinyArcBuddy`)

1. Export `configurator/{board.json, board.svg, presets.json?, l10n.<lang>.json?, pack/{pack-core.json, pack-l10n.en.json}}` inside the board repository.
2. Add or enable the entry in [`sync-sources.json`](../../sync-sources.json) and sync:
   ```bash
   npm run sync -- --source tinyarcbuddy --local ../TinyArcBuddy
   # or from the ref pinned in sync-sources.json (bump "ref" there first to move to a new upstream state):
   npm run sync -- --source tinyarcbuddy
   ```
3. Verify zero Core/Dockerfile drift and run the optional compile smoke check:
   ```bash
   npm run check
   npm run verify:compile-smoke -- --board tinyarcbuddy
   ```
