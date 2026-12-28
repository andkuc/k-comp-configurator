// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Right Wiring Inspector Panel (Active Module Cards, Empty-Start Onboarding & Grouped Board-Pins Matrix)
import { escapeHtml } from '../../core/html';
import { state } from '../../core/state';
import { $ } from '../dom-utils';
import {
  getCompDef,
  getDisplayLabel,
  getInstanceAddress,
  getPinOccupancy,
  withPartNames
} from '../../core/hardware';
import { t, tBlockedPin } from '../../i18n/index';
import { getActiveBoard } from '../../boards';
import { appBus } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import { toggleOnboardComponent } from '../../store/project';
import type { DipSwitchState, SupplyStatus } from '../../types';
import {
  bindActiveModulesEvents,
  buildActiveModulesSectionHtml,
  getActiveOnboardListEntries,
  hydrateOnboardActiveIcons
} from './active-modules-panel';

/** Who is on a pin. The circuit parts have a place of their own, so that a long module name does not push them out of sight. */
function whoHtml(text: string, parts: ReadonlyArray<string>): string {
  const names = parts.join(', ');
  const extra = text && names ? ` <span class="bp-status-who bp-status-parts">· ${escapeHtml(names)}</span>` : '';
  return `<span class="bp-status-who">${escapeHtml(text || names)}</span>${extra}`;
}

export function buildAllBoardPinsHtml(_dipStates: DipSwitchState[]): string {
  const pinOccupancy = getPinOccupancy();
  const allPins = getActiveBoard().pins;
  const flt = state.pinFilter || 'all';
  const keepRow = (isFree: boolean): boolean => flt === 'all' || (flt === 'free' ? isFree : !isFree);
  const wrapGroup = (grpId: string, title: string, badgeHtml: string, rowsHtml: string): string => {
    const isCollapsed = Boolean(state.collapsedPinGroups && state.collapsedPinGroups.has(grpId));
    const body = rowsHtml || `<div class="bp-empty">${escapeHtml(t('inspector.pinFilterEmpty'))}</div>`;
    return `
      <div class="pin-group-box">
        <button type="button" class="pin-group-head" data-pin-group="${grpId}" aria-expanded="${!isCollapsed}">
          <span class="pin-group-title"><span class="bp-caret" aria-hidden="true">${isCollapsed ? '▸' : '▾'}</span>${escapeHtml(title)}</span>
          ${badgeHtml}
        </button>
        ${isCollapsed ? '' : `<div class="pin-group-rows">${body}</div>`}
      </div>`;
  };

  const renderSignalRow = (bpId: string, displayName: string, capHint: string): string => {
    const meta = allPins[bpId];
    const { claim: ext, onboard: ob, parts, partId } = pinOccupancy(bpId);

    if (meta && meta.blocked) {
      if (!keepRow(false)) return '';
      const shortReason = tBlockedPin(bpId, false) || meta.reason || 'Reserved';
      return `
        <div class="bp-row is-reserved" title="${escapeHtml(tBlockedPin(bpId, true))}">
          <span class="bp-left">
            <span class="pin-dot" style="background:#ef4444"></span>
            <span class="bp-name">${displayName}</span>
            ${capHint ? `<span class="bp-cap">${capHint}</span>` : ''}
          </span>
          <span class="bp-right">${whoHtml(`🔒 ${shortReason}`, parts)}</span>
        </div>`;
    }

    if (ext || (parts.length && !ob)) {
      if (!keepRow(false)) return '';
      const inst = state.active.find((i) => i.instanceId === ext?.instanceId);
      const def = inst ? getCompDef(inst.compId) : null;
      const pSpec = def ? def.pins.find((p) => p.id === ext?.compPinId) : null;
      const dotCol = pSpec?.color || '#38bdf8';
      const user = ext ? `${def ? getDisplayLabel(def) : ext.compName} (${ext.compPinId})` : '';
      const whoLbl = withPartNames(user, parts);
      // A signal of the Shield has nothing to show on the workbench, so its row is no button.
      const focus = inst ? `data-focus-pin="${escapeHtml(inst.instanceId)}"` : (partId ? `data-focus-part="${escapeHtml(partId)}"` : '');
      return `
        <div class="bp-row ${focus ? 'is-clickable' : ''}" ${focus} title="${escapeHtml(focus ? t('inspector.pinClickFocus', { who: whoLbl }) : whoLbl)}">
          <span class="bp-left">
            <span class="pin-dot" style="background:${dotCol}"></span>
            <span class="bp-name">${displayName}</span>
            ${capHint ? `<span class="bp-cap">${capHint}</span>` : ''}
          </span>
          <span class="bp-right">${whoHtml(user, parts)}</span>
        </div>`;
    }

    if (ob) {
      if (!keepRow(false)) return '';
      const tag = ob.dip ? `S1-${ob.dip}` : 'ON';
      const canToggle = !ob.hardwired && !ob.lockedBySlot;
      return `
        <div class="bp-row is-onboard" title="${escapeHtml(t('inspector.pinOnboardTitle', { name: withPartNames(ob.name, parts) }))}">
          <span class="bp-left">
            <span class="pin-dot" style="background:${ob.color}"></span>
            <span class="bp-name">${displayName}</span>
            ${capHint ? `<span class="bp-cap">${capHint}</span>` : ''}
          </span>
          <span class="bp-right">
            ${whoHtml(`${ob.name} (${tag})`, parts)}
            ${canToggle ? `<button class="bp-free-btn" type="button" data-free-ob="${ob.onboardId}" title="${escapeHtml(t('inspector.btnFreeTitle', { name: ob.name, pin: bpId }))}">${escapeHtml(t('inspector.btnFree'))}</button>` : ''}
          </span>
        </div>`;
    }

    if (!keepRow(true)) return '';
    return `
      <div class="bp-row is-free" title="${escapeHtml(t('inspector.pinFreeTitle', { pin: displayName }))}">
        <span class="bp-left">
          <span class="pin-dot" style="background:#22c55e"></span>
          <span class="bp-name">${displayName}</span>
          ${capHint ? `<span class="bp-cap">${capHint}</span>` : ''}
        </span>
        <span class="bp-right"><span class="bp-status-free">${escapeHtml(t('inspector.statusFree'))}</span></span>
      </div>`;
  };

  const board = getActiveBoard();
  if (board.capabilities.hasPinMux) {
    const entries = Object.entries(allPins);
    const analogPins: Array<[string, string, string]> = entries
      .filter(([, m]) => m.group === 'analog')
      .map(([id, m]) => [id, id, m.capHint || 'ADC']);
    const digitalPins: Array<[string, string, string]> = entries
      .filter(([, m]) => m.group === 'digital')
      .map(([id, m]) => [id, id, m.capHint || (m.strapping ? 'STRAP' : '')]);
    const i2cPins: Array<[string, string, string]> = entries
      .filter(([, m]) => m.group === 'i2c')
      .map(([id, m]) => [id, id, m.capHint || 'I2C']);
    const analogFreeN = analogPins.filter(([id]) => pinOccupancy(id).isFree).length;
    const digitalFreeN = digitalPins.filter(([id]) => pinOccupancy(id).isFree).length;
    const i2cExtNamesN = state.active
      .filter((i) => getCompDef(i.compId)?.interface === 'I2C')
      .map((i) => getDisplayLabel(getCompDef(i.compId)));
    const i2cSummaryN = i2cExtNamesN.length
      ? t('inspector.i2cBusUsed', { count: i2cExtNamesN.length, list: i2cExtNamesN.slice(0, 2).join(', ') })
      : t('inspector.i2cBusFree');
    const i2cRowsN = i2cPins.map(([id, lbl, cap]) => keepRow(!i2cExtNamesN.length) ? `
      <div class="bp-row ${!i2cExtNamesN.length ? 'is-free' : ''}">
        <span class="bp-left"><span class="pin-dot" style="background:${id === 'GPIO8' ? '#10b981' : '#eab308'}"></span><span class="bp-name">${lbl}</span><span class="bp-cap">${cap}</span></span>
        <span class="bp-right" title="${escapeHtml(withPartNames(i2cSummaryN, pinOccupancy(id).parts))}">${whoHtml(i2cSummaryN, pinOccupancy(id).parts)}</span>
      </div>` : '').join('');
    const countCap = (capName: string): number =>
      state.active.filter((i) => Object.values(i.pinMap).some((bp) => Boolean(bp && allPins[bp]?.caps?.includes(capName)))).length;
    const sharedLblN = t('inspector.shared');
    const availLblN = t('inspector.available');
    const fmtModN = (cnt: number): string => cnt === 1 ? t('inspector.modCount', { count: cnt }) : t('inspector.modCountPlural', { count: cnt });
    const c3v3N = countCap('3V3');
    const c5vN = countCap('5V');
    const cGndN = countCap('GND');
    const cRstN = countCap('RESET');
    const powerRowsSpecN: Array<[string, string, string, string, boolean]> = [
      ['3.3V', '#fb923c', sharedLblN, c3v3N ? fmtModN(c3v3N) : availLblN, c3v3N === 0],
      ['5V (VBUS)', '#ef4444', sharedLblN, c5vN ? fmtModN(c5vN) : availLblN, c5vN === 0],
      ['GND', '#64748b', sharedLblN, cGndN ? fmtModN(cGndN) : availLblN, cGndN === 0],
      ['RST / EN', '#a855f7', sharedLblN, cRstN ? fmtModN(cRstN) : availLblN, cRstN === 0]
    ];
    const powerRowsN = powerRowsSpecN
      .filter(([, , , , isFree]) => keepRow(isFree))
      .map(([name, col, cap, txt]) => `
      <div class="bp-row">
        <span class="bp-left"><span class="pin-dot" style="background:${col}"></span><span class="bp-name">${name}</span><span class="bp-cap">${escapeHtml(cap)}</span></span>
        <span class="bp-right"><span class="bp-status-who">${escapeHtml(txt)}</span></span>
      </div>`).join('');
    const filterTabsN = `
      <div class="pin-filter-bar" role="tablist">
        <button type="button" class="pin-flt-btn ${flt === 'all' ? 'active' : ''}" data-pin-filter="all">${escapeHtml(t('inspector.pinFilterAll'))}</button>
        <button type="button" class="pin-flt-btn ${flt === 'used' ? 'active' : ''}" data-pin-filter="used">${escapeHtml(t('inspector.pinFilterUsed'))}</button>
        <button type="button" class="pin-flt-btn ${flt === 'free' ? 'active' : ''}" data-pin-filter="free">${escapeHtml(t('inspector.pinFilterFree'))}</button>
      </div>`;
    return `
      <div class="board-pins-panel">
        <div class="section-mini-head">
          <span>${escapeHtml(board.shortName)} — ${escapeHtml(t('inspector.boardPinsHead'))}</span>
          <span>${escapeHtml(t('inspector.freeIoCount', { count: digitalFreeN + analogFreeN }))}</span>
        </div>
        ${filterTabsN}
        ${wrapGroup('analog', 'ADC1 (Wi-Fi Safe)', `<span class="pin-group-free ${analogFreeN ? '' : 'none-free'}">${escapeHtml(t('inspector.freeCount', { count: analogFreeN }))}</span>`, analogPins.map(([id, lbl, cap]) => renderSignalRow(id, lbl, cap)).join(''))}
        ${wrapGroup('digital', t('inspector.groupDigital'), `<span class="pin-group-free ${digitalFreeN ? '' : 'none-free'}">${escapeHtml(t('inspector.freeCount', { count: digitalFreeN }))}</span>`, digitalPins.map(([id, lbl, cap]) => renderSignalRow(id, lbl, cap)).join(''))}
        ${wrapGroup('i2c', 'I²C (GPIO Matrix)', `<span class="pin-group-free">${escapeHtml(sharedLblN)}</span>`, i2cRowsN)}
        ${wrapGroup('power', t('inspector.groupPower'), `<span class="pin-group-free">${escapeHtml(sharedLblN)}</span>`, powerRowsN)}
      </div>`;
  }

  const digitalList: Array<[string, string, string]> = [
    ['D13', 'D13', ''],
    ['D12', 'D12', ''],
    ['D11', '~D11', 'PWM'],
    ['D10', '~D10', 'PWM'],
    ['D9',  '~D9',  'PWM'],
    ['D8',  'D8',   ''],
    ['D7',  'D7',   ''],
    ['D6',  '~D6',  'PWM'],
    ['D5',  '~D5',  'PWM'],
    ['D4',  'D4',   ''],
    ['D3',  '~D3',  'PWM/INT'],
    ['D2',  'D2',   'INT0'],
    ['D1',  'D1',   'TX'],
    ['D0',  'D0',   'RX']
  ];
  const digitalFree = digitalList.filter(([id]) => pinOccupancy(id).isFree).length;
  const digitalRowsHtml = digitalList.map(([id, lbl, cap]) => renderSignalRow(id, lbl, cap)).join('');

  const analogSig: Array<[string, string, string]> = [
    ['A0', 'A0', 'ADC'],
    ['A1', 'A1', 'ADC'],
    ['A2', 'A2', 'ADC'],
    ['A3', 'A3', 'ADC']
  ];
  const analogFree = analogSig.filter(([id]) => pinOccupancy(id).isFree).length;
  const i2cExtNames = state.active
    .filter((i) => getCompDef(i.compId)?.interface === 'I2C')
    .map((i) => getDisplayLabel(getCompDef(i.compId)));
  const i2cOnboardNames = getActiveBoard().onboardPeripherals
    .filter((o) => Boolean(o.i2cAddr && state.onboard[o.id]))
    .map((o) => o.shortName || o.name);
  const i2cUsers = [...i2cOnboardNames, ...i2cExtNames];
  const i2cSummary = i2cUsers.length
    ? t('inspector.i2cBusUsed', { count: i2cUsers.length, list: `${i2cUsers.slice(0, 2).join(', ')}${i2cUsers.length > 2 ? '…' : ''}` })
    : t('inspector.i2cBusFree');
  const i2cFree = !i2cUsers.length;
  const renderBusRow = (id: string, cap: string, dot: string): string => {
    if (!keepRow(i2cFree)) return '';
    const { parts } = pinOccupancy(id);
    return `<div class="bp-row ${i2cFree ? 'is-free' : ''}">
       <span class="bp-left"><span class="pin-dot" style="background:${dot}"></span><span class="bp-name">${id}</span><span class="bp-cap">${cap}</span></span>
       <span class="bp-right" title="${escapeHtml(withPartNames(i2cSummary, parts))}">${whoHtml(i2cSummary, parts)}</span>
     </div>`;
  };
  const analogRowsHtml = [
    ...analogSig.map(([id, lbl, cap]) => renderSignalRow(id, lbl, cap)),
    renderBusRow('A4', 'SDA', '#10b981'),
    renderBusRow('A5', 'SCL', '#eab308')
  ].join('');

  const i2cHeadersList: Array<[string, string]> = [
    ['H1', t('inspector.headerTopLeft')],
    ['H2', t('inspector.headerMidRight')],
    ['H3', t('inspector.headerBotRight')]
  ];
  let i2cFreeCount = 0;
  const i2cRowsHtml = i2cHeadersList.map(([hk, loc]) => {
    const assigned = state.active.filter((i) => i.i2cHeader === hk);
    if (!assigned.length) {
      i2cFreeCount++;
      if (!keepRow(true)) return '';
      return `
        <div class="bp-row is-free">
          <span class="bp-left"><span class="pin-dot" style="background:#22c55e"></span><span class="bp-name">${hk}</span><span class="bp-cap">${escapeHtml(loc)}</span></span>
          <span class="bp-right"><span class="bp-status-free">${escapeHtml(t('inspector.statusFree'))}</span></span>
        </div>`;
    }
    if (!keepRow(false)) return '';
    const firstId = assigned[0].instanceId;
    const lbl = assigned.map((i) => {
      const d = getCompDef(i.compId);
      const a = getInstanceAddress(i);
      return `${getDisplayLabel(d)}${a ? ' (' + a + ')' : ''}`;
    }).join(' + ');
    return `
      <div class="bp-row is-clickable" data-focus-pin="${firstId}" title="${escapeHtml(lbl)}">
        <span class="bp-left"><span class="pin-dot" style="background:#a855f7"></span><span class="bp-name">${hk}</span><span class="bp-cap">${escapeHtml(loc)}</span></span>
        <span class="bp-right"><span class="bp-status-who">${escapeHtml(lbl)}</span></span>
      </div>`;
  }).join('');

  const i2cExpRails = (state.breadboardRails || []).filter((r: any) => Boolean(r.isI2cExpansion));
  const i2cExpRowHtml = i2cExpRails.length ? (() => {
    const cols: string[] = [...new Set<string>(i2cExpRails.flatMap((r: any) => (r.colNames || []) as string[]))];
    const colRange = cols.length > 1 ? `${cols[0]}–${cols[cols.length - 1]}` : (cols[0] || '');
    const hdr = i2cExpRails[0].i2cHeader || 'H3';
    const modCnt = i2cExpRails[0].branches.length;
    const desc = t('inspector.i2cExpandedRow', { cols: colRange, count: modCnt, header: hdr });
    return `
      <div class="bp-row is-i2c-expanded" title="${escapeHtml(desc)}">
        <span class="bp-left"><span class="pin-dot" style="background:#c084fc"></span><span class="bp-name">BUS</span><span class="bp-cap">${escapeHtml(t('inspector.i2cExpandedTag'))}</span></span>
        <span class="bp-right"><span class="bp-status-who">${escapeHtml(colRange)} (${modCnt}× via ${hdr})</span></span>
      </div>`;
  })() : '';

  const countRail = (pinIds: string[]): number =>
    state.active.filter((i) => Object.values(i.pinMap).some((bp) => Boolean(bp && pinIds.includes(bp)))).length;
  const c5v = countRail(['PWR_5V', 'H1_VCC', 'H2_VCC', 'H3_VCC']);
  const c3v3 = countRail(['PWR_3V3']);
  const cGnd = countRail(['PWR_GND1', 'PWR_GND2', 'TOP_GND', 'EXT_GND', 'H1_GND', 'H2_GND', 'H3_GND']);
  const cRst = countRail(['PWR_RESET']);
  const bbRailTag = (pinIds: string[]): string => {
    const hit = state.breadboardRails.filter((r: any) => pinIds.includes(r.bpId));
    return hit.length ? ` • Breadboard ${hit.map((r: any) => r.colNames.join('+')).join(', ')}` : '';
  };
  const fmtMod = (cnt: number): string => cnt === 1 ? t('inspector.modCount', { count: cnt }) : t('inspector.modCountPlural', { count: cnt });
  const sharedLbl = t('inspector.shared');
  const availLbl = t('inspector.available');
  const powerRowsSpec: Array<[string, string, string, string, boolean]> = [
    ['5V', '#ef4444', sharedLbl, c5v ? `${fmtMod(c5v)}${bbRailTag(['PWR_5V', 'H1_VCC', 'H2_VCC', 'H3_VCC'])}` : availLbl, c5v === 0],
    ['3.3V', '#fb923c', sharedLbl, c3v3 ? `${fmtMod(c3v3)}${bbRailTag(['PWR_3V3'])}` : availLbl, c3v3 === 0],
    ['GND', '#64748b', sharedLbl, cGnd ? `${fmtMod(cGnd)}${bbRailTag(['PWR_GND1', 'PWR_GND2', 'TOP_GND', 'EXT_GND', 'H1_GND', 'H2_GND', 'H3_GND'])}` : availLbl, cGnd === 0],
    ['RESET', '#a855f7', 'S1-1 ON', cRst ? `${fmtMod(cRst)}${bbRailTag(['PWR_RESET'])}` : t('inspector.autoReset'), cRst === 0]
  ];
  const powerRowsHtml = powerRowsSpec
    .filter(([, , , , isFree]) => keepRow(isFree))
    .map(([name, col, cap, txt]) => `
    <div class="bp-row">
      <span class="bp-left"><span class="pin-dot" style="background:${col}"></span><span class="bp-name">${name}</span><span class="bp-cap">${escapeHtml(cap)}</span></span>
      <span class="bp-right"><span class="bp-status-who">${escapeHtml(txt)}</span></span>
    </div>`).join('');

  const filterTabsHtml = `
    <div class="pin-filter-bar" role="tablist">
      <button type="button" class="pin-flt-btn ${flt === 'all' ? 'active' : ''}" data-pin-filter="all">${escapeHtml(t('inspector.pinFilterAll'))}</button>
      <button type="button" class="pin-flt-btn ${flt === 'used' ? 'active' : ''}" data-pin-filter="used">${escapeHtml(t('inspector.pinFilterUsed'))}</button>
      <button type="button" class="pin-flt-btn ${flt === 'free' ? 'active' : ''}" data-pin-filter="free">${escapeHtml(t('inspector.pinFilterFree'))}</button>
    </div>`;

  return `
    <div class="board-pins-panel">
      <div class="section-mini-head">
        <span>${escapeHtml(t('inspector.boardPinsHead'))}</span>
        <span>${escapeHtml(t('inspector.freeIoCount', { count: digitalFree + analogFree }))}</span>
      </div>
      ${filterTabsHtml}
      ${wrapGroup('digital', t('inspector.groupDigital'), `<span class="pin-group-free ${digitalFree ? '' : 'none-free'}">${escapeHtml(t('inspector.freeCount', { count: digitalFree }))}</span>`, digitalRowsHtml)}
      ${wrapGroup('analog', t('inspector.groupAnalog'), `<span class="pin-group-free ${analogFree ? '' : 'none-free'}">${escapeHtml(t('inspector.freeCount', { count: analogFree }))}</span>`, analogRowsHtml)}
      ${wrapGroup('i2c', t('inspector.groupI2c'), `<span class="pin-group-free ${i2cFreeCount ? '' : 'none-free'}">${escapeHtml(t('inspector.freeCount', { count: i2cFreeCount }))}</span>`, `${i2cRowsHtml}${keepRow(false) ? i2cExpRowHtml : ''}`)}
      ${wrapGroup('power', t('inspector.groupPower'), `<span class="pin-group-free">${escapeHtml(sharedLbl)}</span>`, powerRowsHtml)}
    </div>`;
}

function countFreeIoPins(): number {
  const pinOccupancy = getPinOccupancy();
  return Object.entries(getActiveBoard().pins).filter(([id, m]) => m.signalPin && pinOccupancy(id).isFree).length;
}

export function renderActiveComponentsInspector(dipStates: DipSwitchState[], supplies: ReadonlyArray<SupplyStatus> = []): void {
  const list = $('#activeComponentsList') as HTMLElement | null;
  if (!list) return;

  const activeOnboardEntries = getActiveOnboardListEntries(dipStates);
  const totalModules = state.active.length + activeOnboardEntries.length;
  const badgeTip = t('inspector.modulesBadgeTitle', { ext: state.active.length, ob: activeOnboardEntries.length });

  const wiringBadge = $('#wiringTabBadge') as HTMLElement | null;
  if (wiringBadge) {
    wiringBadge.textContent = String(totalModules);
    wiringBadge.title = badgeTip;
    wiringBadge.classList.toggle('hidden', totalModules === 0);
  }

  const freeIoCount = countFreeIoPins();
  const subTab = state.wiringSubTab === 'pins' ? 'pins' : 'modules';
  const subNavHtml = `
    <div class="wiring-subnav" role="tablist">
      <button type="button" class="wsub-btn ${subTab === 'modules' ? 'active' : ''}" data-wsub="modules" role="tab" aria-selected="${subTab === 'modules'}" title="${escapeHtml(badgeTip)}">
        <span>${escapeHtml(t('inspector.subModules'))}</span>
        <span class="wsub-pill">${totalModules}</span>
      </button>
      <button type="button" class="wsub-btn ${subTab === 'pins' ? 'active' : ''}" data-wsub="pins" role="tab" aria-selected="${subTab === 'pins'}">
        <span>${escapeHtml(t('inspector.subPins'))}</span>
        <span class="wsub-pill is-free">${escapeHtml(t('inspector.freeCount', { count: freeIoCount }))}</span>
      </button>
    </div>`;

  let bodyHtml = '';
  let onboardToHydrate = activeOnboardEntries;
  if (subTab === 'pins') {
    bodyHtml = buildAllBoardPinsHtml(dipStates);
    onboardToHydrate = [];
  } else {
    const built = buildActiveModulesSectionHtml(dipStates, supplies);
    bodyHtml = built.html;
    onboardToHydrate = built.onboardEntries;
  }

  list.innerHTML = `${subNavHtml}${bodyHtml}`;
  if (onboardToHydrate.length) {
    hydrateOnboardActiveIcons(list, onboardToHydrate);
  }

  list.querySelectorAll<HTMLElement>('[data-wsub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.wsub === 'pins' ? 'pins' : 'modules';
      state.wiringSubTab = next;
      uiSessionStore.patch({ wiringSubTab: next });
      appBus.emit('workspace:recompute');
    });
  });

  if (subTab === 'modules') {
    bindActiveModulesEvents(list);
  }

  list.querySelectorAll<HTMLElement>('[data-focus-pin]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.focusPin || null;
      const next = state.focusedId === id ? null : id;
      state.focusedId = next;
      uiSessionStore.patch({ focusedId: next });
      appBus.emit('workspace:recompute');
      if (next) appBus.emit('target:flash', { instanceId: next, panIfOffscreen: true });
    });
  });

  list.querySelectorAll<HTMLElement>('[data-focus-part]').forEach((el) => {
    el.addEventListener('click', () => {
      appBus.emit('target:flash', { circuitPartId: el.dataset.focusPart });
    });
  });

  list.querySelectorAll<HTMLElement>('[data-free-ob]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const obId = btn.dataset.freeOb;
      if (obId) toggleOnboardComponent(obId);
    });
  });

  list.querySelectorAll<HTMLElement>('[data-pin-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.pinFilter === 'used' ? 'used' : (btn.dataset.pinFilter === 'free' ? 'free' : 'all');
      state.pinFilter = next;
      uiSessionStore.patch({ pinFilter: next });
      appBus.emit('workspace:recompute');
    });
  });

  list.querySelectorAll<HTMLElement>('[data-pin-group]').forEach((head) => {
    head.addEventListener('click', () => {
      const grp = head.dataset.pinGroup;
      if (!grp) return;
      if (state.collapsedPinGroups.has(grp)) state.collapsedPinGroups.delete(grp);
      else state.collapsedPinGroups.add(grp);
      appBus.emit('workspace:recompute');
    });
  });
}
