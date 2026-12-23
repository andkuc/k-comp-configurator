// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pinouts of the external module drawings against the printed labels and connectors of the real hardware
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { addComponent, getCompDef, getInstancePowerRail, setInstancePowerRail } from '../core/hardware';
import { getActiveOnboardDefs, state } from '../core/state';
import { initI18n } from '../i18n';
import { projectStore } from '../store';
import { renderDockedComponentsAndWires } from '../ui/workbench/component-cards';

const MODULES = resolve(process.cwd(), 'catalog/modules');

interface ModuleJson {
  id: string;
  name: string;
  pinAnchors: Record<string, [number, number]>;
  shieldBridge?: { physicalMm?: { pins?: Array<{ id: string; xMm: number; pin1?: boolean }> } };
}

function readModule(id: string): ModuleJson {
  return JSON.parse(readFileSync(resolve(MODULES, id, 'module.json'), 'utf8')) as ModuleJson;
}

function readSvg(id: string): Document {
  const doc = new DOMParser().parseFromString(readFileSync(resolve(MODULES, id, 'module.svg'), 'utf8'), 'image/svg+xml');
  expect(doc.querySelector('parsererror'), `${id}/module.svg must be well-formed`).toBeNull();
  return doc;
}

/** Centre of the pad's hole (last circle), or of the first shape when the pad has no hole. */
function padCentre(pad: Element): [number, number] {
  const circles = pad.tagName === 'circle' ? [pad] : [...pad.querySelectorAll('circle')];
  const hole = circles[circles.length - 1];
  if (hole) return [Number(hole.getAttribute('cx')), Number(hole.getAttribute('cy'))];
  const rect = pad.tagName === 'rect' ? pad : pad.querySelector('rect')!;
  const num = (name: string): number => Number(rect.getAttribute(name));
  return [num('x') + num('width') / 2, num('y') + num('height') / 2];
}

/** Printed labels, left to right or top to bottom, of the text elements that are exactly one of `labels`. */
function printedOrder(id: string, labels: string[], axis: 'x' | 'y'): string[] {
  return [...readSvg(id).querySelectorAll('text')]
    .filter((t) => labels.includes(t.textContent!.trim()))
    .sort((a, b) => Number(a.getAttribute(axis)) - Number(b.getAttribute(axis)))
    .map((t) => t.textContent!.trim());
}

function wiredOrder(id: string, axis: 0 | 1): string[] {
  return Object.entries(readModule(id).pinAnchors).sort((a, b) => a[1][axis] - b[1][axis]).map(([pin]) => pin);
}

function resetEnv(boardId: string): void {
  initI18n();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.active = [];
  state.nextInst = 1;
  state.powerRailMode = 'smart';
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
}

describe('External module drawings: pinouts match the real hardware', () => {
  it('ends every wire on the centre of the pad with the same pin id', () => {
    const ids = readdirSync(MODULES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    expect(ids.length).toBeGreaterThanOrEqual(50);
    const off: string[] = [];
    for (const id of ids) {
      const svg = readSvg(id);
      for (const [pin, [x, y]] of Object.entries(readModule(id).pinAnchors)) {
        const pads = [...svg.querySelectorAll('[data-pin]')].filter((p) => p.getAttribute('data-pin') === pin);
        const hit = pads.some((p) => {
          const [cx, cy] = padCentre(p);
          return Math.abs(cx - x) <= 0.6 && Math.abs(cy - y) <= 0.6;
        });
        if (!hit) off.push(`${id}.${pin}`);
      }
    }
    expect(off).toEqual([]);
  });

  it.each([
    // JST plug of the optical head, all 8 contacts including the unused USB / touch lines
    { id: 'as608', axis: 'x', labels: ['D-', 'D+', 'VA', 'TCH', 'GND', 'RX', 'TX', 'V+'] },
    // ZHR-5: pin 4 is SEL, GND is pin 5
    { id: 'sps30', axis: 'x', labels: ['VCC', 'SDA', 'SCL', 'SEL', 'GND'] },
    { id: 'hc05', axis: 'y', labels: ['EN', 'VCC', 'GND', 'TXD', 'RXD', 'STATE'] },
    { id: 'ch9329', axis: 'y', labels: ['GND', 'RX', 'TX', '+5V'] },
    { id: 'cardkb', axis: 'y', labels: ['GND', '5V', 'SDA', 'SCL'] },
    { id: 'vib-motor', axis: 'y', labels: ['IN', 'VCC', 'GND'] },
    { id: 'led-single', axis: 'x', labels: ['SIG+', 'GND'] },
    // The labels are printed on the rear: seen from the sensor side the header is mirrored
    { id: 'vl53l1x', axis: 'x', labels: ['SHUT', 'INT', 'SCL', 'SDA', 'GND', 'VIN'] }
  ] as const)('prints the connector of $id in its real order', ({ id, axis, labels }) => {
    expect(printedOrder(id, [...labels], axis)).toEqual([...labels]);
  });

  it('wires the corrected modules in connector order', () => {
    expect(wiredOrder('as608', 0)).toEqual(['GND', 'RX', 'TX', 'VCC']);
    expect(wiredOrder('sps30', 0)).toEqual(['P1_VCC', 'P2_SDA', 'P3_SCL', 'P4_SEL', 'P5_GND']);
    expect(wiredOrder('hc05', 1)).toEqual(['VCC', 'GND', 'TX', 'RX']);
    expect(wiredOrder('vl53l1x', 0)).toEqual(['INT', 'SCL', 'SDA', 'GND', 'VIN']);
  });

  it('wires the push-button across its contact, not along a pair of legs that is always connected', () => {
    // 6 x 6 mm switch: the legs 4.5 mm apart on one side are switched, the legs that face each other are one net
    const { SIG, GND } = readModule('push-button').pinAnchors;
    expect(SIG[1]).toBe(GND[1]);
    expect(printedOrder('push-button', ['SIG', 'GND'], 'x')).toEqual(['SIG', 'SIG', 'GND', 'GND']);
  });

  it('shows the LED alone and tells in every language that the series resistor has to be added', () => {
    expect(readModule('led-single').name).toBe('LED (5mm)');
    expect(readSvg('led-single').documentElement.textContent).not.toContain('Ω');
    for (const lang of ['en', 'de', 'sq']) {
      expect(readFileSync(resolve(MODULES, 'led-single', `guide.${lang}.md`), 'utf8')).toMatch(/^shortWarn: .*220 ?Ω/m);
    }
  });

  it('keeps the VL53L1X shield footprint in the same mirrored order as its drawing', () => {
    const pins = readModule('vl53l1x').shieldBridge!.physicalMm!.pins!;
    expect([...pins].sort((a, b) => a.xMm - b.xMm).map((p) => p.id)).toEqual(['SHUT', 'INT', 'SCL', 'SDA', 'GND', 'VIN']);
    expect(pins.find((p) => p.pin1)?.id).toBe('VIN');
  });

  it('places the ESP-01 header and the K-Comp V2 slot in the same 2x4 pinout', () => {
    // Seen from the chip side with the antenna up: upper row GND IO2 IO0 RX, edge row TX CHPD RST 3V3
    const texts = [...readSvg('esp8266').querySelectorAll('text')];
    const row = (labels: string[]): number[] => labels.map((l) => {
      const hit = texts.filter((t) => t.textContent!.trim() === l);
      expect(hit, l).toHaveLength(1);
      return Number(hit[0].getAttribute('x'));
    });
    const inner = row(['GND', 'IO2', 'IO0', 'RX']);
    const edge = row(['TX', 'CHPD', 'RST', '3V3']);
    expect(inner).toEqual([...inner].sort((a, b) => a - b));
    expect(edge).toEqual(inner);

    // In the slot the module lies on its side (antenna to the right): the edge row becomes the left column
    const pins = BOARDS['kcomp-v2'].pins;
    const leftColumn = ['ESP_TX', 'ESP_CHPD', 'ESP_RES', 'ESP_3V3'].map((p) => pins[p]);
    expect(leftColumn.map((p) => p.x)).toEqual([232, 232, 232, 232]);
    expect(leftColumn.map((p) => p.y)).toEqual([214, 224, 234, 244]);
    expect([pins.ESP_GND.x, pins.ESP_GND.y]).toEqual([240, 214]);
    expect([pins.ESP_RX.x, pins.ESP_RX.y]).toEqual([240, 244]);

    const board = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf8'), 'image/svg+xml');
    for (const id of ['ESP_TX', 'ESP_GND', 'ESP_RX', 'ESP_3V3']) {
      const spots = [...board.querySelectorAll(`[data-pin="${id}"]`)];
      expect(spots.length, id).toBeGreaterThanOrEqual(2);
      for (const spot of spots) {
        expect([Number(spot.getAttribute('cx')), Number(spot.getAttribute('cy'))], id).toEqual([pins[id].x, pins[id].y]);
      }
    }
  });
});

describe('Round TFT (SPI board, in progress until #125)', () => {
  it('is marked as in progress in every language and emits no code that waits for an I2C answer', () => {
    resetEnv('kcomp-v2');
    const def = getCompDef('tft-gc9a01')!;
    expect(def.friendlyName).toContain('in progress');
    for (const lang of ['en', 'de', 'sq']) {
      const guide = readFileSync(resolve(MODULES, 'tft-gc9a01', `guide.${lang}.md`), 'utf8');
      expect(guide).toMatch(/^friendlyName: .*\((in progress|in Arbeit|në punim)\)/m);
      expect(guide).toMatch(/^shortWarn: .*SPI/m);
    }
    const code = [...def.code!.setup!, ...def.code!.loop!].join('\n');
    expect(code).not.toMatch(/while\s*\(1\)|Wire\./);
  });
});

describe('Modules plugged into the K-Comp V2 wireless slot', () => {
  it.each([
    { id: 'esp8266', pins: ['ESP_TX', 'ESP_GND', 'ESP_CHPD', 'ESP_NC1', 'ESP_RES', 'ESP_NC2', 'ESP_3V3', 'ESP_RX'] },
    { id: 'hc05', pins: ['HC05_VCC', 'HC05_GND', 'HC05_TX', 'HC05_RX'] }
  ])('draws the header of $id exactly on the contacts of the slot', async ({ id, pins }) => {
    resetEnv('kcomp-v2');
    document.body.innerHTML = '<svg><g id="wiresLayer"></g><g id="componentsLayer"></g></svg>';
    await addComponent(id, { skipUndo: true });
    renderDockedComponentsAndWires();
    const pads = [...document.querySelectorAll('.onboard-mounted-module circle[fill="#eab308"]')]
      .map((c) => `${c.getAttribute('cx')},${c.getAttribute('cy')}`);
    expect(pads).toEqual(pins.map((p) => `${BOARDS['kcomp-v2'].pins[p].x},${BOARDS['kcomp-v2'].pins[p].y}`));
  });
});

describe('External module wiring defaults that protect the hardware', () => {
  it.each(['kcomp-v2', 'esp32-s3-devkit'])('powers the AS608 from 3.3 V only on %s', async (boardId) => {
    resetEnv(boardId);
    await addComponent('as608', { skipUndo: true });
    const inst = state.active[0];
    expect(getCompDef('as608')!.supportedRails).toEqual(['3V3']);
    expect(getInstancePowerRail(inst)).toBe('3V3');
    expect(BOARDS[boardId].pins[inst.pinMap.VCC!].caps).toContain('3V3');
    setInstancePowerRail(inst.instanceId, '5V');
    expect(getInstancePowerRail(inst)).toBe('3V3');
  });

  it.each(['kcomp-v2', 'esp32-s3-devkit'])('ties SEL of the SPS30 to GND on %s, so that it answers on I2C', async (boardId) => {
    resetEnv(boardId);
    await addComponent('sps30', { skipUndo: true });
    expect(BOARDS[boardId].pins[state.active[0].pinMap.P4_SEL!].caps).toContain('GND');
  });
});
