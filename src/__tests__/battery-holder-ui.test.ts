// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #165 Battery holder in the views: section per level, measuring card with its drawing, parts list, and the way from the Shield
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { addDiscretePart, connectToJack, createEmptyCircuit } from '../core/circuit';
import { html } from '../core/html';
import { parseHolderFootprintId } from '../core/shield';
import { setLocale, setLocaleAsync, t } from '../i18n/index';
import { appBus, settingsStore, type NamedSkillPreset } from '../store';
import type { CircuitPartInstance } from '../types';
import { buildHolderLines } from '../ui/circuit/holder-bom';
import { openHolderCard, type HolderPatch } from '../ui/circuit/holder-editor';
import { renderHolderSectionHtml } from '../ui/circuit/holder-section';
import { syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { setHtml } from '../ui/markup';
import { bindPlacementSession } from '../ui/workbench/placement/session';
import { bindCoachFixes, renderPreflightCoachHtml } from '../workspaces/views/shield/coach-panel';
import { bindHolderButton, renderHolderButtonHtml } from '../workspaces/views/shield/holder-inspector';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { derive, state, useBoard } from './helpers/project-state';
import { until } from './helpers/waiting';

type Params = CircuitPartInstance['params'];
const el = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;
const card = (): HTMLElement | null => document.querySelector('#holderCard');
const mm = (key: string): HTMLInputElement => el(`[data-holder-mm="${key}"]`);
const point = (key: string, i: number, axis: 'x' | 'y'): HTMLInputElement => el(`[data-holder-point="${key}"][data-i="${i}"][data-axis="${axis}"]`);
const isShown = (sel: string): boolean => {
  const node = document.querySelector<HTMLElement>(sel);
  return node !== null && node.closest('[hidden]') === null;
};
const notes = (): string => el('[data-holder-notes]').textContent ?? '';
const drawing = (): string => el('[data-holder-drawing]').innerHTML;

function type(field: HTMLInputElement, value: string, isFinished = true): void {
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  if (isFinished) field.dispatchEvent(new Event('change', { bubbles: true }));
}
function choose(key: string, value: string): void {
  const select = el<HTMLSelectElement>(`[data-holder-choice="${key}"]`);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
const battery = (params: Params): CircuitPartInstance =>
  addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params }).part;

/** The open card and everything it hands over. */
function open(params: Params, level: NamedSkillPreset = 'intermediate'): HolderPatch[] {
  settingsStore.applyPreset(level);
  const patches: HolderPatch[] = [];
  openHolderCard(battery(params), (patch) => patches.push(patch));
  return patches;
}

beforeEach(() => {
  useBoard('kcomp-v2');
  Object.assign(state, { active: [], circuit: null, shield: null, onboard: {} });
});
afterEach(() => {
  card()?.querySelector<HTMLElement>('[data-holder-close]')!.click();
  setLocale('en');
  settingsStore.applyPreset('beginner');
  Object.assign(state, { active: [], circuit: null, shield: null });
});

describe('section in the inspector', () => {
  const keysOf = (params: Params, level: NamedSkillPreset): string[] =>
    [...String(renderHolderSectionHtml(battery(params), undefined, level)).matchAll(/data-param-key="(\w+)"/g)].map((m) => m[1]);

  it('beginners see it only when something was chosen before', () => {
    expect(renderHolderSectionHtml(battery({ cells: 3 }), undefined, 'beginner')).toBeNull();
    expect(keysOf({ cells: 3, holderMount: 'taped' }, 'beginner')).toContain('holderMount');
  });

  it('offers only holders and arrangements for these cells', () => {
    expect(keysOf({ cells: 3 }, 'intermediate')).toEqual(['holderMount', 'holderPreset', 'holderLayout']);
    const nineVolt = String(renderHolderSectionHtml(battery({ cellType: '9V' }), undefined, 'intermediate'));
    expect(nineVolt).toContain('Rapid');
    expect(nineVolt).not.toContain('holderLayout');
    expect(keysOf({ cells: 3, holderPreset: 'rs-pro-1854646' }, 'intermediate'), 'the data sheet knows the arrangement').not.toContain('holderLayout');
  });

  it('soldering needs a holder with pins or the professional level', () => {
    const canSolder = (params: Params, level: NamedSkillPreset): boolean => String(renderHolderSectionHtml(battery(params), undefined, level)).includes('value="soldered"');
    expect([canSolder({ cells: 3 }, 'intermediate'), canSolder({ cells: 3 }, 'professional'), canSolder({ cells: 3, holderMount: 'soldered' }, 'intermediate')]).toEqual([false, true, true]);
  });

  it('says where the size comes from and what is missing', () => {
    const html = String(renderHolderSectionHtml(battery({ cells: 3, holderMount: 'screwed', holderHoles: 'row', holderLengthMm: 61.5 }), undefined, 'intermediate'));
    expect(html).toMatch(/61\.5 × [\d.]+ × [\d.]+ mm · measured, computed/);
    expect(html).toContain('Still missing for the mounting: D · Hole to hole, E · Hole diameter.');
  });
});

describe('measuring card', () => {
  it('starts empty: the rule stands behind the fields, not in them', () => {
    open({ cells: 3 });
    expect([mm('holderLengthMm').value, mm('holderWidthMm').value, mm('holderHeightMm').value]).toEqual(['', '', '']);
    expect(Number(mm('holderWidthMm').placeholder)).toBeGreaterThan(40);
    expect(el('[data-holder-src="holderWidthMm"]').textContent).toBe('computed');
    expect(isShown('[data-holder-row="holderHoleDistMm"]')).toBe(false);
    expect(isShown('[data-holder-reset]')).toBe(false);
  });

  it('the drawing follows every key, the design only the finished input', () => {
    const patches = open({ cells: 3 });
    const before = drawing();
    type(mm('holderLengthMm'), '61.5', false);
    expect(drawing()).not.toBe(before);
    expect(drawing()).toContain('</tspan> 61.5<');
    expect(patches).toEqual([]);
    type(mm('holderLengthMm'), '61.53');
    type(mm('holderLengthMm'), '61.53');
    expect(patches, 'exactly what was typed, and once').toEqual([{ holderLengthMm: 61.53 }]);
    expect(el('[data-holder-src="holderLengthMm"]').textContent).toBe('measured');
    type(mm('holderLengthMm'), '');
    expect(patches[1]).toEqual({ holderLengthMm: '' });
    expect(drawing()).toBe(before);
  });

  it('asks about an odd measure but takes it, and refuses what cannot be one', () => {
    const patches = open({ cells: 3 });
    type(mm('holderLengthMm'), '85');
    expect(notes()).toMatch(/A · Length: really 85 mm\? Usual are about \d+/);
    type(mm('holderLengthMm'), '9999', false);
    expect(mm('holderLengthMm').getAttribute('aria-invalid')).toBe('true');
    type(mm('holderLengthMm'), '9999');
    expect(notes()).toMatch(/A · Length: from \d+ to \d+ mm\./);
    expect([mm('holderLengthMm').value, mm('holderLengthMm').hasAttribute('aria-invalid')]).toEqual(['85', false]);
    expect(patches).toEqual([{ holderLengthMm: 85 }]);
  });

  it('draws no hole before D and E are measured', () => {
    open({ cells: 3, holderMount: 'screwed' });
    choose('holderHoles', 'row');
    expect(isShown('[data-holder-row="holderHoleDistMm"]')).toBe(true);
    expect([mm('holderHoleDistMm').placeholder, el('[data-holder-src="holderHoleDistMm"]').textContent]).toEqual(['', 'missing']);
    expect(drawing()).toContain('</tspan> ?<');
    type(mm('holderHoleDistMm'), '30');
    expect(drawing()).not.toContain('hd-hole');
    type(mm('holderHoleMm'), '3.4');
    expect(drawing().match(/class="hd-hole"/g)).toHaveLength(2);
    expect(notes()).toContain('print the 1:1 paper template');
  });

  it('adds one hole when the inner edges were measured', () => {
    const patches = open({ cells: 3, holderMount: 'screwed', holderHoles: 'row', holderHoleDistMm: 27, holderHoleMm: 3 });
    choose('holderHoleSpan', 'inner');
    expect(notes()).toContain('27 + 3 = 30 mm from centre to centre');
    expect(mm('holderHoleDistMm').value, 'the reading stays').toBe('27');
    expect(patches).toEqual([{ holderHoleSpan: 'inner' }]);
    choose('holderHoleSpan', 'center');
    expect(patches[1], 'the usual choice is no entry').toEqual({ holderHoleSpan: '' });
  });

  it('shows a data sheet as such, and the own measure beats it', () => {
    const patches = open({ cells: 3, holderPreset: 'rs-pro-1854646', holderMount: 'screwed' });
    expect(el('.holder-sheet').textContent).toMatch(/^RS PRO .* data sheet read on 2026-/);
    expect([mm('holderHoleDistMm').value, el('[data-holder-src="holderHoleDistMm"]').textContent]).toEqual(['', 'data sheet']);
    const fromSheet = Number(mm('holderHoleDistMm').placeholder);
    expect(fromSheet).toBeGreaterThan(5);
    type(mm('holderHoleDistMm'), String(fromSheet + 0.4));
    expect(patches).toEqual([{ holderHoleDistMm: fromSheet + 0.4 }]);
    expect(el('[data-holder-src="holderHoleDistMm"]').textContent).toBe('measured');
  });

  it('own positions and pins are for professionals', () => {
    const values = (key: string): string[] => [...el<HTMLSelectElement>(`[data-holder-choice="${key}"]`).options].map((o) => o.value);
    open({ cells: 3 });
    expect([values('holderHoles').includes('free'), values('holderConnection').includes('pins')]).toEqual([false, false]);
    el('[data-holder-close]').click();

    const patches = open({ cells: 3 }, 'professional');
    choose('holderHoles', 'free');
    expect([isShown('[data-holder-point-row="holderHolePoints:0"]'), isShown('[data-holder-point-row="holderHolePoints:1"]')]).toEqual([true, false]);
    type(point('holderHolePoints', 0, 'x'), '10');
    expect(patches, 'half a point is none').toEqual([{ holderHoles: 'free' }]);
    type(point('holderHolePoints', 0, 'y'), '20.5');
    expect(patches[1]).toEqual({ holderHolePoints: '10,20.5' });
    expect(isShown('[data-holder-point-row="holderHolePoints:1"]')).toBe(true);
    choose('holderConnection', 'pins');
    expect([isShown('[data-holder-pins]'), isShown('[data-holder-row="holderExit"]')]).toEqual([true, false]);
  });

  it('"Discard my measures" takes back the card, not the choice of the inspector', () => {
    const patches = open({ cells: 3, holderMount: 'screwed', holderLayout: '3x1', holderLengthMm: 70, holderHoles: 'row', holderHoleDistMm: 30 });
    el('[data-holder-reset] button').click();
    expect(patches).toEqual([{ holderLengthMm: '', holderHoles: '', holderHoleDistMm: '' }]);
    expect([mm('holderLengthMm').value, isShown('[data-holder-reset]')]).toEqual(['', false]);
  });

  it('Escape takes what was typed last, closes only the card and gives the focus back', () => {
    const button = document.body.appendChild(document.createElement('button'));
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    button.focus();
    const patches = open({ cells: 3 });
    const field = mm('holderWidthMm');
    // A browser sends `change` before `blur`; jsdom does not
    field.addEventListener('blur', () => field.dispatchEvent(new Event('change', { bubbles: true })));
    type(field, '48', false);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(card()).toBeNull();
    expect(patches).toEqual([{ holderWidthMm: 48 }]);
    expect(behind).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    document.removeEventListener('keydown', behind);
    button.remove();
  });

  it.each([['de', /^Batteriehalter$/, /wirklich 85,5 mm\?/], ['sq', /Mbajtës/i, /85,5 mm/]] as const)('%s: words and decimal comma', async (locale, title, note) => {
    await setLocaleAsync(locale);
    open({ cells: 3 });
    expect(el('#holderCardTitle').textContent).toMatch(title);
    type(mm('holderLengthMm'), '85.5');
    expect(notes()).toMatch(note);
    expect(card()!.textContent).not.toMatch(/holder\.\w+/);
    expect(drawing()).toContain('</tspan> 85,5<');
  });
});

describe('parts list of the lab sheet', () => {
  const lines = (params: Params): string[] => buildHolderLines(battery(params).params, { name: 'DC plug', spec: '5.5 × 2.1 mm' }).map((l) => `${l.qty}× ${l.name} (${l.spec})`);

  it('counts screws only for holes that exist', () => {
    expect(lines({ cells: 3, holderMount: 'screwed', holderHoles: 'row', holderHoleMm: 3.2 }).join()).not.toContain('Screw');
    expect(lines({ cells: 3, holderMount: 'screwed', holderHoles: 'row', holderHoleMm: 3.2, holderHoleDistMm: 30 })).toContain('2× Screw M3 with nut (for the holder)');
    expect(lines({ cellType: '9V', holderPreset: 'rapid-18-0590', holderMount: 'screwed' }).find((l) => l.includes('Screw'))).toMatch(/^3× /);
  });

  it('a holder with a plug needs no second plug, one with studs needs a clip', () => {
    expect(lines({ cells: 8 }).filter((l) => l.includes('DC plug'))).toEqual(['1× DC plug (5.5 × 2.1 mm)']);
    expect(lines({ cells: 8, holderConnection: 'plug' })).toEqual([expect.stringMatching(/^1× .*with DC plug · 5\.5 × 2\.1 mm\)$/)]);
    expect(lines({ cells: 8, holderConnection: 'studs' }).some((l) => l.startsWith('1× Battery clip'))).toBe(true);
  });
});

describe('from the Hardware inspector', () => {
  let unbind = (): void => {};
  beforeAll(() => {
    document.body.innerHTML = `
      <div id="catalogSourceSwitch" class="hidden"><button data-cat-src="modules"></button><button data-cat-src="circuit"></button></div>
      <div id="modulesCatalogBody"></div><div id="circuitCatalogPanel" class="hidden"></div>
      <svg id="masterSvg" viewBox="0 0 1320 690"><g id="circuitWiresLayer"></g><g id="circuitLayer"></g><g id="pinFlagsLayer"></g><g id="dragOverlayLayer"></g></svg>
      <div id="hwStageModeSwitch" class="hidden"><button data-hw-stage="workbench"></button><button data-hw-stage="schematic"></button></div>
      <div id="hwSchematicOverlay" class="hidden"></div><div id="circuitWireBanner" class="hidden"></div>
      <div id="circuitInspectorSlot" class="hidden"></div><span id="currentText"></span>`;
    unbind = bindPlacementSession();
  });
  afterAll(() => { unbind(); document.body.innerHTML = ''; });

  it('stores the measure in the battery and shows it in the section', async () => {
    settingsStore.applyPreset('intermediate');
    const board = getBoardById('kcomp-v2')!;
    const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), 'battery', { params: { cells: 8, holderMount: 'screwed' } });
    state.circuit = connectToJack(doc, board, part.id);
    await syncHardwareCircuitUi(derive());
    appBus.emit('target:flash', { circuitPartId: part.id });
    await until(() => expect(document.querySelector('#circuitInspectorSlot [data-holder-card]')).not.toBeNull());
    expect(el('#circuitInspectorSlot').textContent).toContain(t('holder.noJack'));
    el('#circuitInspectorSlot [data-holder-card]').click();
    type(mm('holderLengthMm'), '111.5');
    expect(state.circuit!.parts[0].params).toMatchObject({ holderLengthMm: 111.5 });
    el('[data-holder-close]').click();
    await syncHardwareCircuitUi(derive()); // in the app, `workspace:recompute` does that
    expect(el('#circuitInspectorSlot .holder-size').textContent).toMatch(/^111\.5 × .*measured, computed$/);
  });
});

describe('from the Shield', () => {
  it('the finding and the button of the part open the same card', () => {
    const board = getBoardById('kcomp-v2')!;
    state.circuit = addDiscretePart(createEmptyCircuit(board.id), 'battery', { params: { cells: 3, holderMount: 'screwed', holderHoles: 'row', holderHoleMm: 3.2 } }).doc;
    settingsStore.applyPreset('intermediate');
    const store = new ShieldSessionStore();
    store.hydrateForBoard(board);
    const holder = store.doc!.parts.find((p) => p.partDefId === 'battery')!;
    const refresh = vi.fn();
    const host = document.createElement('div');
    setHtml(host, html`${renderPreflightCoachHtml(store, t)}${renderHolderButtonHtml(holder, t)}`);
    bindCoachFixes(host, store, refresh);
    bindHolderButton(host, store, refresh);

    const finding = store.preflight!.issues.find((i) => i.code === 'HOL_NOT_MEASURED')!;
    host.querySelector<HTMLElement>(`[data-coach-fix="${finding.id}"]`)!.click();
    expect(card()).not.toBeNull();
    type(mm('holderHoleDistMm'), '31');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(parseHolderFootprintId(store.doc!.parts.find((p) => p.id === holder.id)!.footprintId)!.holes!.at).toHaveLength(2);
    expect(store.preflight!.issues.some((i) => i.code === 'HOL_NOT_MEASURED')).toBe(false);
    el('[data-holder-close]').click();

    host.querySelector<HTMLElement>('[data-holder-card]')!.click();
    expect(mm('holderHoleDistMm').value).toBe('31');
    expect(renderHolderButtonHtml({ ...holder, partDefId: 'resistor' }, t)).toBeNull();
  });
});

describe('start of the app', () => {
  it('loads neither holders nor the Shield and circuit engines', () => {
    const src = resolve(process.cwd(), 'src');
    const seen = new Set<string>();
    const queue = [resolve(src, 'main.ts')];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const m of readFileSync(file, 'utf8').matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.[^']+)'|^import\s+'(\.[^']+)'/gm)) {
        const base = resolve(dirname(file), m[1] ?? m[2]);
        const target = [`${base}.ts`, `${base}/index.ts`].find((p) => existsSync(p));
        if (target) queue.push(target);
      }
    }
    expect(seen.size, 'the walk works').toBeGreaterThan(150);
    const heavy = [...seen].map((f) => relative(src, f).replaceAll('\\', '/')).filter((f) => /^(core\/(shield|circuit)|ui\/circuit)\/|^catalog\/holder/.test(f));
    expect(heavy).toEqual([]);
  });
});
