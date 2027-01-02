// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #276 Parts of a circuit are placed and wired, not analyzed: no warning judges them, neither in the Hardware view nor on the Shield, and the
// app says so at the part. The gate for AGENTS.md §2.7
import { beforeEach, describe, expect, it } from 'vitest';
import { listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { listWirableSharedNets, resolveBoardNet } from '../core/board-nets';
import { CORE_DISCRETE_PARTS, pinIdsOf, syncHardwareAndCircuitToShield } from '../core/circuit';
import { deriveWorkspace } from '../core/derive-workspace';
import { isSourcePart } from '../core/power';
import { runShieldErc } from '../core/shield/drc/erc';
import { computeShieldConnectivity } from '../core/shield/routing/connectivity';
import { setLocale, t } from '../i18n/index';
import { settingsStore } from '../store';
import type { BoardProfile, CircuitDocument } from '../types';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { deriveEmpty, designWith } from './helpers/design';
import { battery, circuitOf, fuse, motor, resistor, terminal, type Placed } from './helpers/load-circuits';

const led = (anode: string, cathode: string): Placed => ['led', { A: anode, K: cathode }];

beforeEach(() => { setLocale('en'); settingsStore.applyPreset('professional', false); });

describe('no warning about the circuit', () => {
  it.each<[string, Placed[]]>([
    ['an LED without a resistor at a pin', [led('D5', 'GND')]],
    ['an LED the wrong way round', [led('GND', 'M'), resistor('M', 'D5', 330)]],
    ['a motor straight at a pin', [terminal({ '1': 'D5', '2': 'GND' })]],
    ['a motor of 5 V of the board', motor('5V', 'M')],
    ['9 V at a pin', [battery('BAT', 'GND', { cells: 6 }), ['button', { '1': 'BAT', '2': 'D5' }]]],
    ['5 V joined with 3.3 V', [fuse('5V', '3V3')]],
    ['5 V joined with GND', [fuse('5V', 'GND')]]
  ])('%s', (_name, placed) => {
    for (const { id } of listBoards()) {
      const circuit = { ...circuitOf(...placed), boardId: id };
      const texts = deriveWorkspace(designWith(id, { circuit })).warnings.map(({ text }) => text);
      expect(texts, id).toEqual(deriveEmpty(id).warnings.map(({ text }) => text));
    }
  });
});

describe('no part of the library but a source', () => {
  const kinds = CORE_DISCRETE_PARTS.map(({ id, defaultParams }) => ({ partDefId: id, params: defaultParams })).filter((part) => !isSourcePart(part));

  /** Every part once, its pins in turn on two nets of the board, for every two of them: 5 V, 3.3 V, GND, a signal pin and so on. */
  function listCircuits(board: BoardProfile): CircuitDocument[] {
    const signal = Object.keys(board.pins).map((pinId) => resolveBoardNet(board, pinId)).find(({ kind }) => kind === 'signal')!;
    const names = [signal, ...listWirableSharedNets(board).map(({ net }) => net)].map(({ id }) => id.replace('NET_', ''));
    return names.flatMap((a) => names.filter((b) => b !== a).map((b) => ({
      ...circuitOf(...kinds.map((part): Placed => [part.partDefId, Object.fromEntries([...pinIdsOf(part)].map((pin, i) => [pin, i % 2 ? b : a]))])),
      boardId: board.id
    })));
  }

  it.each(listBoards().map((board) => [board.id, board] as const))('gets a warning on %s, whatever it is wired to', (id, board) => {
    const expected = deriveEmpty(id).warnings.map(({ text }) => text);
    for (const circuit of listCircuits(board)) {
      expect(deriveWorkspace(designWith(id, { circuit })).warnings.map(({ text }) => text)).toEqual(expected);
    }
  });

  it('gets a finding of the electrical check of the Shield, except for missing traces', () => {
    const [board] = listBoards();
    const { doc } = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [], circuit: listCircuits(board)[0] });
    expect(doc.parts.length).toBeGreaterThan(kinds.length);
    expect([...new Set(runShieldErc(doc, computeShieldConnectivity(doc)).map(({ code }) => code))]).toEqual(['ERC_UNROUTED_NET']);
  });
});

describe('the sentence at the part', () => {
  const circuit = circuitOf(battery('BAT'), fuse('BAT', 'VIN'), led('D5', 'GND'), fuse('D6', 'D7'));
  const isSaidAt = (index: number): boolean => {
    const design = designWith('kcomp-v2', { circuit });
    return String(renderCircuitInspectorHtml(design, deriveWorkspace(design).supplies, circuit.parts[index].id, null)).includes(t('circuit.notChecked'));
  };

  it('stands at every part but a battery and the parts of its lead, which its card calculates with', () => {
    expect(circuit.parts.map((_, i) => isSaidAt(i))).toEqual([false, false, true, true]);
  });
});
