// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Automated Repository Data, Board Profile, SVG & Locale Integrity Suite
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, KCOMP_V2_BOARD } from '../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  listDriverPacks,
  validateDriverPackCore,
  validateDriverPackL10n
} from '../catalog';
import { LIBRARY_API } from '../catalog/library-api-data';
import { COMPONENT_GUIDES } from '../catalog/component-guide-data';
import { APP_VERSION, ASSET_VERSION } from '../core/constants';
import en from '../i18n/en';
import de from '../i18n/de';
import sq from '../i18n/sq';

const PUBLIC_DIR = resolve(process.cwd(), 'public');

const SVG_XSS_CHECKS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'SVG <filter> element', pattern: /<\s*filter\b/i },
  { label: 'policy-forbidden term (Arduino/SPI)', pattern: /\b(?:Arduino|SPI)\b/i },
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
  it('every external component has an existing Inkscape-safe SVG (zero <filter>, zero Arduino/SPI), valid viewBox & pinAnchors', () => {
    expect(CATALOG.components.length).toBeGreaterThanOrEqual(43);
    const packCompIds = new Set(KCOMP_AVR_V2_PACK.drivers.flatMap((d) => d.componentIds));
    const packEnL10n = JSON.parse(
      readFileSync(resolve(process.cwd(), 'src/catalog/packs/kcomp-avr-v2/pack-l10n.en.json'), 'utf-8')
    ) as { physics?: Record<string, unknown> };
    const packPhysicsIds = new Set(Object.keys(packEnL10n.physics || {}));

    for (const comp of CATALOG.components) {
      expect(comp.id).toBeTruthy();
      expect(comp.svgFile).toMatch(/^assets\/components\/.+\.svg$/);

      const svgPath = resolve(PUBLIC_DIR, comp.svgFile);
      expect(existsSync(svgPath), `Missing SVG file: ${comp.svgFile}`).toBe(true);

      const svgRaw = readFileSync(svgPath, 'utf-8');
      assertSafeSvg(svgRaw, comp.svgFile);

      expect(Array.isArray(comp.viewBox)).toBe(true);
      expect((comp.viewBox as number[]).length).toBe(2);

      if (!comp.onboardWirelessSlot && comp.pins.length > 0) {
        for (const p of comp.pins) {
          const anchor = (comp.pinAnchors as Record<string, any>)?.[p.id];
          expect(anchor, `Missing pinAnchor for ${comp.id}.${p.id}`).toBeDefined();
        }
      }

      // Every external component is covered by EITHER the DriverPack SSOT OR the slim non-K-Comp fallback (zero overlap!)
      const hasGuide = packPhysicsIds.has(comp.id) || Boolean(COMPONENT_GUIDES[comp.id]);
      const hasApi = packCompIds.has(comp.id) || Boolean(LIBRARY_API[comp.id]);
      expect(hasGuide, `Missing physics/component guide for ${comp.id}`).toBe(true);
      expect(hasApi, `Missing DriverPack or fallback API entry for ${comp.id}`).toBe(true);
    }

    // Zero redundant K-Comp v2 duplicates lingering in slim fallback datasets
    for (const key of Object.keys(LIBRARY_API)) {
      expect(packCompIds.has(key), `Redundant duplicate "${key}" in library-api-data.ts (already in DriverPack)`).toBe(false);
    }
    for (const key of Object.keys(COMPONENT_GUIDES)) {
      expect(packPhysicsIds.has(key), `Redundant duplicate "${key}" in component-guide-data.ts (already in DriverPack)`).toBe(false);
    }
  });

  it('enforces SVG XSS security (<script>, on*=, javascript:) across all public/assets SVGs', () => {
    // Self-check that the scanner reliably catches malicious SVG payloads
    expect(findSvgSecurityIssues('<svg><script>alert(1)</script></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg onload="alert(1)"></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg><a href="javascript:alert(1)">x</a></svg>').length).toBeGreaterThan(0);
    expect(findSvgSecurityIssues('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')).toEqual([]);

    const allSvgs = walkFilesByExt(resolve(PUBLIC_DIR, 'assets'), ['.svg']);
    expect(allSvgs.length).toBeGreaterThanOrEqual(50);
    for (const svgPath of allSvgs) {
      const rel = relative(process.cwd(), svgPath).replaceAll('\\', '/');
      assertSafeSvg(readFileSync(svgPath, 'utf-8'), rel);
    }
  });
});

describe('Board Profiles & Mechanical Geometry Integrity', () => {
  it('every registered board has an existing Inkscape-safe PCB SVG, valid pin references & mechanical spec in mm', () => {
    const boards = Object.values(BOARDS);
    expect(boards.length).toBeGreaterThanOrEqual(2);

    for (const b of boards) {
      const svgPath = resolve(PUBLIC_DIR, b.svgAsset);
      expect(existsSync(svgPath), `Missing board SVG: ${b.svgAsset}`).toBe(true);
      const svgRaw = readFileSync(svgPath, 'utf-8');
      assertSafeSvg(svgRaw, b.svgAsset);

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

  it('keeps K-Comp V2 SVG visible pins (.kcomp-pin) and hit targets (.kcomp-pin-hit) 1:1 synced with pinmap.ts on integer grid', () => {
    const svgRaw = readFileSync(resolve(PUBLIC_DIR, KCOMP_V2_BOARD.svgAsset), 'utf-8');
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
  });

  it('all presets reference valid boards, components, and pin overrides', () => {
    const compIds = new Set(CATALOG.components.map((c) => c.id));
    for (const preset of CATALOG.presets) {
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
          ...(ob.codeFull?.includes || []),
          ...(ob.codePaged?.includes || [])
        ];
        for (const inc of allIncs) {
          const m = inc.match(/<(kcomp_[A-Za-z0-9_]+\.h)>/);
          if (m) {
            expect(validPackHeaders.has(m[1]), `Unknown onboard header "${m[1]}" in ${board.id}.${ob.id}`).toBe(true);
          }
        }
      }
    }

    for (const [key, entry] of Object.entries(LIBRARY_API)) {
      const m = entry.header.match(/^(kcomp_[A-Za-z0-9_]+\.h)/);
      if (m) {
        expect(validPackHeaders.has(m[1]), `Unknown LIBRARY_API header "${m[1]}" for ${key}`).toBe(true);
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

    // #45 SSOT guard: pack-backed external components and K-Comp V2 onboards must not duplicate codeTemplates in components.json / pinmap.ts
    const kcompAvrPack = packs.find((p) => p.packId === 'kcomp-avr-v2');
    expect(kcompAvrPack).toBeDefined();
    const packCompIds = new Set(kcompAvrPack!.drivers.flatMap((d) => d.componentIds));
    for (const comp of CATALOG.components) {
      if (packCompIds.has(comp.id)) {
        expect(comp.code, `Pack-backed component "${comp.id}" must not carry duplicate components.json.code`).toBeUndefined();
      }
    }
    const kcompV2 = BOARDS['kcomp-v2'];
    for (const ob of kcompV2.onboardPeripherals) {
      if (packCompIds.has(ob.id)) {
        expect(ob.code, `K-Comp V2 onboard "${ob.id}" must not carry duplicate pinmap.ts code`).toBeUndefined();
        expect(ob.codeFull, `K-Comp V2 onboard "${ob.id}" must not carry duplicate pinmap.ts codeFull`).toBeUndefined();
        expect(ob.codePaged, `K-Comp V2 onboard "${ob.id}" must not carry duplicate pinmap.ts codePaged`).toBeUndefined();
      }
    }
  });

  it('retires legacy manifest/scraper files, enforces zero runtime GitHub API calls & injects version from package.json', () => {
    expect(existsSync(resolve(process.cwd(), 'src/catalog/kcomp-manifest.json'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/catalog/manifest.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/core/docs-discovery.ts'))).toBe(false);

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

describe('Driver-Pack v3 Sync & Integrity Gate (kcomp-avr-v2)', () => {
  it('validates synced pack-core.json, all EN/DE/SQ l10n bundles, SHA-256 lock hashes, and catalog/board bindings', () => {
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
      files: Record<string, { bytes: number; sha256: string }>;
    };
    expect(lock.packId).toBe(KCOMP_AVR_V2_PACK.packId);
    expect(lock.driverCount).toBe(KCOMP_AVR_V2_PACK.drivers.length);

    for (const [fname, meta] of Object.entries(lock.files)) {
      const fpath = resolve(packDir, fname);
      expect(existsSync(fpath), `Missing locked pack file ${fname}`).toBe(true);
      const raw = readFileSync(fpath, 'utf-8');
      const actualHash = createHash('sha256').update(raw, 'utf8').digest('hex');
      expect(actualHash, `SHA-256 drift in ${fname}`).toBe(meta.sha256);
    }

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
});
