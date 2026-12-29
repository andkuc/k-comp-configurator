# Maintenance How-To Guides (`docs/howto/`)

Short, task-focused playbooks for every recurring maintenance job in **K-Comp Configurator**. Each guide is designed so a solo maintainer (or an LLM assistant) can execute a task safely in minutes without guessing which files or commands are involved.

> **Architecture Reference:** See [`../ARCHITECTURE.md`](../ARCHITECTURE.md) for the current codebase layout and [`../archive/ARCHITECTURE_TARGET.md`](../archive/ARCHITECTURE_TARGET.md) for the archived approved SSOT consolidation blueprint (`#44`–`#48`).

---

## Task Index

| Task | Guide | Typical Time |
| :--- | :--- | :--- |
| **Sync driver packs & external board bundles** (`sync-sources.json`, `npm run sync`) | [`sync-driver-pack.md`](./sync-driver-pack.md) | ~2–5 min |
| **Add or edit UI translations** (EN / DE / SQ) | [`edit-ui-translations.md`](./edit-ui-translations.md) | ~2 min |
| **Improve module documentation** (EN-first + LLM translation sync) | [`edit-module-docs.md`](./edit-module-docs.md) | ~5–10 min |
| **Add or update an external hardware module** (specs, SVG, docs, API) | [`add-or-update-module.md`](./add-or-update-module.md) | ~15–20 min |
| **Model a physical 2D/3D Shield breakout module** (SVG scale, pins, 3D bodies) | [`model-shield-module-3d.md`](./model-shield-module-3d.md) | ~5–10 min |
| **Add or update a board** (dev board or external repo like TinyArcBuddy) | [`add-or-update-board.md`](./add-or-update-board.md) | ~20–60 min |
| **Verify, build Docker compile service & run offline** | [`release-and-offline-docker.md`](./release-and-offline-docker.md) | ~5–10 min |

---

## Universal Verification Command

Before committing any change, always run the full automated gate:

```bash
npm run check
```

This runs layer/DAG/SPDX/strict-TS/LOC/complexity/markup/policy checks (`check:arch`), all Vitest frontend suites, the Node compile-service tests, the CLI script tests, `tsc --noEmit`, and `vite build`.

## Maintenance Discipline

- **One task per change:** Avoid mixing unrelated refactors, bug fixes, and new features.
- **Keep guides current:** Whenever a consolidation step (`#44`–`#48`) simplifies a workflow, update the matching `docs/howto/*.md` file in the same commit.
- **Never read mega-data files wholesale with an LLM:** Use `npm run pack:inspect`, `npm run l10n:stale`, and `scripts/i18n-tool.mjs` instead of opening full `pack-*.json` or `src/i18n/{en,de,sq}.ts` files. External modules live individually under `catalog/modules/<id>/`.
