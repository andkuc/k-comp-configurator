// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Automated Repository Data, Board Profile, SVG & Locale Integrity Suite
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, KCOMP_V2_BOARD, listAllPresets, validateBoardJson } from '../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  getModuleGuide,
  listDriverPacks,
  listPortableApis,
  loadModuleGuides,
  parseModuleGuideMarkdown,
  renderGuideMarkdownToSafeHtml,
  serializeModuleGuideMarkdown,
  validateDriverPackCore,
  validateDriverPackL10n,
  validateModuleGuideDoc,
  validateModuleJson
} from '../catalog';
import { APP_VERSION, ASSET_VERSION } from '../core/constants';
import en from '../i18n/en';
import de from '../i18n/de';
import sq from '../i18n/sq';

const SVG_XSS_CHECKS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'SVG <filter> element', pattern: /<\s*filter\b/i },
  { label: 'policy-forbidden term (Arduino)', pattern: /\bArduino\b/i },
  { label: 'unsafe <script> or active embedded element', pattern: /<\s*(?:script|iframe|object|embed|foreignobject)\b/i },
  { label: 'inline event handler (on*=)', pattern: /\bon[a-z]+\s*=/i },
  { label: 'javascript: URI', pattern: /javascript\s*:/i }
];

function findSvgSecurityIssues(svgRaw: string): string[] {
  return SVG_XSS_CHECKS.filter(({ pattern }) => pattern.test(svgRaw)).map(({ label }) => label);
}

function assertSafeSvg(svgRaw: string, assetLabel: string): void {
  const issues = findSvgSecurityIssues(svgRaw);
  expect(issues, `SVG security/hygiene violation(s) in ${assetLabel}: ${issues.join(', ')}`).toEqual([]);
}

function walkFilesByExt(dir: string, exts: ReadonlyArray<string>, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFilesByExt(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out.sort();
}

describe('Catalog & SVG Asset Integrity', () => {
  it('every external module under catalog/modules/<id>/ has valid module.json (kcomp-module/1), Inkscape-safe module.svg, EN/DE/SQ guides with valid sourceHash & zero pack overlap (#46)', async () => {
    expect(CATALOG.components.length).toBeGreaterThanOrEqual(50);
    await Promise.all([loadModuleGuides('de'), loadModuleGuides('sq')]);

    const packCompIds = new Set(KCOMP_AVR_V2_PACK.drivers.flatMap((d) => d.componentIds));
    const modulesRoot = resolve(process.cwd(), 'catalog/modules');
    const folderIds = readdirSync(modulesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(folderIds.length).toBe(CATALOG.components.length);

    const hashLf = (raw: string): string => {
      const norm = `${raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()}\n`;
      return createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 8);
    };

    for (const comp of CATALOG.components) {
      expect(comp.id).toBeTruthy();
      expect(comp.svgFile).toBeTruthy();

      const modDir = resolve(modulesRoot, comp.id);
      const modJsonPath = resolve(modDir, 'module.json');
      const svgPath = resolve(modDir, 'module.svg');
      expect(existsSync(modJsonPath), `Missing module.json for ${comp.id}`).toBe(true);
      expect(existsSync(svgPath), `Missing module.svg for ${comp.id}`).toBe(true);

      const modRaw = JSON.parse(readFileSync(modJsonPath, 'utf-8')) as unknown;
      const modVal = validateModuleJson(modRaw, comp.id);
      expect(modVal.errors, `Invalid module.json for ${comp.id}`).toEqual([]);
      expect(modVal.valid).toBe(true);

      const svgRaw = readFileSync(svgPath, 'utf-8');
      assertSafeSvg(svgRaw, `catalog/modules/${comp.id}/module.svg`);

      expect(Array.isArray(comp.viewBox)).toBe(true);
      expect((comp.viewBox as number[]).length).toBe(2);

      // Every external module has canonical guide.en.md + synced guide.de.md & guide.sq.md
      const enPath = resolve(modDir, 'guide.en.md');
      expect(existsSync(enPath), `Missing guide.en.md for ${comp.id}`).toBe(true);
      const enRaw = readFileSync(enPath, 'utf-8');
      const expectedHash = hashLf(enRaw);
      const enDoc = parseModuleGuideMarkdown(enRaw, comp.id, 'en');
      const enVal = validateModuleGuideDoc(enDoc, true);
      expect(enVal.errors, `Invalid guide.en.md for ${comp.id}`).toEqual([]);

      for (const loc of ['de', 'sq'] as const) {
        const locPath = resolve(modDir, `guide.${loc}.md`);
        expect(existsSync(locPath), `Missing guide.${loc}.md for ${comp.id}`).toBe(true);
        const locDoc = parseModuleGuideMarkdown(readFileSync(locPath, 'utf-8'), comp.id, loc);
        const locVal = validateModuleGuideDoc(locDoc, false);
        expect(locVal.errors, `Invalid guide.${loc}.md for ${comp.id}`).toEqual([]);
        expect(locDoc.sourceHash, `Stale sourceHash in ${comp.id}/guide.${loc}.md`).toBe(expectedHash);
        expect(getModuleGuide(comp.id, loc)?.friendlyName).toBeTruthy();
      }

      // Every external module has API coverage via EITHER DriverPack OR module.json.portableApi (zero overlap!)
      const inPack = packCompIds.has(comp.id);
      if (inPack) {
        expect(comp.portableApi, `Pack-backed module "${comp.id}" must not carry duplicate portableApi`).toBeUndefined();
      } else {
        expect(comp.portableApi, `Non-pack module "${comp.id}" must define module.json.portableApi`).toBeDefined();
      }
    }

    // Round-trip & XSS escape sanity check on guide parser/renderer
    const sampleEn = getModuleGuide('bmp280', 'en')!;
    const roundTripped = parseModuleGuideMarkdown(serializeModuleGuideMarkdown(sampleEn), 'bmp280', 'en');
    expect(roundTripped.summary).toBe(sampleEn.summary);
    expect(roundTripped.ideas).toEqual(sampleEn.ideas);
    expect(roundTripped.flow).toEqual(sampleEn.flow);
    expect(renderGuideMarkdownToSafeHtml('<script>alert(1)</script> **safe** `code`')).not.toContain('<script>');
    expect(renderGuideMarkdownToSafeHtml('<script>alert(1)</script> **safe** `code`')).toContain('<strong>safe</strong>');
  });

  it('accepts SPI as a module interface and SVG label, and still rejects vendor names', () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'catalog/modules/bmp280/module.json'), 'utf-8')) as Record<string, unknown>;
    expect(validateModuleJson({ ...raw, interface: 'SPI' }, 'bmp280').errors).toEqual([]);
    expect(validateModuleJson({ ...raw, interface: 'Arduino' }, 'bmp280').errors.join(' ')).toContain('interface: contains policy-forbidden term');
    expect(findSvgSecurityIssues('<svg><text>SPI</text></svg>')).toEqual([]);
  });

  it('enforces SVG XSS security (<script>, on*=, javascript:) across all board, module, and accessory SVGs', () => {
    // Self-check that the scanner reliably catches malicious SVG payloads
    expect(findSvgSecurityIssues('<svg><script>alert(1)</script></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg onload="alert(1)"></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg><a href="javascript:alert(1)">x</a></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')).toEqual([]);

    const allSvgs = [
      ...walkFilesByExt(resolve(process.cwd(), 'src/boards'), ['.svg']),
      ...walkFilesByExt(resolve(process.cwd(), 'catalog/modules'), ['.svg']),
      ...walkFilesByExt(resolve(process.cwd(), 'catalog/accessories'), ['.svg'])
    ];
    expect(allSvgs.length).toBeGreaterThanOrEqual(56);
    for (const svgPath of allSvgs) {
      const rel = relative(process.cwd(), svgPath).replaceAll('\\', '/');
      assertSafeSvg(readFileSync(svgPath, 'utf-8'), rel);
    }
  });
});

describe('Board Profiles & Mechanical Geometry Integrity', () => {
  it('every registered board package under src/boards/<id>/ validates against kcomp-board/1, carries author+SPDX, Inkscape-safe board.svg & mechanical spec (#47)', () => {
    const boards = Object.values(BOARDS);
    expect(boards.length).toBeGreaterThanOrEqual(2);

    for (const b of boards) {
      const boardJsonPath = resolve(process.cwd(), 'src/boards', b.id, 'board.json');
      expect(existsSync(boardJsonPath), `Missing board.json for ${b.id}`).toBe(true);
      const rawBoard = JSON.parse(readFileSync(boardJsonPath, 'utf-8')) as unknown;
      const val = validateBoardJson(rawBoard);
      expect(val.errors, `Invalid board.json for ${b.id}`).toEqual([]);
      expect(val.valid).toBe(true);
      expect(b.author.trim().length).toBeGreaterThan(0);
      expect(b.license.trim().length).toBeGreaterThan(0);

      const svgPath = resolve(process.cwd(), 'src/boards', b.id, 'board.svg');
      expect(existsSync(svgPath), `Missing board SVG: src/boards/${b.id}/board.svg`).toBe(true);
      const svgRaw = readFileSync(svgPath, 'utf-8');
      assertSafeSvg(svgRaw, `src/boards/${b.id}/board.svg`);

      for (const pinList of Object.values(b.powerPinPriority)) {
        for (const pinId of pinList) {
          expect(b.pins[pinId], `Unknown powerPinPriority pin ${pinId} on ${b.id}`).toBeDefined();
        }
      }

      for (const [hk, hdr] of Object.entries(b.i2cHeaders)) {
        for (const pinId of [hdr.VCC, hdr.GND, hdr.SCL, hdr.SDA]) {
          expect(b.pins[pinId], `Unknown I2C header pin ${pinId} in ${b.id}.${hk}`).toBeDefined();
        }
      }

      // Every board has its own declarative electrical spec & onboardPeripherals array
      expect(b.electrical.sramBytes).toBeGreaterThan(0);
      expect(b.electrical.baseCurrentMa).toBeGreaterThan(0);
      expect(Array.isArray(b.onboardPeripherals)).toBe(true);
      // Catalog itself stays 100% board-agnostic (no board-specific onboard array!)
      expect((CATALOG as any).onboard).toBeUndefined();

      expect(b.mechanical, `Missing mechanical spec on ${b.id}`).toBeDefined();
      expect(b.mechanical!.widthMm).toBeGreaterThan(0);
      expect(b.mechanical!.heightMm).toBeGreaterThan(0);
      for (const hdr of b.mechanical!.headers) {
        expect(hdr.pitchMm).toBe(2.54);
        expect(hdr.pins.length).toBe(hdr.pinCount);
        for (const pinId of hdr.pins) {
          expect(b.pins[pinId], `Unknown mechanical header pin ${pinId} on ${b.id}.${hdr.id}`).toBeDefined();
        }
      }
    }
  });

  it('keeps K-Comp V2 SVG visible pins (.kcomp-pin) and hit targets (.kcomp-pin-hit) 1:1 synced with board.json on integer grid', () => {
    const svgRaw = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
    const doc = new DOMParser().parseFromString(svgRaw, 'image/svg+xml');
    const getTranslateOffset = (el: Element): { dx: number; dy: number } => {
      let dx = 0;
      let dy = 0;
      let cur: Element | null = el.parentElement;
      while (cur) {
        const tr = cur.getAttribute('transform') || '';
        const m = tr.match(/translate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/);
        if (m) {
          dx += parseFloat(m[1]);
          dy += m[2] ? parseFloat(m[2]) : 0;
        }
        cur = cur.parentElement;
      }
      return { dx, dy };
    };

    for (const [pinId, pinMeta] of Object.entries(KCOMP_V2_BOARD.pins)) {
      const vis = doc.querySelector(`.kcomp-pin[data-pin="${pinId}"]`);
      const hit = doc.querySelector(`.kcomp-pin-hit[data-pin="${pinId}"]`);
      expect(vis, `Missing visible .kcomp-pin for ${pinId} in kcomp-v2.svg`).not.toBeNull();
      expect(hit, `Missing hit .kcomp-pin-hit for ${pinId} in kcomp-v2.svg`).not.toBeNull();

      const visOff = getTranslateOffset(vis!);
      const hitOff = getTranslateOffset(hit!);
      const visX = parseFloat(vis!.getAttribute('cx') || 'NaN') + visOff.dx;
      const visY = parseFloat(vis!.getAttribute('cy') || 'NaN') + visOff.dy;
      const hitX = parseFloat(hit!.getAttribute('cx') || 'NaN') + hitOff.dx;
      const hitY = parseFloat(hit!.getAttribute('cy') || 'NaN') + hitOff.dy;

      expect(Math.abs(visX - pinMeta.x), `${pinId} visible X drift`).toBeLessThanOrEqual(0.1);
      expect(Math.abs(visY - pinMeta.y), `${pinId} visible Y drift`).toBeLessThanOrEqual(0.1);
      expect(Math.abs(hitX - pinMeta.x), `${pinId} hit X drift`).toBeLessThanOrEqual(0.1);
      expect(Math.abs(hitY - pinMeta.y), `${pinId} hit Y drift`).toBeLessThanOrEqual(0.1);
      expect(Number.isInteger(pinMeta.x), `${pinId} pinmap X should be integer`).toBe(true);
      expect(Number.isInteger(pinMeta.y), `${pinId} pinmap Y should be integer`).toBe(true);
    }

    // Option A canvas alignment: 10 SVG units -> exact 12 px GRID_SNAP on 24 px canvas grid
    expect(KCOMP_V2_BOARD.canvasPlacement).toEqual({ tx: 336, ty: 132, scale: 1.2 });
    expect(KCOMP_V2_BOARD.breadboard?.topY).toEqual([24, 35, 46, 57]);
    expect(KCOMP_V2_BOARD.breadboard?.botY).toEqual([79, 90, 101, 112]);
    // Regression guard: interactive pin highlight container must exist in board.svg
    expect(doc.querySelector('#kcomp-pin-highlights')).not.toBeNull();
    // Real PCB silkscreen order: H3 is Mid-Right beside OLED, H2 is Bottom-Right
    expect(KCOMP_V2_BOARD.i2cHeaders.H3.label).toContain('Mid-Right');
    expect(KCOMP_V2_BOARD.i2cHeaders.H2.label).toContain('Bottom-Right');
    expect(KCOMP_V2_BOARD.pins.H3_SDA.x).toBeLessThan(KCOMP_V2_BOARD.pins.H2_VCC.x);
    // Dedicated true-1:1 Eagle PCB 3D artwork SVG auto-discovered & Inkscape/policy-safe
    expect(KCOMP_V2_BOARD.svg3dAsset).toBeTruthy();
    const svg3d = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board-3d.svg'), 'utf-8');
    expect(svg3d).toContain('viewBox="0 0 135 100"');
    expect(svg3d).not.toMatch(/<filter\b/i);
    expect(svg3d).not.toMatch(/\bArduino\b/i);
  });

  it('all presets reference valid boards, components, and pin overrides', () => {
    const compIds = new Set(CATALOG.components.map((c) => c.id));
    const allPresets = listAllPresets();
    expect(allPresets.length).toBeGreaterThanOrEqual(4);
    for (const preset of allPresets) {
      const boardId = preset.boardId || 'kcomp-v2';
      const board = BOARDS[boardId];
      expect(board, `Preset ${preset.id} references unknown board ${boardId}`).toBeDefined();
      for (const ext of preset.external) {
        expect(compIds.has(ext.id), `Preset ${preset.id} references unknown component ${ext.id}`).toBe(true);
        if (ext.i2cHeader) {
          expect(board.i2cHeaders[ext.i2cHeader], `Preset ${preset.id} references unknown I2C header ${ext.i2cHeader}`).toBeDefined();
        }
        for (const bpId of Object.values(ext.pinOverrides || {})) {
          expect(board.pins[bpId], `Preset ${preset.id} overrides to unknown pin ${bpId}`).toBeDefined();
        }
      }
    }
  });
});

describe('i18n Locale Parity & Policy Compliance', () => {
  it('maintains 100% key and interpolation-placeholder parity across EN, DE, and SQ', () => {
    const enKeys = Object.keys(en.strings).sort();
    const deKeys = Object.keys(de.strings).sort();
    const sqKeys = Object.keys(sq.strings).sort();

    expect(deKeys).toEqual(enKeys);
    expect(sqKeys).toEqual(enKeys);

    const placeholders = (s: string) => [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
    for (const [locName, dict] of [['en', en], ['de', de], ['sq', sq]] as const) {
      for (const [k, v] of Object.entries(dict.strings)) {
        expect(v.trim().length, `Empty string in ${locName}.${k}`).toBeGreaterThan(0);
        if (locName !== 'en') {
          expect(placeholders(v), `Placeholder mismatch in ${locName}.${k}`).toEqual(placeholders(en.strings[k]));
        }
      }
    }
  });
});

describe('Driver-Pack Header Integrity & Offline SSOT Gate (#44)', () => {
  it('validates every generated kcomp_*.h include across catalog, boards, API fallbacks & DriverPacks directly against registered DriverPacks', () => {
    const packs = listDriverPacks();
    expect(packs.length).toBeGreaterThanOrEqual(1);

    const validPackHeaders = new Set<string>();
    for (const pack of packs) {
      for (const drv of pack.drivers) {
        if (drv.entrypoint.startsWith('kcomp_')) {
          expect(drv.entrypoint, `Driver header must be lowercase: ${drv.entrypoint}`).toMatch(/^kcomp_[a-z0-9_]+\.h$/);
        }
        validPackHeaders.add(drv.entrypoint);
        for (const variant of Object.values(drv.variants || {})) {
          if (variant.entrypoint.startsWith('kcomp_')) {
            expect(variant.entrypoint, `Variant header must be lowercase: ${variant.entrypoint}`).toMatch(/^kcomp_[a-z0-9_]+\.h$/);
          }
          validPackHeaders.add(variant.entrypoint);
        }
      }
    }
    expect(validPackHeaders.size).toBeGreaterThanOrEqual(39);

    for (const comp of CATALOG.components) {
      for (const inc of comp.code?.includes || []) {
        const m = inc.match(/<(kcomp_[A-Za-z0-9_]+\.h)>/);
        if (m) {
          expect(validPackHeaders.has(m[1]), `Unknown or wrong-case header "${m[1]}" in components.json (${comp.id})`).toBe(true);
        }
      }
    }

    for (const board of Object.values(BOARDS)) {
      for (const ob of board.onboardPeripherals) {
        const allIncs = [
          ...(ob.code?.includes || []),
          ...(ob.modeVariants || []).flatMap((v) => v.code?.includes || [])
        ];
        for (const inc of allIncs) {
          const m = inc.match(/<(kcomp_[A-Za-z0-9_]+\.h)>/);
          if (m) {
            expect(validPackHeaders.has(m[1]), `Unknown onboard header "${m[1]}" in ${board.id}.${ob.id}`).toBe(true);
          }
        }
      }
    }

    for (const [key, entry] of Object.entries(listPortableApis())) {
      const m = entry.header.match(/^(kcomp_[A-Za-z0-9_]+\.h)/);
      if (m) {
        expect(validPackHeaders.has(m[1]), `Unknown portableApi header "${m[1]}" for ${key}`).toBe(true);
      }
      if (entry.headerPaged) {
        expect(validPackHeaders.has(entry.headerPaged), `Unknown headerPaged "${entry.headerPaged}" for ${key}`).toBe(true);
      }
    }

    for (const pack of packs) {
      for (const drv of pack.drivers) {
        for (const tpl of Object.values(drv.codeTemplates || {})) {
          for (const inc of tpl.includes || []) {
            const m = inc.match(/<(kcomp_[A-Za-z0-9_]+\.h)>/);
            if (m) {
              expect(validPackHeaders.has(m[1]), `Unknown codeTemplates header "${m[1]}" in ${pack.packId}.${drv.driverId}`).toBe(true);
            }
          }
        }
      }
    }

    // #45/#46 SSOT guard: pack-backed external modules and K-Comp V2 onboards must not duplicate codeTemplates/portableApi
    const kcompAvrPack = packs.find((p) => p.packId === 'kcomp-avr-v2');
    expect(kcompAvrPack).toBeDefined();
    const packCompIds = new Set(kcompAvrPack!.drivers.flatMap((d) => d.componentIds));
    for (const comp of CATALOG.components) {
      if (packCompIds.has(comp.id)) {
        expect(comp.code, `Pack-backed module "${comp.id}" must not carry duplicate module.json.code`).toBeUndefined();
        expect(comp.portableApi, `Pack-backed module "${comp.id}" must not carry duplicate module.json.portableApi`).toBeUndefined();
      }
    }
    const kcompV2 = BOARDS['kcomp-v2'];
    for (const ob of kcompV2.onboardPeripherals) {
      if (packCompIds.has(ob.id)) {
        expect(ob.code, `K-Comp V2 onboard "${ob.id}" must not carry duplicate board.json code`).toBeUndefined();
        for (const mv of ob.modeVariants || []) {
          expect(mv.code, `K-Comp V2 onboard "${ob.id}" variant "${mv.id}" must not carry duplicate board.json code`).toBeUndefined();
        }
      }
    }
  });

  it('retires legacy manifest/scraper/catalog/pinmap files, enforces zero runtime GitHub API calls & injects version from package.json', () => {
    expect(existsSync(resolve(process.cwd(), 'src/boards/kcomp-v2/pinmap.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/boards/esp32-s3-devkit/pinmap.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'public/assets/kcomp-v2.svg'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'public/assets/esp32-s3-devkit.svg'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'catalog/presets.json'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/kcomp-manifest.json'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/manifest.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/core/docs-discovery.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/components.json'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/component-guide-data.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/library-api-data.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/lazy-data.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/i18n/de-components.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/i18n/sq-components.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'public/assets/components'))).toBe(false);

    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8')) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
    expect(ASSET_VERSION).toBe(pkg.version);
    const constantsSrc = readFileSync(resolve(process.cwd(), 'src/core/constants.ts'), 'utf-8');
    expect(constantsSrc).toContain('__APP_VERSION__');
    expect(constantsSrc).not.toMatch(/APP_VERSION\s*=\s*['"][0-9]+\.[0-9]+\.[0-9]+/);

    const runtimeFiles = walkFilesByExt(resolve(process.cwd(), 'src'), ['.ts', '.json']).filter(
      (f) => !relative(process.cwd(), f).replaceAll('\\', '/').startsWith('src/__tests__/')
    );
    for (const f of runtimeFiles) {
      const rel = relative(process.cwd(), f).replaceAll('\\', '/');
      if (rel.startsWith('src/catalog/packs/')) continue;
      const content = readFileSync(f, 'utf-8');
      expect(content, `Unexpected runtime GitHub API reference in ${rel}`).not.toContain('api.github.com');
      expect(content, `Unexpected docs-discovery reference in ${rel}`).not.toContain('docs-discovery');
    }
  });
});

/**
 * Files every lock of a given kind must list, mirroring what `scripts/sync-sources.mjs`
 * always writes (optional board files such as `presets.json` are not required).
 */
function requiredLockEntries(lockName: string, locales: string[] | undefined): string[] {
  if (lockName === 'sync.lock') return ['board.json', 'board.svg'];
  if (lockName === 'pack-lock.json') return ['pack-core.json', ...(locales ?? []).map((l) => `pack-l10n.${l}.json`)];
  return [];
}

/**
 * Verifies a sync lock (`kcomp-board-sync-lock/1` or `kcomp-driver-pack-lock/1`):
 * it must list every required file, and every listed file must match its recorded
 * byte size and SHA-256. Returns human-readable problems; empty means the lock matches.
 */
function verifyLockFile(dir: string, lockName: string): string[] {
  const lockPath = join(dir, lockName);
  if (!existsSync(lockPath)) return [`Missing lock file ${lockPath}`];
  const lock = JSON.parse(readFileSync(lockPath, 'utf-8')) as {
    locales?: string[];
    files?: Record<string, { bytes: number; sha256: string }>;
  };
  const entries = Object.entries(lock.files ?? {});
  if (entries.length === 0) return [`${lockName} in ${dir} lists no files`];
  const problems: string[] = [];
  if (lockName === 'pack-lock.json' && !lock.locales?.length) {
    problems.push(`${lockName} declares no locales`);
  }
  for (const required of requiredLockEntries(lockName, lock.locales)) {
    if (!lock.files?.[required]) problems.push(`${lockName} has no entry for required file ${required}`);
  }
  for (const [fname, meta] of entries) {
    const fpath = join(dir, fname);
    if (!existsSync(fpath)) {
      problems.push(`Missing locked file ${fname} (${lockName})`);
      continue;
    }
    const raw = readFileSync(fpath);
    if (raw.byteLength !== meta.bytes) {
      problems.push(`Byte-size drift in ${fname}: lock ${meta.bytes}, actual ${raw.byteLength}`);
    }
    const actual = createHash('sha256').update(raw).digest('hex');
    if (actual !== meta.sha256) {
      const crlfHint = raw.includes('\r\n') ? ' (file has CRLF line endings; locks hash LF, see .gitattributes / #56)' : '';
      problems.push(`SHA-256 drift in ${fname}: lock ${meta.sha256.slice(0, 12)}…, actual ${actual.slice(0, 12)}…${crlfHint}`);
    }
  }
  return problems;
}

/** Lists `<root>/<subdir>` folders that contain `lockName` (folders without a lock are skipped). */
function findLockedDirs(root: string, lockName: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(root, e.name, lockName)))
    .map((e) => join(root, e.name));
}

describe('Sync Lock Gate (all src/boards/*/sync.lock and src/catalog/packs/*/pack-lock.json)', () => {
  const boardsRoot = resolve(process.cwd(), 'src/boards');
  const packsRoot = resolve(process.cwd(), 'src/catalog/packs');
  const lockTargets = [
    ...findLockedDirs(boardsRoot, 'sync.lock').map((dir) => ({ dir, lockName: 'sync.lock' })),
    ...findLockedDirs(packsRoot, 'pack-lock.json').map((dir) => ({ dir, lockName: 'pack-lock.json' }))
  ];

  it('has a lock file for every enabled source in sync-sources.json', () => {
    const sources = JSON.parse(readFileSync(resolve(process.cwd(), 'sync-sources.json'), 'utf-8')) as {
      sources: Array<{ id: string; kind: string; enabled?: boolean; boardId?: string; packId?: string }>;
    };
    for (const src of sources.sources.filter((s) => s.enabled !== false)) {
      if (src.kind === 'board-bundle') {
        expect(existsSync(join(boardsRoot, src.boardId ?? src.id, 'sync.lock')), `Missing sync.lock for ${src.id}`).toBe(true);
      }
      if (src.packId) {
        expect(existsSync(join(packsRoot, src.packId, 'pack-lock.json')), `Missing pack-lock.json for ${src.packId}`).toBe(true);
      }
    }
    expect(lockTargets.length).toBeGreaterThan(0);
  });

  it.each(lockTargets.map((t) => [relative(process.cwd(), join(t.dir, t.lockName)).replaceAll('\\', '/'), t] as const))(
    '%s matches the synced files byte-for-byte',
    (_label, { dir, lockName }) => {
      expect(verifyLockFile(dir, lockName)).toEqual([]);
    }
  );

  it('detects tampered, resized and missing locked files (negative fixture)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'kcomp-lock-gate-'));
    try {
      const content = '{\n  "id": "fixture"\n}\n';
      writeFileSync(join(tmp, 'board.json'), content, 'utf-8');
      writeFileSync(join(tmp, 'board.svg'), '<svg/>\n', 'utf-8');
      const lockFor = (text: string) => ({
        bytes: Buffer.byteLength(text, 'utf8'),
        sha256: createHash('sha256').update(text, 'utf8').digest('hex')
      });
      writeFileSync(
        join(tmp, 'sync.lock'),
        JSON.stringify({
          schema: 'kcomp-board-sync-lock/1',
          files: { 'board.json': lockFor(content), 'board.svg': lockFor('<svg/>\n') }
        }),
        'utf-8'
      );
      expect(verifyLockFile(tmp, 'sync.lock')).toEqual([]);

      // Same length, different content → hash drift only.
      writeFileSync(join(tmp, 'board.json'), content.replace('fixture', 'fixturX'), 'utf-8');
      const tampered = verifyLockFile(tmp, 'sync.lock');
      expect(tampered).toHaveLength(1);
      expect(tampered[0]).toMatch(/^SHA-256 drift in board\.json/);

      // CRLF checkout (core.autocrlf=true without .gitattributes) → drift with an explicit hint.
      writeFileSync(join(tmp, 'board.json'), content.replaceAll('\n', '\r\n'), 'utf-8');
      expect(verifyLockFile(tmp, 'sync.lock').some((p) => p.includes('CRLF line endings'))).toBe(true);
      expect(tampered[0]).not.toContain('CRLF');

      // Hand-added field → size and hash drift.
      writeFileSync(join(tmp, 'board.json'), content.replace('}', '  ,"extra": true\n}'), 'utf-8');
      const grown = verifyLockFile(tmp, 'sync.lock');
      expect(grown.some((p) => p.startsWith('Byte-size drift in board.json'))).toBe(true);
      expect(grown.some((p) => p.startsWith('SHA-256 drift in board.json'))).toBe(true);

      rmSync(join(tmp, 'board.svg'));
      expect(verifyLockFile(tmp, 'sync.lock')).toContain('Missing locked file board.svg (sync.lock)');

      expect(verifyLockFile(tmp, 'pack-lock.json')[0]).toMatch(/^Missing lock file/);

      // Lock that silently drops a required entry → reported even though remaining files match.
      writeFileSync(join(tmp, 'sync.lock'), JSON.stringify({ files: { 'board.json': lockFor(content) } }), 'utf-8');
      writeFileSync(join(tmp, 'board.json'), content, 'utf-8');
      expect(verifyLockFile(tmp, 'sync.lock')).toEqual(['sync.lock has no entry for required file board.svg']);

      const core = '{}\n';
      writeFileSync(join(tmp, 'pack-core.json'), core, 'utf-8');
      writeFileSync(
        join(tmp, 'pack-lock.json'),
        JSON.stringify({ locales: ['en', 'de'], files: { 'pack-core.json': lockFor(core) } }),
        'utf-8'
      );
      expect(verifyLockFile(tmp, 'pack-lock.json')).toEqual([
        'pack-lock.json has no entry for required file pack-l10n.en.json',
        'pack-lock.json has no entry for required file pack-l10n.de.json'
      ]);
      writeFileSync(join(tmp, 'pack-lock.json'), JSON.stringify({ files: { 'pack-core.json': lockFor(core) } }), 'utf-8');
      expect(verifyLockFile(tmp, 'pack-lock.json')).toEqual(['pack-lock.json declares no locales']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

/** Extracts `<owner>/<repo>` and the pinned ref from a GitHub-hosted board-manager package index URL. */
function parseGithubIndexPin(url: string): { repo: string; ref: string; kind: 'release' | 'raw' } | null {
  const rel = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\//.exec(url);
  if (rel) return { repo: rel[1], ref: rel[2], kind: 'release' };
  const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\//.exec(url);
  if (raw) return { repo: raw[1], ref: raw[2], kind: 'raw' };
  return null;
}

const RELEASE_TAG_RE = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const COMMIT_REF_RE = /^[0-9a-f]{7,40}$/;

/**
 * Version-pin rules for a board compile core whose package index lives in a synced upstream repo:
 * - the index URL never uses a moving branch (only a release tag or a commit);
 * - a release-asset URL must belong to `v{compile.coreVersion}`;
 * - when the sync source itself is pinned to a release tag (k-comp-next), the compile core must use
 *   that same tag, so compiler headers == generator headers. Commit-pinned bundles (TinyArcBuddy)
 *   sync configurator data from a later commit than the core release, so no equality applies there.
 */
function compilePinProblems(
  boardId: string,
  coreVersion: string,
  pin: { repo: string; ref: string; kind: 'release' | 'raw' },
  syncRef: string
): string[] {
  const problems: string[] = [];
  if (!RELEASE_TAG_RE.test(pin.ref) && !COMMIT_REF_RE.test(pin.ref)) {
    problems.push(`${boardId}: packageIndexUrl uses the moving ref "${pin.ref}"; pin a release tag or commit`);
  }
  if (pin.kind === 'release' && pin.ref !== `v${coreVersion}`) {
    problems.push(`${boardId}: compile.coreVersion ${coreVersion} must match release tag ${pin.ref}`);
  }
  if (RELEASE_TAG_RE.test(syncRef) && pin.ref !== syncRef) {
    problems.push(`${boardId}: packageIndexUrl must use the sync-sources.json release ref ${syncRef}, got ${pin.ref}`);
  }
  return problems;
}

describe('Upstream Version-Pin Consistency (#52 part 2: one ref per upstream repo)', () => {
  const sources = (
    JSON.parse(readFileSync(resolve(process.cwd(), 'sync-sources.json'), 'utf-8')) as {
      sources: Array<{ id: string; kind: string; repo: string; ref: string; enabled?: boolean; boardId?: string; packId?: string }>;
    }
  ).sources.filter((s) => s.enabled !== false);
  const refByRepo = new Map(sources.map((s) => [s.repo, s.ref]));

  it('keeps one ref per upstream repo across sync-sources.json', () => {
    for (const s of sources) {
      expect(refByRepo.get(s.repo), `Conflicting refs for ${s.repo} in sync-sources.json`).toBe(s.ref);
    }
  });

  it('stamps every sync.lock / pack-lock.json with the ref pinned in sync-sources.json', () => {
    for (const s of sources) {
      const locks = [
        ...(s.kind === 'board-bundle' ? [join('src/boards', s.boardId ?? s.id, 'sync.lock')] : []),
        ...(s.packId ? [join('src/catalog/packs', s.packId, 'pack-lock.json')] : [])
      ];
      for (const rel of locks) {
        const lock = JSON.parse(readFileSync(resolve(process.cwd(), rel), 'utf-8')) as { sourceRef?: string };
        expect(lock.sourceRef, `${rel} was not synced from ${s.repo}@${s.ref} (re-run npm run sync -- --source ${s.id})`).toBe(s.ref);
      }
    }
  });

  it('syncs release-tag driver packs from the release build of exactly that tag (sourceRef drives the PDF doc links)', () => {
    const tagPinned = sources.filter((s) => s.kind === 'driver-pack' && s.packId && RELEASE_TAG_RE.test(s.ref));
    expect(tagPinned.length, 'expected kcomp-avr-v2 to be pinned to a release tag').toBeGreaterThanOrEqual(1);
    for (const s of tagPinned) {
      const dir = resolve(process.cwd(), 'src/catalog/packs', s.packId!);
      const core = JSON.parse(readFileSync(join(dir, 'pack-core.json'), 'utf-8')) as { sourceRef?: string; packVersion?: string };
      const lock = JSON.parse(readFileSync(join(dir, 'pack-lock.json'), 'utf-8')) as { packVersion?: string };
      const hint = `${s.packId} must come from the ${s.ref} release assets (npm run sync -- --source ${s.id})`;
      expect(core.sourceRef, hint).toBe(s.ref);
      expect(core.packVersion, hint).toBe(s.ref.slice(1));
      expect(lock.packVersion, hint).toBe(s.ref.slice(1));
    }
  });

  it('pins every board compile core from a synced repo (no moving branch; release tags follow coreVersion and release sync refs)', () => {
    let checked = 0;
    for (const board of Object.values(BOARDS)) {
      const url = board.compile?.packageIndexUrl;
      const pin = url ? parseGithubIndexPin(url) : null;
      const syncRef = pin ? refByRepo.get(pin.repo) : undefined;
      if (!board.compile || !pin || syncRef === undefined) continue; // third-party cores (e.g. espressif) are out of scope
      expect(compilePinProblems(board.id, board.compile.coreVersion, pin, syncRef), `${board.id}: ${url}`).toEqual([]);
      checked++;
    }
    expect(checked, 'expected the K-Comp and TinyArcBuddy cores to be checked').toBeGreaterThanOrEqual(2);
  });

  it('compilePinProblems rejects moving branches, tag/coreVersion mismatches and release-ref drift', () => {
    const rel = (repo: string, ref: string) => ({ repo, ref, kind: 'release' as const });
    const raw = (repo: string, ref: string) => ({ repo, ref, kind: 'raw' as const });
    // Accepted: K-Comp (release sync ref == core tag) and TinyArcBuddy (commit-pinned bundle, core release tag).
    expect(compilePinProblems('kcomp-v2', '2.0.0-rc5', rel('o/next', 'v2.0.0-rc5'), 'v2.0.0-rc5')).toEqual([]);
    expect(compilePinProblems('tab', '1.0.2', rel('o/tab', 'v1.0.2'), '9f9929a')).toEqual([]);
    expect(compilePinProblems('tab', '1.0.2', raw('o/tab', '9f9929a'), '9f9929a')).toEqual([]);
    // Rejected.
    expect(compilePinProblems('tab', '1.0.2', raw('o/tab', 'main'), '9f9929a')).toEqual([
      'tab: packageIndexUrl uses the moving ref "main"; pin a release tag or commit'
    ]);
    expect(compilePinProblems('tab', '1.0.2', rel('o/tab', 'v1.0.1'), '9f9929a')).toEqual([
      'tab: compile.coreVersion 1.0.2 must match release tag v1.0.1'
    ]);
    expect(compilePinProblems('kcomp-v2', '2.0.0-rc4', rel('o/next', 'v2.0.0-rc4'), 'v2.0.0-rc5')).toEqual([
      'kcomp-v2: packageIndexUrl must use the sync-sources.json release ref v2.0.0-rc5, got v2.0.0-rc4'
    ]);
  });

  it('parses GitHub release and raw index URLs (and ignores other hosts)', () => {
    expect(parseGithubIndexPin('https://github.com/o/r/releases/download/v1.2.3/package_x_index.json')).toEqual({
      repo: 'o/r',
      ref: 'v1.2.3',
      kind: 'release'
    });
    expect(parseGithubIndexPin('https://raw.githubusercontent.com/o/r/main/package_x_index.json')).toEqual({
      repo: 'o/r',
      ref: 'main',
      kind: 'raw'
    });
    expect(parseGithubIndexPin('https://espressif.github.io/arduino-esp32/package_esp32_index.json')).toBeNull();
  });
});

describe('Driver-Pack v3 Sync & Integrity Gate (kcomp-avr-v2)', () => {
  it('validates synced pack-core.json, all EN/DE/SQ l10n bundles, lock metadata, and catalog/board bindings', () => {
    const packDir = resolve(process.cwd(), 'src/catalog/packs/kcomp-avr-v2');
    const lockPath = resolve(packDir, 'pack-lock.json');
    expect(existsSync(lockPath), 'Missing pack-lock.json').toBe(true);

    const coreRes = validateDriverPackCore(KCOMP_AVR_V2_PACK);
    expect(coreRes.errors).toEqual([]);
    expect(coreRes.valid).toBe(true);
    expect(KCOMP_AVR_V2_PACK.drivers.length).toBeGreaterThanOrEqual(4);

    const lock = JSON.parse(readFileSync(lockPath, 'utf-8')) as {
      packId: string;
      driverCount: number;
    };
    expect(lock.packId).toBe(KCOMP_AVR_V2_PACK.packId);
    expect(lock.driverCount).toBe(KCOMP_AVR_V2_PACK.drivers.length);

    // Per-file SHA-256 verification lives in the generic "Sync Lock Gate" below.

    for (const locale of ['en', 'de', 'sq']) {
      const l10nPath = resolve(packDir, `pack-l10n.${locale}.json`);
      const l10n = JSON.parse(readFileSync(l10nPath, 'utf-8')) as unknown;
      const l10nRes = validateDriverPackL10n(l10n, KCOMP_AVR_V2_PACK);
      expect(l10nRes.errors, `Invalid pack-l10n.${locale}.json`).toEqual([]);
      expect(l10nRes.valid).toBe(true);
    }

    const validCompIds = new Set<string>([
      'oled_grid',
      ...CATALOG.components.map((c) => c.id),
      ...Object.values(BOARDS).flatMap((b) => b.onboardPeripherals.map((ob) => ob.id))
    ]);
    const avrTimers = new Set(Object.keys(KCOMP_V2_BOARD.mcuResources?.timerPwmPins || {}));

    for (const drv of KCOMP_AVR_V2_PACK.drivers) {
      for (const cid of drv.componentIds) {
        expect(validCompIds.has(cid), `Unknown componentId "${cid}" in ${drv.driverId}`).toBe(true);
      }
      if (drv.targets.includes('atmega328p')) {
        for (const t of [...(drv.mcuResources.timers || []), ...(drv.mcuResources.disablesPwmOnTimers || [])]) {
          expect(avrTimers.has(t), `Unknown AVR timer "${t}" in ${drv.driverId}`).toBe(true);
        }
      }
    }
  });

  it('validates board-v1 external-programmer contract (ATtiny85/USBasp) and keeps server/compile-service/boards.json in sync (#47)', () => {
    const tinyArcMock = {
      schema: 'kcomp-board/1',
      id: 'tiny-arc-buddy',
      name: 'TinyArcBuddy (ATtiny85)',
      shortName: 'TinyArcBuddy',
      badge: 'TAB',
      author: 'Andreas Kucher',
      license: 'PolyForm-Noncommercial-1.0.0',
      mcu: { id: 'attiny85', family: 'avr', adcBits: 10, adcRefV: 5, pinMaxMa: 40 },
      viewBox: { width: 200, height: 140 },
      canvasPlacement: { tx: 400, ty: 150, scale: 1.5 },
      electrical: { logicVoltage: 5, sramBytes: 512, sramBaseOverheadBytes: 64, flashBytes: 8192, usbMaxMa: 500, baseCurrentMa: 25 },
      capabilities: {
        hasPinMux: false,
        hardwareUartCount: 0,
        hasDipSwitches: false,
        hasBreadboard: false,
        hasWirelessSlot: false,
        hasOnboardPeripherals: true,
        supportsExternalModules: false
      },
      powerPinPriority: { GND: [], POWER_5V: [], POWER_3V3: [], RESET: [] },
      i2cHeaderOrder: [],
      i2cHeaders: {},
      dipSwitches: [],
      onboardPeripherals: [
        { id: 'onboard_oled', name: 'OLED 128x64', sram: 136, selftestRole: 'i2c', i2cAddr: '0x3C' }
      ],
      defaultCodeProfile: 'board-driver-cpp',
      supportedCodeProfiles: ['board-driver-cpp'],
      defaultDriverPackId: 'tinyarc-avr-v1',
      flashProfile: {
        protocol: 'external-programmer',
        uploadBaud: 0,
        flashSizeBytes: 8192,
        resetChain: ['manual'],
        acceptedFileExtensions: ['.hex'],
        supportsVerify: false,
        programmerName: 'USBasp (ISP)',
        cliHint: 'avrdude -c usbasp -p t85 -U flash:w:{file}:i'
      },
      pins: {
        PB0: { label: 'PB0 (SDA)', group: 'i2c', mcuExpr: '0', caps: ['I2C_SDA', 'DIGITAL'], x: 50, y: 50 }
      }
    };
    expect(validateBoardJson(tinyArcMock).errors).toEqual([]);
    expect(validateBoardJson(tinyArcMock).valid).toBe(true);

    // Rejects missing author/license and incomplete external-programmer metadata
    const invalidBoard = {
      ...tinyArcMock,
      author: '',
      license: '',
      flashProfile: { ...tinyArcMock.flashProfile, programmerName: '', cliHint: '' }
    };
    const badRes = validateBoardJson(invalidBoard);
    expect(badRes.valid).toBe(false);
    expect(badRes.errors.some((e) => e.includes('author'))).toBe(true);
    expect(badRes.errors.some((e) => e.includes('license'))).toBe(true);
    expect(badRes.errors.some((e) => e.includes('programmerName'))).toBe(true);
    expect(badRes.errors.some((e) => e.includes('cliHint'))).toBe(true);

    // Zero drift between src/boards/*/board.json and server/compile-service/boards.json
    const srvBoards = JSON.parse(
      readFileSync(resolve(process.cwd(), 'server/compile-service/boards.json'), 'utf-8')
    ) as { schema: string; toolchains: Array<{ group: string; core: string }>; boards: Record<string, { fqbn: string; mcu: string }> };
    expect(srvBoards.schema).toBe('kcomp-compile-boards/2');
    expect(srvBoards.toolchains.length).toBeGreaterThanOrEqual(2);
    for (const board of Object.values(BOARDS)) {
      if (!board.compile) continue;
      expect(srvBoards.boards[board.id]?.fqbn).toBe(board.compile.fqbn);
      expect(srvBoards.boards[board.id]?.mcu).toBe(board.mcu.id);
    }
  });
});
