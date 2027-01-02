// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Verification of Board Mechanical CAD Specs, Shield Presets & 3D Enclosure Seams (Pre-v0.5.0-a)
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { validateBoardJson } from '../boards/board-validator';
import type { MechanicalHeaderSpec } from '../types';

function headerPinX(hdr: MechanicalHeaderSpec, index: number): number {
  const rad = (hdr.orientationDeg * Math.PI) / 180;
  return hdr.xMm + Math.round(Math.cos(rad)) * index * hdr.pitchMm;
}

describe('Board Mechanical CAD Geometry & Shield Presets (Pre-v0.5.0-a)', () => {
  it('validates mechanical contracts across all registered boards', () => {
    for (const board of Object.values(BOARDS)) {
      const res = validateBoardJson(board);
      expect(res.errors, `Board ${board.id} validation failed`).toEqual([]);
      expect(res.valid).toBe(true);
      expect(board.mechanical).toBeDefined();
      expect(board.mechanical!.pcbThicknessMm).toBe(1.6);
    }
  });

  it('matches verified K-CompV2.brd Eagle CAD geometry (135x100mm, 6 M3 holes, 4 headers on 2.54mm grid)', () => {
    const mech = BOARDS['kcomp-v2'].mechanical!;
    expect(mech.widthMm).toBe(135);
    expect(mech.heightMm).toBe(100);
    expect(mech.supportsShield).toBe(true);
    expect(mech.defaultShieldTopology).toBe('top-shield');
    expect(mech.mountingHoles).toHaveLength(6);
    expect(mech.mountingHoles.every((h) => h.drillMm === 3.2 && h.plated === false)).toBe(true);

    const byId = new Map(mech.headers.map((h) => [h.id, h]));
    const ioH = byId.get('HDR_IO_H')!;
    const ioL = byId.get('HDR_IO_L')!;
    const pwr = byId.get('HDR_POWER')!;
    const ana = byId.get('HDR_ANALOG')!;
    expect([ioH, ioL, pwr, ana].every(Boolean)).toBe(true);

    // Exact 48.26 mm (1900 mil) vertical row spacing between top and bottom headers
    expect(pwr.yMm - ioH.yMm).toBeCloseTo(48.26, 3);
    expect(ana.yMm - ioL.yMm).toBeCloseTo(48.26, 3);

    // Exact 5.08 mm (200 mil = 2 * 2.54 mm) gap between D8..D7 and PWR_VIN..A0
    const d8X = headerPinX(ioH, ioH.pinCount - 1);
    const d7X = headerPinX(ioL, 0);
    expect(d7X - d8X).toBeCloseTo(5.08, 3);

    const vinX = headerPinX(pwr, pwr.pinCount - 1);
    const a0X = headerPinX(ana, 0);
    expect(a0X - vinX).toBeCloseTo(5.08, 3);

    // Every header pin sits on an exact 2.54 mm integer X-grid
    for (const hdr of [ioH, ioL, pwr, ana]) {
      expect(hdr.boardConnectorKind).toBe('female-up');
      for (let i = 0; i < hdr.pinCount; i++) {
        const x = headerPinX(hdr, i);
        expect(Math.abs(x / 2.54 - Math.round(x / 2.54))).toBeLessThan(1e-6);
      }
    }

    // Compact header shield preset leaves tall/interactive west & east peripherals unobstructed
    const compact = mech.shieldPresets?.find((p) => p.id === 'compact-header');
    expect(compact).toBeDefined();
    expect(compact!.includeHeaderIds).toEqual(['HDR_IO_H', 'HDR_IO_L', 'HDR_POWER', 'HDR_ANALOG']);
    const xs = compact!.outlinePolygonMm.map(([x]) => x);
    const ys = compact!.outlinePolygonMm.map(([, y]) => y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const clearZones = ['DC_JACK', 'REGULATORS_TO220', 'USB_B', 'BREADBOARD', 'OLED_DISPLAY', 'WIRELESS_SLOT'];
    for (const zid of clearZones) {
      const z = mech.keepOutZones?.find((k) => k.id === zid);
      expect(z, `Missing keepOutZone ${zid}`).toBeDefined();
      const overlaps =
        minX < z!.xMm + z!.widthMm &&
        maxX > z!.xMm &&
        minY < z!.yMm + z!.heightMm &&
        maxY > z!.yMm;
      expect(overlaps, `compact-header preset must not overlap ${zid}`).toBe(false);
    }
  });

  it('matches official Espressif ESP32-S3-DevKitC-1 geometry (25.4x69mm, 22.86mm spacing, wing-carrier preset)', () => {
    const mech = BOARDS['esp32-s3-devkit'].mechanical!;
    expect(mech.widthMm).toBe(25.4);
    expect(mech.heightMm).toBe(69);
    expect(mech.supportsShield).toBe(true);
    expect(mech.defaultShieldTopology).toBe('wing-carrier');
    expect(mech.mountingHoles).toEqual([]);

    const j1 = mech.headers.find((h) => h.id === 'J1')!;
    const j3 = mech.headers.find((h) => h.id === 'J3')!;
    expect(j3.xMm - j1.xMm).toBeCloseTo(22.86, 3);
    expect(j1.boardConnectorKind).toBe('male-down');
    expect(j3.boardConnectorKind).toBe('male-down');

    const wing = mech.shieldPresets?.find((p) => p.id === 'wing-carrier-70x76');
    expect(wing).toBeDefined();
    expect(wing!.extraMountingHoles).toHaveLength(4);
    expect(mech.enclosureFeatures?.some((f) => f.kind === 'rf-keepout')).toBe(true);
  });

  it('marks TinyArcBuddy as non-shield board while preserving 3D enclosure features', () => {
    const mech = BOARDS['tinyarcbuddy'].mechanical!;
    expect(mech.supportsShield).toBe(false);
    expect(mech.headers).toEqual([]);
    expect(mech.enclosureFeatures?.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects invalid mechanical preset references in validateBoardJson()', () => {
    const board = BOARDS['kcomp-v2'];
    const [preset, ...others] = board.mechanical!.shieldPresets!;
    const shieldPresets = [{ ...preset, includeHeaderIds: [...preset.includeHeaderIds, 'NON_EXISTENT_HDR'] }, ...others];
    const res = validateBoardJson({ ...board, mechanical: { ...board.mechanical, shieldPresets } });
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes('NON_EXISTENT_HDR'))).toBe(true);
  });
});
