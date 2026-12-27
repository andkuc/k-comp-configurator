// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Zero-Dependency PKZIP Packager (IEEE CRC-32 + Deflate-Raw / Store) & Complete Shield Manufacturing Bundle
import { hasCapability } from '../../../services/capabilities';
import type { BoardProfile, ShieldDocument } from '../../../types';
import { computeShieldCopperPours, type ComputedPourIsland } from '../copper-pour';
import { runShieldPreflightCheck, type PreflightCoachReport } from '../preflight-coach';
import { generateShieldBomCsv, generateShieldCplCsv } from './bom-cpl';
import { generateShieldCncIsolationSvg } from './cnc-svg';
import { createFabFrame, sanitizeFabSlug } from './coords';
import { generateShieldExcellon } from './excellon';
import { generateShieldGerbers } from './gerber';
import { generateShieldIBomHtml } from './ibom';
import { generateShieldPaperTemplateSvg } from './paper-template';

export interface ZipInputEntry {
  readonly path: string;
  readonly data: string | Uint8Array;
}

export interface ManufacturingBundleOptions {
  readonly projectName?: string;
  readonly includeCncSvg?: boolean;
  readonly mirrorBottomCnc?: boolean;
  readonly compress?: boolean;
  readonly cachedIslands?: ReadonlyArray<ComputedPourIsland>;
  readonly cachedPreflight?: PreflightCoachReport | null;
}

export interface ManufacturingBundleResult {
  readonly filename: string;
  readonly slug: string;
  readonly files: ReadonlyArray<ZipInputEntry>;
  readonly zipBytes: Uint8Array;
  readonly fileCount: number;
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

async function readStreamAll(readable: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

async function tryDeflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (!hasCapability('compression')) return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    // Consume readable stream concurrently to avoid Web Streams backpressure deadlock on >16 KB payloads
    const readPromise = readStreamAll(cs.readable);
    const writePromise = writer.write(new Uint8Array(input)).then(() => writer.close());
    const [compressed] = await Promise.all([readPromise, writePromise]);
    return compressed;
  } catch {
    return null;
  }
}

function writeU16(view: DataView, off: number, val: number): void {
  view.setUint16(off, val & 0xffff, true);
}

function writeU32(view: DataView, off: number, val: number): void {
  view.setUint32(off, val >>> 0, true);
}

/**
 * Builds a standards-compliant PKZIP archive (UTF-8 filenames, CRC-32, DEFLATE via
 * Web CompressionStream with automatic STORE fallback). Zero external dependencies.
 */
export async function buildZipArchive(
  entries: ReadonlyArray<ZipInputEntry>,
  opts: { compress?: boolean } = {}
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const useDeflate = opts.compress !== false;
  // Deterministic DOS timestamp (2026-01-01 00:00:00) for reproducible golden archives
  const dosTime = 0x0000;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  interface PreparedEntry {
    nameBytes: Uint8Array;
    rawLen: number;
    payload: Uint8Array;
    method: number;
    crc: number;
    localOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  let localTotal = 0;
  let centralTotal = 0;

  for (const e of entries) {
    const cleanPath = e.path.replace(/^\/+/, '').replaceAll('\\', '/');
    const nameBytes = enc.encode(cleanPath);
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const crc = crc32(raw);

    let payload = raw;
    let method = 0; // STORE
    if (useDeflate && raw.length >= 64) {
      const deflated = await tryDeflateRaw(raw);
      if (deflated && deflated.length < raw.length) {
        payload = deflated;
        method = 8; // DEFLATE
      }
    }

    const localOffset = localTotal;
    localTotal += 30 + nameBytes.length + payload.length;
    centralTotal += 46 + nameBytes.length;

    prepared.push({
      nameBytes,
      rawLen: raw.length,
      payload,
      method,
      crc,
      localOffset
    });
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let pos = 0;

  // 1. Local file headers + file data
  for (const p of prepared) {
    writeU32(view, pos, 0x04034b50); // Local header signature
    writeU16(view, pos + 4, 20); // Version needed (2.0)
    writeU16(view, pos + 6, 0x0800); // UTF-8 filename flag
    writeU16(view, pos + 8, p.method);
    writeU16(view, pos + 10, dosTime);
    writeU16(view, pos + 12, dosDate);
    writeU32(view, pos + 14, p.crc);
    writeU32(view, pos + 18, p.payload.length);
    writeU32(view, pos + 22, p.rawLen);
    writeU16(view, pos + 26, p.nameBytes.length);
    writeU16(view, pos + 28, 0); // Extra length
    out.set(p.nameBytes, pos + 30);
    pos += 30 + p.nameBytes.length;
    out.set(p.payload, pos);
    pos += p.payload.length;
  }

  // 2. Central directory records
  const centralStart = pos;
  for (const p of prepared) {
    writeU32(view, pos, 0x02014b50); // Central directory signature
    writeU16(view, pos + 4, 20); // Version made by
    writeU16(view, pos + 6, 20); // Version needed
    writeU16(view, pos + 8, 0x0800); // UTF-8 flag
    writeU16(view, pos + 10, p.method);
    writeU16(view, pos + 12, dosTime);
    writeU16(view, pos + 14, dosDate);
    writeU32(view, pos + 16, p.crc);
    writeU32(view, pos + 20, p.payload.length);
    writeU32(view, pos + 24, p.rawLen);
    writeU16(view, pos + 28, p.nameBytes.length);
    writeU16(view, pos + 30, 0); // Extra length
    writeU16(view, pos + 32, 0); // Comment length
    writeU16(view, pos + 34, 0); // Disk start
    writeU16(view, pos + 36, 0); // Internal attrs
    writeU32(view, pos + 38, 0); // External attrs
    writeU32(view, pos + 42, p.localOffset);
    out.set(p.nameBytes, pos + 46);
    pos += 46 + p.nameBytes.length;
  }

  // 3. End of Central Directory (EOCD)
  writeU32(view, pos, 0x06054b50);
  writeU16(view, pos + 4, 0);
  writeU16(view, pos + 6, 0);
  writeU16(view, pos + 8, prepared.length);
  writeU16(view, pos + 10, prepared.length);
  writeU32(view, pos + 12, centralTotal);
  writeU32(view, pos + 16, centralStart);
  writeU16(view, pos + 20, 0);

  return out;
}

/**
 * Generates all manufacturing & lab files (7-layer Gerber RS-274X, PTH/NPTH Excellon,
 * BOM/CPL CSV, interactive offline iBOM HTML, calibrated 1:1 Paper Test-Fit SVG,
 * optional CNC Isolation SVGs, and README checklist).
 */
export function buildShieldManufacturingFiles(
  doc: ShieldDocument,
  board: BoardProfile,
  opts: ManufacturingBundleOptions = {}
): { slug: string; files: ZipInputEntry[] } {
  const projectName = (opts.projectName || `${board.shortName} Shield`).trim();
  const slug = sanitizeFabSlug(projectName);
  const frame = createFabFrame(doc);
  const pours = opts.cachedIslands && opts.cachedPreflight ? null : computeShieldCopperPours(doc, board);
  const islands = opts.cachedIslands ?? pours?.islands ?? [];
  const preflight = opts.cachedPreflight ?? runShieldPreflightCheck(doc, board, { pours });

  const gerbers = generateShieldGerbers(doc, board, islands);
  const drills = generateShieldExcellon(doc);
  const bomCsv = generateShieldBomCsv(doc);
  const cplCsv = generateShieldCplCsv(doc);
  const ibomHtml = generateShieldIBomHtml(doc, board, projectName);
  const paperSvg = generateShieldPaperTemplateSvg(doc, board, projectName);

  const readme = [
    `K-Comp Configurator — 2-Layer Plug-In Shield Manufacturing Package`,
    `==================================================================`,
    `Project:       ${projectName}`,
    `Base Board:    ${board.name} (${board.id})`,
    `Shield Preset: ${doc.outline.presetId} (${doc.outline.topology})`,
    `Dimensions:    ${frame.widthMm.toFixed(2)} x ${frame.heightMm.toFixed(2)} mm (${(doc.outline.thicknessUm / 1000).toFixed(1)} mm FR4, ${doc.rules.copperWeightOz} oz Cu)`,
    `Fab Profile:   ${doc.rules.profileId}`,
    `Drills:        ${drills.pthHoleCount} PTH + ${drills.npthHoleCount} NPTH`,
    `Pre-Flight:    ${preflight.status.toUpperCase()} (${preflight.errorCount} errors, ${preflight.warningCount} warnings)`,
    `Summary:       ${preflight.coachSummary}`,
    ``,
    `Contents:`,
    `  gerber/    RS-274X (%FSLAX46Y46*%, mm) — F_Cu, B_Cu, F_Mask, B_Mask, F_SilkS, B_SilkS, Edge_Cuts`,
    `  drill/     Excellon (METRIC,TZ) — PTH.drl & NPTH.drl (same bottom-left origin as Gerber)`,
    `  assembly/  BOM.csv, CPL.csv & offline interactive iBOM.html soldering helper`,
    `  lab/       Calibrated 1:1 Paper Test-Fit SVG (print at 100% & check 50 mm rulers first!) + CNC Isolation SVGs`,
    ``
  ].join('\n');

  const files: ZipInputEntry[] = [
    { path: `gerber/${slug}-F_Cu.gtl`, data: gerbers.fCu },
    { path: `gerber/${slug}-B_Cu.gbl`, data: gerbers.bCu },
    { path: `gerber/${slug}-F_Mask.gts`, data: gerbers.fMask },
    { path: `gerber/${slug}-B_Mask.gbs`, data: gerbers.bMask },
    { path: `gerber/${slug}-F_SilkS.gto`, data: gerbers.fSilkS },
    { path: `gerber/${slug}-B_SilkS.gbo`, data: gerbers.bSilkS },
    { path: `gerber/${slug}-Edge_Cuts.gm1`, data: gerbers.edgeCuts },
    { path: `drill/${slug}-PTH.drl`, data: drills.pth },
    { path: `drill/${slug}-NPTH.drl`, data: drills.npth },
    { path: `assembly/${slug}-BOM.csv`, data: bomCsv },
    { path: `assembly/${slug}-CPL.csv`, data: cplCsv },
    { path: `assembly/${slug}-iBOM.html`, data: ibomHtml },
    { path: `lab/${slug}-Paper-1to1-TestFit.svg`, data: paperSvg },
    { path: 'README-MANUFACTURING.txt', data: readme }
  ];

  if (opts.includeCncSvg !== false) {
    files.push(
      {
        path: `lab/${slug}-CNC-F_Cu-isolation.svg`,
        data: generateShieldCncIsolationSvg(doc, board, 'F.Cu', { cachedIslands: islands })
      },
      {
        path: `lab/${slug}-CNC-B_Cu-isolation.svg`,
        data: generateShieldCncIsolationSvg(doc, board, 'B.Cu', {
          cachedIslands: islands,
          mirrorX: opts.mirrorBottomCnc ?? true
        })
      }
    );
  }

  return { slug, files };
}

/** One-click client-side manufacturing ZIP builder (100% serverless, zero external dependencies). */
export async function buildShieldManufacturingZip(
  doc: ShieldDocument,
  board: BoardProfile,
  opts: ManufacturingBundleOptions = {}
): Promise<ManufacturingBundleResult> {
  const { slug, files } = buildShieldManufacturingFiles(doc, board, opts);
  const zipBytes = await buildZipArchive(files, { compress: opts.compress });
  return {
    filename: `${slug}-manufacturing.zip`,
    slug,
    files,
    zipBytes,
    fileCount: files.length
  };
}
