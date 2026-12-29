// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Tests for #113: Loading a Project Keeps the Shield Outline Mode & Rectangle-Outline Settings
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { readProject } from '../core/format/project-format';
import {
  computeFullBoardOutlineRectUm,
  convertOutlineToCustomEdgeCuts,
  createShieldFromBoard,
  getEditableBaseRectUm,
  rebuildShieldOutlineFromRect,
  resolveEffectiveOutline,
  restoreParametricOutline
} from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore } from '../store';
import { changeProject, performRedo, performUndo } from '../store/project';
import type { PointUm, ShieldBoardOutline, ShieldDocument, ShieldGraphicItem } from '../types';
import { complaintAbout, projectFile, viaJson } from './helpers/project-file';
import { state, useBoard } from './helpers/project-state';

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

/** Loads a shield the way autosave restore, file import and `#cfg=` links do: JSON round trip through `readProject`. */
function loadShield(shield: ShieldDocument): ShieldDocument {
  const loaded = readProject(viaJson(projectFile({ boardId: shield.boardId, shield }))).nodes[0].shield;
  if (!loaded) throw new Error('the file lost its Shield');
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
  it('keeps the custom Edge.Cuts mode, its frozen loops and the effective outline after saving and loading', () => {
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

  it('keeps valid outline values as they are and refuses the others, with their place', () => {
    const doc = fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'] });
    const rect = doc.outline.baseRectUm!;
    const withOutline = (outline: Record<string, unknown>) => ({ ...doc, outline: { ...doc.outline, ...outline } }) as ShieldDocument;
    const load = (outline: Record<string, unknown>) => loadShield(withOutline(outline)).outline;
    const complaint = (outline: Record<string, unknown>) => complaintAbout(() => loadShield(withOutline(outline)))?.replace('nodes[0].shield.outline.', '');

    for (const mode of ['custom-edge-cuts', 'parametric']) expect(load({ mode }).mode).toBe(mode);
    for (const mode of ['freeform', 'CUSTOM-EDGE-CUTS', 42, true, null, {}]) expect(complaint({ mode }), String(mode)).toBe('mode: choice');

    expect(load({ baseRectUm: { ...rect, extra: 1 } }).baseRectUm).toEqual(rect);
    for (const [baseRectUm, wrong] of [
      [{ ...rect, maxY: undefined }, 'baseRectUm.maxY: number'],
      [{ ...rect, minX: '0' }, 'baseRectUm.minX: number'],
      [{ ...rect, maxX: Number.NaN }, 'baseRectUm.maxX: number'],
      [{ ...rect, maxY: Number.POSITIVE_INFINITY }, 'baseRectUm.maxY: number'],
      [{ ...rect, minY: null }, 'baseRectUm.minY: number'],
      [[rect.minX, rect.minY, rect.maxX, rect.maxY], 'baseRectUm: object'],
      [null, 'baseRectUm: object'],
      ['rect', 'baseRectUm: object']
    ] as const) expect(complaint({ baseRectUm }), JSON.stringify(baseRectUm)).toBe(wrong);

    expect(load({ ignoredCutoutZoneIds: [] }).ignoredCutoutZoneIds).toEqual([]);
    expect(complaint({ ignoredCutoutZoneIds: ['OLED_DISPLAY', 7] })).toBe('ignoredCutoutZoneIds[1]: id');
    for (const ignoredCutoutZoneIds of ['OLED_DISPLAY', { 0: 'OLED_DISPLAY' }, 3, null]) {
      expect(complaint({ ignoredCutoutZoneIds }), JSON.stringify(ignoredCutoutZoneIds)).toBe('ignoredCutoutZoneIds: list');
    }

    for (const autoCutoutKeepOuts of [false, true]) expect(load({ autoCutoutKeepOuts }).autoCutoutKeepOuts).toBe(autoCutoutKeepOuts);
    for (const autoCutoutKeepOuts of ['false', 0, 1, null, []]) {
      expect(complaint({ autoCutoutKeepOuts }), JSON.stringify(autoCutoutKeepOuts)).toBe('autoCutoutKeepOuts: flag');
    }
  });
});

describe('#113 Project-level undo/redo keeps the Shield outline settings', () => {
  beforeEach(() => {
    initI18n();
    const board = useBoard('kcomp-v2');
    state.codeProfile = board.defaultCodeProfile;
    state.active = [];
    state.codeBlocks = [];
    state.shield = null;
    projectStore.reset();
  });

  it('restores the custom-mode and the rectangle-outline documents', async () => {
    const custom = convertOutlineToCustomEdgeCuts(presetWithUserCut());
    const ignored = fitDoc({ ignoredCutoutZoneIds: ['OLED_DISPLAY'], autoCutoutKeepOuts: true });
    const autoOff = fitDoc({ autoCutoutKeepOuts: false });

    state.shield = custom;
    changeProject((p) => { p.shield = ignored; });
    changeProject((p) => { p.shield = autoOff; });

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
