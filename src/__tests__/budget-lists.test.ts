// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #218: the lists behind *Current* and *SRAM*. Their lines add up to the number above them, name the board that is open and carry
// one unit each. Checked as the tooltips show them, with every part of every board and every module of the catalog.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { boardOf, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { deriveWorkspace } from '../core/derive-workspace';
import { applyPlannedInstance, planComponentInstance } from '../core/hardware';
import { setLocaleAsync, t } from '../i18n';
import { projectStore } from '../store';
import type { Design, EditableInstance } from '../types';
import { renderCurrent, renderSram } from '../ui/inspector/warnings-footer';
import { openPrintStopSheet } from '../ui/modals/labsheet';
import { emptyDesign } from './helpers/design';
import { state } from './helpers/project-state';
import { startFresh } from './design-record/record';

const KCOMP = 'kcomp-v2';
const ESP = 'esp32-s3-devkit';
const BUDDY = 'tinyarcbuddy';

function designWith(boardId: string, over: Partial<Design> = {}, compIds: string[] = []): Design {
  const active: EditableInstance[] = [];
  const design = { ...emptyDesign(boardId, over), active, nextInst: 1 };
  for (const compId of compIds) {
    const plan = planComponentInstance(design, compId);
    if (!plan.blockedReason) applyPlannedInstance(design, plan);
  }
  return design;
}

const allParts = (boardId: string): Record<string, boolean> => Object.fromEntries(boardOf({ boardId }).onboardPeripherals.map(({ id }) => [id, true]));

/** The two tooltips, line by line. The first line is the sum, the others say what it is made of. */
function tooltips(design: Design): { current: string[]; sram: string[] } {
  const derived = deriveWorkspace(design);
  renderCurrent(derived);
  renderSram(derived.sram);
  const linesOf = (id: string): string[] => document.getElementById(id)!.title.split('\n');
  return { current: linesOf('currentText'), sram: linesOf('sramText') };
}

const UNITS: Record<string, number> = { mA: 1, B: 1, KB: 1024 };

/** `OLED (Full): 1030 B` is 1030. A line with anything but one number and one unit is no number. */
function amountOf(line: string): number {
  const [, value, unit] = /: (\d+(?:\.\d)?) (mA|B|KB)$/.exec(line) ?? [];
  return Number(value) * UNITS[unit];
}
const sumOf = (lines: string[]): number => lines.reduce((sum, line) => sum + amountOf(line), 0);

beforeEach(async () => {
  await setLocaleAsync('en');
  document.body.innerHTML = '<span id="currentText"></span><span id="sramText"></span>';
});
afterEach(() => setLocaleAsync('en'));

describe('the lines add up', () => {
  /** With each part of the board alone, in each of its modes, with all of them, and with each module of the catalog. */
  function* designsOf(boardId: string): Generator<[name: string, design: Design]> {
    for (const { id, modeVariants = [] } of boardOf({ boardId }).onboardPeripherals) {
      yield [id, designWith(boardId, { onboard: { [id]: true } })];
      for (const mode of modeVariants) yield [`${id} ${mode.id}`, designWith(boardId, { onboard: { [id]: true }, onboardVariants: { [id]: mode.id } })];
    }
    yield ['all parts', designWith(boardId, { onboard: allParts(boardId), codeBlocks: [{ blockId: 'b1', type: 'timer', config: {} }] })];
    for (const { id } of CATALOG.components) yield [id, designWith(boardId, {}, [id])];
  }

  it.each(listBoards().map(({ id }) => id))('%s: current and SRAM', (boardId) => {
    const wrong: string[] = [];
    for (const [name, design] of designsOf(boardId)) {
      const { usbCurrent, sram } = deriveWorkspace(design);
      const shown = tooltips(design);
      const isTip = (line: string): boolean => line.startsWith('Tip: ');
      if (sumOf(shown.current.slice(1)) !== usbCurrent.total) wrong.push(`${name}: ${shown.current.join(' | ')}`);
      if (sumOf(shown.sram.slice(1).filter((line) => !isTip(line))) !== sram.used) wrong.push(`${name}: ${shown.sram.join(' | ')}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('what the lines say', () => {
  it.each([
    [KCOMP, 'K-Comp V2 base: 45 mA', 'System base & Serial: 210 B'],
    [ESP, 'ESP32-S3 DevKit base: 80 mA', 'System base & Serial: 32 KB'],
    [BUDDY, 'Tiny Arc Buddy base: 4 mA', 'System base: 20 B']
  ])('%s: the first line names this board, and Serial only where there is one', (boardId, current, sram) => {
    const shown = tooltips(designWith(boardId));
    expect([shown.current[1], shown.sram[1]]).toEqual([current, sram]);
  });

  it('small parts of the board have a line, too', () => {
    expect(tooltips(designWith(BUDDY, { onboard: allParts(BUDDY) })).current.slice(1)).toEqual([
      'Tiny Arc Buddy base: 4 mA', 'Onboard OLED: 12 mA', 'Onboard Buttons: 1 mA', 'Onboard Buzzer: 8 mA', 'Onboard EEPROM: 1 mA'
    ]);
  });

  it('a lot of memory is shown in KB, in the sum as in the lines', () => {
    expect(tooltips(designWith(ESP, { onboard: { onboard_wifi: true, onboard_rgb_led: true } })).sram).toEqual([
      'Estimated static RAM: 80.1 KB / 512 KB', 'System base & Serial: 32 KB', 'Wi-Fi/BLE: 48 KB', 'RGB LED: 64 B'
    ]);
  });

  it('the OLED names its mode, and the tip what the other one saves', () => {
    const sram = (mode: string): string[] => tooltips(designWith(KCOMP, { onboard: { onboard_oled: true }, onboardVariants: { onboard_oled: mode } })).sram;
    expect(sram('full')).toEqual([
      'Estimated static RAM: 1240 B / 2048 B', 'System base & Serial: 210 B', 'OLED (Full): 1030 B', 'Tip: Switch OLED to Paged to save 894 B RAM'
    ]);
    expect(sram('paged').slice(2)).toEqual(['OLED (Paged): 136 B']);
  });

  it.each([['full', 'Full (1030 B)', '61% (1240 B / 2048 B)'], ['paged', 'Paged (136 B)', '17% (346 B / 2048 B)']])('the lab sheet has the same numbers: %s', (mode, oled, sram) => {
    startFresh(KCOMP);
    Object.assign(state, { onboard: { onboard_oled: true }, onboardVariants: { onboard_oled: mode } });
    projectStore.reset();
    document.body.innerHTML = '<div id="printModal"><div id="printSheet"></div></div>';
    openPrintStopSheet();
    const boxes = [...document.querySelectorAll('.print-kpi')].map((box) => [...box.children].map((el) => el.textContent));
    expect(boxes).toEqual(expect.arrayContaining([['OLED Mode', oled], ['Static RAM Est.', sram]]));
  });

  it.each(['en', 'de', 'sq'])('%s: every text about the modes of the OLED has the numbers of the board', async (code) => {
    await setLocaleAsync(code);
    const [full, paged] = boardOf({ boardId: KCOMP }).onboardPeripherals.find(({ id }) => id === 'onboard_oled')!.modeVariants!.map((mode) => mode.sramBytes);
    const numbersIn = (key: string): number[] => (t(key).match(/\d+(?= B)/g) ?? []).map(Number);
    expect(numbersIn('bottom.oledFullTitle')).toEqual([full, paged]);
    expect(numbersIn('bottom.oledPagedTitle')).toEqual([paged, full - paged]);
    expect(numbersIn('toast.oledPaged')).toEqual([full - paged]);
  });
});
