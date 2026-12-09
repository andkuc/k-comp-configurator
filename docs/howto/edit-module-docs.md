# How To: Edit & Improve Module Documentation

Use this guide to refine didactic explanations, project ideas, electrical principles, or pitfalls for external modules and onboard peripherals.

## Guiding Principles (Short, Sharp, Structured)

Good student module docs answer four questions quickly without walls of text:
1. **Summary** *(1–2 sentences)*: What is it and when do I use it?
2. **Project Ideas** *(3 short bullets)*: Concrete classroom applications.
3. **Electrical Principle** *(3–5 concise sentences)*: How it actually works (sensing principle, signal type, voltage/bus).
4. **Pitfalls** *(0–3 real traps)*: Hardware limits (e.g., 3.3 V logic, I²C address strap) separate from driver constraints (e.g., singleton state, `update*()` cadence).

Pin tables, voltage/current specs, board warnings, and API reference cards are derived automatically from structured data — do not duplicate them in prose.

## Current Workflow (After `#45`, Before `#46` Hardware-Catalog Migration)

1. Check where a module's docs currently live:
   ```bash
   npm run pack:inspect -- <moduleId> --lang=en
   ```
2. **If covered by `kcomp-avr-v2` (34 external + K-Comp onboard modules):**
   - Edit the source Markdown/metadata in `andkuc/k-comp-next` (`docs/modules/<slug>/{en,de,sq}.md` + `avr/libraries/kcomp_*/kcomp.meta.json`).
   - Rebuild the pack in `k-comp-next` (structured `pack-l10n` fields + CI-compiled `DriverSpec.example` + parameterized `codeTemplates`) and pull it into the configurator via [`sync-driver-pack.md`](./sync-driver-pack.md).
3. **If not in `kcomp-avr-v2` (non-pack fallback modules):**
   - Edit the entry in `src/catalog/component-guide-data.ts` (physics guide) and/or `src/catalog/library-api-data.ts` (portable API), plus short card labels in `src/catalog/components.json` / `src/i18n/{de,sq}-components.ts`.
4. Run `npm run check` to verify full-catalog info-modal parity across EN/DE/SQ.

## Target Workflow (After `#46` — EN-First + `guide.<lang>.md`)

Once `#46` migrates the hardware catalog to `catalog/modules/<id>/`:
1. Edit **only English** in `catalog/modules/<id>/guide.en.md` (clean YAML frontmatter + short Markdown body — comfortable in **Obsidian** or **VS Code**, or via the optional dev-only preview editor).
2. Run `npm run l10n:stale` to list every module whose `guide.de.md` / `guide.sq.md` `sourceHash` is outdated.
3. Ask an LLM assistant to update only the stale translations and refresh `sourceHash` (missing languages automatically fall back to English).
4. Run `npm run check`.

> **Transitional PDF Note:** `k-comp-next` continues shipping its standalone module PDFs (`docRef.pdfPath`) until the configurator's board-aware printable module handouts reach production readiness.
