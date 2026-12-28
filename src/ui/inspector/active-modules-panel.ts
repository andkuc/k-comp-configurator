// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Right Sidebar Active Modules Panel (External Module Cards with SVG Icons & Inline Pin/Address Badges + Separate Compact Onboard Section)

import { getActiveBoard, getActiveOnboardDefs, getOnboardDipIds } from '../../boards';
import { resolveAssetUrl } from '../../core/constants';
import {
  computeUartAssignments, getCompDef, getDisplayLabel, getInstanceAddress, getInstancePowerRail, isPinOpen, isRequiredPin,
  moduleSupportsDualPower
} from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { state } from '../../core/state';
import { t, tComp, tOnboard } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { settingsStore } from '../../store/settings';
import { uiSessionStore } from '../../store/ui-session';
import {
  activateOptionalPin, deactivateOptionalPin, removeComponent, setInstanceI2CAddress, setInstancePowerRail, toggleOnboardComponent
} from '../../store/project';
import type { ActiveComponentInstance, BoardProfile, ComponentDef, DipSwitchState, SupplyStatus } from '../../types';
import { bindHwHover } from '../dom-utils';
import { buildOnboardBoardCropSvg } from '../onboard-crop-svg';
import { bindModuleSupplyEvents, renderModuleSupplyHtml } from './module-supply';

export interface ActiveOnboardListEntry {
  id: string;
  name: string;
  pinBadge: string;
  accent: string;
  canDisable: boolean;
}

interface CardPinChip {
  pinId: string;
  boardPin: string | null;
  color: string;
  missing: boolean;
}

function formatBoardPinLabel(bpId: string, board: BoardProfile): string {
  const meta = board.pins[bpId];
  if (!meta) return bpId;
  const hasPwm = board.mcu.family === 'avr' && (meta.caps || []).includes('PWM');
  return hasPwm ? `~${bpId}` : bpId;
}

const POWER_PIN_ROLES = new Set(['POWER_5V', 'POWER_3V3', 'GND', 'I2C_VCC', 'I2C_GND', 'RESET']);

function collectExternalSignalPins(
  inst: ActiveComponentInstance,
  def: ComponentDef,
  board: BoardProfile
): CardPinChip[] {
  const chips: CardPinChip[] = [];
  for (const p of def.pins) {
    if (p.role === 'SLOT' && (p.id === 'TX' || p.id === 'RX')) {
      const bp = inst.pinMap[p.id] || (p.id === 'TX' ? 'D6' : 'D7');
      chips.push({ pinId: p.id, boardPin: bp, color: p.color || '#38bdf8', missing: false });
      continue;
    }
    if (!p.selectable || !isRequiredPin(p) || POWER_PIN_ROLES.has(p.role || '')) continue;
    const assigned = inst.pinMap[p.id] || null;
    chips.push({
      pinId: p.id,
      boardPin: assigned ? formatBoardPinLabel(assigned, board) : null,
      color: p.color || '#38bdf8',
      missing: !assigned
    });
  }
  return chips;
}

export function getActiveOnboardListEntries(dipStates: DipSwitchState[]): ActiveOnboardListEntry[] {
  const dipById = new Map<number, DipSwitchState>(dipStates.map((d) => [d.id, d]));
  const entries: ActiveOnboardListEntry[] = [];

  for (const ob of getActiveOnboardDefs()) {
    const dipIds = getOnboardDipIds(ob);
    const dips = dipIds.map((id) => dipById.get(id)).filter((d): d is DipSwitchState => Boolean(d));
    const forcedOff = dips.some((d) => d.forcedOff);
    const isOn = dips.length ? (!forcedOff && dips.some((d) => d.on)) : Boolean(state.onboard[ob.id]);
    if (!isOn) continue;

    const pinParts: string[] = [];
    const dipTag = dipIds.length ? `S1-${dipIds.join(',')}` : '';
    if (dipTag) pinParts.push(dipTag);
    if (ob.pinInfo) {
      let cleaned = ob.pinInfo;
      if (dipTag) {
        cleaned = cleaned
          .replace(new RegExp(`\\s*\\((?:via\\s+)?${dipTag}\\)`, 'i'), '')
          .replace(new RegExp(`\\b${dipTag}\\b\\s*[·•-]?\\s*`, 'i'), '')
          .trim();
      }
      if (cleaned) pinParts.push(cleaned);
    }

    entries.push({
      id: ob.id,
      name: tOnboard(ob, 'name'),
      pinBadge: pinParts.join(' · '),
      accent: ob.accent || '#38bdf8',
      canDisable: true
    });
  }

  return entries;
}

function renderExternalCardHtml(
  inst: ActiveComponentInstance,
  def: ComponentDef,
  board: BoardProfile,
  uartAssigns: ReturnType<typeof computeUartAssignments>,
  supplies: ReadonlyArray<SupplyStatus>
): string {
  const uartInfo = uartAssigns[inst.instanceId] || null;
  const uartBadgeHtml = uartInfo
    ? `<span class="badge ${uartInfo.kind === 'hw' ? 'badge-uart-hw' : 'badge-uart-sw'}" title="${escapeHtml(uartInfo.kind === 'hw' ? t('uart.hwBadgeTitle', { ch: uartInfo.channel, baud: uartInfo.baud }) : t('uart.swBadgeTitle', { baud: uartInfo.baud }))}">${escapeHtml(uartInfo.badgeLabel)}</span>`
    : '';
  const roleTitle = getDisplayLabel(def);
  const addr = getInstanceAddress(inst);
  const isFocused = state.focusedId === inst.instanceId;
  const showProto = Boolean(def.protoArea && board.capabilities.hasBreadboard);

  const signalPins = collectExternalSignalPins(inst, def, board);
  const unassigned = def.pins.filter((p) => isPinOpen(inst, p));

  // Compact connection badges directly under [i] [✕]: always show I2C address + connector, UART badge, or single pin
  const connBadges: string[] = [];
  if (addr) connBadges.push(`<span class="badge badge-i2c">${escapeHtml(addr)}</span>`);
  if (inst.i2cHeader) connBadges.push(`<span class="badge" data-i2c-header>${escapeHtml(inst.i2cHeader)}</span>`);
  if (uartBadgeHtml) connBadges.push(uartBadgeHtml);
  if (showProto) {
    connBadges.push(`<span class="badge badge-proto" title="${escapeHtml(tComp(def, 'protoNote') || t('catalog.protoFallback'))}">PROTO</span>`);
  }

  const inlineSinglePin = signalPins.length === 1 && !addr && !inst.i2cHeader && !uartInfo;
  if (inlineSinglePin) {
    const sp = signalPins[0];
    connBadges.push(
      sp.missing
        ? `<span class="comp-pin-pill is-missing">! ${escapeHtml(sp.pinId)}</span>`
        : `<span class="comp-pin-pill"><span class="pin-dot" style="background:${sp.color}"></span>${escapeHtml(sp.pinId)} → ${escapeHtml(sp.boardPin!)}</span>`
    );
  }

  // Multi-pin strip (for 2+ signal pins or UART RX/TX) directly inside header bottom so title stays crisp
  const pinStripHtml = !inlineSinglePin && signalPins.length > 0
    ? `<div class="comp-card-pins">${signalPins.map((sp) => (
        sp.missing
          ? `<span class="comp-pin-pill is-missing">! ${escapeHtml(sp.pinId)}</span>`
          : `<span class="comp-pin-pill"><span class="pin-dot" style="background:${sp.color}"></span>${escapeHtml(sp.pinId)} → ${escapeHtml(sp.boardPin!)}</span>`
      )).join('')}</div>`
    : '';

  const warnText = tComp(def, 'shortWarn') || '';
  const warnHtml = warnText
    ? `<div class="comp-warn-note ${/ONLY|NEVER|Skip|DANGER|CRITICAL|MANDATORY|NUR|NIEMALS|überspringen|GEFAHR|KRITISCH|STRENG|VETËM|KURRË|Anashkalo|RREZIK|KRITIKE|DETYRUESHME|STRIKT/i.test(warnText) ? 'danger' : ''}">${escapeHtml(warnText)}</div>`
    : '';

  const actionHtml = unassigned.length
    ? `<div class="comp-action-note">${escapeHtml(t('inspector.actionRequired', {
        caps: unassigned.map((p) => (p.allowedTypes || ['IO']).join('/')).join(', '),
        pins: unassigned.map((p) => p.id).join(', ')
      }))}</div>`
    : '';

  const ctrlChunks: string[] = [];
  if (settingsStore.getFeature('powerRailSwitch') && moduleSupportsDualPower(def)) {
    const curRail = getInstancePowerRail(inst);
    ctrlChunks.push(`
      <div class="comp-rail-toggle" role="group" aria-label="${escapeHtml(t('inspector.powerRailLabel'))}">
        <button type="button" class="rail-opt-btn is-3v3 ${curRail === '3V3' ? 'active' : ''}" data-set-rail-inst="${inst.instanceId}" data-set-rail="3V3" title="${escapeHtml(t('inspector.rail3v3Title'))}">3.3V</button>
        <button type="button" class="rail-opt-btn is-5v ${curRail === '5V' ? 'active' : ''}" data-set-rail-inst="${inst.instanceId}" data-set-rail="5V" title="${escapeHtml(t('inspector.rail5vTitle'))}">5V</button>
      </div>`);
  }
  if (settingsStore.getFeature('i2cAddressSwitch') && def.i2cAddrOptions && def.i2cAddrOptions.length > 1) {
    const curAddr = (addr || def.i2cAddr || '').toLowerCase();
    const addrBtns = def.i2cAddrOptions.map((o) => {
      const isSel = o.addr.toLowerCase() === curAddr;
      return `<button type="button" class="addr-opt-btn ${isSel ? 'active' : ''}" data-set-addr-inst="${inst.instanceId}" data-set-addr="${escapeHtml(o.addr)}" title="${escapeHtml(o.note || o.addr)}">${escapeHtml(o.addr)}</button>`;
    }).join('');
    ctrlChunks.push(`<div class="comp-addr-toggle" role="group" aria-label="${escapeHtml(t('inspector.i2cAddrLabel'))}">${addrBtns}</div>`);
  }
  const showAllOpt = settingsStore.getFeature('optionalPins');
  const optPins = def.pins.filter((p) => p.tier === 'optional' && (showAllOpt || Boolean(inst.pinMap[p.id])));
  if (optPins.length) {
    const optBtns = optPins.map((op) => {
      const wiredPin = inst.pinMap[op.id];
      const isOn = Boolean(wiredPin);
      const lbl = isOn ? `${op.id} → ${wiredPin}` : `+ ${op.id}`;
      const tip = isOn
        ? t('inspector.optPinOffTitle', { pin: op.id, dest: wiredPin })
        : t('inspector.optPinOnTitle', { pin: op.id, note: op.note || '' });
      return `<button type="button" class="opt-pin-chip ${isOn ? 'is-on' : ''}" data-opt-toggle-inst="${inst.instanceId}" data-opt-toggle-pin="${escapeHtml(op.id)}" title="${escapeHtml(tip)}">${escapeHtml(lbl)}${isOn ? ' <span class="opt-chip-x" aria-hidden="true">×</span>' : ''}</button>`;
    }).join('');
    ctrlChunks.push(`<div class="comp-opt-pins">${optBtns}</div>`);
  }

  const controlsHtml = ctrlChunks.length
    ? `<div class="comp-card-controls">${ctrlChunks.join('')}</div>`
    : '';
  const supplyHtml = renderModuleSupplyHtml(inst, { active: state.active, circuit: state.circuit, supplies });
  const bodyHtml = `${controlsHtml}${actionHtml}${warnHtml}${supplyHtml}`;
  const cardBodyHtml = bodyHtml
    ? `<div class="comp-card-body">${bodyHtml}</div>`
    : '';

  return `
    <div class="comp-card ${isFocused ? 'focused' : ''} ${unassigned.length ? 'needs-action' : ''}" data-card-hover="${inst.instanceId}">
      <div class="comp-card-head" data-focus="${inst.instanceId}">
        <div class="comp-card-icon" aria-hidden="true">
          <img class="comp-card-svg-icon" src="${resolveAssetUrl(def.svgFile)}" alt="" loading="lazy" />
        </div>
        <div class="comp-card-main">
          <div class="comp-card-top-row">
            <div class="comp-card-title">${escapeHtml(roleTitle)}</div>
            <div class="comp-card-actions">
              <button class="card-info-btn" type="button" data-card-info="${def.id}" title="${escapeHtml(t('catalog.infoTitle', { role: roleTitle }))}" aria-label="${escapeHtml(t('catalog.infoTitle', { role: roleTitle }))}">i</button>
              <button class="btn btn-sm btn-danger-ghost" type="button" data-remove="${inst.instanceId}" title="${escapeHtml(t('inspector.remove'))}" aria-label="${escapeHtml(t('inspector.remove'))}">✕</button>
            </div>
          </div>
          <div class="comp-card-meta-row">
            <span class="comp-card-sub">${escapeHtml(def.name)} · ~${def.currentMa || 0} mA</span>
            ${connBadges.length ? `<div class="comp-card-conn-badges">${connBadges.join('')}</div>` : ''}
          </div>
          ${pinStripHtml}
        </div>
      </div>
      ${cardBodyHtml}
    </div>`;
}

function renderOnboardSectionHtml(obEntries: ActiveOnboardListEntry[]): string {
  if (!obEntries.length) return '';
  const rowsHtml = obEntries.map((ob) => `
    <div class="ob-active-row" style="--ob-accent:${escapeHtml(ob.accent)}" data-ob-card-hover="${escapeHtml(ob.id)}" data-ob-flash="${escapeHtml(ob.id)}">
      <div class="ob-active-icon" data-ob-crop="${escapeHtml(ob.id)}" aria-hidden="true">
        <span class="ob-dot"></span>
      </div>
      <div class="ob-active-meta">
        <span class="ob-active-name">${escapeHtml(ob.name)}</span>
        ${ob.pinBadge ? `<span class="ob-active-pin">${escapeHtml(ob.pinBadge)}</span>` : ''}
      </div>
      <div class="comp-card-actions">
        <button class="card-info-btn" type="button" data-card-info="${escapeHtml(ob.id)}" title="${escapeHtml(t('catalog.infoTitle', { role: ob.name }))}" aria-label="${escapeHtml(t('catalog.infoTitle', { role: ob.name }))}">i</button>
        ${ob.canDisable ? `<button class="btn btn-sm btn-danger-ghost" type="button" data-ob-disable="${escapeHtml(ob.id)}" title="${escapeHtml(t('inspector.onboardDisable'))}" aria-label="${escapeHtml(t('inspector.onboardDisable'))}">✕</button>` : ''}
      </div>
    </div>`).join('');

  return `
    <div class="active-onboard-section">
      <div class="section-mini-head">
        <span>${escapeHtml(t('inspector.onboardHead', { count: obEntries.length }))}</span>
      </div>
      <div class="ob-active-list">${rowsHtml}</div>
    </div>`;
}

export function buildActiveModulesSectionHtml(dipStates: DipSwitchState[], supplies: ReadonlyArray<SupplyStatus> = []): { html: string; onboardEntries: ActiveOnboardListEntry[] } {
  const board = getActiveBoard();
  const onboardEntries = getActiveOnboardListEntries(dipStates);
  const uartAssigns = computeUartAssignments();

  const externalSectionHtml = state.active.length
    ? `
      <div class="active-external-section">
        <div class="section-mini-head">
          <span>${escapeHtml(t('inspector.externalHead', { count: state.active.length }))}</span>
          <span>${escapeHtml(t('inspector.dragHint'))}</span>
        </div>
        ${state.active.map((inst) => {
          const def = getCompDef(inst.compId);
          return def ? renderExternalCardHtml(inst, def, board, uartAssigns, supplies) : '';
        }).join('')}
      </div>`
    : `
      <div class="empty-state empty-state-compact">
        <div class="empty-state-msg">${escapeHtml(t('empty.noModules'))}</div>
      </div>`;

  const onboardSectionHtml = renderOnboardSectionHtml(onboardEntries);

  return {
    html: `<div class="active-modules-wrap">${externalSectionHtml}${onboardSectionHtml}</div>`,
    onboardEntries
  };
}

export function hydrateOnboardActiveIcons(container: HTMLElement, onboardEntries: ActiveOnboardListEntry[]): void {
  const board = getActiveBoard();
  for (const ob of onboardEntries) {
    const slot = container.querySelector<HTMLElement>(`.ob-active-icon[data-ob-crop="${ob.id}"]`);
    if (!slot) continue;
    const cropSvg = buildOnboardBoardCropSvg(board, ob.id, ob.name, {
      className: 'ob-active-crop-svg',
      minPad: 10,
      minAspectHeightRatio: 0.72
    });
    if (cropSvg) {
      slot.innerHTML = '';
      slot.appendChild(cropSvg);
    }
  }
}

export function bindActiveModulesEvents(list: HTMLElement): void {
  bindModuleSupplyEvents(list);
  list.querySelectorAll<HTMLElement>('[data-card-hover]').forEach((card) => {
    const id = card.dataset.cardHover;
    if (!id) return;
    bindHwHover(card, id);
  });

  list.querySelectorAll<HTMLElement>('[data-ob-card-hover]').forEach((row) => {
    const obId = row.dataset.obCardHover;
    if (!obId) return;
    bindHwHover(row, obId);
  });

  list.querySelectorAll<HTMLElement>('[data-ob-flash]').forEach((row) => {
    row.addEventListener('click', (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-ob-disable]') || target?.closest('[data-card-info]')) return;
      const obId = row.dataset.obFlash;
      if (obId) appBus.emit('target:flash', { onboardId: obId });
    });
  });

  list.querySelectorAll<HTMLElement>('[data-ob-disable]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const obId = btn.dataset.obDisable;
      if (obId) toggleOnboardComponent(obId);
    });
  });

  list.querySelectorAll<HTMLElement>('[data-focus]').forEach((el) => {
    el.addEventListener('click', (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[data-remove]') || target?.closest('[data-card-info]')) return;
      const id = el.dataset.focus || null;
      const next = state.focusedId === id ? null : id;
      state.focusedId = next;
      uiSessionStore.patch({ focusedId: next });
      appBus.emit('workspace:recompute');
      if (next) appBus.emit('viewport:panToComponent', { instanceId: next });
    });
  });

  list.querySelectorAll<HTMLElement>('[data-card-info]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const cid = btn.dataset.cardInfo;
      if (cid) appBus.emit('modal:openComponentInfo', { compId: cid });
    });
  });

  list.querySelectorAll<HTMLElement>('[data-set-rail]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const instId = btn.dataset.setRailInst;
      const rail = btn.dataset.setRail === '3V3' ? '3V3' : '5V';
      if (instId) setInstancePowerRail(instId, rail);
    });
  });

  list.querySelectorAll<HTMLElement>('[data-set-addr]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const instId = btn.dataset.setAddrInst;
      const addrVal = btn.dataset.setAddr;
      if (instId && addrVal) setInstanceI2CAddress(instId, addrVal);
    });
  });

  list.querySelectorAll<HTMLElement>('[data-opt-toggle-pin]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const instId = btn.dataset.optToggleInst;
      const pinId = btn.dataset.optTogglePin;
      if (!instId || !pinId) return;
      const inst = state.active.find((i) => i.instanceId === instId);
      if (inst?.pinMap[pinId]) deactivateOptionalPin(instId, pinId);
      else activateOptionalPin(instId, pinId);
    });
  });

  list.querySelectorAll<HTMLElement>('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const instId = btn.dataset.remove;
      if (instId) removeComponent(instId);
    });
  });
}
