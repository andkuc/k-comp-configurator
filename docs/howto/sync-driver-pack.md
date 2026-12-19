# How To: Sync External Driver Packs & Board Bundles

Use this guide whenever a companion repository (`andkuc/k-comp-next`, `andkuc/k-comp`, `andkuc/TinyArcBuddy`, or future community boards) publishes updated headers, driver metadata, board SVGs, or localized docs.

## Why This Matters

All external sources are declared in [`sync-sources.json`](../../sync-sources.json) (`docs/schemas/sync-sources-v1.schema.json`) and pinned with SHA-256 lockfiles (`pack-lock.json` / `sync.lock`). Because both `src/boards/` and `src/catalog/packs/` are auto-discovered via Vite globs, syncing a new board bundle + driver pack requires **zero Core, UI, or Dockerfile edits**.

## Steps

### 1. List registered external sources

```bash
npm run sync -- --list
```

### 2. Sync all enabled sources (or a single source by ID)

```bash
# Sync all enabled sources from sync-sources.json
npm run sync

# Sync one specific source at an exact tag
npm run sync -- --source kcomp-avr-v2 --ref v2.0.0-rc8

# Sync a standalone board bundle (board.json + board.svg + pack/) from a local checkout
npm run sync -- --source tinyarcbuddy --local ../TinyArcBuddy
```

When syncing a `board-bundle` source, `npm run sync` automatically validates `board.json` (`kcomp-board/1`), checks `board.svg` security/Inkscape hygiene, writes SHA-256 `sync.lock` & `pack-lock.json`, and regenerates `server/compile-service/boards.json`.

*`npm run pack:sync` is only a shortcut for `npm run sync -- --source kcomp-avr-v2`; there is no separate script and no unpinned `main` fallback. `--ref` requires `--source` and warns when it differs from `sync-sources.json`: bump `ref` there (and the board `compile` pins) before committing, otherwise the "Upstream Version-Pin Consistency" test fails. The Docker compile image installs exactly the pins in `server/compile-service/boards.json` (`npm run boards:sync-server`); there is no build-arg override, so rebuild the image after a bump. Locks written from `--local` are stamped `local:<ref>` and fail that test too, so never commit a local sync.*

*A driver pack pinned to a release tag is read from that tag's release assets first (raw tree only as fallback). Only release builds stamp `pack-core.sourceRef` with the tag; the upstream tree carries `"unreleased"`. The sync fails when `sourceRef` or `packVersion` do not match the tag, and `integrity.test.ts` checks the committed pack the same way.*

### 3. Inspect the synced pack & check catalog parity

```bash
npm run pack:inspect -- --summary
npm run pack:inspect -- --diff-catalog
```

To inspect a single driver in detail without opening large JSON files:

```bash
npm run pack:inspect -- bmp280 --lang=de --full
```

### 4. Verify everything passes

```bash
npm run check
```

If a local Docker compile server is running, also run the pre-release compile smoke gate across all boards:

```bash
npm run verify:compile-smoke
```
