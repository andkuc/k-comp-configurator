// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #75 Automatic WYSIWYG Shield Silkscreen: RefDes, Compact Values & Pinout across Gerber, KiCad, Paper, 2D & Persistence
import { describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { sanitizeShieldDocument } from '../core/shield-summary';
import { state } from '../core/state';
import {
  ShieldCommandStack,
  autoSilkscreenLabelToGraphic,
  buildAutoSilkscreenLabels,
  buildVectorTextSegmentsWorld,
  cmdAddPatternBundle,
  cmdPlacePart,
  cmdSetSilkscreenOptions,
  compactSilkValueLabel,
  createPlacedPart,
  createShieldFromBoard,
  flattenGraphicItem,
  generateShieldGerbers,
  generateShieldKicadPcb,
  generateShieldPaperTemplateSvg,
  getAutoSilkscreenLabelBoundsUm,
  instantiateCircuitPattern,
  measureVectorTextDescentUm,
  pointInBoardUm,
  resolveAllPads,
  resolveEffectiveOutline,
  sanitizeSilkText,
  shortenBoardPinLabel,
  shortenConnectorPinLabel,
  type AutoSilkscreenLabel,
  type RectBoundsUm,
  type ResolvedPad
} from '../core/shield';
import type { BoardProfile, ShieldDocument, ShieldSilkscreenOptions } from '../types';
import { renderShieldCanvas2D } from '../workspaces/views/shield/canvas-renderer';
import { bindShieldLayerPopoverEvents, renderShieldLayerPopoverHtml } from '../workspaces/views/shield/layer-popover';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';

const FORBIDDEN_RE = /\b(?:Arduino|SPI)\b/i;
const tMock = (key: string): string => key;

function buildKcompSample(): { board: BoardProfile; doc: ShieldDocument } {
  const board = BOARDS['kcomp-v2'];
  let doc = createShieldFromBoard(board);
  const stack = new ShieldCommandStack();
  const mos = instantiateCircuitPattern({ doc, board, patternId: 'nmos-lowside', label: 'fanCtrl', boardPinId: 'D10', originXUm: 25400, originYUm: 25400 });
  doc = stack.execute(doc, cmdAddPatternBundle(mos.instance, mos.parts, mos.newNets));
  const led = instantiateCircuitPattern({ doc, board, patternId: 'status-led', label: 'runLed', boardPinId: 'D8', originXUm: 45720, originYUm: 25400 });
  doc = stack.execute(doc, cmdAddPatternBundle(led.instance, led.parts, led.newNets));
  return { board, doc };
}

function freshStore(): ShieldSessionStore {
  state.shield = null;
  const store = new ShieldSessionStore();
  store.hydrateForBoard(BOARDS['kcomp-v2']);
  return store;
}

function withOptions(doc: ShieldDocument, opts: ShieldSilkscreenOptions): ShieldDocument {
  return cmdSetSilkscreenOptions(doc.silkscreenOptions, opts).apply(doc);
}

function texts(labels: ReadonlyArray<AutoSilkscreenLabel>, kind?: AutoSilkscreenLabel['kind']): string[] {
  return labels.filter((l) => !kind || l.kind === kind).map((l) => l.text);
}

function segCount(labels: ReadonlyArray<AutoSilkscreenLabel>, layer: AutoSilkscreenLabel['layer']): number {
  return labels
    .filter((l) => l.layer === layer)
    .reduce((n, l) => n + flattenGraphicItem(autoSilkscreenLabelToGraphic(l)).segments.length, 0);
}

function d01(gerber: string): number {
  return (gerber.match(/D01\*/g) ?? []).length;
}

function overlaps(a: RectBoundsUm, b: RectBoundsUm): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

function padAndDrillRects(p: ResolvedPad): RectBoundsUm[] {
  const swap = ((p.rotationDeg % 180) + 180) % 180 === 90;
  const hw = (p.shape === 'circle' ? Math.max(p.widthUm, p.heightUm) : swap ? p.heightUm : p.widthUm) / 2;
  const hh = (p.shape === 'circle' ? Math.max(p.widthUm, p.heightUm) : swap ? p.widthUm : p.heightUm) / 2;
  const hd = p.drillUm / 2;
  return [
    { minX: p.xUm - hw, minY: p.yUm - hh, maxX: p.xUm + hw, maxY: p.yUm + hh },
    { minX: p.xUm - hd, minY: p.yUm - hd, maxX: p.xUm + hd, maxY: p.yUm + hd }
  ];
}

function expectFabSafe(doc: ShieldDocument, labels: ReadonlyArray<AutoSilkscreenLabel>): void {
  const outline = resolveEffectiveOutline(doc).outline;
  const pads = resolveAllPads(doc);
  const rects = labels.map(getAutoSilkscreenLabelBoundsUm);
  labels.forEach((label, i) => {
    const b = rects[i];
    for (const [x, y] of [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]) {
      expect(pointInBoardUm(x, y, outline), `${label.id} corner outside the board`).toBe(true);
    }
    for (const pad of pads) {
      const onLayer = pad.kind !== 'smd' || pad.layers.includes(label.layer === 'F.SilkS' ? 'F.Cu' : 'B.Cu');
      if (!onLayer) continue;
      for (const r of padAndDrillRects(pad)) {
        expect(overlaps(b, r), `${label.id} "${label.text}" overlaps pad ${pad.key}`).toBe(false);
      }
    }
    rects.forEach((other, j) => {
      if (j > i && labels[j].layer === label.layer) {
        expect(overlaps(b, other), `${label.id} overlaps ${labels[j].id}`).toBe(false);
      }
    });
  });
}

describe('#75 text rules & vector font', () => {
  it('shortens board pins, connector pins and values to their printed form', () => {
    expect(shortenBoardPinLabel('TOP_SDA')).toBe('SDA');
    expect(shortenBoardPinLabel('PWR_RESET')).toBe('RST');
    expect(shortenBoardPinLabel('PWR_GND2')).toBe('GND');
    expect(shortenBoardPinLabel('PWR_IOREF')).toBe('IO');
    expect(shortenBoardPinLabel('PWR_NC')).toBeNull();
    expect(shortenBoardPinLabel('3V3_L1')).toBe('3V3');
    expect(shortenBoardPinLabel('GND_R3')).toBe('GND');
    expect(shortenBoardPinLabel('GPIO4')).toBe('IO4');
    expect(shortenBoardPinLabel('GPIO48')).toBe('IO48');
    expect(shortenBoardPinLabel('ABCDEFGH')).toHaveLength(5);
    expect(shortenConnectorPinLabel('VCC', 'NET_5V')).toBe('VCC');
    expect(shortenConnectorPinLabel('1', 'I2C_SCL')).toBe('SCL');
    expect(shortenConnectorPinLabel('2', '+12V_LOAD')).toBe('LOAD');
    expect(shortenConnectorPinLabel('3', undefined)).toBeNull();

    expect(compactSilkValueLabel('10 kΩ 1%')).toBe('10k');
    expect(compactSilkValueLabel('220 Ω')).toBe('220R');
    expect(compactSilkValueLabel('100 nF')).toBe('100nF');
    expect(compactSilkValueLabel('4.7 µF')).toBe('4.7µF');
    expect(compactSilkValueLabel('RGB (CC)')).toBe('RGB');
    expect(compactSilkValueLabel('1.5 MΩ')).toBe('1.5M');
    expect(compactSilkValueLabel('A very long value label').length).toBeLessThanOrEqual(10);
    expect(sanitizeSilkText('SPI Flash')).toBe('Flash');
    expect(compactSilkValueLabel('ABCDEF SPIN')).not.toMatch(FORBIDDEN_RE);
    expect(sanitizeSilkText('arduino Header')).toBe('Header');
  });

  it('prints lowercase as typed, maps umlauts to lowercase and measures descenders', () => {
    const lower = buildVectorTextSegmentsWorld('10k', 0, 0, { heightUm: 1000 });
    const upper = buildVectorTextSegmentsWorld('10K', 0, 0, { heightUm: 1000 });
    expect(lower.length).toBeGreaterThan(0);
    expect(lower).not.toEqual(upper);
    expect(buildVectorTextSegmentsWorld('ä', 0, 0)).toEqual(buildVectorTextSegmentsWorld('a', 0, 0));
    expect(buildVectorTextSegmentsWorld('ä', 0, 0)).not.toEqual(buildVectorTextSegmentsWorld('A', 0, 0));
    for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
      expect(buildVectorTextSegmentsWorld(ch, 0, 0), `glyph ${ch}`).not.toEqual(buildVectorTextSegmentsWorld(ch.toUpperCase(), 0, 0));
    }
    expect(measureVectorTextDescentUm('gy', 600)).toBe(200);
    expect(measureVectorTextDescentUm('ABC', 600)).toBe(0);
  });
});

describe('#75 label generator', () => {
  it('kcomp-v2: RefDes, compact values and pinout, all inside the board and clear of pads, drills and each other', () => {
    const { board, doc } = buildKcompSample();
    const labels = buildAutoSilkscreenLabels(doc, board);
    expect(texts(labels, 'refdes')).toEqual(expect.arrayContaining(['R1', 'R2', 'Q1', 'D1']));
    expect(texts(labels, 'value')).toEqual(expect.arrayContaining(['10k', '220R']));
    const pins = texts(labels, 'pin');
    for (const p of ['D13', '5V', 'GND', 'A0', 'SDA', 'SCL', 'VIN', 'RST', '3V3', 'AREF']) expect(pins).toContain(p);
    expect(pins).not.toContain('NC');
    // Base headers carry no RefDes/value, and mounting holes none at all
    const lockedIds = new Set(doc.parts.filter((p) => p.role === 'base-header' || p.role === 'mounting-hole').map((p) => p.id));
    expect(labels.filter((l) => lockedIds.has(l.partId) && l.kind !== 'pin')).toEqual([]);
    // Base-header pinout always on F.SilkS, horizontal headers read along the header normal
    const hdrIds = new Set(doc.parts.filter((p) => p.role === 'base-header').map((p) => p.id));
    for (const l of labels.filter((x) => hdrIds.has(x.partId))) {
      expect(l.layer).toBe('F.SilkS');
      expect(l.rotationDeg).toBe(90);
    }
    expectFabSafe(doc, labels);
    // Deterministic & memo-safe
    expect(buildAutoSilkscreenLabels(doc, board)).toEqual(labels);
  });

  it('esp32-s3-devkit: IO-shortened pinout inside the wing carrier outline', () => {
    const board = BOARDS['esp32-s3-devkit'];
    const doc = createShieldFromBoard(board);
    const labels = buildAutoSilkscreenLabels(doc, board);
    const pins = texts(labels, 'pin');
    for (const p of ['IO4', '3V3', '5V', 'GND', 'RST']) expect(pins).toContain(p);
    expect(pins.some((p) => p.startsWith('GPIO'))).toBe(false);
    expect(labels.every((l) => l.rotationDeg === 0)).toBe(true);
    expectFabSafe(doc, labels);
  });

  it('bottom parts land mirrored on B.SilkS and reach the B.SilkS Gerber', () => {
    const { board, doc: base } = buildKcompSample();
    const part = createPlacedPart(base, 'R_SMD_0805', 40640, 45720, { side: 'bottom', valueLabel: '4.7 kΩ' });
    expect(part).not.toBeNull();
    const doc = cmdPlacePart(part!).apply(base);
    const own = buildAutoSilkscreenLabels(doc, board).filter((l) => l.partId === part!.id);
    expect(own.map((l) => l.text)).toEqual([part!.refDes, '4.7k']);
    for (const l of own) {
      expect(l.layer).toBe('B.SilkS');
      expect(l.mirror).toBe(true);
    }
    const on = generateShieldGerbers(doc, board).bSilkS;
    const off = generateShieldGerbers(withOptions(doc, { showNames: false, showValues: false }), board).bSilkS;
    expect(d01(on) - d01(off)).toBe(segCount(own, 'B.SilkS'));
    expect(d01(on)).toBeGreaterThan(d01(off));
    expect(generateShieldKicadPcb(doc, board)).toMatch(new RegExp(`\\(gr_text "${part!.refDes}" [^\\n]*\\(layer "B\\.SilkS"\\)[^\\n]*justify mirror`));
  });
});

describe('#75 options & the five consumers', () => {
  const cases: ReadonlyArray<{ name: string; opts: ShieldSilkscreenOptions; gone: ReadonlyArray<AutoSilkscreenLabel['kind']> }> = [
    { name: 'names off', opts: { showNames: false }, gone: ['refdes'] },
    { name: 'values off', opts: { showValues: false }, gone: ['value'] },
    { name: 'pins off', opts: { showPinLabels: false }, gone: ['pin'] },
    { name: 'all off', opts: { showNames: false, showValues: false, showPinLabels: false }, gone: ['refdes', 'value', 'pin'] }
  ];

  it.each(cases)('$name removes exactly those labels from Gerber, KiCad and paper', ({ opts, gone }) => {
    const { board, doc } = buildKcompSample();
    const all = buildAutoSilkscreenLabels(doc, board);
    const offDoc = withOptions(doc, opts);
    const kept = buildAutoSilkscreenLabels(offDoc, board);
    for (const kind of gone) expect(kept.filter((l) => l.kind === kind)).toEqual([]);
    // Switching one kind off never moves the others
    expect(kept).toEqual(all.filter((l) => !gone.includes(l.kind)));

    const gOn = generateShieldGerbers(doc, board).fSilkS;
    const gOff = generateShieldGerbers(offDoc, board).fSilkS;
    expect(d01(gOn) - d01(gOff)).toBe(segCount(all, 'F.SilkS') - segCount(kept, 'F.SilkS'));

    const kOn = generateShieldKicadPcb(doc, board);
    const kOff = generateShieldKicadPcb(offDoc, board);
    expect(kOn).toContain('(gr_text "R1"');
    expect(kOff.includes('(gr_text "R1"')).toBe(!gone.includes('refdes'));
    expect(kOff).toContain('(property "Reference" "R1" (at 0 -2.2 0) (layer "F.Fab")');
    expect(kOff).toContain('(49 "F.Fab" user)');
    expect(kOff).not.toMatch(/property "(?:Reference|Value)"[^\n]*layer "[FB]\.SilkS"/);

    const pOn = generateShieldPaperTemplateSvg(doc, board);
    const pOff = generateShieldPaperTemplateSvg(offDoc, board);
    expect(pOn).toContain('data-silk-label="R1"');
    expect(pOn).toContain('data-silk-label="D13"');
    expect(pOff.includes('data-silk-label="R1"')).toBe(!gone.includes('refdes'));
    expect(pOff.includes('data-silk-label="D13"')).toBe(!gone.includes('pin'));
  });

  it('keeps every export free of <filter> and policy-forbidden terms, and the paper keeps only the red header IDs as text', () => {
    const { board, doc: base } = buildKcompSample();
    const part = createPlacedPart(base, 'R_SMD_0805', 40640, 45720, { valueLabel: 'SPI 10 kΩ' });
    const doc = cmdPlacePart(part!).apply(base);
    expect(buildAutoSilkscreenLabels(doc, board).find((l) => l.partId === part!.id && l.kind === 'value')?.text).toBe('10k');
    const gerbers = generateShieldGerbers(doc, board);
    const outputs = [...Object.values(gerbers), generateShieldPaperTemplateSvg(doc, board)];
    for (const out of outputs) {
      expect(out).not.toMatch(/<\s*filter\b/i);
      expect(out).not.toMatch(FORBIDDEN_RE);
    }
    const kicadText = generateShieldKicadPcb(doc, board).match(/\(gr_text "[^"]*"/g) ?? [];
    expect(kicadText.length).toBeGreaterThan(0);
    for (const t of kicadText) expect(t).not.toMatch(FORBIDDEN_RE);
    const paper = generateShieldPaperTemplateSvg(doc, board);
    expect(paper).toContain('>HDR_POWER</text>');
    expect(paper).not.toContain('>R1</text>');
  });

  it('draws the labels as vector strokes in the 2D canvas, never as browser text', () => {
    const { board, doc } = buildKcompSample();
    const store = freshStore();
    store.doc = doc;
    store.fitToCanvas(900, 600);
    const run = (): { texts: string[]; moves: number } => {
      const out = { texts: [] as string[], moves: 0 };
      const ctx = new Proxy({} as Record<string, unknown>, {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          if (prop === 'measureText') return (s: string) => ({ width: s.length * 6 });
          if (prop === 'fillText') return (s: string) => { out.texts.push(s); };
          if (prop === 'moveTo') return () => { out.moves++; };
          return () => undefined;
        },
        set(target, prop: string, value) { target[prop] = value; return true; }
      });
      const canvas = { clientWidth: 900, clientHeight: 600, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
      renderShieldCanvas2D(canvas, store, { lightTheme: false });
      return out;
    };
    const on = run();
    expect(on.texts).not.toContain('R1');
    expect(on.texts.some((t) => t.includes('HDR_IO_H'))).toBe(false);
    store.doc = withOptions(doc, { showNames: false, showValues: false, showPinLabels: false });
    const off = run();
    expect(on.moves - off.moves).toBe(segCount(buildAutoSilkscreenLabels(doc, board), 'F.SilkS'));
  });
});

describe('#75 persistence, undo & layer popover', () => {
  it('round-trips silkscreenOptions through the project sanitizer (booleans only)', () => {
    const { doc } = buildKcompSample();
    const raw = JSON.parse(JSON.stringify({ ...doc, silkscreenOptions: { showNames: false, showValues: 'no', junk: true } }));
    expect(sanitizeShieldDocument(raw)?.silkscreenOptions).toEqual({ showNames: false });
    expect(sanitizeShieldDocument(JSON.parse(JSON.stringify(doc)))).not.toHaveProperty('silkscreenOptions');
  });

  it('toggles an option through the store with undo/redo', () => {
    const store = freshStore();
    expect(store.doc?.silkscreenOptions).toBeUndefined();
    store.setSilkscreenOption('showNames', false);
    expect(store.doc?.silkscreenOptions).toEqual({ showNames: false });
    store.setSilkscreenOption('showNames', false); // no-op, no extra undo step
    store.setSilkscreenOption('showPinLabels', false);
    expect(store.doc?.silkscreenOptions).toEqual({ showNames: false, showPinLabels: false });
    store.undo();
    expect(store.doc?.silkscreenOptions).toEqual({ showNames: false });
    store.undo();
    expect(store.doc?.silkscreenOptions).toBeUndefined();
    store.redo();
    expect(store.doc?.silkscreenOptions).toEqual({ showNames: false });
    store.dispose();
  });

  it('renders three silkscreen checkboxes in the layer popover and a change updates the document', () => {
    const store = freshStore();
    store.openPopover = 'layers';
    const slot = document.createElement('div');
    slot.innerHTML = renderShieldLayerPopoverHtml(store, getShieldSkillCapabilities('beginner'), tMock);
    expect(slot.textContent).toContain('shield.silkAutoTitle');
    const boxes = Array.from(slot.querySelectorAll<HTMLInputElement>('[data-silk-opt]'));
    expect(boxes.map((b) => b.dataset.silkOpt)).toEqual(['names', 'values', 'pins']);
    expect(boxes.every((b) => b.checked)).toBe(true);
    let changed = 0;
    bindShieldLayerPopoverEvents(slot, store, () => { changed++; });
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));
    expect(store.doc?.silkscreenOptions).toEqual({ showValues: false });
    expect(changed).toBe(1);
    slot.innerHTML = renderShieldLayerPopoverHtml(store, getShieldSkillCapabilities('beginner'), tMock);
    expect(slot.querySelector<HTMLInputElement>('[data-silk-opt="values"]')?.checked).toBe(false);
    store.dispose();
  });
});
