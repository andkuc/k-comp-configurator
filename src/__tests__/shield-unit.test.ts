// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #142 The unit of the Shield view comes from the level and the grid together: "Beginner" only knows mm, also while the grid is stored
// in mil, which is the default. What a field shows and how it is read must be the same unit, and every readout has it too, also after
// the level has changed with the view open. #143 A field shows a rounded value, so typing in one of a pair leaves the other alone.
// #144 An emptied field is no input, and an outline that stays the same is no step.
// The real module in jsdom.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { SHIELD_GRID_STORAGE_KEY, type ShieldGridConfig, type ShieldUnit } from '../core/shield';
import { settingsStore } from '../store';
import type { DerivedWorkspace } from '../types';
import { closeSheet } from '../ui/layout/sheet';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { swapForGndPoints } from './helpers/shield-gnd-points';
import { pointer } from './helpers/shield-touch-env';
import { derive, state } from './helpers/project-state';

type Level = 'beginner' | 'intermediate' | 'professional';

const X = '[data-opt-part-x]';
const Y = '[data-opt-part-y]';
const HEIGHT = '[data-gfx-height]';
const STROKE = '[data-gfx-stroke]';
const PLACES = [['desktop', 1440], ['sheet', 900]] as const;

const originalWidth = window.innerWidth;
const originalGetContext = HTMLCanvasElement.prototype.getContext;
const setWidth = (value: number): void => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value }); };
const q = <T extends HTMLElement = HTMLInputElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const click = (sel: string): void => q<HTMLElement>(sel).click();
const text = (sel: string): string => q<HTMLElement>(sel).textContent!.replace(/\s+/g, ' ').trim();
const buttonOf = (label: string): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)!.includes(label))!;

let mod: WorkspaceModule;
/** What the canvas writes, newest last. */
let written: string[];
const project = (): DerivedWorkspace => ({ ...derive(), board: getBoardById('kcomp-v2')! });
/** As the settings do it: the level alone hides the Shield for "Beginner", then the project is drawn again. */
function setLevel(level: Level): void {
  settingsStore.applyPreset(level, false);
  settingsStore.setFeature('shieldWorkspace', true, false);
  mod?.onProjectChange?.(project());
}
function open(level: Level, stored: ShieldUnit | null, width = 1440): void {
  if (stored) localStorage.setItem(SHIELD_GRID_STORAGE_KEY, JSON.stringify({ unit: stored }));
  setLevel(level);
  setWidth(width);
  const host = document.createElement('div');
  document.body.appendChild(host);
  mod = createShieldWorkspaceModule();
  mod.mount(host, {
    getDerived: project, getActiveNodeId: () => 'main', switchWorkspace: async (id) => id, openHardwareCodeTab: () => {}, setSection: () => {},
    t: (key, params) => (params?.step ? `${key} ${params.step}` : key)
  });
  mod.onViewportChange!({ size: width < 1024 ? 'medium' : 'expanded' });
  document.querySelector<HTMLElement>('[data-shield-cli-autotype].active')?.click(); // letters choose a tool
}
const storedGrid = (): Partial<ShieldGridConfig> => JSON.parse(localStorage.getItem(SHIELD_GRID_STORAGE_KEY) ?? '{}') as Partial<ShieldGridConfig>;
const storedUnit = (): unknown => storedGrid().unit;

const key = (name: string): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
};
const mouse = (at: { x: number; y: number }): void => {
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) pointer(q('.shield-canvas'), type, at, 'mouse');
};
const hover = (at: { x: number; y: number }): void => pointer(q('.shield-canvas'), 'pointermove', at, 'mouse');
/** Types a value and presses Enter: what the field shows then. */
function type(sel: string, value: string): string {
  const field = q(sel);
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  mod.onProjectChange!(project()); // the shell does this 180 ms later
  return q(sel).value;
}
function arrowUp(sel: string): string {
  const field = q(sel);
  field.stepUp();
  return type(sel, field.value);
}
/** On the desktop the panel is beside the board, below that width in a sheet: returns where. */
function options(width: number): string {
  if (width >= 1024) return '.shield-options-bar ';
  click('[data-shield-sheet="options"]');
  return '.sheet ';
}
function properties(width: number): string {
  if (width >= 1024) return '.shield-inspector ';
  buttonOf('shield.touchActions').click();
  buttonOf('action.properties').click();
  return '.sheet ';
}
const tool = (id: string): void => click(`[data-shield-rail-slot] [data-tool-mode="${id}"]`);
const phase = (id: string): void => click(`[data-shield-phase="${id}"]`);
function place(footprintId = 'Jumper_Wire_RM10.16mm', at = { x: 300, y: 300 }): void {
  if (window.innerWidth < 1024) click('[data-toggle-bom]');
  click(`[data-place-fp^="${footprintId}"]`);
  mouse(at);
}
function drawText(): void {
  tool('text');
  mouse({ x: 300, y: 300 });
  for (let i = 0; i < 2; i++) key('Escape'); // the text at the pointer, then the tool
}
const part = (): { xUm: number; yUm: number } => {
  const { xUm, yUm } = state.shield!.parts.find((p) => p.footprintId === 'Jumper_Wire_RM10.16mm')!;
  return { xUm, yUm };
};
const graphic = () => state.shield!.graphics[0];

beforeEach(() => {
  document.body.innerHTML = '';
  state.shield = null;
  state.circuit = null;
  localStorage.removeItem(SHIELD_GRID_STORAGE_KEY);
  written = [];
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(this, args);
    return ctx && Object.assign(ctx, { fillText: (s: string) => { written.push(s); } });
  } as typeof originalGetContext;
  for (const [prop, value] of [['clientWidth', 800], ['clientHeight', 600]] as const) {
    Object.defineProperty(HTMLCanvasElement.prototype, prop, { configurable: true, get: () => value });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  closeSheet();
  mod.unmount();
  settingsStore.applyPreset('beginner', false);
  localStorage.removeItem(SHIELD_GRID_STORAGE_KEY);
  state.shield = null;
  state.circuit = null;
  setWidth(originalWidth);
  for (const prop of ['clientWidth', 'clientHeight']) delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>)[prop];
});

describe('#142 "Beginner": what is typed is read in mm, as the field shows it', () => {
  it.each([['the default, mil', null], ['mil', 'mil'], ['mm', 'mm']] as const)('X and Y of a part, grid stored in %s', (_name, stored) => {
    open('beginner', stored);
    place();
    expect(type(X, '30')).toBe('30');
    expect(part().xUm).toBe(30_000);
    expect(type(Y, '35.5')).toBe('35.5');
    expect([part(), q(X).value], 'Y leaves X alone').toEqual([{ xUm: 30_000, yUm: 35_500 }, '30']);
    expect([type(X, '12.25'), part()], 'X leaves Y alone').toEqual(['12.25', { xUm: 12_250, yUm: 35_500 }]);
  });

  it.each(PLACES)('height and stroke width of a text on the board, %s', (_name, width) => {
    open('beginner', 'mil', width);
    drawText();
    const at = properties(width);
    expect([type(at + HEIGHT, '2'), graphic().heightUm]).toEqual(['2', 2000]);
    expect([type(at + STROKE, '0.3'), graphic().strokeWidthUm]).toEqual(['0.3', 300]);
    expect([arrowUp(at + HEIGHT), arrowUp(at + STROKE), graphic().heightUm, graphic().strokeWidthUm]).toEqual(['2.1', '0.35', 2100, 350]);
  });

  it.each(PLACES)('height and stroke width of the next text, %s', (_name, width) => {
    open('beginner', 'mil', width);
    tool('text');
    const at = options(width);
    expect([type(`${at}[data-draw-text-h]`, '2'), type(`${at}[data-draw-text-sw]`, '0.3')]).toEqual(['2', '0.3']);
    closeSheet();
    mouse({ x: 300, y: 300 });
    expect([graphic().heightUm, graphic().strokeWidthUm]).toEqual([2000, 300]);
  });

  it.each(PLACES)('drill and diameter of a via, %s', (_name, width) => {
    open('beginner', 'mil', width);
    phase('route');
    tool('via');
    const at = options(width);
    expect([type(`${at}[data-opt-via-drill]`, '0.4'), type(`${at}[data-opt-via-diam]`, '0.9')]).toEqual(['0.4', '0.9']);
    closeSheet();
    mouse({ x: 300, y: 300 });
    expect(state.shield!.vias.map((v) => [v.drillUm, v.diameterUm])).toEqual([[400, 900]]);
  });

  it('the widths in the list of the track tool are mm too', () => {
    open('beginner', 'mil');
    phase('route');
    tool('route');
    const list = q<HTMLSelectElement>('[data-opt-route-width]');
    expect([...list.options].slice(1).map((o) => [o.textContent, o.value])).toEqual([
      ['0.25 mm', '250'], ['0.4 mm', '400'], ['0.6 mm', '600'], ['0.8 mm', '800'], ['1.2 mm', '1200']
    ]);
  });
});

/** Every number field with a unit, also those "Beginner" has no tool for: the level can change while one is open. */
const FIELDS: ReadonlyArray<[name: string, sel: string, mm: string, mil: string, prepare: () => void]> = [
  ['X', X, '30', '1200', () => place()],
  ['Y', Y, '35', '1450', () => place()],
  ['via drill', '[data-opt-via-drill]', '0.4', '21', () => { phase('route'); tool('via'); }],
  ['via diameter', '[data-opt-via-diam]', '0.9', '41', () => { phase('route'); tool('via'); }],
  ['line width', '[data-draw-width]', '0.35', '11', () => tool('wire')],
  ['arc width', '[data-draw-width]', '0.35', '11', () => tool('arc')],
  ['circle width', '[data-draw-width]', '0.35', '11', () => tool('circle')],
  ['polygon width', '[data-draw-width]', '0.35', '11', () => tool('polygon')],
  ['text height', '[data-draw-text-h]', '2', '71', () => tool('text')],
  ['text stroke', '[data-draw-text-sw]', '0.3', '13', () => tool('text')],
  ['symbol size', '[data-draw-svg-size]', '9', '320', () => tool('svg')],
  ['height of a graphic', HEIGHT, '2.5', '71', drawText],
  ['stroke of a graphic', STROKE, '0.3', '13', drawText]
];

describe('#142 every field takes over what it shows, in each level and unit', () => {
  it.each(FIELDS)('%s', (_name, sel, mm, mil, prepare) => {
    open('professional', 'mil');
    prepare();
    for (const [level, value] of [['professional', mil], ['beginner', mm], ['intermediate', mil], ['beginner', mm]] as const) {
      setLevel(level);
      expect([level, type(sel, value)]).toEqual([level, value]);
      expect(q(sel).closest('label')!.textContent + (q(sel).getAttribute('aria-label') ?? '')).not.toContain(level === 'beginner' ? 'mil)' : 'mm)');
    }
    expect(storedUnit(), 'the choice of the higher level is kept').toBe('mil');
  });

  it('clearance of a copper area', () => {
    open('professional', 'mil');
    tool('polygon');
    const layer = q<HTMLSelectElement>('[data-draw-layer]');
    layer.value = 'B.Cu';
    layer.dispatchEvent(new Event('change', { bubbles: true }));
    const CLEARANCE = '[data-draw-zone-clr]';
    expect(type(CLEARANCE, '21')).toBe('21');
    setLevel('beginner');
    expect(q(CLEARANCE).value).toBe('0.53');
    expect(type(CLEARANCE, '0.4')).toBe('0.4');
    setLevel('professional');
    expect(q(CLEARANCE).value).toBe('15.7');
  });
});

describe('#142 nothing changes for the higher levels', () => {
  it.each([
    ['intermediate', 'mil', '1200', 30_480, '1450', 36_830], ['professional', 'mil', '1200', 30_480, '1450', 36_830],
    ['intermediate', 'mm', '30', 30_000, '35', 35_000], ['professional', 'mm', '30', 30_000, '35', 35_000]
  ] as const)('%s, %s: X and Y', (level, unit, x, xUm, y, yUm) => {
    open(level, unit);
    place();
    expect([type(X, x), type(Y, y), part()]).toEqual([x, y, { xUm, yUm }]);
    expect(text('.shield-inspector .shield-prop-coords')).toContain(unit === 'mil' ? 'X: 1200.0 mil Y: 1450.0 mil' : 'X: 30.00 mm Y: 35.00 mm');
  });

  it.each(['intermediate', 'professional'] as const)('%s: the unit is chosen in the grid dialog, and its fields follow', (level) => {
    open(level, null);
    click('[data-toggle-popover="grid"]');
    const [SIZE, ALT] = ['[data-grid-size-input]', '[data-grid-alt-input]'];
    expect([type(SIZE, '50'), type(ALT, '10')]).toEqual(['50', '10']);
    click('[data-grid-unit="mm"]');
    expect([q(SIZE).value, q(ALT).value, storedUnit()]).toEqual(['1.27', '0.254', 'mm']);
    expect([type(SIZE, '0.5'), type(ALT, '0.1')]).toEqual(['0.5', '0.1']);
    expect(storedGrid()).toMatchObject({ sizeUm: 500, altSizeUm: 100, unit: 'mm' });
    click('[data-grid-unit="mil"]');
    expect([q(SIZE).value, storedUnit()]).toEqual(['19.7', 'mil']);
  });

  it.each(['intermediate', 'professional'] as const)('%s: own width of a track', (level) => {
    open(level, 'mil');
    tool('route');
    expect([type('[data-opt-route-width-num]', '21'), q('[data-opt-route-width-num]').getAttribute('aria-label')]).toEqual(['21', 'Custom Trace Width (mil)']);
  });
});

/** Each readout once per level: the grid is stored in mil all the time. */
const LEVELS = [['beginner', 'mm', 'mil'], ['intermediate', 'mil', 'mm'], ['professional', 'mil', 'mm']] as const;

describe('#142 the readouts have the same unit as the fields', () => {
  const AT = { x: 300, y: 300 };
  const TO = { x: 400, y: 360 };
  /** Pads with a net, for a track. */
  function withNets(): void {
    place('Jumper_Wire_RM10.16mm', AT);
    key('Escape');
    swapForGndPoints('Jumper_Wire_RM10.16mm');
    mod.onProjectChange!(project());
  }

  it.each(LEVELS)('%s, desktop: inspector, cursor, status bar and ruler', (level, unit, other) => {
    open(level, 'mil');
    place();
    const seen = [text('.shield-inspector .shield-prop-coords'), text('[data-toggle-popover="grid"]')];
    hover(TO);
    seen.push(text('[data-shield-cursor]'));
    tool('ruler');
    written = [];
    for (const [t, at] of [['pointerdown', AT], ['pointermove', TO], ['pointerup', TO]] as const) pointer(q('.shield-canvas'), t, at, 'mouse');
    seen.push(text('.shield-options-bar .shield-opt-pill'), written.find((s) => s.includes('ΔX'))!);
    for (const s of seen) {
      expect(s).toMatch(new RegExp(`\\d ${unit}\\b`));
      expect(s).not.toMatch(new RegExp(`\\b${other}\\b`));
    }
  });

  it.each(LEVELS)('%s: size of a circle and of an arc while it is drawn', (level, unit) => {
    open('professional', 'mil');
    for (const [id, points] of [['circle', [AT]], ['arc', [AT, { x: 350, y: 250 }]]] as const) {
      tool(id);
      for (const at of points) mouse(at);
      setLevel(level);
      written = [];
      hover(TO);
      expect(written.filter((s) => /\bR \d/.test(s)).pop(), id).toMatch(new RegExp(`R [\\d.]+ ${unit}\\)?$`));
      setLevel('professional');
      for (let i = 0; i < 2; i++) key('Escape');
    }
  });

  it.each(LEVELS)('%s, below the desktop width: bars, arrows and the actions of a track', (level, unit, other) => {
    open(level, 'mil', 900);
    withNets();
    mouse(AT);
    const seen = [text('.shield-touch-text'), text('[data-nudge-step]'), q('[data-nudge-step]').getAttribute('aria-label')!, q('[data-shield-sheet="grid"]').getAttribute('aria-label')!];
    key('Escape');
    phase('route');
    tool('ruler');
    for (const [t, at] of [['pointerdown', AT], ['pointermove', TO], ['pointerup', TO]] as const) pointer(q('.shield-canvas'), t, at, 'mouse');
    seen.push(text('.shield-touch-text'));
    tool('route');
    const width = q<HTMLSelectElement>(`${options(900)}[data-opt-route-width]`);
    width.value = width.options[2].value;
    width.dispatchEvent(new Event('change', { bubbles: true }));
    closeSheet();
    seen.push(text('.shield-mobile-tool small'));
    mouse(AT);
    seen.push(text('.shield-touch-text'));
    mouse(TO);
    for (let i = 0; i < 2; i++) key('Escape');
    expect(state.shield!.traces.length).toBeGreaterThan(0);
    const [track] = state.shield!.traces;
    expect(track.widthUm).toBe(unit === 'mm' ? 400 : 406);
    const at = { x: AT.x + 20, y: AT.y }; // on its first, level piece
    for (const t of ['pointerdown', 'pointerup', 'pointerleave']) pointer(q('.shield-canvas'), t, at);
    buttonOf('shield.touchActions').click();
    seen.push([...document.querySelectorAll('.sheet *')].map((e) => e.textContent!).find((s) => /^shield\.trace · /.test(s))!);
    for (const s of seen) {
      expect(s).toMatch(new RegExp(`\\d ${unit}\\b`));
      expect(s).not.toMatch(new RegExp(`\\b${other}\\b`));
    }
  });
});

describe('#142 the level changes while the Shield is open', () => {
  it('fields, readouts and widths follow at once, the board and the stored grid stay', () => {
    open('beginner', 'mil');
    place();
    type(X, '30.48');
    type(Y, '35.56');
    const board = JSON.stringify(state.shield);
    const seen = (): string[] => [q(X).value, q(Y).value, q(X).getAttribute('aria-label')!, text('.shield-inspector .shield-prop-coords'), text('[data-toggle-popover="grid"]')];
    const mm = ['30.48', '35.56', 'Part X (mm)', 'X: 30.48 mm Y: 35.56 mm 0°', '⊞ 0.635 mm'];
    const mil = ['1200', '1400', 'Part X (mil)', 'X: 1200.0 mil Y: 1400.0 mil 0°', '⊞ 25 mil'];
    expect(seen()).toEqual(mm);
    for (const [level, want] of [['intermediate', mil], ['beginner', mm], ['professional', mil], ['intermediate', mil], ['beginner', mm]] as const) {
      setLevel(level);
      expect([level, ...seen()]).toEqual([level, ...want]);
    }
    expect([JSON.stringify(state.shield) === board, storedUnit()]).toEqual([true, 'mil']);
  });

  it('a unit chosen with a higher level comes back with it', () => {
    open('professional', 'mil');
    click('[data-toggle-popover="grid"]');
    click('[data-grid-unit="mm"]');
    place();
    for (const [level, x] of [['beginner', '20'], ['professional', '21'], ['beginner', '22']] as const) {
      setLevel(level);
      expect([type(X, x), part().xUm, storedUnit()]).toEqual([x, Number(x) * 1000, 'mm']);
    }
  });

  it('the grid dialog has its size fields only with the higher levels, and reads them in the stored unit', () => {
    open('beginner', 'mil');
    click('[data-toggle-popover="grid"]');
    expect([document.querySelector('[data-grid-unit]'), document.querySelector('[data-grid-size-input]')]).toEqual([null, null]);
    expect([...document.querySelectorAll('[data-grid-size-um]')].map((b) => b.textContent)).toEqual(['2.54', '1.27', '0.635']);
    click('[data-grid-size-um="1270"]');
    expect([text('[data-toggle-popover="grid"]'), storedUnit()]).toEqual(['⊞ 1.27 mm', 'mil']);
    setLevel('professional');
    expect([q('[data-grid-size-input]').value, type('[data-grid-size-input]', '20')]).toEqual(['50', '20']);
    expect(storedGrid().sizeUm).toBe(508);
  });
});

describe('#143 only the field that was changed is read', () => {
  const [WIDTH, HEIGHT_MM] = ['[data-outline-w]', '[data-outline-h]'];
  const UNITS = [['beginner', 'mm'], ['intermediate', 'mm'], ['intermediate', 'mil'], ['professional', 'mm'], ['professional', 'mil']] as const;
  const CASES = UNITS.flatMap(([level, unit]) => PLACES.map(([where, width]) => ({ level, unit, where, width })));
  /** Moves the part without a step, as a loaded project has it. */
  function put(xUm: number, yUm: number): void {
    state.shield = { ...state.shield!, parts: state.shield!.parts.map((p) => (p.footprintId === 'Jumper_Wire_RM10.16mm' ? { ...p, xUm, yUm } : p)) };
    mod.onProjectChange!(project());
  }
  type Rect = readonly [minX: number, minY: number, maxX: number, maxY: number];
  function putOutline([minX, minY, maxX, maxY]: Rect): void {
    state.shield = { ...state.shield!, outline: { ...state.shield!.outline, baseRectUm: { minX, minY, maxX, maxY } } };
    mod.onProjectChange!(project());
  }
  const outline = (): Rect => {
    const { minX, minY, maxX, maxY } = state.shield!.outline.baseRectUm!;
    return [minX, minY, maxX, maxY];
  };

  it.each(CASES)('$level, $unit, $where: X and Y of a part', ({ level, unit, width }) => {
    open(level, level === 'beginner' ? 'mil' : unit, width);
    place();
    // Neither is a value the fields can show: 67.94 and 50.16 mm, 2675.2 and 1974.8 mil
    const [xUm, yUm] = unit === 'mm' ? [67_945, 50_165] : [67_949, 50_161];
    put(xUm, yUm);
    const at = options(width);
    const [value, um] = unit === 'mm' ? ['35.56', 35_560] : ['1450', 36_830];
    expect([type(at + Y, value), part()]).toEqual([value, { xUm, yUm: um }]);
    put(xUm, yUm);
    expect([type(at + X, value), part()]).toEqual([value, { xUm: um, yUm }]);
  });

  it('mm: a part on the grid of 25 mil is still on it in the other direction', () => {
    open('professional', 'mm');
    place();
    put(67_945, 50_165);
    type(Y, '35.56');
    expect(part().xUm % 635).toBe(0);
    click('[data-toggle-popover="grid"]');
    click('[data-grid-unit="mil"]');
    expect(text('.shield-inspector .shield-prop-coords')).toContain('X: 2675.0 mil Y: 1400.0 mil');
  });

  it.each([['mm', 67_945, 50_165], ['mil', 67_949, 50_161]] as const)('%s: arrow keys in one field, then in the other', (unit, xUm, yUm) => {
    open('professional', unit);
    place();
    put(xUm, yUm);
    const um = (shown: string): number => Math.round(Number(shown) * (unit === 'mm' ? 1000 : 25.4));
    for (let i = 0; i < 3; i++) expect([um(arrowUp(Y)), part().xUm]).toEqual([part().yUm, xUm]);
    expect(part().yUm).toBeGreaterThan(yUm);
    const y = part().yUm;
    for (let i = 0; i < 3; i++) expect([um(arrowUp(X)), part().yUm]).toEqual([part().xUm, y]);
    expect(part().xUm).toBeGreaterThan(xUm);
  });

  it('the field that was typed in is rounded to whole µm as before', () => {
    open('professional', 'mm');
    place();
    put(67_945, 50_165);
    expect([type(X, '30.1234'), part()]).toEqual(['30.12', { xUm: 30_123, yUm: 50_165 }]);
    expect([type(Y, '35.4567'), part()]).toEqual(['35.46', { xUm: 30_123, yUm: 35_457 }]);
  });

  it('the other coordinate is the one the part has now, also when the bar was not drawn again', () => {
    open('professional', 'mm');
    place();
    put(67_945, 50_165);
    const [x, y] = [q(X), q(Y)];
    put(67_943, 50_163);
    expect([q(X) === x, q(Y) === y], 'the fields look the same, so they stay').toEqual([true, true]);
    type(Y, '35.5');
    expect(part()).toEqual({ xUm: 67_943, yUm: 35_500 });
    put(67_945, 50_165);
    put(67_943, 50_163);
    type(X, '30.5');
    expect(part()).toEqual({ xUm: 30_500, yUm: 50_163 });
  });

  it('one step per input, back to the exact position, and none without a change', () => {
    open('professional', 'mm');
    place();
    const start = part();
    type(X, '30');
    type(X, '30.00');
    type(Y, '35');
    type(Y, '35.0');
    expect(part()).toEqual({ xUm: 30_000, yUm: 35_000 });
    mod.history!.undo();
    expect(part()).toEqual({ xUm: 30_000, yUm: start.yUm });
    mod.history!.undo();
    expect(part()).toEqual(start);
    mod.history!.undo();
    expect(state.shield!.parts.some((p) => p.footprintId === 'Jumper_Wire_RM10.16mm'), 'the step before placed the part').toBe(false);
  });

  /** 56.25 x 58.88 mm around the headers, as "Compact" makes it. The fields show 56.3 and 58.9. */
  const RECT: Rect = [12_750, 4000, 69_000, 62_880];
  it.each(PLACES)('width and height of the outline, %s', (_name, width) => {
    open('professional', 'mil', width);
    const at = options(width);
    putOutline(RECT);
    expect([q(at + WIDTH).value, q(at + HEIGHT_MM).value]).toEqual(['56.3', '58.9']);
    expect([type(at + WIDTH, '60'), outline()]).toEqual(['60.0', [10_875, 4000, 70_875, 62_880]]);
    mod.history!.undo();
    expect(outline()).toEqual(RECT);
    mod.onProjectChange!(project());
    expect([type(at + HEIGHT_MM, '64'), outline()]).toEqual(['64.0', [12_750, 1440, 69_000, 65_440]]);
    mod.history!.undo();
    expect(outline()).toEqual(RECT);
  });

  it('outline: the arrow keys leave the other side alone, and it is the one of now', () => {
    open('professional', 'mil');
    putOutline(RECT);
    const [w, h] = [q(WIDTH), q(HEIGHT_MM)];
    const moved: Rect = [12_760, 4010, 69_010, 62_890];
    putOutline(moved);
    expect([q(WIDTH) === w, q(HEIGHT_MM) === h], 'the fields look the same, so they stay').toEqual([true, true]);
    for (let i = 0; i < 3; i++) arrowUp(WIDTH);
    expect([outline()[1], outline()[3]]).toEqual([4010, 62_890]);
    expect(outline()[2] - outline()[0]).toBeGreaterThan(57_000);
    putOutline(RECT);
    putOutline(moved);
    for (let i = 0; i < 3; i++) arrowUp(HEIGHT_MM);
    expect([outline()[0], outline()[2]]).toEqual([12_760, 69_010]);
    expect(outline()[3] - outline()[1]).toBeGreaterThan(60_000);
  });
});

describe('#144 an emptied field is no input, an outline that stays the same is no step', () => {
  const [WIDTH, HEIGHT_MM] = ['[data-outline-w]', '[data-outline-h]'];
  const SIDES = [['width', WIDTH], ['height', HEIGHT_MM]] as const;
  const BOTH = PLACES.flatMap(([where, width]) => SIDES.map(([side, sel]) => ({ where, width, side, sel })));
  const UNITS = [['beginner', 'mm'], ['professional', 'mm'], ['professional', 'mil']] as const;
  const CASES = UNITS.flatMap(([level, unit]) => PLACES.map(([where, width]) => ({ level, unit, where, width })));
  const board = (): string => JSON.stringify(state.shield);
  const rect = () => state.shield!.outline.baseRectUm;
  const size = (): number[] => { const r = rect()!; return [r.maxX - r.minX, r.maxY - r.minY]; };
  /** Changes the project from outside, as loading one does: the steps start again from there. */
  function put(patch: Partial<NonNullable<typeof state.shield>>): void {
    state.shield = { ...state.shield!, ...patch };
    mod.onProjectChange!(project());
  }
  const move = (xUm: number, yUm: number): void => put({ parts: state.shield!.parts.map((p) => (p.footprintId === 'Jumper_Wire_RM10.16mm' ? { ...p, xUm, yUm } : p)) });
  /** 56.25 x 58.88 mm around the headers: the fields show 56.3 and 58.9. */
  const RECT = { minX: 12_750, minY: 4000, maxX: 69_000, maxY: 62_880 };
  const putOutline = (): void => put({ outline: { ...state.shield!.outline, baseRectUm: RECT } });
  /** Undoes everything: how many steps there were. */
  function steps(): number {
    let n = 0;
    for (; mod.history!.canUndo(); n++) mod.history!.undo();
    return n;
  }

  it.each(CASES)('$level, $unit, $where: X and Y of a part', ({ level, unit, width }) => {
    open(level, unit, width);
    place();
    // Neither is a value the fields can show, so reading the shown one again would move the part
    const [xUm, yUm] = unit === 'mm' ? [67_945, 50_165] : [67_949, 50_161];
    move(xUm, yUm);
    const at = options(width);
    const before = board();
    for (const sel of [at + X, at + Y, at + X]) {
      const shown = q(sel).value;
      expect([type(sel, ''), part(), board() === before], sel).toEqual([shown, { xUm, yUm }, true]);
    }
    expect(steps()).toBe(0);
  });

  it('the stored value is back at once, and the next number counts', () => {
    open('professional', 'mm');
    place();
    move(67_945, 50_165);
    const field = q(X);
    field.focus();
    field.value = '';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    expect([field.isConnected, field.value, document.activeElement === field], 'nothing was drawn again').toEqual([true, '67.94', true]);
    expect([type(X, '30'), part()]).toEqual(['30', { xUm: 30_000, yUm: 50_165 }]);
    expect([type(X, ''), part()]).toEqual(['30', { xUm: 30_000, yUm: 50_165 }]);
  });

  it('a typed 0 still counts', () => {
    open('professional', 'mm');
    place();
    move(67_945, 50_165);
    expect([type(X, '0'), part()]).toEqual(['0', { xUm: 0, yUm: 50_165 }]);
    expect([type(Y, '0'), part()]).toEqual(['0', { xUm: 0, yUm: 0 }]);
    expect([type(WIDTH, '0'), size()[0]], 'the smallest one around the headers').toEqual(['53.3', 53_260]);
    expect(steps()).toBe(3);
  });

  it.each(BOTH)('the $side of an outline, $where', ({ width, sel }) => {
    open('professional', 'mil', width);
    const at = options(width);
    const preset = board();
    const shown = q(at + sel).value;
    expect([type(at + sel, ''), board() === preset, rect()], 'the fixed one of a preset').toEqual([shown, true, undefined]);
    putOutline();
    const stored = board();
    expect([type(at + sel, ''), board() === stored]).toEqual([sel === WIDTH ? '56.3' : '58.9', true]);
    expect(steps()).toBe(0);
  });

  it.each(BOTH)('less than the headers need, typed four times, is one step: $side, $where', ({ width, sel }) => {
    open('professional', 'mil', width);
    const at = options(width);
    putOutline();
    const smallest = type(at + sel, '20');
    const after = board();
    expect(Number(smallest)).toBeGreaterThan(50);
    expect(rect()).not.toEqual(RECT);
    for (let i = 0; i < 3; i++) expect([type(at + sel, '20'), board() === after]).toEqual([smallest, true]);
    expect(steps()).toBe(1);
    expect(rect()).toEqual(RECT);
  });

  it.each(SIDES)('the largest %s typed again is no step', (_side, sel) => {
    open('professional', 'mil');
    putOutline();
    // It ends 45 mm beside the board and is centred anew each time, so it takes some inputs to get there
    let [changes, largest] = [0, board()];
    for (type(sel, '220'); board() !== largest && changes < 40; type(sel, '220')) [changes, largest] = [changes + 1, board()];
    expect(changes).toBeLessThan(40);
    expect(type(sel, '220')).toBe(sel === WIDTH ? '220.0' : '190.0');
    expect(board() === largest).toBe(true);
    expect(steps()).toBe(changes);
  });

  it.each(SIDES)('the same %s written in another way is no step, 0.1 mm more is one', (_side, sel) => {
    open('professional', 'mil');
    putOutline();
    type(sel, '70');
    const after = board();
    expect([type(sel, '70.00'), board() === after]).toEqual(['70.0', true]);
    type(sel, '70.1');
    expect(steps()).toBe(2);
  });

  it('arrow down at the smallest width stays there without a step, arrow up goes on', () => {
    open('professional', 'mil');
    putOutline();
    const smallest = type(WIDTH, '20');
    const after = board();
    for (let i = 0; i < 3; i++) {
      const field = q(WIDTH);
      field.stepDown();
      expect(field.value).toBe('53');
      expect([type(WIDTH, field.value), board() === after]).toEqual([smallest, true]);
    }
    expect(Number(arrowUp(WIDTH))).toBeGreaterThan(Number(smallest));
    expect(steps()).toBe(2);
  });

  it.each(SIDES)('a fixed outline of a preset is rebuilt by the first input, also with the %s it already has', (_side, sel) => {
    open('professional', 'mil');
    const list = q<HTMLSelectElement>('[data-shield-preset]');
    list.value = 'full-cutout';
    list.dispatchEvent(new Event('change', { bubbles: true }));
    mod.onProjectChange!(project());
    expect([rect(), q(WIDTH).value, q(HEIGHT_MM).value]).toEqual([undefined, '135.0', '100.0']);
    const same = q(sel).value;
    expect(type(sel, same)).toBe(same);
    expect(rect()).toEqual({ minX: 0, minY: 0, maxX: 135_000, maxY: 100_000 });
    const rebuilt = board();
    expect([type(sel, same), board() === rebuilt]).toEqual([same, true]);
    expect(steps(), 'the preset and the first input').toBe(2);
  });
});
