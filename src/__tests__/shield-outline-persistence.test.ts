// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #113: Loading a Project Keeps the Shield Outline Mode & Rectangle-Outline Settings
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { PROJECT_SCHEMA_ID, validateProjectDocument } from '../core/document';
import { performRedo, performUndo, pushUndoState } from '../core/persistence';
import {
  computeFullBoardOutlineRectUm,
  convertOutlineToCustomEdgeCuts,
  createShieldFromBoard,
  getEditableBaseRectUm,
  rebuildShieldOutlineFromRect,
  resolveEffectiveOutline,
  restoreParametricOutline,
  withoutCustomOutlineGraphics
} from '../core/shield';
import { sanitizeShieldDocument } from '../core/shield-summary';
import { state } from '../core/state';
import { initI18n } from '../i18n';
import { projectStore } from '../store';
import type { PointUm, ShieldBoardOutline, ShieldDocument, ShieldGraphicItem } from '../types';

const KCOMP = BOARDS['kcomp-v2'];

const rectPoly = (x0: number, y0: number, x1: number, y1: number): PointUm[] => [
  { xUm: x0, yUm: y0 },
  { xUm: x1, yUm: y0 },
  { xUm: x1, yUm: y1 },
  { xUm: x0, yUm: y1 }
];

function edgeLoop(id: string, poly: PointUm[]): ShieldGraphicItem {
  return { id, layer: 'Edge.Cuts', kind: 'polygon', xUm: poly[0].xUm, yUm: poly[0].yUm, strokeWidthUm: 150, closed: true, points: poly };
}

/** Synthetic Edge.Cuts loops written by `convertOutlineToCustomEdgeCuts`. */
const frozenGraphics = (doc: ShieldDocument) => doc.graphics.filter((g) => g.id === 'edge_outer_outline' || g.id.startsWith('edge_auto_cutout_'));

/** Loads a shield the way autosave restore, file import and `#cfg=` links do: JSON round trip through `validateProjectDocument`. */
function loadShield(shield: ShieldDocument): ShieldDocument {
  const raw: unknown = JSON.parse(JSON.stringify({ schema: PROJECT_SCHEMA_ID, nodes: [{ id: 'node_main', boardId: shield.boardId, shield }] }));
  const loaded = validateProjectDocument(raw).nodes[0].shield;
  if (!loaded) throw new Error('shield dropped by validateProjectDocument');
  return loaded;
}

/** `full-cutout` preset with one user-drawn cutout loop (90–100 × 10–20 mm). */
function presetWithUserCut(): ShieldDocument {
  const base = createShieldFromBoard(KCOMP, 'full-cutout');
  return { ...base, graphics: [...base.graphics, edgeLoop('user_cut', rectPoly(90000, 10000, 100000, 20000))] };
}

/** *Fit to Baseboard* on K-Comp V2 with optional ignored keep-out zones / auto-cutouts off. */
function fitDoc(opts?: { readonly ignoredCutoutZoneIds?: ReadonlyArray<string>; readonly autoCutoutKeepOuts?: boolean }): ShieldDocument {
  const base = createShieldFromBoard(KCOMP, 'full-cutout');
  return rebuildShieldOutlineFromRect(base, KCOMP, computeFullBoardOutlineRectUm(base, KCOMP), opts);
}

/** The next outline action (toggle zone, radius change, resize) rebuilds from the editable base rect. */
const nextOutlineAction = (doc: ShieldDocument): ShieldBoardOutline =>
  rebuildShieldOutlineFromRect(doc, KCOMP, getEditableBaseRectUm(doc.outline)).outline;

describe('#113 Loading a project keeps the Shield outline settings', () => {
  it('keeps the custom Edge.Cuts mode, its frozen loops and the effective outline through validateProjectDocument', () => {
    const cases: Array<[string, ShieldDocument]> = [
      ['full-cutout', convertOutlineToCustomEdgeCuts(presetWithUserCut())],
      ['fit without OLED_DISPLAY', convertOutlineToCustomEdgeCuts(fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'] }))],
      ['fit with auto-cutouts off', convertOutlineToCustomEdgeCuts(fitDoc({ autoCutoutKeepOuts: false }))]
    ];
    for (const [label, doc] of cases) {
      expect(doc.outline.mode, label).toBe('custom-edge-cuts');
      expect(frozenGraphics(doc).length, label).toBeGreaterThan(0);
      const loaded = loadShield(doc);
      expect(loaded.outline, label).toEqual(doc.outline);
      expect(loaded.graphics, label).toEqual(doc.graphics);
      const eff = resolveEffectiveOutline(loaded);
      expect(eff.mode, label).toBe('custom-edge-cuts');
      expect(eff.outline, label).toEqual(resolveEffectiveOutline(doc).outline);
      // Leaving custom mode after loading rebuilds the same parametric outline as before saving (#110)
      expect(restoreParametricOutline(loaded, KCOMP).outline, label).toEqual(restoreParametricOutline(doc, KCOMP).outline);
    }
  });

  it('keeps baseRectUm, the ignored zones and the auto flag of rectangle outlines, so the next outline action keeps them', () => {
    const fit = fitDoc();
    const ignored = fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'] });
    const autoOff = fitDoc({ autoCutoutKeepOuts: false });
    // The settings change the outline, so losing them is visible
    expect(ignored.outline.cutouts).not.toEqual(fit.outline.cutouts);
    expect(autoOff.outline.cutouts).toEqual([]);
    expect(fit.outline.cutouts.length).toBeGreaterThan(0);

    for (const [label, doc] of [['fit', fit], ['ignored', ignored], ['auto off', autoOff]] as const) {
      const loaded = loadShield(doc);
      expect(loaded.outline, label).toEqual(doc.outline);
      expect(loaded.outline.baseRectUm, label).toEqual(doc.outline.baseRectUm);
      expect(nextOutlineAction(loaded), label).toEqual(nextOutlineAction(doc));
      expect(nextOutlineAction(loaded).cutouts, label).toEqual(doc.outline.cutouts);
    }
    expect(loadShield(ignored).outline.ignoredCutoutZoneIds).toEqual(['OLED_DISPLAY']);
    expect(loadShield(autoOff).outline.autoCutoutKeepOuts).toBe(false);
  });

  it('drops invalid outline values and keeps only the valid ones', () => {
    const doc = fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'] });
    const rect = doc.outline.baseRectUm!;
    const load = (outline: Record<string, unknown>) => {
      const loaded = sanitizeShieldDocument({ ...doc, outline: { ...doc.outline, ...outline } });
      if (!loaded) throw new Error('shield rejected');
      return loaded.outline;
    };

    expect(load({ mode: 'custom-edge-cuts' }).mode).toBe('custom-edge-cuts');
    expect(load({ mode: 'parametric' }).mode).toBe('parametric');
    for (const mode of ['freeform', 'CUSTOM-EDGE-CUTS', 42, true, null, {}]) {
      expect(load({ mode }), String(mode)).not.toHaveProperty('mode');
    }

    expect(load({ baseRectUm: { ...rect, maxX: rect.maxX + 0.4 } }).baseRectUm).toEqual(rect);
    expect(load({ baseRectUm: { ...rect, extra: 1 } }).baseRectUm).toEqual(rect);
    const badRects: unknown[] = [
      { ...rect, maxY: undefined },
      { minX: rect.minX, minY: rect.minY, maxX: rect.maxX },
      { ...rect, minX: '0' },
      { ...rect, maxX: Number.NaN },
      { ...rect, maxY: Number.POSITIVE_INFINITY },
      { ...rect, minY: null },
      [rect.minX, rect.minY, rect.maxX, rect.maxY],
      null,
      'rect'
    ];
    for (const baseRectUm of badRects) {
      expect(load({ baseRectUm }), JSON.stringify(baseRectUm)).not.toHaveProperty('baseRectUm');
    }

    expect(load({ ignoredCutoutZoneIds: [] }).ignoredCutoutZoneIds).toEqual([]);
    expect(load({ ignoredCutoutZoneIds: ['OLED_DISPLAY', 7, null, { id: 'X' }, 'WIRELESS_SLOT'] }).ignoredCutoutZoneIds).toEqual([
      'OLED_DISPLAY',
      'WIRELESS_SLOT'
    ]);
    for (const ignoredCutoutZoneIds of ['OLED_DISPLAY', { 0: 'OLED_DISPLAY' }, 3, null]) {
      expect(load({ ignoredCutoutZoneIds }), JSON.stringify(ignoredCutoutZoneIds)).not.toHaveProperty('ignoredCutoutZoneIds');
    }

    expect(load({ autoCutoutKeepOuts: false }).autoCutoutKeepOuts).toBe(false);
    expect(load({ autoCutoutKeepOuts: true }).autoCutoutKeepOuts).toBe(true);
    for (const autoCutoutKeepOuts of ['false', 0, 1, null, []]) {
      expect(load({ autoCutoutKeepOuts }), JSON.stringify(autoCutoutKeepOuts)).not.toHaveProperty('autoCutoutKeepOuts');
    }
  });

  it('cleans stale frozen loops from a parametric document on load and gives the board back', () => {
    const custom = convertOutlineToCustomEdgeCuts(presetWithUserCut());
    // A project re-saved before #113 (mode lost, frozen loops kept) and one with an explicit parametric mode
    const stale: ShieldDocument[] = [
      { ...custom, outline: { ...custom.outline, mode: undefined } },
      { ...custom, outline: { ...custom.outline, mode: 'parametric' } }
    ];
    const preset = presetWithUserCut();
    for (const doc of stale) {
      const label = String(doc.outline.mode);
      expect(frozenGraphics(doc).length, label).toBeGreaterThan(0);
      const loaded = loadShield(doc);
      expect(frozenGraphics(loaded), label).toEqual([]);
      expect(loaded.graphics, label).toEqual(withoutCustomOutlineGraphics(doc).graphics);
      expect(loaded.graphics.map((g) => g.id), label).toEqual(['user_cut']);
      const eff = resolveEffectiveOutline(loaded);
      expect(eff.mode, label).toBe('parametric');
      expect(eff.userCutoutPolygons, label).toHaveLength(1);
      // Same board as the preset with the user cutout (an explicit `mode: 'parametric'` is kept)
      expect({ ...eff.outline, mode: 'parametric' }, label).toEqual({ ...resolveEffectiveOutline(preset).outline, mode: 'parametric' });
    }
    // Parametric documents without frozen loops keep their graphics as they are
    expect(loadShield(preset).graphics).toEqual(preset.graphics);
  });
});

describe('#113 Project-level undo/redo keeps the Shield outline settings', () => {
  beforeEach(() => {
    initI18n();
    const board = setActiveBoard('kcomp-v2');
    state.boardId = board.id;
    state.codeProfile = board.defaultCodeProfile;
    state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
    state.catalog = CATALOG;
    state.active = [];
    state.codeBlocks = [];
    state.undoStack = [];
    state.redoStack = [];
    state.shield = null;
    projectStore.reset();
  });

  it('restores the custom-mode and the rectangle-outline documents via restoreSnapshot', async () => {
    const custom = convertOutlineToCustomEdgeCuts(presetWithUserCut());
    const ignored = fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'], autoCutoutKeepOuts: true });
    const autoOff = fitDoc({ autoCutoutKeepOuts: false });

    state.shield = custom;
    pushUndoState();
    state.shield = ignored;
    pushUndoState();
    state.shield = autoOff;

    await performUndo();
    expect(state.shield?.outline).toEqual(ignored.outline);
    await performUndo();
    expect(state.shield?.outline).toEqual(custom.outline);
    expect(state.shield?.graphics).toEqual(custom.graphics);
    await performRedo();
    expect(state.shield?.outline).toEqual(ignored.outline);
    await performRedo();
    expect(state.shield?.outline).toEqual(autoOff.outline);
  });
});
