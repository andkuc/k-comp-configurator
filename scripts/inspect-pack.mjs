// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency CLI to inspect Driver Packs (kcomp-driver-pack/3) without loading mega-JSONs into context.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadModularCatalog } from './l10n-stale.mjs';

const DEFAULT_ROOT = process.cwd();
const DEFAULT_PACK = 'kcomp-avr-v2';

export function listInstalledPacks(root = DEFAULT_ROOT) {
  const packsDir = resolve(root, 'src/catalog/packs');
  if (!existsSync(packsDir)) return [];
  return readdirSync(packsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(packsDir, d.name, 'pack-core.json')))
    .map((d) => d.name)
    .sort();
}

export function loadPack(packId = DEFAULT_PACK, root = DEFAULT_ROOT) {
  const dir = resolve(root, 'src/catalog/packs', packId);
  const corePath = join(dir, 'pack-core.json');
  if (!existsSync(corePath)) {
    throw new Error(`Driver pack "${packId}" not found at ${corePath}`);
  }
  const core = JSON.parse(readFileSync(corePath, 'utf-8'));
  const lockPath = join(dir, 'pack-lock.json');
  const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf-8')) : null;
  return { dir, core, lock };
}

export function loadPackL10n(packId = DEFAULT_PACK, lang = 'en', root = DEFAULT_ROOT) {
  const p = resolve(root, 'src/catalog/packs', packId, `pack-l10n.${lang}.json`);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf-8'));
}

export function verifyPackLock(packId = DEFAULT_PACK, root = DEFAULT_ROOT) {
  const { dir, lock } = loadPack(packId, root);
  if (!lock || !lock.files) return { ok: false, reason: 'missing pack-lock.json' };
  const mismatches = [];
  for (const [fileName, expected] of Object.entries(lock.files)) {
    const filePath = join(dir, fileName);
    if (!existsSync(filePath)) {
      mismatches.push(`${fileName}: missing`);
      continue;
    }
    const buf = readFileSync(filePath);
    const sha = createHash('sha256').update(buf).digest('hex');
    if (sha !== expected.sha256) {
      mismatches.push(`${fileName}: sha256 mismatch`);
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}

export function findDriver(core, query) {
  const q = query.trim().toLowerCase();
  return (
    core.drivers.find((d) => d.driverId.toLowerCase() === q) ||
    core.drivers.find((d) => (d.entrypoint || '').toLowerCase() === q) ||
    core.drivers.find((d) => Array.isArray(d.componentIds) && d.componentIds.some((c) => c.toLowerCase() === q)) ||
    null
  );
}

export function formatPackSummary(root = DEFAULT_ROOT) {
  const packs = listInstalledPacks(root);
  if (packs.length === 0) return 'No driver packs installed under src/catalog/packs/.';
  const lines = [];
  for (const packId of packs) {
    const { core, lock } = loadPack(packId, root);
    const lockCheck = verifyPackLock(packId, root);
    const singletons = core.drivers.filter((d) => d.cardinality?.maxInstances === 1).length;
    const multi = core.drivers.length - singletons;
    const loopReq = core.drivers.filter((d) => d.loopContract?.required).length;
    const compIds = new Set(core.drivers.flatMap((d) => d.componentIds || []));
    lines.push(`Pack: ${core.packId} v${core.packVersion} (schema: ${core.schema})`);
    lines.push(`  Source: ${core.sourceRepo || 'local'} @ ${core.sourceRef || 'n/a'} | Profile: ${core.codeProfileId}`);
    lines.push(`  Drivers: ${core.drivers.length} (${singletons} singleton, ${multi} multi-instance) | Mapped componentIds: ${compIds.size}`);
    lines.push(`  Loop-required drivers: ${loopReq} | Locales: ${(core.locales || []).join(', ')}`);
    lines.push(`  Lockfile: ${lock ? (lockCheck.ok ? 'OK (SHA-256 verified)' : `MISMATCH (${lockCheck.mismatches.join('; ')})`) : 'none'}`);
  }
  return lines.join('\n');
}

export function formatDriverList(core, { cardinality = null, loopRequired = false } = {}) {
  let list = core.drivers;
  if (cardinality === 'singleton') list = list.filter((d) => d.cardinality?.maxInstances === 1);
  if (cardinality === 'multi') list = list.filter((d) => (d.cardinality?.maxInstances ?? 1) > 1);
  if (loopRequired) list = list.filter((d) => Boolean(d.loopContract?.required));

  const lines = [`driverId | entrypoint | componentIds | max | sram | loop`];
  lines.push(`---------|------------|--------------|-----|------|-----`);
  for (const d of list) {
    const max = d.cardinality?.maxInstances ?? '?';
    const sram = d.sramBytes?.default ?? '?';
    const loop = d.loopContract?.required ? `${d.loopContract.updateFn || 'update'} (<=${d.loopContract.maxPeriodMs ?? '?'}ms)` : '-';
    lines.push(`${d.driverId} | ${d.entrypoint} | ${(d.componentIds || []).join(',')} | ${max} | ${sram}B | ${loop}`);
  }
  lines.push(`Total: ${list.length} driver(s)`);
  return lines.join('\n');
}

export function formatDriverDetail(core, driver, l10n, { full = false, includeHtml = false } = {}) {
  const lines = [];
  lines.push(`=== ${driver.driverId} (${driver.entrypoint}) [${core.packId}@${core.sourceRef || core.packVersion}] ===`);
  lines.push(`Library: ${driver.library} | Domain: ${driver.domainCode || '-'} | Components: ${(driver.componentIds || []).join(', ')}`);
  lines.push(`Targets: ${(driver.targets || []).join(', ') || '-'}`);
  const card = driver.cardinality || {};
  lines.push(`Cardinality: maxInstances=${card.maxInstances ?? '?'} (${card.multiInstanceMode || '?'}${card.reasonCode ? `, ${card.reasonCode}` : ''})`);
  lines.push(`SRAM: ${JSON.stringify(driver.sramBytes || {})}`);
  if (driver.mcuResources && Object.keys(driver.mcuResources).length > 0) {
    lines.push(`MCU Resources: ${JSON.stringify(driver.mcuResources)}`);
  }
  if (Array.isArray(driver.conflictsWith) && driver.conflictsWith.length > 0) {
    lines.push(`ConflictsWith: ${driver.conflictsWith.join(', ')}`);
  }
  if (Array.isArray(driver.pinConstraints) && driver.pinConstraints.length > 0) {
    lines.push(`PinConstraints: ${JSON.stringify(driver.pinConstraints)}`);
  }
  const lc = driver.loopContract || {};
  lines.push(
    `LoopContract: required=${Boolean(lc.required)}` +
      (lc.updateFn ? ` fn=${lc.updateFn}` : '') +
      (lc.maxPeriodMs ? ` maxPeriodMs=${lc.maxPeriodMs}` : '') +
      (lc.delaySensitive ? ' delaySensitive=true' : '')
  );

  const fns = driver.api?.functions || [];
  lines.push(`API Functions (${fns.length}):`);
  for (const fn of fns) {
    lines.push(`  [${fn.phase || 'other'}] ${fn.sig}`);
  }
  const macros = (driver.api?.macros || []).map((m) => (typeof m === 'string' ? m : m.name || String(m)));
  const types = (driver.api?.types || []).map((t) => (typeof t === 'string' ? t : `${t.kind || 'type'} ${t.name}`));
  if (macros.length > 0) lines.push(`Macros (${macros.length}): ${macros.slice(0, 12).join(', ')}${macros.length > 12 ? ', ...' : ''}`);
  if (types.length > 0) lines.push(`Types (${types.length}): ${types.join(', ')}`);

  const ld = l10n?.drivers?.[driver.driverId];
  if (ld) {
    lines.push(`L10N (${l10n.locale}): ${ld.title || driver.driverId}`);
    if (ld.summary) lines.push(`  Summary: ${ld.summary}`);
    if (ld.intro) lines.push(`  Intro: ${ld.intro}`);
    if (ld.cardinalityNote) lines.push(`  CardinalityNote: ${ld.cardinalityNote}`);
    if (ld.loopHint) lines.push(`  LoopHint: ${ld.loopHint}`);
    const pitfalls = ld.pitfalls || [];
    const sections = ld.sections || [];
    const exLines = driver.example?.code ? driver.example.code.trim().split('\n').length : 0;
    lines.push(
      `  Pitfalls: ${pitfalls.length} | Sections: ${sections.length}` +
        ` | Example: ${exLines} lines${driver.example?.ciCompiled ? ' (CI-compiled)' : ''}`
    );
    if (full && pitfalls.length > 0) {
      lines.push(`  Pitfall Details:`);
      for (const p of pitfalls) lines.push(`    - [${p.severity || 'info'}] ${p.text || p.title || JSON.stringify(p)}`);
    }
    if (full && includeHtml && sections.length > 0) {
      for (const sec of sections) {
        lines.push(`  --- section: ${sec.id || sec.title} (${sec.title}) ---\n${sec.bodyHtml}`);
      }
    }
  }
  if (full) {
    if (driver.codeTemplates) lines.push(`CodeTemplates:\n${JSON.stringify(driver.codeTemplates, null, 2)}`);
    if (driver.example) lines.push(`Example (${driver.example.sourceFile || 'inline'}):\n${driver.example.code}`);
    if (driver.docRef) lines.push(`DocRef: ${JSON.stringify(driver.docRef)}`);
  }
  return lines.join('\n');
}

export function diffPackWithCatalog(core, root = DEFAULT_ROOT) {
  const catalog = loadModularCatalog(root);
  const compById = new Map((catalog.components || []).map((c) => [c.id, c]));

  const VIRTUAL_COMPONENT_IDS = new Set(['oled_grid', 'oled_paged']);
  const sramMismatches = [];
  const duplicateCodeBlocks = [];
  const duplicatePortableApis = [];
  const stricterCardinality = [];
  const unmappedInCatalog = [];

  for (const d of core.drivers) {
    for (const compId of d.componentIds || []) {
      const comp = compById.get(compId);
      if (!comp) {
        if (!compId.startsWith('onboard_') && !VIRTUAL_COMPONENT_IDS.has(compId)) {
          unmappedInCatalog.push(`${d.driverId} -> ${compId}`);
        }
        continue;
      }
      const packSram = d.sramBytes?.default;
      if (typeof packSram === 'number' && typeof comp.sram === 'number' && packSram !== comp.sram) {
        sramMismatches.push(`${compId} (${d.driverId}): catalog=${comp.sram}B vs pack=${packSram}B`);
      }
      if (comp.code && Object.keys(comp.code).length > 0) {
        duplicateCodeBlocks.push(`${compId} (${d.driverId}): stale module.json.code duplicates pack codeTemplates`);
      }
      if (comp.portableApi && Object.keys(comp.portableApi).length > 0) {
        duplicatePortableApis.push(`${compId} (${d.driverId}): stale module.json.portableApi duplicates pack api`);
      }
      const hwMax = comp.maxPerDesign;
      const drvMax = d.cardinality?.maxInstances;
      if (typeof hwMax === 'number' && typeof drvMax === 'number' && drvMax < hwMax) {
        stricterCardinality.push(`${compId} (${d.driverId}): hwMax=${hwMax} -> effectiveMax=${drvMax} (${d.cardinality.multiInstanceMode})`);
      }
    }
  }

  const lines = [
    `Catalog Diff (${core.packId} vs catalog/modules/*/module.json):`,
    `  SRAM mismatches: ${sramMismatches.length}`,
    ...sramMismatches.map((s) => `    - ${s}`),
    `  Duplicate catalog code blocks: ${duplicateCodeBlocks.length}`,
    ...duplicateCodeBlocks.map((s) => `    - ${s}`),
    `  Duplicate catalog portableApi blocks: ${duplicatePortableApis.length}`,
    ...duplicatePortableApis.map((s) => `    - ${s}`),
    `  Unmapped external componentIds: ${unmappedInCatalog.length}`,
    ...unmappedInCatalog.map((s) => `    - ${s}`),
    `  Driver-capped cardinality (Option B active): ${stricterCardinality.length}`,
    ...stricterCardinality.map((s) => `    - ${s}`)
  ];
  return {
    ok:
      sramMismatches.length === 0 &&
      duplicateCodeBlocks.length === 0 &&
      duplicatePortableApis.length === 0 &&
      unmappedInCatalog.length === 0,
    text: lines.join('\n')
  };
}

function parseCliArgs(argv) {
  const flags = { pack: DEFAULT_PACK, lang: 'en', summary: false, list: false, diffCatalog: false, full: false, html: false, cardinality: null, loopRequired: false };
  const positional = [];
  for (const arg of argv) {
    if (arg === '--summary') flags.summary = true;
    else if (arg === '--list') flags.list = true;
    else if (arg === '--diff-catalog') flags.diffCatalog = true;
    else if (arg === '--full') flags.full = true;
    else if (arg === '--html') flags.html = true;
    else if (arg === '--loop-required') flags.loopRequired = true;
    else if (arg.startsWith('--pack=')) flags.pack = arg.slice(7);
    else if (arg.startsWith('--lang=')) flags.lang = arg.slice(7);
    else if (arg.startsWith('--cardinality=')) flags.cardinality = arg.slice(14);
    else if (arg === '--help' || arg === '-h') flags.help = true;
    else positional.push(arg);
  }
  return { flags, positional };
}

function main() {
  const { flags, positional } = parseCliArgs(process.argv.slice(2));
  if (flags.help) {
    console.log([
      'Usage: node scripts/inspect-pack.mjs [driverId|componentId] [options]',
      '  --summary                    Overview of all installed packs & lockfile status',
      '  --list                       Compact table of drivers (--cardinality=singleton|multi, --loop-required)',
      '  --diff-catalog               Compare pack-core.json against catalog/modules/*/module.json',
      '  --pack=<id>                  Pack ID (default: kcomp-avr-v2)',
      '  --lang=<en|de|sq>            Locale for L10N fields (default: en)',
      '  --full                       Include pitfalls, codeTemplates, example, docRef (add --html for section bodyHtml)'
    ].join('\n'));
    return;
  }

  if (flags.summary || (!flags.list && !flags.diffCatalog && positional.length === 0)) {
    console.log(formatPackSummary());
    return;
  }

  const { core } = loadPack(flags.pack);
  if (flags.list) {
    console.log(formatDriverList(core, { cardinality: flags.cardinality, loopRequired: flags.loopRequired }));
    return;
  }
  if (flags.diffCatalog) {
    const res = diffPackWithCatalog(core);
    console.log(res.text);
    if (!res.ok) process.exit(1);
    return;
  }

  const query = positional[0];
  const driver = findDriver(core, query);
  if (!driver) {
    console.error(`Driver or component "${query}" not found in pack "${flags.pack}".`);
    process.exit(1);
  }
  const l10n = loadPackL10n(flags.pack, flags.lang);
  console.log(formatDriverDetail(core, driver, l10n, { full: flags.full, includeHtml: flags.html }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
