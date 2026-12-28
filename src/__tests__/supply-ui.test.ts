// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #155, #185 Batteries and adapters in the Hardware tab: who sees them, the short list, the card in three languages, warnings,
// the current gauge, the lab sheet, the schematic and the Shield
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveBoard, getActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addDiscretePart, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, resolvePartChoice, syncHardwareAndCircuitToShield } from '../core/circuit';
import { computeCriticalWarnings, computeCurrentBudget, computeSupplies } from '../core/hardware';
import { renderAutoSchematicSvg, solveShieldDcOperatingPoint } from '../core/shield';
import { boardToMaster } from '../core/routing';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { appBus, deriveWorkspace, settingsStore, uiSessionStore, type NamedSkillPreset } from '../store';
import { getHistoryDepth } from '../store/project';
import type { CircuitDocument, CircuitPartInstance } from '../types';
import { CIRCUIT_PART_W } from '../ui/circuit/part-svg';
import { getCircuitUiScope, syncHardwareCircuitUi } from '../ui/circuit-bridge';
import { renderCurrent } from '../ui/inspector/warnings-footer';
import { buildSupplyBomLines } from '../ui/modals/labsheet-supply';
import { bindPlacementSession } from '../ui/workbench/placement/session';
import { initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { state } from './helpers/project-state';

let unbind = (): void => {};

const el = (sel: string): HTMLElement => document.querySelector<HTMLElement>(sel)!;
const isHidden = (sel: string): boolean => el(sel).classList.contains('hidden');
const sync = (): Promise<void> => syncHardwareCircuitUi(deriveWorkspace());
const parts = (): ReadonlyArray<CircuitPartInstance> => state.circuit?.parts ?? [];

/** A circuit with one source at the jack (or unwired on a board without one). */
function circuitWith(choice: string, params: CircuitPartInstance['params'] = {}): CircuitDocument {
  const board = getActiveBoard();
  const c = resolvePartChoice(choice);
  const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), c.partDefId, { params: { ...c.params, ...params } });
  return connectToJack(doc, board, part.id);
}

async function showCard(choice: string, params?: CircuitPartInstance['params']): Promise<HTMLElement> {
  state.circuit = circuitWith(choice, params);
  await sync();
  return el('.supply-card');
}

// The controller binds to the page once, so all tests share one page.
beforeAll(() => {
  document.body.innerHTML = `
    <div id="catalogSourceSwitch" class="hidden">
      <button data-cat-src="modules">Modules</button><button data-cat-src="circuit" data-i18n="circuit.srcDiscrete">Discrete</button>
    </div>
    <div id="modulesCatalogBody"></div><div id="circuitCatalogPanel" class="hidden"></div>
    <svg id="masterSvg" viewBox="0 0 1320 690"><g id="circuitWiresLayer"></g><g id="circuitLayer"></g><g id="pinFlagsLayer"></g><g id="dragOverlayLayer"></g></svg>
    <div id="hwStageModeSwitch" class="hidden"><button data-hw-stage="workbench"></button><button data-hw-stage="schematic"></button></div>
    <div id="hwSchematicOverlay" class="hidden"></div><div id="circuitWireBanner" class="hidden"></div>
    <div id="circuitInspectorSlot" class="hidden"></div><span id="currentText"></span>`;
  const unbinds = [bindPlacementSession(), appBus.on('workspace:recompute', () => { void sync(); })];
  unbind = () => unbinds.forEach((off) => off());
});

afterAll(() => {
  unbind();
  document.body.innerHTML = '';
});

beforeEach(() => {
  setActiveBoard('kcomp-v2');
  Object.assign(state, { active: [], circuit: null, shield: null, onboard: {} });
});

afterEach(async () => {
  setLocale('en');
  setActiveBoard('kcomp-v2');
  settingsStore.applyPreset('beginner');
  Object.assign(state, { active: [], circuit: null, shield: null });
  await sync();
});

// First in the file: later tests find the circuit code already loaded.
describe('Intermediate loads the circuit code on demand', () => {
  it('only the switch at first; the first click loads the list with sources and the parts of their lead', async () => {
    settingsStore.applyPreset('intermediate');
    await sync();
    expect([isHidden('#catalogSourceSwitch'), isHidden('#circuitCatalogPanel'), isHidden('#hwStageModeSwitch')]).toEqual([false, true, true]);
    expect(el('[data-cat-src="circuit"]').textContent).toBe('Power');
    expect(el('#circuitCatalogPanel').innerHTML).toBe('');

    el('[data-cat-src="circuit"]').click();
    await vi.waitFor(() => expect(isHidden('#circuitCatalogPanel')).toBe(false));
    const ids = [...document.querySelectorAll<HTMLElement>('.circuit-std-btn')].map((b) => b.dataset.hwAddPart);
    expect(ids).toEqual(['battery:9V', 'battery:6xAA', 'battery:8xAA', 'dc-adapter', 'switch', 'fuse', 'diode']);
    expect(document.querySelectorAll('.circuit-pal-more [data-hw-add-part]').length).toBe(20);
    expect(document.querySelector('[data-circuit-cat]')).toBeNull();
    expect(isHidden('#hwStageModeSwitch')).toBe(true);
  });
});

describe('results of the concept in every language', () => {
  const EXPECTED = {
    en: { 'battery:4xAA': /too weak: DC jack needs at least 7\.8 V, but there are only 6\.0 V\. Better: 8× AA\./, 'battery:6xAA': /\+5V stable for only about \d+ % .*Better: 8× AA\./, 'battery:8xAA': /\+5V stays stable for about \d+ to \d+ hours\./, 'battery:9V': /9 V\) keeps \+5V stable for only about \d+ %/ },
    de: { 'battery:4xAA': /zu schwach: DC-Buchse braucht mindestens 7,8 V, vorhanden sind nur 6,0 V\. Besser: 8× AA\./, 'battery:6xAA': /\+5V nur mit etwa \d+ % .*Besser: 8× AA\./, 'battery:8xAA': /\+5V bleibt etwa \d+ bis \d+ Stunden stabil\./, 'battery:9V': /9 V\) hält \+5V nur mit etwa \d+ %/ },
    sq: { 'battery:4xAA': /shumë e dobët: Foleja DC kërkon të paktën 7,8 V, por ka vetëm 6,0 V\. Më mirë: 8× AA\./, 'battery:6xAA': /\+5V të qëndrueshme vetëm me rreth \d+ % .*Më mirë: 8× AA\./, 'battery:8xAA': /\+5V qëndron e qëndrueshme rreth \d+ deri \d+ orë\./, 'battery:9V': /9 V\) e mban \+5V të qëndrueshme vetëm me rreth \d+ %/ }
  } as const;
  const LIGHTS = { 'battery:4xAA': 'is-bad', 'battery:6xAA': 'is-warn', 'battery:8xAA': 'is-ok', 'battery:9V': 'is-warn' } as const;

  for (const locale of ['en', 'de', 'sq'] as const) {
    it(`${locale}: 4, 6, 8 AA and the 9 V block at the jack`, async () => {
      settingsStore.applyPreset('intermediate');
      await setLocaleAsync(locale);
      for (const [choice, light] of Object.entries(LIGHTS)) {
        const card = await showCard(choice);
        expect(card.classList.contains(light), choice).toBe(true);
        expect(card.querySelector('summary')!.textContent, choice).toMatch(EXPECTED[locale][choice as keyof typeof LIGHTS]);
        expect(card.textContent, `${choice}: every text is translated`).not.toMatch(/supply\.|tip\.|\{\w+\}/);
      }
    });
  }
});

describe('who sees the supply', () => {
  const SCOPES: Record<NamedSkillPreset, string> = { beginner: 'off', intermediate: 'power', professional: 'full' };

  it('from Intermediate on, by a switch of its own; a battery in the project shows it in every level', () => {
    for (const [preset, scope] of Object.entries(SCOPES)) {
      settingsStore.applyPreset(preset as NamedSkillPreset);
      state.circuit = null;
      expect(getCircuitUiScope(), preset).toBe(scope);
      state.circuit = circuitWith('battery:6xAA');
      expect(getCircuitUiScope(), `${preset} with a battery`).toBe(scope === 'full' ? 'full' : 'power');
      state.circuit = addDiscretePart(state.circuit, 'resistor').doc;
      expect(getCircuitUiScope(), `${preset} with other parts`).toBe('full');
    }
    settingsStore.applyPreset('beginner');
    state.circuit = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'diode').doc;
    expect(getCircuitUiScope(), 'a diode alone is an ordinary circuit').toBe('full');
  });

  it('a placed battery wires itself to the jack, the next one does not', async () => {
    settingsStore.applyPreset('intermediate');
    await sync();
    el('[data-cat-src="circuit"]').click();
    await vi.waitFor(() => expect(isHidden('#circuitCatalogPanel')).toBe(false));
    const quickAdd = (id: string) => el(`[data-hw-add-part="${id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    quickAdd('battery:8xAA');
    await sync();
    quickAdd('battery:9V');
    await sync();
    expect(parts().map((p) => [p.refDes, p.valueLabel, p.pinNets])).toEqual([
      ['BT1', '8× AA', { '+': 'NET_DC_IN', '-': 'NET_GND' }],
      ['BT2', '9 V', {}]
    ]);
    expect(isHidden('#hwStageModeSwitch'), 'the schematic comes with the first part').toBe(false);
    expect(el('.supply-card').textContent).toContain('Not connected to the board yet.');
    expect(document.querySelector('[data-supply-jack]'), 'the jack is taken').toBeNull();
    const jackX = boardToMaster(getActiveBoard().pins.DCJ_PLUS.x, 0).x;
    expect(parts()[0].workbenchPos!.x + CIRCUIT_PART_W, 'beside the jack, so no lead crosses the board').toBeLessThan(jackX);
    expect(parts()[1].workbenchPos, 'without a jack at the usual place').toBeUndefined();
  });

  it('offers the way to the Shield only when something would be on it', async () => {
    settingsStore.applyPreset('intermediate');
    await showCard('battery:8xAA');
    expect(document.querySelector('[data-open-shield-ws]')).toBeNull();
    state.circuit = addDiscretePart(state.circuit!, 'diode').doc;
    await sync();
    expect(document.querySelector('[data-open-shield-ws]')).not.toBeNull();
  });

  it('and that way leads there (#165)', async () => {
    settingsStore.applyPreset('intermediate');
    initWorkspaceShell();
    state.circuit = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'diode').doc;
    await sync();
    expect(uiSessionStore.get().activeWorkspace).toBe('hardware');
    el('[data-open-shield-ws]').click();
    expect(uiSessionStore.get().activeWorkspace).toBe('shield');
    resetWorkspaceShell();
  });
});

describe('the card', () => {
  it('shows the stations, the plug and the switch of the board', async () => {
    settingsStore.applyPreset('intermediate');
    const card = await showCard('battery:6xAA');
    const cells = [...card.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent!.trim()));
    expect(cells).toEqual([
      ['BT1 · 6× AA', '9.6 V', '7.8 V', '4.8 V'],
      ['D2 · Diode', '8.8 V', '7.0 V', '4.0 V'],
      ['IC4 · Regulator', '5.0 V ✓', '5.0 V ✓', '2.0 V ✗']
    ]);
    expect([...card.querySelectorAll('.supply-steps li')].map((li) => li.textContent)).toEqual(['Plug 5.5 × 2.1 mm, plus inside', 'Set switch S4 to EXT']);
    expect(card.textContent).not.toContain('room temperature');
    expect(document.querySelector('[data-param-key="chemistry"]')).toBeNull();
  });

  it('Professional adds heat, chemistry, measured current and own values', async () => {
    settingsStore.applyPreset('professional');
    expect((await showCard('battery:8xAA')).textContent).toMatch(/IC4 turns \d\.\d W into heat/);
    const keys = [...document.querySelectorAll<HTMLElement>('[data-part-param]')].map((f) => f.dataset.paramKey);
    expect(keys).toEqual(['cellType', 'cells', 'chemistry', 'measuredMa', 'capacityMah', 'cellMilliohm', 'holderMount', 'holderLayout']);
    const measured = el('[data-param-key="measuredMa"]') as HTMLInputElement;
    expect([measured.value, measured.placeholder]).toEqual(['', 'automatic']);
    measured.value = '62';
    measured.dispatchEvent(new Event('change'));
    await sync();
    expect(el('.supply-card').textContent).toContain('Current 62 mA (measured).');
    expect((await showCard('battery:4xAA')).textContent, 'no line for heat that nobody feels').not.toContain('into heat');
    await showCard('battery:9V');
    expect(document.querySelector('[data-param-key="cells"]'), 'a block has no number of cells').toBeNull();
  });

  it('a value of the expert stays visible in every level', async () => {
    settingsStore.applyPreset('beginner');
    await showCard('battery:8xAA', { measuredMa: 62 });
    expect(document.querySelector('[data-param-key="measuredMa"]')).not.toBeNull();
    expect(document.querySelector('[data-param-key="capacityMah"]')).toBeNull();
  });

  it('SUP-04 comes with a button that inserts the diode', async () => {
    settingsStore.applyPreset('intermediate');
    const doc = circuitWith('battery:8xAA');
    state.circuit = { ...doc, parts: doc.parts.map((p) => ({ ...p, pinNets: { '+': 'NET_VIN', '-': 'NET_GND' } })), nets: [
      { id: 'NET_VIN', label: 'VIN', kind: 'power', scope: 'board', boardPinIds: ['PWR_VIN'] },
      { id: 'NET_GND', label: 'GND', kind: 'gnd', scope: 'board', boardPinIds: ['PWR_GND1'] }
    ] };
    await sync();
    expect(el('.supply-card summary').textContent).toContain('No diode between BT1 and Pin VIN');
    el('[data-supply-insert="diode"]').click();
    await sync();
    expect(parts().map((p) => p.valueLabel)).toEqual(['8× AA', '1N5819']);
    el(`[data-select-cpart="${parts()[0].id}"]`).click();
    expect(el('.supply-card').classList.contains('is-ok')).toBe(true);
  });

  it('SUP-08 is a hint: the light stays green, nothing in the warnings, one button inserts both parts (#185)', async () => {
    settingsStore.applyPreset('intermediate');
    const SENTENCES = {
      en: ['The lead of BT1 has no switch and no fuse.', 'Insert switch and fuse'],
      de: ['In der Leitung von BT1 fehlen Schalter und Sicherung.', 'Schalter und Sicherung einfügen'],
      sq: ['Në kabllon e BT1 mungojnë çelësi dhe siguresa.', 'Shto çelës dhe siguresë']
    } as const;
    for (const locale of ['en', 'de', 'sq'] as const) {
      await setLocaleAsync(locale);
      const card = await showCard('battery:8xAA');
      expect(card.classList.contains('is-ok')).toBe(true);
      expect(card.querySelector('[data-supply-hint]')!.textContent).toContain(SENTENCES[locale][0]);
      expect([...card.querySelectorAll('[data-supply-insert]')].map((b) => b.textContent)).toEqual([SENTENCES[locale][1]]);
    }
    setLocale('en');
    await showCard('battery:8xAA');
    expect(computeCriticalWarnings().filter((w) => w.target?.circuitPartId)).toEqual([]);
    el('[data-supply-insert="switch fuse"]').click();
    await sync();
    expect(parts().map((p) => [p.refDes, p.valueLabel, p.params.place])).toEqual([['BT1', '8× AA', undefined], ['F1', 'PPTC 0.5 A', 'cable'], ['SW1', 'Slide SPDT', 'cable']]);
    expect(getCircuitUiScope(), 'still only the supply').toBe('power');
    const card = el('.supply-card');
    expect([card.classList.contains('is-ok'), card.querySelector('[data-supply-hint]'), card.querySelector('[data-supply-insert]')]).toEqual([true, null, null]);
    expect([...card.querySelectorAll('tbody th')].map((th) => th.textContent)).toEqual(['BT1 · 8× AA', 'F1 · Fuse', 'D2 · Diode', 'IC4 · Regulator']);
    expect(document.querySelector('[data-open-shield-ws]'), 'everything hangs in the cable').toBeNull();
  });

  it('the place is asked for parts of a lead only', async () => {
    settingsStore.applyPreset('professional');
    state.circuit = addDiscretePart(circuitWith('battery:8xAA'), 'diode').doc;
    await sync();
    el(`[data-select-cpart="${parts()[1].id}"]`).click();
    expect(document.querySelector('[data-param-key="place"]')).toBeNull();
    el(`[data-select-cpart="${parts()[0].id}"]`).click();
    el('[data-supply-insert]').click();
    await sync();
    el(`[data-select-cpart="${parts()[2].id}"]`).click();
    const place = el('[data-param-key="place"]') as HTMLSelectElement;
    expect([place.value, [...place.options].map((o) => o.textContent)]).toEqual(['cable', ['on the Shield', 'in the cable']]);
    place.value = 'shield';
    place.dispatchEvent(new Event('change'));
    await sync();
    expect('place' in parts()[2].params).toBe(false);
    expect((el('[data-param-key="place"]') as HTMLSelectElement).value).toBe('shield');
  });
});

describe('measuring the battery (#185)', () => {
  const button = (action: string): HTMLElement | null => document.querySelector(`[data-supply-monitor-action="${action}"]`);
  let stepsBefore = 0;

  beforeEach(() => {
    state.codeBlocks = [];
    settingsStore.applyPreset('intermediate');
    stepsBefore = getHistoryDepth().undo;
  });
  afterEach(() => {
    state.codeBlocks = [];
  });

  it('one click adds divider and code block as one step; the short power list stays', async () => {
    await showCard('battery:8xAA');
    expect(button('measure')!.textContent).toBe('Measure the battery');
    button('measure')!.click();
    await sync();
    expect(getHistoryDepth().undo - stepsBefore).toBe(1);
    expect(parts().map((p) => p.partDefId)).toEqual(['battery', 'resistor', 'resistor', 'capacitor-ceramic']);
    expect(state.codeBlocks.map((b) => b.type)).toEqual(['battery_monitor']);
    expect(getCircuitUiScope()).toBe('power');
    expect(el('[data-supply-monitor]').textContent).toBe('A3 (Analog) measures the battery through 20 kΩ and 10 kΩ. The code warns below 8.2 V (calculated).');
    expect([button('measure'), button('fit')]).toEqual([null, null]);
    const lines = buildSupplyBomLines(state.circuit, computeSupplies()).filter((l) => l.spec === 'for the battery measurement');
    expect(lines.map((l) => l.name)).toEqual(['20 kΩ 1%', '10 kΩ 1%', '100 nF']);
  });

  it('adds only the block when the divider is there, and corrects a divider that lets too much through', async () => {
    await showCard('battery:9V');
    button('measure')!.click();
    state.codeBlocks = [];
    await sync();
    expect(button('measure')!.textContent).toBe('Add the code block');
    button('measure')!.click();
    expect([parts().length, state.codeBlocks.length]).toEqual([4, 1]);

    state.circuit = { ...state.circuit!, parts: parts().map((p) => (p.partDefId === 'battery' ? { ...p, params: { ...p.params, cellType: 'AA', cells: 10 } } : p)) };
    await sync();
    expect(el('.supply-card').className).toContain('is-bad');
    for (const [locale, text] of [['en', 'can measure only up to 5.0 V'], ['de', 'messen kann er nur bis 5,0 V'], ['sq', 'vetëm deri në 5,0 V']] as const) {
      await setLocaleAsync(locale);
      await sync();
      expect(el('.supply-card').textContent).toContain(text);
    }
    button('fit')!.click();
    await sync();
    expect([el('.supply-card').className.includes('is-bad'), button('fit')]).toEqual([false, null]);
  });

  it('says why there is no button: no free pin, or a battery that is the reference itself', async () => {
    await showCard('battery:8xAA');
    const claim = (instanceId: string, pin: string) => ({ instanceId, compId: CATALOG.components.find((c) => c.pins.some((p) => p.role === 'ANALOG'))!.id, pinMap: { AO: pin } }) as unknown as (typeof state.active)[number];
    state.active = [claim('m1', 'A0'), claim('m2', 'A3')];
    await sync();
    expect([button('measure'), el('[data-supply-monitor]').textContent]).toEqual([null, 'No analog pin is free for measuring the battery.']);
    state.active = [];

    const { doc, part } = addDiscretePart(createEmptyCircuit('kcomp-v2'), 'battery', { params: resolvePartChoice('battery:4xAA').params, pinNets: { '+': 'NET_5V', '-': 'NET_GND' } });
    state.circuit = doc;
    expect(part.pinNets['+']).toBe('NET_5V');
    await sync();
    expect([button('measure'), el('[data-supply-monitor]').textContent!.includes('reference of the converter')]).toEqual([null, true]);
    await showCard('dc-adapter');
    expect([button('measure'), document.querySelector('[data-supply-monitor]')]).toEqual([null, null]);
  });
});

describe('a connector on the Shield (#185)', () => {
  const unwired = (choice: string): CircuitDocument => {
    const c = resolvePartChoice(choice);
    return addDiscretePart(createEmptyCircuit(getActiveBoard().id), c.partDefId, { params: c.params }).doc;
  };
  const ways = (): (string | null)[] => [...document.querySelectorAll('[data-supply-shield]')].map((b) => b.textContent);

  it('the card asks which one, in three languages; one click is one step, and the way to the Shield is offered', async () => {
    settingsStore.applyPreset('intermediate');
    state.circuit = unwired('battery:8xAA');
    for (const [locale, sentence, labels] of [
      ['en', 'Or through the Shield, with fuse, switch and diode:', ['JST XH', 'Screw terminal', 'DC jack']],
      ['de', 'Oder über das Shield, mit Sicherung, Schalter und Diode:', ['JST XH', 'Schraubklemme', 'DC-Buchse']],
      ['sq', 'Ose përmes Shield-it, me siguresë, çelës dhe diodë:', ['JST XH', 'Klemë me vida', 'Fole DC']]
    ] as const) {
      await setLocaleAsync(locale);
      await sync();
      expect(el('.supply-card').textContent).toContain(sentence);
      expect(ways()).toEqual(labels);
    }
    setLocale('en');
    await sync();
    const steps = getHistoryDepth().undo;
    el('[data-supply-shield="jst-xh"]').click();
    await sync();
    expect([getHistoryDepth().undo - steps, getCircuitUiScope(), ways()]).toEqual([1, 'power', []]);
    expect(parts().map((p) => p.refDes).sort()).toEqual(['BT1', 'D1', 'F1', 'J1', 'SW1']);
    expect(el('.supply-card').classList.contains('is-ok')).toBe(true);
    expect(document.querySelector('[data-supply-hint]'), 'nothing is missing in the lead').toBeNull();
    expect(isHidden('[data-open-shield-ws]')).toBe(false);
    expect(document.querySelector('#circuitLayer')!.innerHTML).not.toContain('<filter');
  });

  it('an adapter brings its plug, so only the jack is offered; a source with wires is not asked', async () => {
    settingsStore.applyPreset('intermediate');
    state.circuit = unwired('dc-adapter');
    await sync();
    expect([el('.supply-card').textContent!.includes('Or through the Shield, with a diode:'), ways()]).toEqual([true, ['DC jack']]);
    await showCard('battery:8xAA');
    expect(ways()).toEqual([]);
  });

  it('the parts list names the counterpart in the cable', () => {
    const lines = (connector: 'jst-xh' | 'terminal' | 'dc-jack'): string[] => {
      const doc = unwired('battery:8xAA');
      state.circuit = connectToShield(doc, getActiveBoard(), doc.parts[0].id, connector, 95);
      return buildSupplyBomLines(state.circuit, computeSupplies()).map((l) => `${l.qty}× ${l.name} | ${l.spec} | ${l.source}`);
    };
    const onShield = ['1× PPTC 0.5 A | in the lead · MF-R050 | F1', '1× Slide SPDT | in the lead | SW1', '1× 1N5819 | in the lead | D1'];
    expect(lines('jst-xh').filter((l) => /J1|JST/.test(l))).toEqual(['1× JST XH plug | XH 2P · with wires | BT1', '1× JST XH | XH 2P · on the Shield | J1']);
    expect(lines('dc-jack').filter((l) => /J1|DC/.test(l))).toEqual(['1× DC plug 5.5 × 2.1 mm | plus inside | BT1', '1× DC jack | DC 5.5/2.1 · on the Shield | J1']);
    for (const connector of ['jst-xh', 'terminal', 'dc-jack'] as const) expect(lines(connector)).toEqual(expect.arrayContaining(onShield));
  });
});

describe('warnings, current and lab sheet', () => {
  const texts = (): string[] => computeCriticalWarnings().map((w) => w.text);
  const load = (compId: string, count: number): void => {
    state.active = Array.from({ length: count }, (_, i) => ({ instanceId: `m${i}`, compId, pinMap: {} }) as unknown as (typeof state.active)[number]);
  };

  it('a warning names the finding and selects the source', async () => {
    settingsStore.applyPreset('intermediate');
    state.circuit = addDiscretePart(circuitWith('battery:4xAA'), 'diode').doc;
    await sync();
    const warning = computeCriticalWarnings().find((w) => w.target?.circuitPartId)!;
    expect(warning).toMatchObject({ critical: true, target: { pinId: 'DCJ_PLUS', circuitPartId: parts()[0].id } });
    el(`[data-select-cpart="${parts()[1].id}"]`).click();
    expect(document.querySelector('.supply-card')).toBeNull();
    appBus.emit('target:flash', warning.target!);
    expect(document.querySelector('.supply-card')).not.toBeNull();
  });

  it('with a source the limit of USB no longer applies, that of the source does', () => {
    const heavy = CATALOG.components.reduce((a, b) => ((b.currentMa || 0) > (a.currentMa || 0) ? b : a));
    load(heavy.id, Math.ceil(600 / heavy.currentMa!));
    expect(texts().some((s) => /USB/.test(s))).toBe(true);
    expect(computeCurrentBudget()).toMatchObject({ max: 500 });
    state.circuit = circuitWith('dc-adapter');
    expect(texts().filter((s) => /USB/.test(s))).toEqual([]);
    expect(computeCurrentBudget()).toMatchObject({ max: 1000, ref: 'PS1' });
    renderCurrent(deriveWorkspace().usbCurrent, computeSupplies());
    expect(el('#currentText').textContent).toMatch(/^PS1 ~\d+mA$/);
    state.circuit = circuitWith('battery:9V');
    expect(texts().some((s) => /suited for 100 mA at most/.test(s))).toBe(true);
  });

  it('the parts list names cells, holder or clip, plug and lead', () => {
    const lines = (doc: CircuitDocument): string[] => {
      state.circuit = doc;
      return buildSupplyBomLines(doc, computeSupplies()).map((l) => `${l.qty}× ${l.name} | ${l.spec} | ${l.source}`);
    };
    expect(lines(circuitWith('battery:6xAA'))).toEqual([
      '6× AA cell | Alkaline · 1.5 V | BT1',
      '1× Holder 6× AA | with wires | BT1',
      '1× DC plug 5.5 × 2.1 mm | plus inside · S4: EXT | BT1'
    ]);
    const battery = circuitWith('battery:6xAA');
    expect(lines(insertLeadParts(battery, getActiveBoard(), battery.parts[0].id, ['switch', 'fuse'])).slice(3)).toEqual([
      '1× PPTC 0.5 A | in the lead · MF-R050 | F1',
      '1× Slide SPDT | in the lead | SW1'
    ]);
    expect(lines(circuitWith('battery:9V'))[0]).toBe('1× 9 V block | Alkaline · 9.0 V | BT1');
    expect(lines(circuitWith('dc-adapter'))).toEqual(['1× Power adapter | 9 V DC, 1000 mA · DC plug 5.5 × 2.1 mm · plus inside · S4: EXT | PS1']);
    expect(lines(createEmptyCircuit('kcomp-v2'))).toEqual([]);
  });
});

describe('Shield and schematic', () => {
  const syncShield = (circuit: CircuitDocument | null, extra: object = {}) =>
    syncHardwareAndCircuitToShield({ board: getActiveBoard(), catalog: CATALOG, activeModules: [], circuit, ...extra }).doc;

  it('a source never gets onto the Shield, nor a net that only it uses', () => {
    const base = syncShield(null);
    const doc = syncShield(circuitWith('battery:6xAA'));
    expect(doc.parts).toEqual(base.parts);
    expect(doc.nets).toEqual(base.nets);
    const mixed = syncShield(addDiscretePart(circuitWith('battery:6xAA'), 'resistor').doc);
    expect(mixed.parts.filter((p) => p.sourceCircuitPartId).map((p) => p.partDefId)).toEqual(['resistor']);
  });

  it('a battery neither removes parts placed without a circuit nor keeps parts that left it', () => {
    const withResistor = addDiscretePart(circuitWith('battery:6xAA'), 'resistor').doc;
    const shield = syncShield(withResistor);
    const { sourceCircuitPartId: _source, ...resistor } = shield.parts.find((p) => p.sourceCircuitPartId)!;
    const existingShield = { ...shield, parts: [...shield.parts, { ...resistor, id: 'old', refDes: 'R9' }] };
    const next = syncShield(circuitWith('battery:6xAA'), { existingShield });
    expect(next.parts.filter((p) => p.role === 'discrete').map((p) => p.refDes)).toEqual(['R9']);
  });

  it('parts in the cable stay off the Shield, the others get their footprint (#185)', () => {
    const battery = circuitWith('battery:8xAA');
    const doc = insertLeadParts(battery, getActiveBoard(), battery.parts[0].id, ['switch', 'fuse']);
    expect(syncShield(doc).parts).toEqual(syncShield(null).parts);
    const fuse = doc.parts.find((p) => p.partDefId === 'fuse')!;
    const mixed = { ...doc, parts: doc.parts.map((p) => (p === fuse ? { ...p, params: { fuseModel: 'MF-R090' } } : p)) };
    expect(syncShield(mixed).parts.filter((p) => p.sourceCircuitPartId).map((p) => p.footprintId)).toEqual(['Fuse_PPTC_MF-R090']);
  });

  it('the DC view passes the voltage through fuse and switch (#185)', () => {
    const battery = circuitWith('battery:8xAA');
    const doc = syncShield(insertLeadParts(battery, getActiveBoard(), battery.parts[0].id, ['switch', 'fuse']), { includeOffBoard: true });
    expect(solveShieldDcOperatingPoint(doc, getActiveBoard()).nets.get('NET_DC_IN')?.voltageV).toBeCloseTo(12, 2);
    expect(renderAutoSchematicSvg(doc, getActiveBoard())).toContain('PPTC 0.5 A');
  });

  it('the schematic draws the source and the DC view knows its voltage', () => {
    const doc = syncShield(circuitWith('battery:8xAA'), { includeOffBoard: true });
    const report = solveShieldDcOperatingPoint(doc, getActiveBoard());
    expect(report.nets.get('NET_DC_IN')?.voltageV).toBe(12);
    expect(report.nets.get('NET_5V')?.voltageV).toBe(5);
    const svg = renderAutoSchematicSvg(doc, getActiveBoard(), { dcReport: report });
    expect(svg).toContain('BT1');
    expect(svg).toContain('8× AA');
    expect(svg).not.toContain('<filter');
  });
});
