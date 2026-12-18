// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Unified External Sync CLI (Driver Packs & Standalone Board Bundles via sync-sources.json)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { syncServerBoards } from './sync-server-boards.mjs';

const SVG_UNSAFE_RE = /<\s*(?:script|iframe|object|embed|foreignobject|filter)\b|javascript\s*:|\bon[a-z]+\s*=/i;
const FORBIDDEN_TERM_RE = /\b(?:Arduino|SPI)\b/i;
// Same shape as RELEASE_TAG_RE in src/__tests__/integrity.test.ts.
const RELEASE_TAG_RE = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function normalizeJsonText(obj) {
  return `${JSON.stringify(obj, null, 2)}\n`;
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'k-comp-configurator-sync/4' }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return await res.text();
}

export function loadSyncSources(rootDir = process.cwd()) {
  const filePath = resolve(rootDir, 'sync-sources.json');
  const parsed = JSON.parse(readFileSync(filePath, 'utf-8'));
  if (!parsed || parsed.schema !== 'kcomp-sync-sources/1' || !Array.isArray(parsed.sources)) {
    throw new Error(`Invalid sync-sources.json schema at ${filePath}`);
  }
  return parsed;
}

/**
 * Ordered remote URLs for one upstream file: raw tree paths at `ref`, plus the release asset.
 * With `releaseFirst` (release-tag pins of driver packs) the release asset comes first: only
 * release builds stamp `pack-core.sourceRef` with the tag, the tree carries "unreleased".
 */
export function sourceFileUrls({ repo, ref, basePaths, filename, releaseFirst = false }) {
  const raw = basePaths.map(
    (bp) => `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/${[bp, filename].filter(Boolean).join('/')}`
  );
  const release = `https://github.com/${repo}/releases/download/${encodeURIComponent(ref)}/${encodeURIComponent(filename)}`;
  return releaseFirst ? [release, ...raw] : [...raw, release];
}

/**
 * A driver pack synced at a release tag must be the release build of exactly that tag
 * (`sourceRef` drives the module PDF links `${sourceRepo}/blob/${sourceRef}/...`).
 */
export function packStampProblem(core, ref) {
  if (!RELEASE_TAG_RE.test(ref)) return null;
  if (core.sourceRef !== ref) {
    return (
      `pack-core.json sourceRef is "${core.sourceRef}", expected "${ref}": sync release tags from the release ` +
      'assets (published by the upstream prerelease workflow), not from the source tree'
    );
  }
  if (core.packVersion !== ref.slice(1)) {
    return `pack-core.json packVersion is "${core.packVersion}", expected "${ref.slice(1)}" for ${ref}`;
  }
  return null;
}

async function readSourceFile({ localDir, repo, ref, basePaths, filename, optional = false, releaseFirst = false }) {
  if (localDir) {
    for (const bp of basePaths) {
      const candidate = bp ? resolve(localDir, bp, filename) : resolve(localDir, filename);
      if (existsSync(candidate)) {
        return { text: readFileSync(candidate, 'utf-8'), origin: candidate };
      }
    }
    if (optional) return null;
    throw new Error(`Missing local file "${filename}" under ${localDir} (checked: ${basePaths.join(', ')})`);
  }

  const errors = [];
  for (const url of sourceFileUrls({ repo, ref, basePaths, filename, releaseFirst })) {
    try {
      return { text: await fetchText(url), origin: url };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (optional) return null;
  throw new Error(`Failed to fetch "${filename}" from ${repo}@${ref}: ${errors.join('; ')}`);
}

function assertValidPackCore(core) {
  if (!core || core.schema !== 'kcomp-driver-pack/3') {
    throw new Error(`Invalid pack-core.json schema: expected "kcomp-driver-pack/3", got "${core?.schema}"`);
  }
  if (!core.packId || !Array.isArray(core.locales) || !core.locales.includes('en') || !Array.isArray(core.drivers)) {
    throw new Error('Invalid pack-core.json: packId, locales(en), and drivers[] are required');
  }
}

function assertValidPackL10n(l10n, packId, locale) {
  if (!l10n || l10n.schema !== 'kcomp-driver-pack-l10n/3') {
    throw new Error(`Invalid pack-l10n.${locale}.json schema: got "${l10n?.schema}"`);
  }
  if (l10n.packId !== packId || l10n.locale !== locale) {
    throw new Error(`Mismatch in pack-l10n.${locale}.json: packId=${l10n.packId}, locale=${l10n.locale}`);
  }
}

function assertValidBoardBundle(boardJson, svgText) {
  if (!boardJson || boardJson.schema !== 'kcomp-board/1') {
    throw new Error(`Invalid board.json schema: expected "kcomp-board/1", got "${boardJson?.schema}"`);
  }
  if (!boardJson.id || !boardJson.author || !boardJson.license || !boardJson.mcu?.id) {
    throw new Error('Invalid board.json: id, author, license (SPDX), and mcu.id are required');
  }
  if (SVG_UNSAFE_RE.test(svgText)) {
    throw new Error(`Security/Inkscape violation in board.svg for "${boardJson.id}"`);
  }
  if (FORBIDDEN_TERM_RE.test(svgText)) {
    throw new Error(`Policy-forbidden term in board.svg for "${boardJson.id}"`);
  }
}

async function syncDriverPackInternal({ rootDir, packId, repo, ref, localDir, basePaths, dryRun, releaseFirst = false }) {
  const coreRes = await readSourceFile({ localDir, repo, ref, basePaths, filename: 'pack-core.json', releaseFirst });
  const coreJson = JSON.parse(coreRes.text);
  assertValidPackCore(coreJson);
  const stampProblem = releaseFirst && !localDir ? packStampProblem(coreJson, ref) : null;
  if (stampProblem) throw new Error(`${stampProblem} (read from ${coreRes.origin})`);
  const resolvedPackId = packId || coreJson.packId;

  const files = {
    'pack-core.json': normalizeJsonText(coreJson)
  };
  for (const locale of coreJson.locales) {
    const fname = `pack-l10n.${locale}.json`;
    const locRes = await readSourceFile({ localDir, repo, ref, basePaths, filename: fname, releaseFirst });
    const locJson = JSON.parse(locRes.text);
    assertValidPackL10n(locJson, coreJson.packId, locale);
    files[fname] = normalizeJsonText(locJson);
  }

  const filesLock = {};
  for (const [fname, content] of Object.entries(files)) {
    filesLock[fname] = { bytes: Buffer.byteLength(content, 'utf8'), sha256: sha256Hex(content) };
  }

  const lockPayload = {
    schema: 'kcomp-driver-pack-lock/1',
    packId: coreJson.packId,
    packVersion: coreJson.packVersion,
    sourceRepo: coreJson.sourceRepo || repo,
    sourceRef: localDir ? `local:${coreJson.sourceRef || ref}` : ref,
    driverCount: coreJson.drivers.length,
    locales: coreJson.locales,
    files: filesLock
  };

  const outDir = resolve(rootDir, 'src', 'catalog', 'packs', resolvedPackId);
  if (!dryRun) {
    mkdirSync(outDir, { recursive: true });
    for (const [fname, content] of Object.entries(files)) {
      writeFileSync(join(outDir, fname), content, 'utf-8');
    }
    writeFileSync(join(outDir, 'pack-lock.json'), normalizeJsonText(lockPayload), 'utf-8');
  }

  return {
    packId: resolvedPackId,
    packVersion: coreJson.packVersion,
    driverCount: coreJson.drivers.length,
    locales: coreJson.locales,
    outDir
  };
}

/**
 * Syncs one source entry (either `driver-pack` or `board-bundle` with optional embedded `pack/`).
 */
export async function syncSource(source, opts = {}) {
  const rootDir = opts.rootDir || process.cwd();
  const localDir = opts.localDir || null;
  const ref = opts.ref || source.ref;
  const dryRun = Boolean(opts.dryRun);

  if (source.kind === 'driver-pack') {
    const basePaths = [source.sourcePath || `dist/packs/${source.packId}`, ''];
    const packResult = await syncDriverPackInternal({
      rootDir,
      packId: source.packId,
      repo: source.repo,
      ref,
      localDir,
      basePaths,
      dryRun,
      // Release-tag pins read the release build, whose sourceRef is stamped with the tag.
      releaseFirst: RELEASE_TAG_RE.test(ref)
    });
    return { id: source.id, kind: source.kind, dryRun, pack: packResult };
  }

  if (source.kind === 'board-bundle') {
    const base = source.sourcePath || 'configurator';
    const basePaths = [base, ''];

    const boardRes = await readSourceFile({ localDir, repo: source.repo, ref, basePaths, filename: 'board.json' });
    const svgRes = await readSourceFile({ localDir, repo: source.repo, ref, basePaths, filename: 'board.svg' });
    const boardJson = JSON.parse(boardRes.text);
    assertValidBoardBundle(boardJson, svgRes.text);

    const boardId = source.boardId || boardJson.id;
    const files = {
      'board.json': normalizeJsonText(boardJson),
      'board.svg': `${svgRes.text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()}\n`
    };

    const presetsRes = await readSourceFile({
      localDir,
      repo: source.repo,
      ref,
      basePaths,
      filename: 'presets.json',
      optional: true
    });
    if (presetsRes) {
      files['presets.json'] = normalizeJsonText(JSON.parse(presetsRes.text));
    }

    for (const loc of source.locales || ['de', 'sq']) {
      const fname = `l10n.${loc}.json`;
      const locRes = await readSourceFile({
        localDir,
        repo: source.repo,
        ref,
        basePaths,
        filename: fname,
        optional: true
      });
      if (locRes) {
        files[fname] = normalizeJsonText(JSON.parse(locRes.text));
      }
    }

    const filesLock = {};
    for (const [fname, content] of Object.entries(files)) {
      filesLock[fname] = { bytes: Buffer.byteLength(content, 'utf8'), sha256: sha256Hex(content) };
    }

    const syncLock = {
      schema: 'kcomp-board-sync-lock/1',
      boardId,
      sourceId: source.id,
      sourceRepo: source.repo,
      sourceRef: localDir ? `local:${ref}` : ref,
      files: filesLock
    };

    const boardOutDir = resolve(rootDir, 'src', 'boards', boardId);
    if (!dryRun) {
      mkdirSync(boardOutDir, { recursive: true });
      for (const [fname, content] of Object.entries(files)) {
        writeFileSync(join(boardOutDir, fname), content, 'utf-8');
      }
      writeFileSync(join(boardOutDir, 'sync.lock'), normalizeJsonText(syncLock), 'utf-8');
    }

    let packResult = null;
    if (source.packId) {
      const packBasePaths = [`${base}/pack`, 'pack', `${base}/packs/${source.packId}`];
      packResult = await syncDriverPackInternal({
        rootDir,
        packId: source.packId,
        repo: source.repo,
        ref,
        localDir,
        basePaths: packBasePaths,
        dryRun
      });
    }

    let serverSync = null;
    if (!dryRun && opts.syncServer !== false && existsSync(resolve(rootDir, 'server', 'compile-service'))) {
      serverSync = syncServerBoards({ rootDir });
    }

    return {
      id: source.id,
      kind: source.kind,
      dryRun,
      board: { boardId, files: Object.keys(files), outDir: boardOutDir },
      pack: packResult,
      serverSync
    };
  }

  throw new Error(`Unsupported sync source kind "${source.kind}"`);
}

/**
 * Resolves which sources a CLI run syncs and guards against unpinned or drifting refs.
 * - `--ref` without `--source` is rejected: one ref cannot pin several upstream repos.
 * - A `--ref` that differs from `sync-sources.json` is allowed (e.g. trying a new tag) but warns,
 *   because committing it requires bumping `ref` in sync-sources.json (and board compile pins).
 * There is deliberately no fallback to an unpinned branch such as `main`.
 */
export function resolveSyncTargets(manifest, { sourceId = null, ref = null } = {}) {
  if (ref && !sourceId) {
    throw new Error('--ref requires --source <id>: a single ref cannot pin several upstream repos');
  }
  const targets = sourceId
    ? manifest.sources.filter((s) => s.id === sourceId)
    : manifest.sources.filter((s) => s.enabled !== false);
  if (!targets.length) {
    throw new Error(sourceId ? `Unknown sync source "${sourceId}"` : 'No enabled sync sources in sync-sources.json');
  }
  const warnings = [];
  for (const s of targets) {
    if (!s.ref) throw new Error(`Sync source "${s.id}" has no pinned "ref" in sync-sources.json`);
    if (ref && ref !== s.ref) {
      warnings.push(
        `--ref ${ref} differs from sync-sources.json (${s.id}: ${s.ref}). Before committing, set "ref" to ${ref} in sync-sources.json ` +
          'and align board compile pins; the "Upstream Version-Pin Consistency" test in integrity.test.ts enforces this.'
      );
    }
  }
  return { targets, warnings };
}

function parseCliArgs(argv) {
  const opts = {
    sourceId: null,
    localDir: null,
    ref: null,
    list: false,
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--source' && argv[i + 1]) opts.sourceId = argv[++i];
    else if (a.startsWith('--source=')) opts.sourceId = a.slice('--source='.length);
    else if (a === '--local' && argv[i + 1]) opts.localDir = argv[++i];
    else if (a.startsWith('--local=')) opts.localDir = a.slice('--local='.length);
    else if (a === '--ref' && argv[i + 1]) opts.ref = argv[++i];
    else if (a.startsWith('--ref=')) opts.ref = a.slice('--ref='.length);
    else if (a === '--list') opts.list = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: npm run sync -- [--list] [--source <id>] [--local <dir>] [--ref <tag>] [--dry-run]'
      );
      process.exit(0);
    }
  }
  return opts;
}

const isCli = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const cli = parseCliArgs(process.argv.slice(2));
  const manifest = loadSyncSources();
  if (cli.list) {
    for (const s of manifest.sources) {
      const flag = s.enabled === false ? 'disabled' : 'enabled';
      console.log(`${s.id} | ${s.kind} | ${s.repo}@${s.ref} | ${flag}`);
    }
    process.exit(0);
  }

  let targets;
  try {
    const resolved = resolveSyncTargets(manifest, { sourceId: cli.sourceId, ref: cli.ref });
    targets = resolved.targets;
    for (const w of resolved.warnings) console.warn(`[sync] WARNING: ${w}`);
  } catch (err) {
    console.error(`[sync] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  (async () => {
    for (const src of targets) {
      const res = await syncSource(src, {
        localDir: cli.localDir,
        ref: cli.ref,
        dryRun: cli.dryRun
      });
      console.log(`[sync] ${res.dryRun ? '(dry-run) ' : ''}Synced "${res.id}" (${res.kind})`);
      if (res.board) console.log(`  board -> ${res.board.boardId} (${res.board.files.join(', ')})`);
      if (res.pack) console.log(`  pack  -> ${res.pack.packId} v${res.pack.packVersion} (${res.pack.driverCount} drivers)`);
      if (res.serverSync) console.log(`  server/compile-service/boards.json updated (${res.serverSync.boardCount} boards)`);
    }
  })().catch((err) => {
    console.error('[sync] Failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
