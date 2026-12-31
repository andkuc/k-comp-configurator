// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #259 A battery or an adapter whose plus and minus are joined: which parts do it, and what card and warnings say
import { beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../boards';
import { addDiscretePart, connectToJack, connectToShield, createEmptyCircuit, insertLeadParts, listShieldConnectors, QUICK_SOURCES, resolvePartChoice } from '../core/circuit';
import { getWouldBeLoad } from '../core/hardware';
import { computeSupplyStatuses, pickOwnSupply } from '../core/power';
import { setLocale, setLocaleAsync } from '../i18n/index';
import { settingsStore } from '../store';
import { addComponent } from '../store/project';
import type { CircuitDocument, CircuitPartInstance, SupplyShort, SupplyStatus } from '../types';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { createDice, type Dice } from './design-record/dice';
import { battery, circuitOf, motor, relay, resistor, terminal, type Placed } from './helpers/load-circuits';
import { derive, state } from './helpers/project-state';
import { resetArchEnv } from './helpers/test-env';

const BOARD = BOARDS['kcomp-v2'];

const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];
const diode = (a: string, k: string): Placed => ['diode', { A: a, K: k }];
const button = (a: string, b: string): Placed => ['button', { '1': a, '2': b }];
const nmos = (d: string, s: string): Placed => ['nmos', { G: 'D5', D: d, S: s }];
const pnp = (e: string, c: string): Placed => ['pnp', { B: 'D6', E: e, C: c }];
const npn = (c: string, e: string): Placed => ['npn', { B: 'D6', C: c, E: e }];
const coil = (a: string, b: string): Placed => ['inductor', { '1': a, '2': b }];
const to5V = (from: string, to: string): Placed => ['lm78xx', { IN: from, OUT: to, GND: 'GND' }, { regModel: 'LM7805' }];
/** Its middle contact is joined with `first` or with `second`. */
const slide = (first: string, middle: string, second?: string): Placed => ['switch', { '1': first, '2': middle, ...(second ? { '3': second } : {}) }];
const lamp = (plus: string, loadMa = 300): Placed => terminal({ '1': plus, '2': 'GND' }, loadMa);

const statusOf = (...placed: ReadonlyArray<Placed>): SupplyStatus => computeSupplyStatuses(BOARD, circuitOf(...placed), BOARD.electrical.baseCurrentMa, [])[0];
const shortOf = (...placed: ReadonlyArray<Placed>): SupplyShort | undefined => statusOf(...placed).short;

beforeEach(() => { resetArchEnv('kcomp-v2'); setLocale('en'); settingsStore.applyPreset('professional', false); });

describe('plus and minus are joined all the time', () => {
  it.each<[string, string[], Placed[]]>([
    ['the same wire', [], [battery('BAT', 'BAT')]],
    ['both at GND', [], [battery('GND', 'GND')]],
    ['a fuse', ['F1'], [battery('BAT'), fuse('BAT', 'GND')]],
    ['a fuse straight to a minus without GND', ['F1'], [battery('BAT', 'BACK'), fuse('BACK', 'BAT')]],
    ['two fuses, one in each wire', ['F1', 'F2'], [battery('BAT', 'BACK'), fuse('BAT', 'GND'), fuse('BACK', 'GND')]],
    ['the lead of a motor whose end hangs at GND', ['F1', 'D1'], [battery('BAT'), fuse('BAT', 'F'), diode('F', 'GND'), ...motor('F', 'M', 300)]],
    ['a regulator with its output at GND', ['U1'], [battery('BAT', 'GND', { cells: 6 }), to5V('BAT', 'GND')]],
    ['an adjustable regulator', ['U1'], [battery('BAT', 'GND', { cells: 6 }), ['lm317', { IN: 'BAT', OUT: 'GND', ADJ: 'X' }]]],
    ['a fuse behind the diode of the jack', ['F1'], [battery('DC_IN', 'GND', { cells: 6 }), fuse('VIN', 'GND')]],
    ['the same behind a fuse in the lead', ['F1', 'F2'], [battery('BAT', 'GND', { cells: 6 }), fuse('BAT', 'DC_IN'), fuse('VIN', 'GND')]],
    ['an adapter', ['F1'], [['dc-adapter', { '+': 'BAT', '-': 'GND' }], fuse('BAT', 'GND')]]
  ])('%s', (_name, refs, placed) => {
    expect(shortOf(...placed)).toEqual({ refs, isClosed: true });
  });

  it('is said before a short circuit that a switch can open, and by the shortest way', () => {
    expect(shortOf(battery('BAT'), slide('BAT', 'GND'), fuse('BAT', 'F'), fuse('F', 'GND'))).toEqual({ refs: ['F1', 'F2'], isClosed: true });
    expect(shortOf(battery('BAT', 'BACK'), fuse('BACK', 'F'), fuse('F', 'BAT'), diode('BAT', 'BACK'))?.refs).toEqual(['D1']);
  });

  it('no load gets any current, and that is why the card said the battery was not connected', () => {
    const { state: lead, report, short } = statusOf(battery('BAT'), lamp('BAT'), fuse('BAT', 'GND'));
    expect([lead, report, short?.refs]).toEqual(['open', undefined, ['F1']]);
  });

  it('is said of a battery with swapped wires, too', () => {
    expect(statusOf(battery('GND', '5V'), fuse('5V', 'GND'))).toMatchObject({ state: 'reversed', short: { refs: ['F1'], isClosed: true } });
  });

  it('every source has its own', () => {
    const circuit = circuitOf(battery('A'), battery('B'), fuse('B', 'GND'), fuse('A', '5V'));
    expect(computeSupplyStatuses(BOARD, circuit, 100, []).map((s) => s.short?.refs)).toEqual([undefined, ['F1']]);
  });
});

describe('plus and minus are joined as soon as something closes', () => {
  it.each<[string, string[], Placed[]]>([
    ['the switch of the battery, with a fuse behind it at GND', ['SW1', 'F1'], [battery('BAT'), slide('OUT', 'BAT'), fuse('OUT', 'GND')]],
    ['a switch whose second contact hangs at GND', ['SW1'], [battery('BAT'), slide('OUT', 'BAT', 'GND'), lamp('OUT')]],
    ['two switches', ['SW1', 'SW2'], [battery('BAT'), slide('OUT', 'BAT'), slide('OUT', 'GND')]],
    ['a button', ['SW1'], [battery('BAT'), button('BAT', 'GND')]],
    ['a MOSFET without its motor', ['Q1'], [battery('BAT'), nmos('BAT', 'GND')]],
    ['a PNP behind a switch', ['SW1', 'Q1'], [battery('BAT'), slide('OUT', 'BAT'), pnp('OUT', 'GND')]],
    ['a relay at rest', ['K1'], [battery('BAT'), relay('BAT', 'OUT', 'GND')]],
    ['a flyback diode the wrong way round', ['D1', 'Q1'], [battery('BAT'), terminal({ '1': 'BAT', '2': 'M' }, 300), diode('BAT', 'M'), nmos('M', 'GND')]],
    ['a switch in the minus wire', ['F1', 'SW1'], [battery('BAT', 'BACK'), fuse('BAT', 'GND'), slide('BACK', 'GND')]]
  ])('%s', (_name, refs, placed) => {
    expect(shortOf(...placed)).toEqual({ refs, isClosed: false });
  });
});

describe('this is no short circuit', () => {
  it.each<[string, Placed[]]>([
    ['a motor with its MOSFET and its flyback diode', [battery('BAT'), ...motor('BAT', 'M', 300)]],
    ['a motor nobody has entered the current of', [battery('BAT'), ...motor('BAT', 'M', 0)]],
    ['a motor bridge of transistors', [battery('BAT'), pnp('BAT', 'M1'), npn('M1', 'GND'), pnp('BAT', 'M2'), npn('M2', 'GND'), terminal({ '1': 'M1', '2': 'M2' }, 300)]],
    ['the same behind a switch', [battery('BAT'), slide('ON', 'BAT'), pnp('ON', 'M1'), npn('M1', 'GND')]],
    ['a motor bridge of buttons', [battery('BAT'), button('BAT', 'M1'), button('M1', 'GND'), button('BAT', 'M2'), button('M2', 'GND')]],
    ['a motor bridge of two relays', [battery('BAT'), relay('M1', 'BAT', 'GND'), relay('M2', 'BAT', 'GND'), terminal({ '1': 'M1', '2': 'M2' }, 300)]],
    ['a switch that turns the board on or joins it with GND', [battery('BAT'), slide('BAT', 'OUT', 'GND'), lamp('OUT')]],
    ['a boost converter', [battery('BAT'), coil('BAT', 'L'), nmos('L', 'GND'), diode('L', 'OUT'), lamp('OUT')]],
    ['an electromagnet', [battery('BAT'), slide('OUT', 'BAT'), coil('OUT', 'GND')]],
    ['a resistor, an LED and a relay coil', [battery('BAT'), resistor('BAT', 'GND', 10), ['led', { A: 'BAT', K: 'GND' }], ['relay', { COIL1: 'BAT', COIL2: 'GND' }]]],
    ['a diode against swapped wires', [battery('BAT'), diode('GND', 'BAT')]],
    ['a fuse at GND while the minus wire is missing', [battery('BAT', 'BACK'), fuse('BAT', 'GND')]],
    ['a source with one wire or none', [['battery', { '+': 'GND' }], ['battery', { '-': 'GND' }], ['battery', {}], fuse('BAT', 'GND')]]
  ])('%s', (_name, placed) => {
    expect(computeSupplyStatuses(BOARD, circuitOf(...placed), 100, []).map((s) => s.short)).toEqual(placed.filter(([id]) => id === 'battery').map(() => undefined));
  });

  it('nothing the app wires itself: every source at the jack and at every connector, with all that belongs into its lead', () => {
    for (const board of Object.values(BOARDS)) {
      for (const choice of ['battery:4xAA', ...QUICK_SOURCES]) {
        const { partDefId, params } = resolvePartChoice(choice);
        const { doc, part } = addDiscretePart(createEmptyCircuit(board.id), partDefId, { params });
        const wired = [connectToJack(doc, board, part.id), ...listShieldConnectors(doc, board, part.id).map((c) => connectToShield(doc, board, part.id, c, 100))];
        for (const circuit of wired.flatMap((c) => [c, insertLeadParts(c, board, part.id, ['switch', 'fuse', 'diode'], 100)])) {
          expect(computeSupplyStatuses(board, circuit, 100, []).map((s) => s.short), `${board.id} ${choice}`).toEqual([undefined]);
        }
      }
    }
  });

  it('an electromagnet beside a lamp takes nothing from it', () => {
    expect(statusOf(battery('BAT'), coil('BAT', 'GND'), lamp('BAT')).report?.connectorLoads.map((l) => l.currentMa)).toEqual([300]);
  });
});

describe('a random circuit', () => {
  const NETS = ['BAT', 'BACK', 'GND', 'X', 'Y'];
  type Contact = readonly [from: string | undefined, to: string | undefined];
  /** What each part joins, in one of its two positions: both ways, or only from the first to the second. */
  const contactsOf = ({ partDefId, pinNets: p }: CircuitPartInstance, at: 0 | 1): ReadonlyArray<Contact> => {
    const both = (a?: string, b?: string): Contact[] => [[a, b], [b, a]];
    if (partDefId === 'fuse') return both(p['1'], p['2']);
    if (partDefId === 'diode') return [[p.A, p.K]];
    if (partDefId === 'switch') return both(p['2'], at ? p['3'] : p['1']);
    if (partDefId === 'relay') return both(p.COM, at ? p.NO : p.NC);
    if (at === 0) return [];
    return partDefId === 'button' ? both(p['1'], p['2']) : partDefId === 'nmos' ? [[p.D, p.S]] : [];
  };
  /** All nets the current reaches from `start`. Behind GND it is at home. */
  const reach = (start: string, contacts: ReadonlyArray<Contact>): Set<string> => {
    const seen = new Set([start]);
    for (const net of seen) if (net !== 'NET_GND') for (const [a, b] of contacts) if (a === net && b) seen.add(b);
    return seen;
  };
  const joins = (source: CircuitPartInstance, plus: ReadonlyArray<Contact>, minus: ReadonlyArray<Contact>): boolean => {
    const home = reach(source.pinNets['-'], minus);
    return [...reach(source.pinNets['+'], plus)].some((net) => home.has(net));
  };

  /** Tries every position of the slide switches, and one other moving part at a time. */
  function expected({ parts: [source, ...parts] }: CircuitDocument): { readonly isShorted: boolean; readonly isClosed: boolean } {
    const slides = parts.filter((p) => p.partDefId === 'switch');
    const fixed = parts.filter((p) => p.partDefId === 'fuse' || p.partDefId === 'diode').flatMap((p) => contactsOf(p, 0));
    const ofFuses = parts.filter((p) => p.partDefId === 'fuse').flatMap((p) => contactsOf(p, 0));
    const others = parts.filter((p) => ['button', 'nmos', 'relay'].includes(p.partDefId));
    const alone: ReadonlyArray<Contact>[] = [[], ...others.flatMap((p) => [contactsOf(p, 0), contactsOf(p, 1)])];
    const settings = Array.from({ length: 2 ** slides.length }, (_, n) => slides.flatMap((p, i) => contactsOf(p, ((n >> i) & 1) as 0 | 1)));
    return {
      isShorted: settings.some((slid) => alone.some((moved) => joins(source, [...fixed, ...slid, ...moved], [...ofFuses, ...slid]))),
      isClosed: joins(source, fixed, ofFuses)
    };
  }

  function randomParts(dice: Dice): Placed[] {
    const net = (): string => dice.pick(NETS)!;
    const makers: ReadonlyArray<(a: string, b: string, c: string) => Placed> = [fuse, diode, button, nmos, slide, slide, relay];
    return Array.from({ length: 2 + dice.below(5) }, () => dice.pick(makers)!(net(), net(), net()));
  }

  it('has a short circuit exactly when some position of its parts joins plus and minus, and the named parts alone do it', () => {
    const counts = { closed: 0, sometimes: 0, never: 0 };
    for (let seed = 1; seed <= 1500; seed++) {
      const placed = [battery('BAT', 'BACK'), ...randomParts(createDice(seed))];
      const circuit = circuitOf(...placed);
      const { short } = computeSupplyStatuses(BOARD, circuit, 100, [])[0];
      const { isShorted, isClosed } = expected(circuit);
      expect([Boolean(short), short?.isClosed ?? false], `seed ${seed}`).toEqual([isShorted, isClosed]);
      if (short) {
        const named = { ...circuit, parts: circuit.parts.filter((p) => p.partDefId === 'battery' || short.refs.includes(p.refDes)) };
        expect(expected(named), `seed ${seed}`).toEqual({ isShorted: true, isClosed });
      }
      counts[isClosed ? 'closed' : isShorted ? 'sometimes' : 'never']++;
    }
    for (const count of Object.values(counts)) expect(count).toBeGreaterThan(100);
  });
});

describe('card and warnings', () => {
  const cardOf = (...placed: ReadonlyArray<Placed>): HTMLElement => {
    state.circuit = circuitOf(...placed);
    const host = document.createElement('div');
    host.innerHTML = String(renderCircuitInspectorHtml(state, derive().supplies, state.circuit.parts[0].id, null));
    return host.querySelector<HTMLElement>('.supply-card')!;
  };
  const warningsOf = (): unknown[] => {
    const { id } = state.circuit!.parts[0];
    return derive().warnings.filter((w) => w.target?.circuitPartId === id).map((w) => [w.critical, w.text]);
  };
  const textOf = (at: Element | null): string => at?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('a battery that is always shorted has one sentence and nothing else: no run time, no other findings, no buttons', () => {
    // Without the fuse F2 the card says how long it lasts and wants a diode and a switch
    const lead: Placed[] = [battery('BAT', 'GND', { cells: 8 }), fuse('BAT', 'VIN')];
    expect(cardOf(...lead).querySelectorAll('details, button').length).toBeGreaterThan(1);
    expect(warningsOf()).toEqual([[true, expect.stringMatching(/^No diode between BT1 and Pin VIN/)]]);
    const card = cardOf(...lead, fuse('BAT', 'GND'));
    const text = 'Short circuit through F2: nothing between plus and minus of BT1 draws current. Take this connection out before you plug in BT1.';
    expect([textOf(card), card.className, card.querySelectorAll('details, button, p').length]).toEqual([text, 'supply-card is-bad', 0]);
    expect(warningsOf()).toEqual([[true, text]]);
  });

  it('names no part when a wire does it', () => {
    expect(textOf(cardOf(battery('BAT', 'BAT')))).toBe('Short circuit: plus and minus of BT1 are joined directly. Separate them before you plug in BT1.');
    expect(warningsOf()).toHaveLength(1);
  });

  it('while a switch can open it, the rest of the card stays, and every other finding stands below', () => {
    const card = cardOf(battery('BAT', 'GND', { cells: 8 }), slide('VIN', 'BAT', 'GND'));
    const text = 'Short circuit as soon as the way through SW1 is closed: then nothing between plus and minus of BT1 draws current. Change the wiring before you plug in BT1.';
    const noDiode = expect.stringMatching(/^No diode between BT1 and Pin VIN/);
    expect([textOf(card.querySelector('summary')), card.className]).toEqual([text, 'supply-card is-bad']);
    expect([...card.querySelectorAll('.supply-findings li')].map(textOf)).toEqual([noDiode]);
    expect(card.querySelector('table')).not.toBeNull();
    expect(warningsOf()).toEqual([[true, text], [true, noDiode]]);
  });

  it.each([
    ['de', 'Kurzschluss über F1: Zwischen Plus und Minus von BT1 liegt', 'Kurzschluss: Plus und Minus von BT1 sind', 'Kurzschluss, sobald der Weg über SW1 geschlossen ist: Zwischen Plus und Minus von BT1'],
    ['sq', 'Lidhje e shkurtër përmes F1: mes plusit dhe minusit të BT1', 'Lidhje e shkurtër: plusi dhe minusi i BT1', 'Lidhje e shkurtër sapo të mbyllet rruga përmes SW1: atëherë mes plusit dhe minusit të BT1']
  ] as const)('in %s', async (lang, byFuse, byWire, byButton) => {
    await setLocaleAsync(lang);
    expect(textOf(cardOf(battery('BAT'), fuse('BAT', 'GND')))).toContain(byFuse);
    expect(textOf(cardOf(battery('BAT', 'BAT')))).toContain(byWire);
    expect(textOf(cardOf(battery('BAT'), button('BAT', 'GND')))).toContain(byButton);
  });
});

describe('a servo with a supply of its own', () => {
  it('still belongs to its battery while that is shorted, but no other one is sent there', async () => {
    await addComponent('sg90-180');
    const load = getWouldBeLoad(state.active, state.active[0])!;
    const nimh = battery('VMOT', 'GND', { cells: 4, chemistry: 'nimh' });
    const askWith = (there: ReadonlyArray<string>, ...placed: ReadonlyArray<Placed>): [string[] | undefined, string | undefined] => {
      const circuit = circuitOf(...placed);
      const loads = there.map((net, i) => ({ ...load, instanceId: `other_${i}`, netId: `NET_${net}` }));
      const supplies = computeSupplyStatuses(BOARD, circuit, 100, [], loads);
      return [supplies[0].report?.consumers.map((c) => c.instanceId), pickOwnSupply(circuit, supplies, load)?.supply.refDes];
    };
    expect(askWith(['VMOT'], nimh)).toEqual([['other_0'], 'BT1']);
    expect(askWith(['VMOT'], nimh, fuse('VMOT', 'GND'))).toEqual([['other_0'], undefined]);
    expect(askWith([], nimh)[1]).toBe('BT1');
    expect(askWith([], nimh, fuse('VMOT', 'GND'))[1]).toBeUndefined();
  });

  it('its two ground pins are one point: plus at one and minus at the other is a short circuit', async () => {
    await addComponent('tb6612fng');
    const load = getWouldBeLoad(state.active, state.active[0])!;
    const circuit = circuitOf(battery('A', 'B'), fuse('A', 'C'));
    const [status] = computeSupplyStatuses(BOARD, circuit, 100, [], [{ ...load, netId: 'NET_C', groundNets: ['NET_A', 'NET_B'] }]);
    expect(status.short).toEqual({ refs: [], isClosed: true });
  });
});
