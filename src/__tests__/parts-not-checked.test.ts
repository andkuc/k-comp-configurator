// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #276 Parts of a circuit are placed and wired, not analyzed: no warning judges them, and the app says so at the part
import { beforeEach, describe, expect, it } from 'vitest';
import { listBoards } from '../boards';
import { deriveWorkspace } from '../core/derive-workspace';
import { setLocale, t } from '../i18n/index';
import { settingsStore } from '../store';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { deriveEmpty, designWith } from './helpers/design';
import { battery, circuitOf, resistor, terminal, type Placed } from './helpers/load-circuits';

const led = (anode: string, cathode: string): Placed => ['led', { A: anode, K: cathode }];
const fuse = (a: string, b: string): Placed => ['fuse', { '1': a, '2': b }];

beforeEach(() => { setLocale('en'); settingsStore.applyPreset('professional', false); });

describe('no warning about the circuit', () => {
  it.each<[string, Placed[]]>([
    ['an LED without a resistor at a pin', [led('D5', 'GND')]],
    ['an LED the wrong way round', [led('GND', 'M'), resistor('M', 'D5', 330)]],
    ['a motor straight at a pin', [terminal({ '1': 'D5', '2': 'GND' }, 300)]],
    ['9 V at a pin', [battery('BAT', 'GND', { cells: 6 }), ['button', { '1': 'BAT', '2': 'D5' }]]],
    ['5 V joined with 3.3 V', [fuse('5V', '3V3')]],
    ['5 V joined with GND', [fuse('5V', 'GND')]]
  ])('%s', (_name, placed) => {
    for (const { id } of listBoards()) {
      const circuit = { ...circuitOf(...placed), boardId: id };
      const texts = deriveWorkspace(designWith(id, { circuit })).warnings.map(({ text }) => text);
      // The current of the motor counts at USB, and that is about the board
      expect(texts.filter((text) => !text.includes('USB')), id).toEqual(deriveEmpty(id).warnings.map(({ text }) => text));
    }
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
