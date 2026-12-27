// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Supply line in the card of a servo or a motor driver: where its power comes from, and the button for a battery of its own
import { getSupplyPin, getWouldBeLoad, sourceLabel } from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { pickOwnSupply, PROPOSED_SOURCE } from '../../core/power';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import type { ActiveComponentInstance, CircuitDocument, SupplyStatus } from '../../types';
import { offersSupply } from '../circuit-scope';

export interface ModuleSupplyContext {
  readonly active: ReadonlyArray<ActiveComponentInstance>;
  readonly circuit: CircuitDocument | null;
  readonly supplies: ReadonlyArray<SupplyStatus>;
}

const row = (text: string, button: string): string => `<div class="comp-supply-row"><span>${escapeHtml(text)}</span>${button}</div>`;

const button = (action: 'own' | 'off', instanceId: string, label: string): string =>
  `<button type="button" class="btn btn-xs" data-module-supply="${action}" data-supply-inst="${escapeHtml(instanceId)}">${escapeHtml(label)}</button>`;

/** Empty for every module that cannot have a supply of its own, and while the skill level offers no batteries. */
export function renderModuleSupplyHtml(inst: ActiveComponentInstance, { active, circuit, supplies }: ModuleSupplyContext): string {
  const pin = getSupplyPin(inst);
  const load = getWouldBeLoad(active, inst);
  if (!pin || !load || !offersSupply(circuit)) return '';
  const netId = inst.supplyNets?.[pin.id];
  if (netId) {
    const source = supplies.find((s) => s.report?.consumers.some((c) => c.instanceId === inst.instanceId));
    const net = circuit?.nets.find((n) => n.id === netId)?.label ?? netId;
    const text = source ? t('supply.fedBy', { ref: source.refDes, value: sourceLabel(source.source) }) : t('supply.fedByNet', { net });
    return row(text, button('off', inst.instanceId, t(pin.selectable ? 'supply.backToBoard' : 'supply.takeOff')));
  }
  const known = pickOwnSupply(circuit, supplies, load);
  const label = known ? t('supply.joinSource', { ref: known.refDes, value: sourceLabel(known.source) }) : t('supply.ownBattery', { value: sourceLabel(PROPOSED_SOURCE) });
  // A servo runs on the board as well; the motor pin of a driver has nothing yet.
  return row(t(pin.selectable ? 'supply.servoHint' : 'supply.motorOpen', { pin: pin.id }), button('own', inst.instanceId, label));
}

export function bindModuleSupplyEvents(host: HTMLElement): void {
  host.querySelectorAll<HTMLElement>('[data-module-supply]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const { supplyInst, moduleSupply } = btn.dataset;
      if (!supplyInst) return;
      appBus.emit(moduleSupply === 'off' ? 'supply:off' : 'supply:own', { instanceId: supplyInst });
    });
  });
}
