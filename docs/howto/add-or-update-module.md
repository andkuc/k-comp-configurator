# How To: Add or Update an External Hardware Module

Use this guide to add a new sensor, actuator, or breakout board to the hardware catalog (or update pin definitions, voltage limits, or SVG anchors).

## Prerequisites & Hygiene Rules

- **Canonical ID:** Choose a short, lowercase, hyphenated ID (e.g., `bmp280`, `oled-ssd1306`). *(Pre-1.0, IDs and schemas may still be cleaned up freely without legacy shims; immutability guarantees start at `v1.0.0`.)*
- **Inkscape-Safe & XSS-Safe SVG:** Zero `<filter>` elements, zero `<script>` / active embedded tags / `on*=` attributes / `javascript:` URIs (enforced by `integrity.test.ts`), zero "Arduino" or "SPI" text labels, clean explicit `viewBox`.
- **Board-Agnostic Physics:** Describe real hardware limits (operating voltage, supported power rails, I²C addresses, current draw) rather than assuming one board.

## Current Workflow (Before `#46` Consolidation)

1. **Add the module graphic:** Place the Inkscape-safe SVG in `public/assets/components/<id>.svg`.
2. **Register hardware specs:** Add the module entry in `src/catalog/components.json` (id, name, category, topic, interface, voltage, `supportedRails`, pins, `viewBox`, `pinAnchors`, `maxPerDesign`, `currentMa`, optional `onboardEquivalent`).
3. **Add localization for catalog labels:** Add localized name/subtitle/studentInfo in `src/i18n/de-components.ts` and `src/i18n/sq-components.ts` (or inline `i18n` fields on the component entry).
4. **Provide guide & API coverage (zero overlap with Driver Pack):**
   - If the module has a `kcomp-avr-v2` driver: add it in `andkuc/k-comp-next` and run [`sync-driver-pack.md`](./sync-driver-pack.md).
   - Otherwise: add its guide to `src/catalog/component-guide-data.ts` and portable API entry to `src/catalog/library-api-data.ts`.
5. **Verify integrity & full-catalog tests:**
   ```bash
   npm run check
   ```

## Target Workflow (After `#46` — 1 Module = 1 Folder)

Once `#46` completes, adding a module requires touching **one single folder**:
1. Create `catalog/modules/<id>/` with `module.json` (technical specs + `$schema`), `module.svg`, and `guide.en.md`.
2. Let an LLM generate `guide.de.md` and `guide.sq.md` (with `sourceHash`).
3. Optionally add a driver entry to the relevant `DriverPack` (`k-comp`, `TinyArcBuddy`, `MicroPython`).
4. Run `npm run check`.
