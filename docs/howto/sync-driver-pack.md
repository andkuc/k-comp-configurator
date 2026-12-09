# How To: Sync a Driver Pack Release

Use this guide whenever a companion library repository (currently `andkuc/k-comp-next`, later `andkuc/k-comp` and `andkuc/TinyArcBuddy`) publishes updated headers, driver metadata, or localized documentation.

## Why This Matters

Driver packs (`src/catalog/packs/<packId>/`) are pinned to an exact upstream tag/commit with SHA-256 verification (`pack-lock.json`). Pulling via the sync script keeps API signatures, cardinality rules, loop contracts, and docs reproducible without manual edits.

## Steps

### 1. Sync from a tagged GitHub release (standard)

```bash
npm run pack:sync -- --ref v2.0.0-rc4
```

*(For a non-default repo or pack, pass `--repo <owner>/<repo> --pack <packId>`.)*

### 2. Or sync from a local checkout (fast iteration before tagging)

```bash
npm run pack:sync -- --local ../k-comp-next
```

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

If `--diff-catalog` reports SRAM, header, or unmapped component mismatches, fix them in the relevant module/pack before committing.

---

> **Status & Planned Simplification (`#45`, `#48`):** Legacy `kcomp-manifest.json` was retired in `#44` — header integrity is now validated directly against registered `DriverPack`s. Once `#48` introduces `sync-sources.json`, a single unified `npm run sync` command will sync both driver packs and external board repos (including `TinyArcBuddy`) using the same lockfile flow.
