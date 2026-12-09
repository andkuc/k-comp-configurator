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
npm run sync -- --source kcomp-avr-v2 --ref v2.0.0-rc5

# Sync a standalone board bundle (board.json + board.svg + pack/) from a local checkout
npm run sync -- --source tiny-arc-buddy --local ../TinyArcBuddy
```

When syncing a `board-bundle` source, `npm run sync` automatically validates `board.json` (`kcomp-board/1`), checks `board.svg` security/Inkscape hygiene, writes SHA-256 `sync.lock` & `pack-lock.json`, and regenerates `server/compile-service/boards.json`.

*(Legacy shortcut `npm run pack:sync -- --ref <tag>` / `--local <dir>` remains available for single driver-pack pulls.)*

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
