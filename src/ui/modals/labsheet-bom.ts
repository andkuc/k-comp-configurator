// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The parts list of the lab sheet: the board, the modules and what they need besides, the wires, batteries and adapters
import { carrierOf } from '../../boards';
import { getCompDef, getDisplayLabel, moduleRequires5vLogicWarning } from '../../core/hardware';
import { t } from '../../i18n/index';
import type { BoardProfile, ComponentDef, DerivedWorkspace, Design } from '../../types';
import { listJumperLines, type JumperCount } from './labsheet-jumpers';
import { buildSupplyBomLines, type BomLine } from './labsheet-supply';
import { needsMotorSupply } from './labsheet-wires';

const inMb = (bytes: number | undefined): number => Math.round((bytes || 0) / 1048576);

function boardLine({ name, capabilities, electrical }: BoardProfile): BomLine {
  if (capabilities.hasDipSwitches) return { qty: 1, name: t('print.bomBaseBoard'), spec: t('print.bomBaseSpec'), source: t('print.bomBaseNote') };
  const { logicVoltage, flashBytes, psramBytes } = electrical;
  const spec = t('print.bomEspBaseSpec', { voltage: logicVoltage, flashMb: inMb(flashBytes), psramMb: inMb(psramBytes) });
  return { qty: 1, name, spec, source: t('print.bomEspBaseNote') };
}

function moduleSource(board: BoardProfile, def: ComponentDef): string {
  if (def.onboardWirelessSlot) return t('print.bomOnboardSlot');
  if (!def.protoArea) return t('print.bomAssortment');
  return t(board.capabilities.hasDipSwitches ? 'print.bomProtoArea' : 'print.bomBreadboardMount');
}

/** The modules of the design with their number, in the order they were added. */
function countModules(design: Design): Map<ComponentDef, number> {
  const counts = new Map<ComponentDef, number>();
  for (const inst of design.active) {
    const def = getCompDef(inst.compId);
    if (def) counts.set(def, (counts.get(def) ?? 0) + 1);
  }
  return counts;
}

/** What the modules need besides themselves. */
function accessoryLines(design: Design, board: BoardProfile, modules: ReadonlyMap<ComponentDef, number>): BomLine[] {
  const count = (...ids: string[]): number => [...modules].reduce((sum, [def, qty]) => (ids.includes(def.id) ? sum + qty : sum), 0);
  const one = (isNeeded: boolean): number => (isNeeded ? 1 : 0);
  const needsLevelShifter = [...modules.keys()].some((def) => moduleRequires5vLogicWarning(board, def));
  const lines: BomLine[] = [
    { qty: one(needsLevelShifter), name: t('print.bomLevelShifter'), spec: t('print.bomLevelShifterSpec'), source: t('print.bomLevelShifterNote') },
    { qty: one(needsMotorSupply(design.active, getCompDef)), name: t('print.bomBattery'), spec: t('print.bomBatterySpec'), source: t('print.bomBatteryNote') },
    { qty: one(count('ad8232') > 0), name: t('print.bomElectrodes'), spec: t('print.bomElectrodesSpec'), source: t('print.bomElectrodesNote') },
    { qty: count('rf433-tx', 'rf433-rx'), name: t('print.bomAntenna'), spec: t('print.bomAntennaSpec'), source: t('print.bomAntennaNote') },
    { qty: one(count('pn532') > 0), name: t('print.bomNfcTags'), spec: t('print.bomNfcTagsSpec'), source: t('print.bomNfcTagsNote') },
    { qty: one(count('ir-rx') > 0), name: t('print.bomIrRemote'), spec: t('print.bomIrRemoteSpec'), source: t('print.bomIrRemoteNote') },
    { qty: one(Boolean(carrierOf(design))), name: t('print.bomCarrierBreadboard'), spec: t('print.bomCarrierBreadboardSpec'), source: t('print.bomCarrierBreadboardNote') }
  ];
  return lines.filter((line) => line.qty > 0);
}

export function listBomLines(design: Design, { board, supplies }: DerivedWorkspace, jumpers: JumperCount): BomLine[] {
  const modules = countModules(design);
  return [
    boardLine(board),
    ...[...modules].map(([def, qty]) => ({ qty, name: getDisplayLabel(def), spec: `${def.name} (${def.voltage})`, source: moduleSource(board, def) })),
    ...accessoryLines(design, board, modules),
    ...listJumperLines(jumpers),
    ...buildSupplyBomLines(design.circuit, supplies)
  ];
}
