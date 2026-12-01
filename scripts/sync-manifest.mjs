// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Driver-Pack v3 Sync Script (supports --local <dir> and --ref <tag|branch>)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DEFAULT_REPO = 'andkuc/k-comp-next';
const DEFAULT_PACK = 'kcomp-avr-v2';

function parseArgs(argv) {
  const opts = {
    repo: DEFAULT_REPO,
    packId: DEFAULT_PACK,
    localDir: null,
    ref: null
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--local' && argv[i + 1]) {
      opts.localDir = argv[++i];
    } else if (a === '--ref' && argv[i + 1]) {
      opts.ref = argv[++i];
    } else if (a === '--pack' && argv[i + 1]) {
      opts.packId = argv[++i];
    } else if (a === '--repo' && argv[i + 1]) {
      opts.repo = argv[++i];
    } else if (a === '--help' || a === '-h') {
      console.log('Usage: node scripts/sync-manifest.mjs [--local ../k-comp-next | --ref v2.0.0-rc1] [--pack kcomp-avr-v2]');
      process.exit(0);
    }
  }
  if (!opts.localDir && !opts.ref) {
    opts.ref = 'main';
  }
  return opts;
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'k-comp-configurator-sync/3' }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return await res.text();
}

async function readPackFile(opts, filename) {
  if (opts.localDir) {
    const candidates = [
      resolve(opts.localDir, 'dist', 'packs', opts.packId, filename),
      resolve(opts.localDir, filename)
    ];
    for (const p of candidates) {
      if (existsSync(p)) {
        return { text: readFileSync(p, 'utf8'), origin: p };
      }
    }
    throw new Error(`Missing local file ${filename} under ${opts.localDir}`);
  }

  const rawUrl = `https://raw.githubusercontent.com/${opts.repo}/${encodeURIComponent(opts.ref)}/dist/packs/${encodeURIComponent(opts.packId)}/${encodeURIComponent(filename)}`;
  try {
    return { text: await fetchText(rawUrl), origin: rawUrl };
  } catch (rawErr) {
    const relUrl = `https://github.com/${opts.repo}/releases/download/${encodeURIComponent(opts.ref)}/${encodeURIComponent(filename)}`;
    try {
      return { text: await fetchText(relUrl), origin: relUrl };
    } catch (_) {
      throw rawErr;
    }
  }
}

function assertValidCoreBasic(core) {
  if (!core || core.schema !== 'kcomp-driver-pack/3') {
    throw new Error(`Invalid pack-core.json schema: expected "kcomp-driver-pack/3", got "${core?.schema}"`);
  }
  if (!Array.isArray(core.locales) || !core.locales.includes('en')) {
    throw new Error('Invalid pack-core.json: locales must include "en"');
  }
  if (!Array.isArray(core.drivers)) {
    throw new Error('Invalid pack-core.json: drivers must be an array');
  }
}

function assertValidL10nBasic(l10n, packId, locale) {
  if (!l10n || l10n.schema !== 'kcomp-driver-pack-l10n/3') {
    throw new Error(`Invalid pack-l10n.${locale}.json schema: got "${l10n?.schema}"`);
  }
  if (l10n.packId !== packId || l10n.locale !== locale) {
    throw new Error(`Mismatch in pack-l10n.${locale}.json: packId=${l10n.packId}, locale=${l10n.locale}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = resolve(process.cwd(), 'src', 'catalog', 'packs', opts.packId);
  mkdirSync(outDir, { recursive: true });

  console.log(`Syncing driver pack "${opts.packId}" from ${opts.localDir ? `local:${opts.localDir}` : `${opts.repo}@${opts.ref}`}...`);

  const coreRes = await readPackFile(opts, 'pack-core.json');
  const coreJson = JSON.parse(coreRes.text);
  assertValidCoreBasic(coreJson);

  const normalizedCore = `${JSON.stringify(coreJson, null, 2)}\n`;
  writeFileSync(join(outDir, 'pack-core.json'), normalizedCore, 'utf8');

  const filesLock = {
    'pack-core.json': {
      bytes: Buffer.byteLength(normalizedCore, 'utf8'),
      sha256: sha256Hex(normalizedCore)
    }
  };

  for (const locale of coreJson.locales) {
    const fname = `pack-l10n.${locale}.json`;
    const locRes = await readPackFile(opts, fname);
    const locJson = JSON.parse(locRes.text);
    assertValidL10nBasic(locJson, coreJson.packId, locale);
    const normalizedLoc = `${JSON.stringify(locJson, null, 2)}\n`;
    writeFileSync(join(outDir, fname), normalizedLoc, 'utf8');
    filesLock[fname] = {
      bytes: Buffer.byteLength(normalizedLoc, 'utf8'),
      sha256: sha256Hex(normalizedLoc)
    };
  }

  const lockPayload = {
    schema: 'kcomp-driver-pack-lock/1',
    packId: coreJson.packId,
    packVersion: coreJson.packVersion,
    sourceRepo: coreJson.sourceRepo,
    sourceRef: opts.localDir ? `local:${coreJson.sourceRef}` : opts.ref,
    driverCount: coreJson.drivers.length,
    locales: coreJson.locales,
    files: filesLock
  };

  const lockText = `${JSON.stringify(lockPayload, null, 2)}\n`;
  writeFileSync(join(outDir, 'pack-lock.json'), lockText, 'utf8');

  // Optionally keep legacy kcomp-manifest.json synchronized from the same ref/local checkout
  try {
    let legacyText = null;
    if (opts.localDir) {
      const legacyPath = resolve(opts.localDir, 'kcomp-manifest.json');
      if (existsSync(legacyPath)) legacyText = readFileSync(legacyPath, 'utf8');
    } else {
      const relManifestUrl = `https://github.com/${opts.repo}/releases/download/${encodeURIComponent(opts.ref)}/kcomp-manifest.json`;
      try {
        legacyText = await fetchText(relManifestUrl);
      } catch (_) {
        const rawManifestUrl = `https://raw.githubusercontent.com/${opts.repo}/${encodeURIComponent(opts.ref)}/kcomp-manifest.json`;
        legacyText = await fetchText(rawManifestUrl);
      }
    }
    if (legacyText) {
      const parsedLegacy = JSON.parse(legacyText);
      writeFileSync(
        resolve(process.cwd(), 'src', 'catalog', 'kcomp-manifest.json'),
        `${JSON.stringify(parsedLegacy, null, 2)}\n`,
        'utf8'
      );
      console.log(`Updated src/catalog/kcomp-manifest.json (${parsedLegacy.module_count} entries).`);
    }
  } catch (err) {
    console.warn(`Note: skipped optional kcomp-manifest.json sync (${err instanceof Error ? err.message : String(err)})`);
  }

  console.log(`Synced ${coreJson.packId} v${coreJson.packVersion} (${coreJson.drivers.length} drivers, locales: ${coreJson.locales.join(', ')}) -> ${outDir}`);
}

main().catch((err) => {
  console.error('sync-manifest failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
