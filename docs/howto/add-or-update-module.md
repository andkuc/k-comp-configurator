# How To: Add or Update an External Hardware Module

Use this guide to add a new sensor, actuator, or breakout board to the modular hardware catalog under `catalog/modules/<id>/` (or update pin definitions, voltage limits, SVG anchors, or guides).

## Prerequisites & Hygiene Rules

- **Canonical ID:** Choose a short, lowercase, hyphenated ID (e.g., `bmp280`, `oled-ssd1306`) matching its folder name `catalog/modules/<id>/`. *(Pre-1.0, IDs and schemas may still be cleaned up freely without legacy shims; immutability guarantees start at `v1.0.0`.)*
- **Inkscape-Safe & XSS-Safe SVG:** Zero `<filter>` elements, zero `<script>` / active embedded tags / `on*=` attributes / `javascript:` URIs (enforced by `integrity.test.ts`), zero "Arduino" text labels, clean explicit `viewBox`.
- **Board-Agnostic Physics:** Describe real hardware limits (operating voltage, supported power rails, I²C addresses, current draw) rather than assuming one board.

## Workflow (1 Module = 1 Folder)

Adding or updating a module requires touching **one single folder** under `catalog/modules/<id>/`:

1. **Create `catalog/modules/<id>/module.svg`:** Place the Inkscape-safe SVG right inside the module folder (loaded automatically via Vite `?url` glob — no `public/assets/components/` duplicate).
2. **Create `catalog/modules/<id>/module.json`:** Technical facts only, referencing `$schema: "../../../docs/schemas/module-v1.schema.json"` (`schema: "kcomp-module/1"`, `id`, `name`, `category`, `topic`, `interface`, `voltage`, `supportedRails`, `pins`, `viewBox`, `pinAnchors`, `maxPerDesign`, `currentMa`, optional `onboardEquivalent`).
   - If the module is **covered by a `DriverPack`** (e.g., `kcomp-avr-v2`): do **not** add `code` or `portableApi` to `module.json` (zero-overlap SSOT guard). Sync the driver pack via [`sync-driver-pack.md`](./sync-driver-pack.md).
   - If the module is **not covered by a `DriverPack`**: add optional fallback `code` and `portableApi` directly in `module.json`.
3. **Create `catalog/modules/<id>/guide.en.md`:** Canonical English 5-field didactic guide (YAML frontmatter + concise HTML-free Markdown body — see [`edit-module-docs.md`](./edit-module-docs.md)).
4. **Add `guide.de.md` and `guide.sq.md` (with `sourceHash`):** Run `npm run l10n:stale` to see the exact 8-char `sourceHash` of `guide.en.md` and generate/sync the DE/SQ translations (missing translations fall back automatically to English).
5. **Optional — Physical 2D/3D Shield Footprint & 3D Model:** If the module is a Shield-mountable breakout PCB, follow [`model-shield-module-3d.md`](./model-shield-module-3d.md) to align `module.svg` to an exact uniform `px/mm` scale and populate `shieldBridge.physicalMm` (no core code changes required). A module without `shieldBridge` gets only a cable header on the Shield.
6. **Verify integrity, staleness & full-catalog tests:**
   ```bash
   npm run l10n:stale -- --strict
   npm run pack:inspect -- --diff-catalog
   npm run check
   ```
