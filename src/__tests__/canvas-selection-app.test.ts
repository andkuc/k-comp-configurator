// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #54 C2 on the real page: one thing is selected on the Hardware canvas, the keys act on that one, all layers follow the theme,
// and a picture of the canvas shows the design and nothing of its handling.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assignPartPinNet, layCircuitWire, listCircuitWires } from '../core/circuit';
import { boardOf } from '../boards';
import { state } from '../store/state';
import { addComponent, performUndo, setCircuit } from '../store/project';
import { openProjectCharter } from '../ui/charter';
import { openPrintStopSheet } from '../ui/modals/labsheet';
import { getPendingLink } from '../ui/workbench/canvas-selection';
import { exportMasterSvg } from '../ui/workbench/svg-export';
import { clickOn, found, pointer, pressKey } from './helpers/mouse';
import { byId, startApp } from './helpers/project-app';
import { circuitOf, modules, steps } from './helpers/project-steps';

const MODULE = '#componentsLayer .comp-card-svg';
const WIRE = '#circuitWiresLayer .wire-hit-path';
const partSelector = (id: string): string => `#circuitLayer [data-circuit-card="${id}"]`;
const parts = (): string[] => (state.circuit?.parts ?? []).map((p) => p.id);
const wires = (): number => document.querySelectorAll('#masterSvg [data-circuit-wire]').length;

/** What looks selected on the canvas. */
function selected(): string[] {
  const all = (selector: string, name: string): string[] => [...document.querySelectorAll(selector)].map(() => name);
  return [
    ...all('#componentsLayer .comp-card-frame[stroke-width="2.2"]', 'module'),
    ...all('#circuitLayer rect[stroke-dasharray="4,3"]', 'part'),
    ...all('#circuitWiresLayer [data-del-circuit-wire]', 'wire')
  ];
}

/** One module, two resistors, one of them with a wire to D8. */
async function buildDesign(): Promise<void> {
  await addComponent('bmp280');
  const doc = circuitOf('resistor', 'resistor');
  setCircuit(assignPartPinNet(doc, boardOf(state), doc.parts[0].id, '1', { kind: 'board-pin', boardPinId: 'D8' }));
  await found(WIRE);
  pressKey('Escape');
}

beforeEach(async () => {
  await startApp();
  await buildDesign();
});

const click: Readonly<Record<string, () => Promise<void>>> = {
  module: async () => clickOn(await found(MODULE)),
  part: async () => clickOn(await found(partSelector(parts()[1]))),
  wire: async () => clickOn(await found(WIRE))
};

describe('one thing is selected on the Hardware canvas', () => {
  for (const first of Object.keys(click)) {
    for (const second of Object.keys(click).filter((name) => name !== first)) {
      it(`${second} after ${first}: only the ${second}`, async () => {
        await click[first]();
        expect(selected()).toEqual([first]);
        await click[second]();
        expect(selected()).toEqual([second]);
      });
    }
  }

  it('a click on the empty canvas and Escape clear every kind', async () => {
    for (const clear of [() => clickOn(byId('masterSvg')), () => pressKey('Escape')]) {
      for (const name of Object.keys(click)) {
        await click[name]();
        clear();
        expect(selected(), name).toEqual([]);
      }
    }
  });

  const design = () => ({ modules: modules(), parts: parts(), wires: wires() });
  const WITHOUT: Readonly<Record<string, (before: ReturnType<typeof design>) => ReturnType<typeof design>>> = {
    module: (before) => ({ ...before, modules: [] }),
    part: (before) => ({ ...before, parts: [before.parts[0]] }),
    wire: (before) => ({ ...before, wires: 0 })
  };
  for (const [name, without] of Object.entries(WITHOUT)) {
    it(`Delete removes the selected ${name}, in one step, and the next Delete finds nothing`, async () => {
      const before = design();
      const [undo] = steps();
      await click[name === 'wire' ? 'module' : 'wire'](); // selected before: must not go, too
      await click[name]();
      for (const key of ['Delete', 'Delete', 'Backspace']) pressKey(key);
      expect(design()).toEqual(without(before));
      expect([steps()[0], selected()]).toEqual([undo + 1, []]);
      await performUndo();
      expect(design()).toEqual(before);
    });
  }

  it('a double click in the middle of a wire drops its own route: the ✕ that appears under the pointer waits for a click of its own', async () => {
    const routed = (): number => state.circuit!.laidWires?.length ?? 0;
    const doc = state.circuit!;
    setCircuit(layCircuitWire(doc, [...listCircuitWires(doc).values()][0][0], [{ x: 500, y: 90 }, { x: 700, y: 90 }]));
    expect(routed()).toBe(1);
    await click.wire();
    const [undo] = steps();
    pointer('click', await found('[data-del-circuit-wire]'), undefined, { detail: 2 });
    expect([wires(), routed(), steps()[0], selected()]).toEqual([1, 0, undo + 1, []]);

    await click.wire();
    pointer('click', await found('[data-del-circuit-wire]'), undefined, { detail: 1 });
    expect([wires(), selected()]).toEqual([0, []]);
  });

  it('R turns the selected module or part, Shift+R the other way', async () => {
    const turned = (): unknown[] => [state.active[0].rotation, state.circuit!.parts.map((p) => p.rotation || 0)];
    await click.module();
    pressKey('r');
    expect(turned()).toEqual([90, [0, 0]]);
    await click.part();
    pressKey('r');
    expect(turned()).toEqual([90, [0, 90]]);
    pressKey('R', { shiftKey: true });
    pressKey('R', { shiftKey: true });
    expect(turned()).toEqual([90, [0, 270]]);
  });

  it('the part stays selected when undo changes it, and nothing is left of one that undo takes away', async () => {
    await click.part();
    pressKey('r');
    await performUndo();
    expect(selected()).toEqual(['part']);
    await performUndo(); // the circuit is gone
    expect([parts(), selected()]).toEqual([[], []]);
  });

  it('the inspector goes on showing the part somebody looked at last', async () => {
    const shown = (): string | null | undefined => document.querySelector('.circuit-chip.active')?.getAttribute('data-select-cpart');
    await click.part();
    expect(shown()).toBe(parts()[1]);
    await click.module();
    expect(shown()).toBe(parts()[1]);
  });
});

describe('a wire that waits for its second end', () => {
  const startWire = async (): Promise<void> => {
    clickOn(await found(`[data-circuit-pin="${parts()[1]}"][data-pin-id="1"]`));
    expect([Boolean(getPendingLink()), selected()]).toEqual([true, ['part']]);
  };
  const boardPin = (id: string): Promise<Element> => found(`#boardMount .kcomp-pin-hit[data-pin="${id}"]`);
  const netOfPin = (): string | null | undefined => state.circuit!.parts[1]?.pinNets['1'];

  it('ends at the board pin that is clicked next, in one step', async () => {
    const [undo] = steps();
    await startWire();
    clickOn(await boardPin('D7'));
    expect(getPendingLink()).toBeNull();
    expect(netOfPin()).toBeTruthy();
    expect([steps()[0], wires()]).toEqual([undo + 1, 2]);
  });

  const GIVE_UP = { 'a click on the empty canvas': () => clickOn(byId('masterSvg')), Escape: () => pressKey('Escape'), 'the lab sheet': openPrintStopSheet };
  for (const [name, giveUp] of Object.entries(GIVE_UP)) {
    it(`is given up by ${name}`, async () => {
      const before = [steps(), wires()];
      await startWire();
      giveUp();
      expect(getPendingLink()).toBeNull();
      clickOn(await boardPin('D7'));
      expect([steps(), wires()]).toEqual(before);
    });
  }

  it('is gone with its part, when undo takes that away', async () => {
    await startWire();
    await performUndo();
    expect(parts()).toEqual([]);
    expect(getPendingLink()).toBeNull();
  });
});

describe('light and dark', () => {
  const colours = (selector: string): string[] => [...document.querySelectorAll(`${selector} *`)]
    .flatMap((el) => ['fill', 'stroke'].map((name) => el.getAttribute(name) ?? ''));

  it('cards, wires, circuit and schematic change with the theme at once', async () => {
    const layers = ['#componentsLayer', '#circuitLayer', '#circuitWiresLayer', '#hwSchematicOverlay'];
    document.querySelector<HTMLElement>('[data-hw-stage="schematic"]')!.click();
    const dark = layers.map(colours);
    byId('btnThemeToggle').click();
    const light = layers.map(colours);
    layers.forEach((layer, i) => {
      expect(dark[i].length, layer).toBeGreaterThan(0);
      expect(light[i], layer).not.toEqual(dark[i]);
    });
    byId('btnThemeToggle').click();
    expect(layers.map(colours)).toEqual(dark);
    document.querySelector<HTMLElement>('[data-hw-stage="workbench"]')!.click();
  });
});

describe('the picture of the canvas in lab sheet and charter', () => {
  const CONTROLS = [
    '.wire-hit-path', '.wire-seg-hit', '.wire-handle-hit', '.drag-hover-ring', '.circuit-pin-ring', '.comp-quick-btn', '.comp-rotate-handle',
    '.kcomp-pin-hit', '#kcomp-onboard-hit-layer', '#kcomp-board-anchors-layer', '#placementLayer', '#dragOverlayLayer', '#pinFlagsLayer',
    '[data-del-circuit-wire]', 'rect[stroke-dasharray="4,3"]', '[fill="transparent"]', '[stroke="transparent"]'
  ];
  const sheets = { 'lab sheet': openPrintStopSheet, charter: openProjectCharter };

  /** The file that *Export SVG* saves. */
  function exportedFile(): Blob {
    let file: Blob;
    URL.createObjectURL = (blob) => { file = blob as Blob; return 'blob:kcomp-test'; };
    URL.revokeObjectURL = () => {};
    const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    exportMasterSvg();
    save.mockRestore();
    return file!;
  }
  const textOf = (file: Blob): Promise<string> => new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.readAsText(file);
  });

  it('SVG export: the same picture, with author and without <filter>', async () => {
    await click.module();
    const canvas = byId('masterSvg').outerHTML;
    const file = exportedFile();
    expect(byId('masterSvg').outerHTML).toBe(canvas);
    const picture = new DOMParser().parseFromString(await textOf(file), 'image/svg+xml').documentElement;
    expect(CONTROLS.filter((selector) => picture.querySelector(selector))).toEqual([]);
    expect(picture.querySelectorAll('.comp-card-svg, [data-circuit-card], [data-circuit-wire]')).toHaveLength(4);
    expect(picture.firstElementChild!.localName).toBe('metadata');
    expect(picture.querySelector('filter')).toBeNull();
    expect(picture.hasAttribute('id')).toBe(false);
  });

  for (const [name, open] of Object.entries(sheets)) {
    for (const what of Object.keys(click)) {
      it(`${name}, with a ${what} selected: the whole design without selection and controls, and the canvas stays as it was`, async () => {
        await click[what]();
        const canvas = byId('masterSvg').outerHTML;
        open();
        const picture = document.querySelector('#printSheet #componentsLayer')!.closest('svg')!;
        expect(CONTROLS.filter((selector) => picture.querySelector(selector))).toEqual([]);
        expect(picture.querySelectorAll('.comp-card-svg, [data-circuit-card], [data-circuit-wire]')).toHaveLength(4);
        expect(picture.querySelectorAll('.drag-dot').length, 'the ends of the wires').toBeGreaterThan(3);
        expect(picture.querySelector('.comp-card-frame')!.getAttribute('stroke-width')).toBe('1.3');
        expect(selected()).toEqual([what]);
        expect(byId('masterSvg').outerHTML).toBe(canvas);
      });
    }
  }
});
