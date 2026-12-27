// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Right Inspector Contextual Discrete Component Editor (5-Band Resistor Color Code, Parametric Options & Pin/Node Wiring)
import { listWirableSharedNets, resolveBoardNet } from '../../core/board-nets';
import {
  computeResistorColorBands,
  E24_CLASSROOM_OHMS,
  formatResistanceOhm,
  getDiscretePartDef,
  isOffBoardPart,
  parseResistanceOhm,
  resolvePartPins
} from '../../core/circuit';
import { escapeHtml } from '../../core/html';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { settingsStore } from '../../store/settings';
import type {
  BoardProfile,
  CircuitDocument,
  CodeBlockInstance,
  CircuitPartInstance,
  DiscretePartDef,
  DiscretePartParamSpec,
  SupplyStatus
} from '../../types';
import { isMobileShell } from '../layout/viewport';
import { bindHolderSectionEvents, renderHolderSectionHtml, type HolderSectionCallbacks } from './holder-section';
import { fieldLabel, partName } from './part-names';
import { renderPartThumbSvg } from './part-svg';
import { bindSupplyCardEvents, renderSupplyCardHtml, type SupplyCardCallbacks } from './supply-card';

export interface CircuitInspectorCallbacks extends SupplyCardCallbacks, HolderSectionCallbacks {
  readonly onSelectPart: (partId: string) => void;
  readonly onUpdatePartParams: (partId: string, patch: Record<string, number | string | boolean>) => void;
  readonly onAssignPinNet: (
    partId: string,
    pinId: string,
    target:
      | { readonly kind: 'none' }
      | { readonly kind: 'board-pin'; readonly boardPinId: string }
      | { readonly kind: 'net'; readonly netId: string }
      | { readonly kind: 'new-node' }
  ) => void;
  readonly onStartWireFromPin: (partId: string, pinId: string, ev: MouseEvent) => void;
  readonly onRemovePart: (partId: string) => void;
  readonly onOpenShield: () => void;
}

/** Fields for the expert are offered from their level on, those of a lead only there; both always once they hold a value of their own. */
function isFieldShown(spec: DiscretePartParamSpec, part: CircuitPartInstance, isInLead: boolean): boolean {
  const { hiddenWhen, minLevel, onlyInLead } = spec;
  if (hiddenWhen && String(part.params[hiddenWhen.key]) === hiddenWhen.equals) return false;
  if (String(part.params[spec.key] ?? spec.defaultValue) !== String(spec.defaultValue)) return true;
  if (onlyInLead && !isInLead) return false;
  if (!minLevel) return true;
  const level = settingsStore.getBasePreset();
  return level === 'professional' || level === minLevel;
}

function renderValueEditorHtml(part: CircuitPartInstance, def: DiscretePartDef, isInLead: boolean): string {
  const shown = def.paramsSchema.filter((spec) => isFieldShown(spec, part, isInLead));
  if (shown.length === 0) return '';

  const fields = shown
    .map((spec) => {
      if (spec.kind === 'ohm') {
        const curOhm = Number(part.params[spec.key] ?? spec.defaultValue);
        const curTol = Number(part.params.tolerancePct ?? 1) || 1;
        const bands = def.graphicKind === 'resistor-axial' ? computeResistorColorBands(curOhm, curTol) : null;
        const e24Opts = E24_CLASSROOM_OHMS.map(
          (val) => `<option value="${val}" ${Math.abs(val - curOhm) < 0.5 ? 'selected' : ''}>${escapeHtml(formatResistanceOhm(val))}</option>`
        ).join('');
        const bandStrip = bands
          ? `<div class="circuit-color-strip" title="${escapeHtml(bands.bands.map((b) => b.name).join(' · '))}">
               ${bands.bands.map((b) => `<span class="circuit-band-dot" style="background:${b.hex}"></span>`).join('')}
               <span class="circuit-band-txt">${escapeHtml(bands.formatted)}</span>
             </div>`
          : '';
        return `
          <div class="circuit-field-row">
            <label class="circuit-field">
              <span>${escapeHtml(t('circuit.e24Preset'))}</span>
              <select class="circuit-select" data-part-e24="${escapeHtml(part.id)}" data-param-key="${escapeHtml(spec.key)}">
                <option value="">${escapeHtml(formatResistanceOhm(curOhm))}</option>
                ${e24Opts}
              </select>
            </label>
            <label class="circuit-field">
              <span>${escapeHtml(t('circuit.customOhm'))}</span>
              <input type="text" class="circuit-input" value="${escapeHtml(formatResistanceOhm(curOhm))}" data-part-ohm="${escapeHtml(part.id)}" data-param-key="${escapeHtml(spec.key)}"/>
            </label>
          </div>
          ${bandStrip}`;
      }

      if (spec.kind === 'select' && spec.options) {
        const cur = String(part.params[spec.key] ?? spec.defaultValue);
        const isNum = typeof def.defaultParams[spec.key] === 'number';
        return `
          <label class="circuit-field">
            <span>${escapeHtml(fieldLabel(spec))}</span>
            <select class="circuit-select" data-part-param="${escapeHtml(part.id)}" data-param-key="${escapeHtml(spec.key)}" ${isNum ? 'data-param-type="number"' : ''}>
              ${spec.options.map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === cur ? 'selected' : ''}>${escapeHtml(fieldLabel(o))}</option>`).join('')}
            </select>
          </label>`;
      }

      if (spec.kind === 'number') {
        const cur = Number(part.params[spec.key] ?? spec.defaultValue);
        const value = spec.zeroIsAuto && cur === 0 ? `value="" placeholder="${escapeHtml(t('supply.auto'))}"` : `value="${cur}"`;
        return `
          <label class="circuit-field">
            <span>${escapeHtml(fieldLabel(spec))}${spec.unit ? ` (${escapeHtml(spec.unit)})` : ''}</span>
            <input type="number" class="circuit-input" min="${spec.min ?? 0}" max="${spec.max ?? 1000000}" step="${spec.step ?? 1}" ${value} data-part-param="${escapeHtml(part.id)}" data-param-key="${escapeHtml(spec.key)}" data-param-type="number"/>
          </label>`;
      }
      return '';
    })
    .join('');

  return `<div class="circuit-subsec"><div class="circuit-subsec-lbl">${escapeHtml(t('circuit.valueField'))}</div>${fields}</div>`;
}

function renderPinWiringHtml(
  board: BoardProfile,
  doc: CircuitDocument,
  part: CircuitPartInstance,
  def: DiscretePartDef,
  pendingPinKey: string | null
): string {
  const internalNets = doc.nets.filter((n) => n.scope === 'circuit-internal');
  const powerPins = listWirableSharedNets(board).map(({ pinId, net }) => ({ bpId: pinId, label: net.label, netId: net.id }));

  const signalPins = Object.entries(board.pins)
    .filter(([, meta]) => meta.signalPin && !meta.blocked)
    .map(([bpId, meta]) => ({ bpId, label: meta.label || bpId, netId: resolveBoardNet(board, bpId).id }));

  const activePins = resolvePartPins(def, part.params);
  const rows = activePins
    .map((pin) => {
      const curNet = part.pinNets[pin.id] || '';
      const isPending = pendingPinKey === `${part.id}::${pin.id}`;

      const nodeOpts = internalNets
        .map((n) => {
          const peers = doc.parts
            .filter((p) => p.id !== part.id && Object.values(p.pinNets).includes(n.id))
            .map((p) => p.refDes);
          const peerTxt = peers.length ? ` (${peers.slice(0, 2).join(', ')})` : '';
          return `<option value="net:${escapeHtml(n.id)}" ${curNet === n.id ? 'selected' : ''}>${escapeHtml(n.label)}${escapeHtml(peerTxt)}</option>`;
        })
        .join('');

      const pwrOpts = powerPins
        .map((p) => `<option value="bp:${escapeHtml(p.bpId)}" ${curNet === p.netId ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
        .join('');

      const sigOpts = signalPins
        .map((p) => `<option value="bp:${escapeHtml(p.bpId)}" ${curNet === p.netId ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
        .join('');

      return `
        <div class="circuit-pin-row">
          <span class="circuit-pin-lbl">${escapeHtml(pin.name)}</span>
          <select class="circuit-select circuit-pin-sel" data-pin-net-part="${escapeHtml(part.id)}" data-pin-net-id="${escapeHtml(pin.id)}">
            <option value="none" ${!curNet ? 'selected' : ''}>${escapeHtml(t('circuit.unconnected'))}</option>
            <optgroup label="${escapeHtml(t('circuit.groupNodes'))}">
              ${nodeOpts}
              <option value="new-node">${escapeHtml(t('circuit.newNode'))}</option>
            </optgroup>
            <optgroup label="${escapeHtml(t('circuit.groupPower'))}">${pwrOpts}</optgroup>
            <optgroup label="${escapeHtml(t('circuit.groupPins'))}">${sigOpts}</optgroup>
          </select>
          <button type="button" class="btn btn-xs ${isPending ? 'btn-primary' : ''}" data-wire-start="${escapeHtml(part.id)}" data-wire-pin="${escapeHtml(pin.id)}" title="${escapeHtml(t('circuit.wireStartBtn'))}">⚡</button>
        </div>`;
    })
    .join('');

  return `<div class="circuit-subsec"><div class="circuit-subsec-lbl">${escapeHtml(t('circuit.pinWiring'))}</div>${rows}</div>`;
}

export function renderCircuitInspectorHtml(
  board: BoardProfile,
  doc: CircuitDocument | null,
  selectedPartId: string | null,
  pendingPinKey: string | null,
  supplies: ReadonlyArray<SupplyStatus> = [],
  codeBlocks: ReadonlyArray<CodeBlockInstance> = []
): string {
  const parts = doc?.parts || [];
  if (parts.length === 0) return '';

  const selectedPart = (selectedPartId ? parts.find((p) => p.id === selectedPartId) : null) || parts[0];
  const selectedDef = selectedPart ? getDiscretePartDef(selectedPart.partDefId, doc?.customParts) : undefined;
  const status = supplies.find((s) => s.partId === selectedPart?.id);

  // Sources and their cables lie beside the board: with nothing else in the circuit, the Shield would open empty.
  const hasShieldParts = parts.some((p) => !isOffBoardPart(p, doc?.customParts));

  const chipsHtml = parts
    .map(
      (p) => `<button type="button" class="circuit-chip ${p.id === selectedPart?.id ? 'active' : ''}" data-select-cpart="${escapeHtml(p.id)}">
        <strong>${escapeHtml(p.refDes)}</strong>
        <span>${escapeHtml(p.valueLabel)}</span>
      </button>`
    )
    .join('');

  const detailHtml =
    selectedPart && selectedDef && doc
      ? `
        <div class="circuit-part-editor">
          <div class="circuit-part-ed-head">
            ${renderPartThumbSvg(selectedDef, selectedPart.params)}
            <div>
              <strong>${escapeHtml(selectedPart.refDes)} · ${escapeHtml(partName(selectedDef))}</strong>
              <div class="circuit-part-ed-val">${escapeHtml(selectedPart.valueLabel)}</div>
            </div>
            <button type="button" class="btn btn-xs btn-danger" data-remove-cpart="${escapeHtml(selectedPart.id)}" title="${escapeHtml(t('circuit.removePart'))}">✕</button>
          </div>
          ${renderSupplyCardHtml(board, doc, status, settingsStore.getBasePreset() === 'professional', codeBlocks.find((b) => b.type === 'battery_monitor'))}
          ${renderValueEditorHtml(selectedPart, selectedDef, supplies.some((s) => s.leadRefs.includes(selectedPart.refDes)))}
          ${renderHolderSectionHtml(selectedPart, status, settingsStore.getBasePreset())}
          ${renderPinWiringHtml(board, doc, selectedPart, selectedDef, pendingPinKey)}
        </div>`
      : '';

  return `
    <div class="circuit-insp-box">
      <div class="circuit-insp-head">
        <strong>⏚ ${escapeHtml(t('circuit.inspectorHead'))} (${parts.length})</strong>
        ${hasShieldParts ? `<button type="button" class="btn btn-xs" data-open-shield-ws>${escapeHtml(t('circuit.openInShield'))}</button>` : ''}
      </div>
      <div class="circuit-chip-strip">${chipsHtml}</div>
      ${detailHtml}
    </div>`;
}

export function bindCircuitInspectorEvents(host: HTMLElement, cb: CircuitInspectorCallbacks): void {
  bindSupplyCardEvents(host, cb);
  bindHolderSectionEvents(host, cb);
  host.querySelectorAll<HTMLElement>('[data-select-cpart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.selectCpart;
      if (id) cb.onSelectPart(id);
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-part-e24]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const pid = sel.dataset.partE24;
      const key = sel.dataset.paramKey;
      const val = Number(sel.value);
      if (pid && key && Number.isFinite(val) && val > 0) {
        cb.onUpdatePartParams(pid, { [key]: val });
      }
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-part-ohm]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const pid = inp.dataset.partOhm;
      const key = inp.dataset.paramKey;
      const parsed = parseResistanceOhm(inp.value);
      if (pid && key && parsed !== null) {
        cb.onUpdatePartParams(pid, { [key]: parsed });
      }
    });
  });

  host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-part-param]').forEach((el) => {
    el.addEventListener('change', () => {
      const pid = el.dataset.partParam;
      const key = el.dataset.paramKey;
      if (!pid || !key) return;
      const val = el.dataset.paramType === 'number' ? Number(el.value) : el.value;
      cb.onUpdatePartParams(pid, { [key]: val });
    });
  });

  host.querySelectorAll<HTMLSelectElement>('[data-pin-net-part]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const partId = sel.dataset.pinNetPart;
      const pinId = sel.dataset.pinNetId;
      if (!partId || !pinId) return;
      const raw = sel.value;
      if (raw === 'none') cb.onAssignPinNet(partId, pinId, { kind: 'none' });
      else if (raw === 'new-node') cb.onAssignPinNet(partId, pinId, { kind: 'new-node' });
      else if (raw.startsWith('bp:')) cb.onAssignPinNet(partId, pinId, { kind: 'board-pin', boardPinId: raw.slice(3) });
      else if (raw.startsWith('net:')) cb.onAssignPinNet(partId, pinId, { kind: 'net', netId: raw.slice(4) });
    });
  });

  host.querySelectorAll<HTMLElement>('[data-wire-start]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      const pid = btn.dataset.wireStart;
      const pinId = btn.dataset.wirePin;
      if (pid && pinId) cb.onStartWireFromPin(pid, pinId, ev);
    });
  });

  host.querySelectorAll<HTMLElement>('[data-remove-cpart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.removeCpart;
      if (pid) cb.onRemovePart(pid);
    });
  });

  host.querySelector<HTMLElement>('[data-open-shield-ws]')?.addEventListener('click', () => {
    cb.onOpenShield();
  });
}

/** Brings values, nets and pins of the selected part into view: a pane below the desktop width, a tab from there on. */
export function revealCircuitInspector(): void {
  if (isMobileShell()) {
    appBus.emit('ui:setMobileView', { view: 'wiring' });
    return;
  }
  if (document.querySelector('.inspector-collapsed')) document.getElementById('btnCollapseInspector')?.click();
  document.querySelector<HTMLElement>('.itab[data-tab="tabPins"]')?.click();
}
