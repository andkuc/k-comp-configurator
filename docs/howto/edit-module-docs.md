# How To: Edit & Improve Module Documentation

Use this guide to refine didactic explanations, project ideas, electrical principles, or pitfalls for external modules (`catalog/modules/<id>/guide.<lang>.md`) and onboard peripherals.

## Guiding Principles (Short, Sharp, Structured)

Good student module docs answer four questions quickly without walls of text:
1. **Summary** *(1–2 sentences)*: What is it and when do I use it?
2. **Project Ideas** *(3 short bullets)*: Concrete classroom applications.
3. **Electrical Principle** *(Markdown body, 3–5 concise sentences or crisp `###` subsections)*: How it actually works (sensing principle, signal type, voltage/bus) — strictly HTML-free Markdown.
4. **Hardware Pitfalls** *(0–3 real traps with `critical` / `warning` / `tip`)*: Real hardware limits (e.g., 3.3 V logic, I²C address strap) separate from driver constraints (e.g., singleton state, `update*()` cadence, which live in `DriverPack`).

Pin tables, voltage/current specs, board warnings, and API reference cards are derived automatically from structured data — do not duplicate them in prose.

## Workflow — External Modules (EN-First + `sourceHash`)

`catalog/modules/<id>/guide.<lang>.md` is the **Layer-1 SSOT** for all 50 external modules (strictly taking priority over `pack-l10n.physics` with automatic field-by-field fallback to `guide.en.md`).

1. **Edit only English** in `catalog/modules/<id>/guide.en.md` using:
   - **Obsidian** (open `catalog/modules/` as a vault for native YAML frontmatter properties),
   - **VS Code**, or
   - the built-in lazy-loaded **Split-Screen Preview Editor** by appending `?doc-editor` (or `?doc-editor=bmp280`) to the app URL — works both in `npm run dev` (with direct **Save to Disk**) and in production builds (with live cross-board preview + **Copy / Download `.md`**).
2. **Find outdated translations:**
   ```bash
   npm run l10n:stale
   ```
   This compares every `guide.<lang>.md`'s 8-char `sourceHash` against the normalized SHA-256 of `guide.en.md` and lists strictly the stale or missing files.
3. **Sync only the stale translations** (`guide.de.md`, `guide.sq.md`) and update their `sourceHash` to the reported expected hash (missing languages or empty fields fall back cleanly to English at runtime).
4. **Verify everything:**
   ```bash
   npm run l10n:stale -- --strict
   npm run check
   ```

## Driver Docs & Onboard Peripherals

- **Driver-specific API docs, pitfalls, reference tables & CI-compiled examples** live in `andkuc/k-comp-next` (`src/catalog/packs/kcomp-avr-v2/` via [`sync-driver-pack.md`](./sync-driver-pack.md)).
- **Onboard peripheral physics** (`onboard_*`, `oled_grid`) are still served from `pack-l10n.physics` until `#47` migrates boards to `src/boards/<id>/board.json`.

> **Transitional PDF Note:** `k-comp-next` continues shipping its standalone module PDFs (`docRef.pdfPath`) until the configurator's board-aware printable module handouts reach production readiness.
