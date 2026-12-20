// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #79 Pre-Flight Hint for Silkscreen Labels Omitted for Space: Generator Report, Info Card per Part & Coach Panel
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { CATALOG } from '../catalog';
import {
  boardSupportsShield,
  buildModuleGraduationCommand,
  checkAutoSilkscreenOmissions,
  cmdPlacePart,
  cmdSetSilkscreenOptions,
  createPlacedPart,
  createShieldFromBoard,
  getAutoSilkscreenLayout,
  runShieldPreflightCheck
} from '../core/shield';
import { state } from '../core/state';
import type { BoardProfile, PlacedShieldPart, ShieldDocument } from '../types';
import { renderPreflightCoachHtml } from '../workspaces/views/shield/coach-panel';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { buildKcompSample } from './helpers/shield-silk';

/** kcomp-v2 shield with a BMP280 socket (M1) whose VCC label finds no room next to an unwired diode D1. */
function buildCrowdedSample(): { board: BoardProfile; doc: ShieldDocument; mod: PlacedShieldPart; d1: PlacedShieldPart } {
  const board = BOARDS['kcomp-v2'];
  const bmp = CATALOG.components.find((c) => c.id === 'bmp280')!;
  const inst = { instanceId: 'bmp', compId: 'bmp280', i2cHeader: null, pinMap: { VCC: 'PWR_5V', GND: 'PWR_GND1', SCL: 'TOP_SCL', SDA: 'TOP_SDA' }, customPos: null, rotation: 0 };
  let doc = createShieldFromBoard(board);
  doc = buildModuleGraduationCommand(doc, board, inst, bmp, 'socket-on-shield', 30480, 40640)!.apply(doc);
  const d1 = createPlacedPart(doc, 'Diode_DO41', 25400, 35560)!; // cathode pad right above M1's VCC pad
  doc = cmdPlacePart(d1).apply(doc);
  return { board, doc, mod: doc.parts.find((p) => p.role === 'module-bridge')!, d1 };
}

const silkIssues = (doc: ShieldDocument, board: BoardProfile) =>
  runShieldPreflightCheck(doc, board).issues.filter((i) => i.code === 'SILK_LABELS_OMITTED');

describe('#79 pre-flight hint for silkscreen labels omitted for space', () => {
  it('the generator reports what it could not place, and the label returns once its neighbour is gone', () => {
    const { board, doc, mod, d1 } = buildCrowdedSample();
    const layout = getAutoSilkscreenLayout(doc, board);
    expect(layout.omitted).toEqual([{ id: `${mod.id}:pin:1`, partId: mod.id, kind: 'pin', text: 'VCC' }]);
    expect(layout.labels.some((l) => l.id === `${mod.id}:pin:1`)).toBe(false);
    expect(getAutoSilkscreenLayout(doc, board)).toBe(layout); // memoised, shared with the renderers

    const roomy = { ...doc, parts: doc.parts.filter((p) => p.id !== d1.id) };
    expect(getAutoSilkscreenLayout(roomy, board).omitted).toEqual([]);
    expect(getAutoSilkscreenLayout(roomy, board).labels.find((l) => l.id === `${mod.id}:pin:1`)?.text).toBe('VCC');
  });

  it('adds one info card per affected part at its position; switching the kind off removes it, the export status never changes', () => {
    const { board, doc, mod } = buildCrowdedSample();
    const issues = silkIssues(doc, board);
    expect(issues).toEqual([
      expect.objectContaining({
        id: `silk_omit_${mod.id}`,
        category: 'silkscreen',
        severity: 'info',
        partId: mod.id,
        xUm: mod.xUm,
        yUm: mod.yUm,
        title: `Silkscreen: 1 label omitted on ${mod.refDes}`
      })
    ]);
    expect(issues[0].explanation).toContain('pin label VCC');
    expect(issues[0].explanation).toContain(`Move ${mod.refDes} or its neighbours`);
    expect(checkAutoSilkscreenOmissions(doc, board)).toEqual(issues);

    const pf = runShieldPreflightCheck(doc, board);
    const off = cmdSetSilkscreenOptions(doc.silkscreenOptions, { showPinLabels: false }).apply(doc);
    const pfOff = runShieldPreflightCheck(off, board);
    expect(silkIssues(off, board)).toEqual([]);
    expect([pfOff.status, pfOff.errorCount, pfOff.warningCount]).toEqual([pf.status, pf.errorCount, pf.warningCount]);
    expect(pf.infoCount - pfOff.infoCount).toBe(1);
    expect(pf.issues.at(-1)?.code).toBe('SILK_LABELS_OMITTED'); // info sorts after errors and warnings
  });

  it('reports nothing on fresh shields of every board and on the uncrowded sample', () => {
    const boards = Object.values(BOARDS).filter(boardSupportsShield);
    expect(boards.length).toBeGreaterThan(0);
    for (const board of boards) expect(checkAutoSilkscreenOmissions(createShieldFromBoard(board), board), board.id).toEqual([]);
    const { board, doc } = buildKcompSample();
    expect(checkAutoSilkscreenOmissions(doc, board)).toEqual([]);
  });

  it('the coach panel shows the hint as a SILKSCREEN card the student can click', () => {
    const { board, doc, mod } = buildCrowdedSample();
    state.shield = null;
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    store.doc = doc;
    store.preflight = runShieldPreflightCheck(doc, board);
    const html = renderPreflightCoachHtml(store, (key: string): string => key);
    expect(html).toContain(`data-coach-focus="silk_omit_${mod.id}"`);
    expect(html).toContain('SILKSCREEN');
    expect(html).toContain(`Silkscreen: 1 label omitted on ${mod.refDes}`);
    store.dispose();
  });
});
