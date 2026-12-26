// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #175: One List of Mount Modes for Each Module: the Same in Sync, Inspector & Coach, for Every Module of the Catalog
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG, validateModuleJson } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { buildMechanicalAssemblyIR, createShieldFromBoard, getFootprintDef, getPartCourtyardBoundsUm, moduleMountModes, resolveMountMode } from '../core/shield';
import { state } from '../core/state';
import type { ActiveComponentInstance, AssemblyCollisionIssue, BoardProfile, ComponentDef, PlacedShieldPart, PointUm, ShieldDocument, ShieldModuleMountMode } from '../types';
import { bindShieldPanelEvents, renderShieldSelectionCardHtml } from '../workspaces/views/shield/panels';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { ESP32, KCOMP } from './helpers/section-scenes';

const [SOCKET, SOLDER, CABLE] = ['socket-on-shield', 'solder-on-shield', 'cable-breakout'] as const;
const ALL: ReadonlyArray<ShieldModuleMountMode> = [SOCKET, SOLDER, CABLE];
/** No header that could go into a socket: probes, motors, a Grove cable, and bare parts that belong into the circuit. */
const ONLY_CABLE = ['as608', 'cardkb', 'ds18b20', 'hcsr04-sg90', 'led-single', 'push-button', 'sg90-180', 'sg90-360', 'soil-moisture', 'sps30', 'vib-motor'];
/** Two are plugged into the wireless slot of the board, the motor has no pins for the board at all. */
const NEVER = ['dc-motor', 'esp8266', 'hc05'];
const FOOTPRINT: Record<ShieldModuleMountMode, string> = { [SOCKET]: 'ModSock_', [SOLDER]: 'ModSolder_', [CABLE]: 'ModCable_' };

const defOf = (id: string): ComponentDef => CATALOG.components.find((c) => c.id === id)!;
const onShield = CATALOG.components.filter((c) => !NEVER.includes(c.id)).map((c) => c.id);
const active = (compId: string): ActiveComponentInstance => ({ instanceId: 'm0', compId, i2cHeader: null, pinMap: {}, customPos: null, rotation: 0 });
const moduleIn = (doc: ShieldDocument): PlacedShieldPart | undefined => doc.parts.find((p) => p.role === 'module-bridge');
const change = (doc: ShieldDocument, extra: Partial<PlacedShieldPart>): ShieldDocument => ({ ...doc, parts: doc.parts.map((p) => (p.role === 'module-bridge' ? { ...p, ...extra } : p)) });
const sync = (id: string, existingShield: ShieldDocument, board = KCOMP): ShieldDocument =>
  syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: [active(id)], circuit: null, existingShield }).doc;
const inMode = (id: string, doc: ShieldDocument, moduleBridgeMode: ShieldModuleMountMode, board = KCOMP): ShieldDocument => sync(id, change(doc, { moduleBridgeMode }), board);

describe('#175 the list of a module', () => {
  it('is what the module really has, for all 50 modules, with the default in it', () => {
    expect(CATALOG.components).toHaveLength(50);
    for (const def of CATALOG.components) {
      const expected = NEVER.includes(def.id) ? [] : ONLY_CABLE.includes(def.id) ? [CABLE] : ALL;
      expect(moduleMountModes(def), def.id).toEqual(expected);
      expect(resolveMountMode(def), def.id).toBe(expected[0] ?? null);
    }
  });

  it('without a field a module with a pin table has all three, any other one only a cable', () => {
    const { shieldBridge, ...bare } = defOf('bmp280');
    expect(moduleMountModes({ ...bare, shieldBridge })).toEqual(ALL);
    expect(moduleMountModes(bare)).toEqual([CABLE]);
    expect(moduleMountModes({ ...bare, shieldBridge: { ...shieldBridge!, physicalMm: { ...shieldBridge!.physicalMm!, pins: [] } } })).toEqual([CABLE]);
    const noSolder: ComponentDef = { ...bare, shieldBridge: { ...shieldBridge!, mountModes: [CABLE, SOCKET] } };
    expect(moduleMountModes(noSolder)).toEqual([CABLE, SOCKET]);
    expect([resolveMountMode(noSolder), resolveMountMode(noSolder, CABLE), resolveMountMode(noSolder, SOLDER)]).toEqual([SOCKET, CABLE, SOCKET]);
  });

  it('is checked in the module data and in its schema', () => {
    const read = (path: string) => JSON.parse(readFileSync(resolve(process.cwd(), path), 'utf-8'));
    const raw = read('catalog/modules/ch9329/module.json');
    const errorsOf = (shieldBridge: unknown): string => validateModuleJson({ ...raw, shieldBridge }, 'ch9329').errors.join(' ');
    for (const ok of [undefined, { defaultMode: CABLE }, { defaultMode: SOLDER, mountModes: [CABLE, SOLDER] }]) expect(errorsOf(ok)).toBe('');
    expect(errorsOf({ defaultMode: SOCKET })).toContain('socket-on-shield needs physicalMm.pins or mountModes');
    expect(errorsOf({ defaultMode: SOCKET, mountModes: [CABLE] })).toContain('socket-on-shield is not in mountModes');
    expect(errorsOf({ defaultMode: 'replace-with-discrete' })).toContain('shieldBridge.defaultMode: must be');
    for (const bad of [[], [CABLE, CABLE], ['glued'], CABLE]) expect(errorsOf({ defaultMode: CABLE, mountModes: bad }), String(bad)).toContain('shieldBridge.mountModes: must be');

    const { properties, required } = read('docs/schemas/module-v1.schema.json').properties.shieldBridge;
    expect([properties.defaultMode.enum, properties.mountModes.items.enum, required]).toEqual([ALL, ALL, ['defaultMode']]);
    for (const { id, shieldBridge } of CATALOG.components) expect(Object.keys(properties), id).toEqual(expect.arrayContaining(Object.keys(shieldBridge ?? {})));
  });
});

describe('#175 the sync', () => {
  it('gives every module its default mode, and a project with a mode that it does not have as well, with the footprint for it', () => {
    let replaced = 0;
    for (const id of onShield) {
      const fresh = sync(id, createShieldFromBoard(KCOMP));
      const standard = resolveMountMode(defOf(id))!;
      for (const mode of ALL) {
        const has = moduleMountModes(defOf(id)).includes(mode);
        const before = change(fresh, { moduleBridgeMode: mode, xUm: 41_000, yUm: 33_000, rotationDeg: 90 });
        const part = moduleIn(sync(id, before))!;
        expect(part, `${id} ${mode}`).toMatchObject({ moduleBridgeMode: has ? mode : standard, xUm: 41_000, yUm: 33_000, rotationDeg: 90 });
        expect(part.footprintId, `${id} ${mode}`).toMatch(new RegExp(`^${FOOTPRINT[part.moduleBridgeMode!]}${id}_`));
        if (!has) {
          expect(part.footprintId, id).toBe(moduleIn(fresh)!.footprintId);
          replaced++;
        }
      }
    }
    expect(replaced).toBe(2 * ONLY_CABLE.length);
  });

  it('keeps a module in the wireless slot off the Shield, also in an old project, but the schematic shows it', () => {
    for (const id of ['hc05', 'esp8266']) {
      const pinMap = Object.fromEntries(defOf(id).pins.map((p) => [p.id, p.id]));
      const input = { board: KCOMP, catalog: CATALOG, activeModules: [{ ...active(id), pinMap }], circuit: null };
      const inSchematic = syncHardwareAndCircuitToShield({ ...input, includeOffBoard: true }).doc;
      expect(moduleIn(inSchematic), id).toMatchObject({ sourceModuleCompId: id });
      expect(Object.keys(moduleIn(inSchematic)!.padNets), id).toHaveLength(4);
      const { doc, summary } = syncHardwareAndCircuitToShield({ ...input, existingShield: inSchematic });
      expect([moduleIn(doc), summary.removedCount], id).toEqual([undefined, 1]);
    }
  });
});

describe('#175 the inspector', () => {
  let store: ShieldSessionStore;
  const host = document.createElement('div');
  const show = (id: string): void => {
    state.active = [active(id)];
    state.shield = null;
    store = new ShieldSessionStore();
    store.hydrateForBoard(KCOMP);
    store.selectedPartId = moduleIn(store.doc!)?.id ?? null;
    render();
  };
  const render = (): void => {
    host.innerHTML = `<div class="shield-inspector">${renderShieldSelectionCardHtml(store, getShieldSkillCapabilities('professional'), (key) => key)}</div>`;
    bindShieldPanelEvents(host, store, { onRefresh: render, onCloseBom: vi.fn(), onPanTo: vi.fn(), onExport: vi.fn(), onReturnHardware: vi.fn() });
  };
  const buttons = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>('[data-mod-mode]')];

  beforeEach(() => Object.assign(state, { catalog: CATALOG, circuit: null, shield: null }));
  afterEach(() => Object.assign(state, { active: [], circuit: null, shield: null }));

  it('has one button for each mode of a module, and shows a single one as text', { timeout: 60_000 }, () => {
    for (const id of onShield) {
      show(id);
      const modes = moduleMountModes(defOf(id));
      expect(buttons().map((b) => b.dataset.modMode), id).toEqual(modes.length > 1 ? modes : []);
      const text = host.querySelector<HTMLElement>('[data-mod-mode-only]');
      expect(text?.textContent, id).toBe(modes.length > 1 ? undefined : 'shield.mountModeLabelshield.modeCable');
      expect(buttons().filter((b) => b.classList.contains('btn-primary')).map((b) => b.dataset.modMode), id).toEqual(modes.length > 1 ? [resolveMountMode(defOf(id))] : []);
    }
  });

  it('every button does what it says, from every other mode, and can be undone', () => {
    show('tft-gc9a01');
    for (const mode of [SOLDER, CABLE, SOCKET, CABLE, SOLDER, SOCKET]) {
      const before = store.doc;
      buttons().find((b) => b.dataset.modMode === mode)!.click();
      expect(moduleIn(store.doc!)).toMatchObject({ moduleBridgeMode: mode, footprintId: expect.stringContaining(FOOTPRINT[mode]) });
      expect(buttons().filter((b) => b.classList.contains('btn-primary')).map((b) => b.dataset.modMode)).toEqual([mode]);
      store.undo();
      expect(store.doc).toEqual(before);
      store.redo();
    }
  });

  it('a mode that the module does not have is no step', () => {
    show('sg90-180');
    const before = store.doc;
    store.changeModuleBridgeMode(moduleIn(before!)!.id, SOCKET);
    expect(store.doc).toBe(before);
  });
});

describe('#175 the coach', () => {
  interface Place {
    readonly name: string;
    readonly board: BoardProfile;
    readonly preset: string;
    readonly side: PlacedShieldPart['side'];
    readonly at: PointUm;
  }
  const PLACES: Place[] = [
    { name: 'wide carrier', board: ESP32, preset: 'wing-carrier-70x76', side: 'top', at: { xUm: 12_700, yUm: 34_500 } },
    { name: 'on its sockets', board: ESP32, preset: 'wing-carrier-70x76', side: 'top', at: { xUm: 24_130, yUm: 34_500 } },
    { name: 'narrow carrier', board: ESP32, preset: 'compact-carrier-35x72', side: 'top', at: { xUm: 12_700, yUm: 34_500 } },
    { name: 'bottom side', board: KCOMP, preset: 'compact-header', side: 'bottom', at: { xUm: 40_000, yUm: 34_000 } },
    { name: 'bottom side, free', board: KCOMP, preset: 'compact-header', side: 'bottom', at: { xUm: 46_000, yUm: 53_000 } }
  ];
  const placed = (doc: ShieldDocument, { side, at }: Pick<Place, 'side' | 'at'>, rotationDeg = 0): ShieldDocument => {
    const b = getPartCourtyardBoundsUm({ ...moduleIn(doc)!, xUm: 0, yUm: 0, rotationDeg, side });
    return change(doc, { side, rotationDeg, xUm: at.xUm - Math.round((b.minX + b.maxX) / 2), yUm: at.yUm - Math.round((b.minY + b.maxY) / 2) });
  };
  const issuesOf = (doc: ShieldDocument, board: BoardProfile): AssemblyCollisionIssue[] =>
    buildMechanicalAssemblyIR(board, doc).collisions.filter((c) => c.bodyAId === moduleIn(doc)!.id);
  /** Middle of the room between the DevKit and the edge of the narrow carrier. */
  const BESIDE: PointUm = { xUm: 27_800, yUm: 34_500 };

  it('never names a mode without a button, and what it names helps, for every module in each of its modes', { timeout: 120_000 }, () => {
    const seen = { solder: 0, cable: 0, neither: 0 };
    for (const id of onShield) {
      const modes = moduleMountModes(defOf(id));
      for (const mode of modes) {
        for (const place of PLACES) {
          const { board, preset, name } = place;
          const doc = placed(inMode(id, sync(id, createShieldFromBoard(board, preset), board), mode, board), place);
          // An overlap of two bodies is only reported, without any advice
          const text = issuesOf(doc, board).map((c) => c.message).filter((m) => !m.includes('collides mechanically')).join(' ');
          if (!text) continue;
          const label = `${id} ${mode}, ${name}: ${text}`;
          const names = { solder: /solder/i.test(text), cable: /cable/i.test(text) };
          if (names.solder) {
            expect(modes, label).toContain(SOLDER);
            expect(issuesOf(inMode(id, doc, SOLDER, board), board), label).toEqual([]);
            seen.solder++;
          }
          if (names.cable) {
            expect(modes, label).toContain(CABLE);
            expect(issuesOf(placed(inMode(id, doc, CABLE, board), { side: 'top', at: BESIDE }, 90), board), label).toEqual([]);
            seen.cable++;
          }
          if (!names.solder && !names.cable) {
            expect(text, label).toMatch(/Move|Place|too narrow/);
            seen.neither++;
          }
        }
      }
    }
    expect(Math.min(seen.solder, seen.cable, seen.neither), JSON.stringify(seen)).toBeGreaterThan(20);
  });

  it('does not advise a mode that is missing in the list of the module', () => {
    const { shieldBridge, ...bare } = defOf('gy302');
    const adviceWith = (mountModes: ShieldModuleMountMode[]): string => {
      // A name of its own, because footprints are kept by the name of their module
      const def: ComponentDef = { ...bare, id: `test-${mountModes.length}`, shieldBridge: { ...shieldBridge!, mountModes } };
      const doc = syncHardwareAndCircuitToShield({ board: ESP32, catalog: { ...CATALOG, components: [def] }, activeModules: [active(def.id)], circuit: null, existingShield: createShieldFromBoard(ESP32, 'compact-carrier-35x72') }).doc;
      return issuesOf(placed(doc, PLACES[2]), ESP32)[0].message.replace(/^.*DevKit\. /, '');
    };
    expect(adviceWith([SOCKET, SOLDER, CABLE])).toBe('Solder M1 directly without the socket or connect it by cable beside that board.');
    expect(adviceWith([SOCKET, CABLE])).toBe('Connect M1 by cable beside that board.');
    expect(adviceWith([SOCKET])).toBe('This carrier is too narrow to place M1 beside that board.');
  });

  it('does not advise a cable where the carrier has no room for its header either', () => {
    const start = createShieldFromBoard(ESP32, 'compact-carrier-35x72');
    /** The carrier ends this far beside the DevKit, which is 25.4 mm wide. */
    const adviceWith = (besideUm: number): string => {
      const polygon = [[-besideUm, -1_000], [25_400 + besideUm, -1_000], [25_400 + besideUm, 71_000], [-besideUm, 71_000]].map(([xUm, yUm]) => ({ xUm, yUm }));
      const doc = placed(sync('oled-ssd1306', { ...start, outline: { ...start.outline, polygon } }, ESP32), PLACES[2]);
      return issuesOf(doc, ESP32)[0].message.replace(/^.*DevKit\. /, '');
    };
    expect(adviceWith(3_600)).toBe('Connect M1 by cable beside that board.');
    expect(adviceWith(3_400)).toBe('This carrier is too narrow to place M1 beside that board.');
  });

  it('the footprint of a module carries the same list, in every mode', () => {
    for (const id of onShield) {
      for (const mode of moduleMountModes(defOf(id))) {
        const part = moduleIn(inMode(id, sync(id, createShieldFromBoard(KCOMP)), mode))!;
        expect(getFootprintDef(part.footprintId)!.mountModes, `${id} ${mode}`).toEqual(moduleMountModes(defOf(id)));
      }
    }
  });
});
