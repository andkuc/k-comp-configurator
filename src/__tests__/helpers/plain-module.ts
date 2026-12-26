// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A Module Socket With One Plain Row of Pins, for Tests That Need Pads at Known Places
import { CATALOG } from '../../catalog';
import { syncHardwareAndCircuitToShield } from '../../core/circuit';
import { allocateNextRefDes } from '../../core/shield';
import type { BoardProfile, ComponentDef, ShieldDocument } from '../../types';

const bmp280 = CATALOG.components.find((c) => c.id === 'bmp280')!;
/** Without its pin table, so its wired pins make a single row: VCC, GND, SCL and SDA, 2.54 mm apart. */
const plain: ComponentDef = {
  ...bmp280,
  shieldBridge: { ...bmp280.shieldBridge!, mountModes: ['socket-on-shield'], physicalMm: { ...bmp280.shieldBridge!.physicalMm!, pins: undefined } }
};
const catalog = { ...CATALOG, components: [plain] };

/** Adds a wired BMP280 on such a socket, with its first pin at this place. */
export function withPlainBmp280(doc: ShieldDocument, board: BoardProfile, instanceId: string, xUm: number, yUm: number): ShieldDocument {
  const pinMap = { VCC: 'PWR_5V', GND: 'PWR_GND1', SCL: 'TOP_SCL', SDA: 'TOP_SDA' };
  const activeModules = [{ instanceId, compId: 'bmp280', i2cHeader: null, pinMap, customPos: null, rotation: 0 }];
  const part = syncHardwareAndCircuitToShield({ board, catalog, activeModules, circuit: null }).doc.parts.find((p) => p.role === 'module-bridge')!;
  return { ...doc, parts: [...doc.parts, { ...part, refDes: allocateNextRefDes(doc, 'M'), xUm, yUm, rotationDeg: 0, side: 'top' }] };
}
