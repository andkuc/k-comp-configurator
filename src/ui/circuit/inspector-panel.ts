// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Right Inspector Contextual Discrete Component Editor (5-Band Resistor Color Code, Parametric Options & Pin/Node Wiring)
import { boardOf } from '../../boards';
import { listWirableSharedNets, listWirableSignalPins } from '../../core/board-nets';
import {
  computeResistorColorBands,
  E24_CLASSROOM_OHMS,
  formatResistanceOhm,
  getDiscretePartDef,
  isOffBoardPart,
  parseResistanceOhm,
  resolvePartPins
} from '../../core/circuit';
import { html, type Html } from '../../core/html';
import { findSourceConnector, isSourcePart } from '../../core/power';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { settingsStore } from '../../store/settings';
import type {
  BoardProfile,
  CircuitDocument,
  CircuitPartInstance,
  Design,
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

type Place = NonNullable<DiscretePartParamSpec['onlyAt']>;

function isAt(place: Place, doc: CircuitDocument, part: CircuitPartInstance, supplies: ReadonlyArray<SupplyStatus>): boolean {
  if (place === 'lead') return supplies.some((s) => s.leadRefs.includes(part.refDes));
  return !doc.parts.some((p) => isSourcePart(p) && findSourceConnector(doc, p)?.id === part.id);
}

/** Fields for the expert are offered from their level on, those of one place only there; both always once they hold a value of their own. */
function isFieldShown(spec: DiscretePartParamSpec, part: CircuitPartInstance, isPartAt: (place: Place) => boolean): boolean {
  const { hiddenWhen, minLevel, onlyAt } = spec;
  if (hiddenWhen && String(part.params[hiddenWhen.key]) === hiddenWhen.equals) return false;
  if (String(part.params[spec.key] ?? spec.defaultValue) !== String(spec.defaultValue)) return true;
  if (onlyAt && !isPartAt(onlyAt)) return false;
  if (!minLevel) return true;
  const level = settingsStore.getBasePreset();
  return level === 'professional' || level === minLevel;
}

function renderValueEditorHtml(part: CircuitPartInstance, def: DiscretePartDef, isPartAt: (place: Place) => boolean): Html | null {
  const shown = def.paramsSchema.filter((spec) => isFieldShown(spec, part, isPartAt));
  if (shown.length === 0) return null;

  const fields = shown
    .map((spec) => {
      if (spec.kind === 'ohm') {
        const curOhm = Number(part.params[spec.key] ?? spec.defaultValue);
        const curTol = Number(part.params.tolerancePct ?? 1) || 1;
        const bands = def.graphicKind === 'resistor-axial' ? computeResistorColorBands(curOhm, curTol) : null;
        const e24Opts = E24_CLASSROOM_OHMS.map(
          (val) => html`<option value="${val}" ${Math.abs(val - curOhm) < 0.5 ? 'selected' : ''}>${formatResistanceOhm(val)}</option>`
        );
        const bandStrip = bands
          ? html`<div class="circuit-color-strip" title="${bands.bands.map((b) => b.name).join(' · ')}">
               ${bands.bands.map((b) => html`<span class="circuit-band-dot" style="background:${b.hex}"></span>`)}
               <span class="circuit-band-txt">${bands.formatted}</span>
             </div>`
          : '';
        return html`
          <div class="circuit-field-row">
            <label class="circuit-field">
              <span>${t('circuit.e24Preset')}</span>
              <select class="circuit-select" data-part-e24="${part.id}" data-param-key="${spec.key}">
                <option value="">${formatResistanceOhm(curOhm)}</option>
                ${e24Opts}
              </select>
            </label>
            <label class="circuit-field">
              <span>${t('circuit.customOhm')}</span>
              <input type="text" class="circuit-input" value="${formatResistanceOhm(curOhm)}" data-part-ohm="${part.id}" data-param-key="${spec.key}"/>
            </label>
          </div>
          ${bandStrip}`;
      }

      if (spec.kind === 'select' && spec.options) {
        const cur = String(part.params[spec.key] ?? spec.defaultValue);
        const isNum = typeof def.defaultParams[spec.key] === 'number';
        return html`
          <label class="circuit-field">
            <span>${fieldLabel(spec)}</span>
            <select class="circuit-select" data-part-param="${part.id}" data-param-key="${spec.key}" ${isNum ? html`data-param-type="number"` : ''}>
              ${spec.options.map((o) => html`<option value="${o.value}" ${o.value === cur ? 'selected' : ''}>${fieldLabel(o)}</option>`)}
            </select>
          </label>`;
      }

      if (spec.kind === 'number') {
        const cur = Number(part.params[spec.key] ?? spec.defaultValue);
        const value = spec.zeroIsAuto && cur === 0 ? html`value="" placeholder="${t('supply.auto')}"` : html`value="${cur}"`;
        return html`
          <label class="circuit-field">
            <span>${fieldLabel(spec)}${spec.unit ? ` (${spec.unit})` : ''}</span>
            <input type="number" class="circuit-input" min="${spec.min ?? 0}" max="${spec.max ?? 1000000}" step="${spec.step ?? 1}" ${value} data-part-param="${part.id}" data-param-key="${spec.key}" data-param-type="number"/>
          </label>`;
      }
      return '';
    });

  return html`<div class="circuit-subsec"><div class="circuit-subsec-lbl">${t('circuit.valueField')}</div>${fields}</div>`;
}

function renderPinWiringHtml(
  board: BoardProfile,
  doc: CircuitDocument,
  part: CircuitPartInstance,
  def: DiscretePartDef,
  pendingPinKey: string | null
): Html {
  const internalNets = doc.nets.filter((n) => n.scope === 'circuit-internal');
  const powerPins = listWirableSharedNets(board).map(({ pinId, net }) => ({ bpId: pinId, label: net.label, netId: net.id }));

  const signalPins = listWirableSignalPins(board)
    .map(({ pinId, net }) => ({ bpId: pinId, label: board.pins[pinId].label || pinId, netId: net.id }));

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
          return html`<option value="net:${n.id}" ${curNet === n.id ? 'selected' : ''}>${n.label}${peerTxt}</option>`;
        });

      const pwrOpts = powerPins
        .map((p) => html`<option value="bp:${p.bpId}" ${curNet === p.netId ? 'selected' : ''}>${p.label}</option>`);

      const sigOpts = signalPins
        .map((p) => html`<option value="bp:${p.bpId}" ${curNet === p.netId ? 'selected' : ''}>${p.label}</option>`);

      return html`
        <div class="circuit-pin-row">
          <span class="circuit-pin-lbl">${pin.name}</span>
          <select class="circuit-select circuit-pin-sel" data-pin-net-part="${part.id}" data-pin-net-id="${pin.id}">
            <option value="none" ${!curNet ? 'selected' : ''}>${t('circuit.unconnected')}</option>
            <optgroup label="${t('circuit.groupNodes')}">
              ${nodeOpts}
              <option value="new-node">${t('circuit.newNode')}</option>
            </optgroup>
            <optgroup label="${t('circuit.groupPower')}">${pwrOpts}</optgroup>
            <optgroup label="${t('circuit.groupPins')}">${sigOpts}</optgroup>
          </select>
          <button type="button" class="btn btn-xs ${isPending ? 'btn-primary' : ''}" data-wire-start="${part.id}" data-wire-pin="${pin.id}" title="${t('circuit.wireStartBtn')}">⚡</button>
        </div>`;
    });

  return html`<div class="circuit-subsec"><div class="circuit-subsec-lbl">${t('circuit.pinWiring')}</div>${rows}</div>`;
}

export function renderCircuitInspectorHtml(
  design: Design,
  supplies: ReadonlyArray<SupplyStatus>,
  selectedPartId: string | null,
  pendingPinKey: string | null
): Html | null {
  const doc = design.circuit;
  const parts = doc?.parts || [];
  if (parts.length === 0) return null;
  const board = boardOf(design);

  const selectedPart = (selectedPartId ? parts.find((p) => p.id === selectedPartId) : null) || parts[0];
  const selectedDef = selectedPart ? getDiscretePartDef(selectedPart.partDefId, doc?.customParts) : undefined;
  const status = supplies.find((s) => s.partId === selectedPart?.id);
  const isPartAt = (place: Place): boolean => Boolean(doc && selectedPart && isAt(place, doc, selectedPart, supplies));

  // Sources and their cables lie beside the board: with nothing else in the circuit, the Shield would open empty.
  const hasShieldParts = parts.some((p) => !isOffBoardPart(p, doc?.customParts));

  const chipsHtml = parts
    .map(
      (p) => html`<button type="button" class="circuit-chip ${p.id === selectedPart?.id ? 'active' : ''}" data-select-cpart="${p.id}">
        <strong>${p.refDes}</strong>
        <span>${p.valueLabel}</span>
      </button>`
    );

  const detailHtml =
    selectedPart && selectedDef && doc
      ? html`
        <div class="circuit-part-editor">
          <div class="circuit-part-ed-head">
            ${renderPartThumbSvg(selectedDef, selectedPart.params)}
            <div>
              <strong>${selectedPart.refDes} · ${partName(selectedDef)}</strong>
              <div class="circuit-part-ed-val">${selectedPart.valueLabel}</div>
            </div>
            <button type="button" class="btn btn-xs btn-danger" data-remove-cpart="${selectedPart.id}" title="${t('circuit.removePart')}">✕</button>
          </div>
          ${renderSupplyCardHtml(design, doc, status, settingsStore.getBasePreset() === 'professional')}
          ${status || isPartAt('lead') ? '' : html`<p class="circuit-part-note">${t('circuit.notChecked')}</p>`}
          ${renderValueEditorHtml(selectedPart, selectedDef, isPartAt)}
          ${renderHolderSectionHtml(selectedPart, status, settingsStore.getBasePreset())}
          ${renderPinWiringHtml(board, doc, selectedPart, selectedDef, pendingPinKey)}
        </div>`
      : '';

  return html`
    <div class="circuit-insp-box">
      <div class="circuit-insp-head">
        <strong>⏚ ${t('circuit.inspectorHead')} (${parts.length})</strong>
        ${hasShieldParts ? html`<button type="button" class="btn btn-xs" data-open-shield-ws>${t('circuit.openInShield')}</button>` : ''}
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
