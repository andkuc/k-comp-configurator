# How To: Add or Update a Board

Use this guide when adding a new development board (e.g., an ESP32 board) or integrating an external standalone board repository (such as `andkuc/TinyArcBuddy` or future `k-comp-esp32`).

## Two Board Origins, One Goal

- **Native Dev Boards** *(e.g., ESP32-S3 DevKitC-1, standard ESP32 boards)* live directly under `src/boards/<boardId>/`.
- **Standalone Board Repos** *(e.g., `andkuc/k-comp`, `andkuc/TinyArcBuddy`)* stay 100% self-contained in their own repos (schematics, PCB, board package, library) and export a lightweight schema-validated `configurator/` bundle synced into `src/boards/<boardId>/` + `src/catalog/packs/<packId>/`.

## Current Workflow (Before `#47`–`#48` Consolidation)

1. **Board graphic:** Create an Inkscape-safe SVG at `public/assets/<boardId>.svg` (zero `<filter>`, zero forbidden brand/bus strings, clear pin coordinates).
2. **Board profile:** Create `src/boards/<boardId>/pinmap.ts` implementing `BoardProfile` (`src/types/board.ts`):
   - `electrical` (logic voltage, SRAM/Flash/USB current limits), `capabilities`, `pins` (with exact SVG `x`/`y` coordinates and capabilities), `powerPinPriority`, `i2cHeaders`, `onboardPeripherals` & `onboardZones`, `boardAnchors`, `flashProfile`, `mechanical` (mm geometry for Shield PCB).
3. **Register the board:** Export and add it to `BOARDS` in `src/boards/index.ts`.
4. **Add MCU / Flasher / Profile hooks if new:**
   - Check `McuArchitecture` & `BoardFlashProfile` in `src/types/board.ts`.
   - Check `src/core/selftest.ts`, `src/core/code-profiles.ts`, and `src/ui/modals/onboard-info.ts` for any board- or MCU-specific assumptions.
5. **Add compile target (optional, for Build & Verify):**
   - Add the board entry to `server/compile-service/boards.json` and install the required board package in `server/compile-service/Dockerfile`.
6. **Verify everything:**
   ```bash
   npm run check
   ```

## Target Workflow (After `#47`–`#48` — 1-Folder `board-v1` Contract)

Once `#47` and `#48` complete, adding a board requires **zero Core, UI, i18n, or Dockerfile edits**:
- **Native Dev Board:** Create `src/boards/<boardId>/board.json` (`$schema` gives live VS Code validation), `board.svg`, and optional `presets.json` / `l10n.<lang>.json` -> run `npm run boards:sync-server && npm run check`.
- **External Repo (e.g., TinyArcBuddy):** Maintain hardware, library, and `configurator/` export inside the board repo -> tag a release -> run `npm run sync -- --source <name> --ref <tag>` (or `--local ../<repo>`) -> run `npm run check`.
- **External Programmers (e.g., TinyArcBuddy USBasp):** Set `flashProfile.protocol: "external-programmer"` with `programmerName` and `cliHint` so the Device workspace offers clean `.hex` download + copyable flash command.
