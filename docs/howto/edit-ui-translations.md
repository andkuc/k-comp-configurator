# How To: Add or Edit UI Translations (EN / DE / SQ)

Use this guide whenever you add, rename, or remove user-interface text in the configurator app (`src/i18n/{en,de,sq}.ts`).

## Why This Matters

The configurator UI enforces 100% key and `{placeholder}` parity across `en.ts`, `de.ts`, and `sq.ts` (verified by Vitest). Using `scripts/i18n-tool.mjs` edits all three files atomically without loading 100 KB translation files into memory or causing drift.

## Steps

### 1. Search existing keys first (avoid duplicates)

```bash
node scripts/i18n-tool.mjs get <keyOrSubstring>
```

### 2. Add or update a key atomically across EN, DE, and SQ

```bash
node scripts/i18n-tool.mjs set my.newKey \
  --en "English label" \
  --de "Deutsches Label" \
  --sq "Etiketa shqip" \
  --after existing.nearbyKey
```

- Keep all `{placeholders}` identical across all languages.
- Keep UI labels concise (watch 1024 px laptop layouts).
- Never mention vendor-locked names ("Arduino", "SPI") or school names.

### 3. Remove an obsolete key

```bash
node scripts/i18n-tool.mjs remove my.obsoleteKey
```

To find keys that no source references any more (literal or via a dynamic `` `prefix.${…}` `` key), run `node scripts/i18n-tool.mjs unused`. `npm run test:scripts` fails while any such key exists.

### 4. Verify parity

```bash
npm run i18n:check
```

## Fallback Policy for Boards, Modules & Driver Packs

Core UI strings maintain full EN/DE/SQ parity. For **external modules (`catalog/modules/<id>/guide.<lang>.md`), board packages (`src/boards/<id>/l10n.<lang>.json`), and driver packs**, automatic English (`en`) fallback is enforced at runtime across `tComp`, `tCompInfo`, `getModuleGuide`, `tDipName`, `tBlockedPin`, `tOnboard`, `tOnboardInfo`, `tPreset`, `getLocalizedDriverEntry`, `getCachedPhysicsGuide`, `loadDriverPackL10n`, and `resolveDriverPdfLink` whenever a target locale or individual translation entry is missing (use `npm run l10n:stale` to track outdated module guide translations).
