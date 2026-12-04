// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Onboard Peripheral Info Modal Renderer (Board Pin Bindings, DIP Switch, Driver Pack v3 API, Pitfalls & Guides)
import { getActiveBoard } from '../../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  getCachedDriverPackL10n,
  getCachedPhysicsGuide,
  getDriverForComponent,
  getDriverPackForProfile,
  loadDriverPackL10n,
  resolveDriverPdfLink
} from '../../catalog';
import { getCachedLibraryApi, loadLibraryApiData } from '../../catalog/lazy-data';
import { SVG_NS } from '../../core/constants';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { computeDipStates, getExternalPinClaims } from '../../core/hardware';
import { escapeHtml, getActiveOnboardDefs, state } from '../../core/state';
import { getLocale, t, tCompInfo, tOnboard } from '../../i18n/index';
import type { BoardOnboardPeripheral, BoardProfile, DipSwitchState } from '../../types';
import { $ } from '../dom-utils';
import { bindUnifiedInfoSectionEvents, buildUnifiedInfoSections, type HardwareFactItem, type SignalFlowSpec } from './info-sections';

export interface OnboardStatusSummary {
  isOn: boolean;
  extBlocked: boolean;
  blockReason: string;
  dip: DipSwitchState | null;
}

export function getOnboardStatusSummary(ob: BoardOnboardPeripheral, dipStates: ReadonlyArray<DipSwitchState>): OnboardStatusSummary {
  const extClaims = getExternalPinClaims();
  const dip = ob.dip ? (dipStates.find((d) => d.id === ob.dip) || null) : null;
  const claimedPin = Array.isArray(ob.pins) ? ob.pins.find((p) => Boolean(extClaims[p.pinId])) : null;
  const extBlocked = Boolean((dip && dip.forcedOff) || claimedPin);
  const isOn = dip ? dip.on : (!extBlocked && Boolean(state.onboard[ob.id]));
  const blockReason = dip?.reason || (claimedPin ? extClaims[claimedPin.pinId].compName : '');
  return { isOn, extBlocked, blockReason, dip };
}

function getWirelessSlotStatus(dipStates: ReadonlyArray<DipSwitchState>): OnboardStatusSummary {
  const d7 = dipStates.find((d) => d.id === 7) || null;
  const d8 = dipStates.find((d) => d.id === 8) || null;
  const extBlocked = Boolean(d7?.forcedOff || d8?.forcedOff);
  const isOn = !extBlocked && Boolean(d7?.on || d8?.on);
  const blockReason = extBlocked ? t('onboard.wirelessBlocked') : '';
  return { isOn, extBlocked, blockReason, dip: d7 || d8 };
}

function buildOnboardPinTableHtml(ob: BoardOnboardPeripheral | null, isWirelessSlot: boolean, boardName: string): string {
  const extClaims = getExternalPinClaims();
  if (isWirelessSlot) {
    const rows = [
      { pinId: 'D6', role: 'RX (Wireless Slot · S1-7)' },
      { pinId: 'D7', role: 'TX (Wireless Slot · S1-8)' }
    ].map((r) => {
      const claim = extClaims[r.pinId];
      const statusCls = claim ? 'is-used' : 'is-assigned';
      const statusTxt = claim ? `${r.pinId} (${claim.compName})` : r.pinId;
      return `
        <div class="info-pin-row">
          <div class="info-pin-left">
            <span class="info-pin-dot" style="background:#c084fc"></span>
            <span class="info-pin-name">${escapeHtml(r.role)}</span>
          </div>
          <div class="info-pin-chips">
            <span class="info-pin-chip ${statusCls}">${escapeHtml(statusTxt)}</span>
          </div>
        </div>`;
    }).join('');
    return `
      <div class="info-pin-grid">
        <div class="info-pin-grid-head">
          <span>${escapeHtml(t('info.pinColModule'))}</span>
          <span>${escapeHtml(t('info.pinColBoard', { board: boardName }))}</span>
        </div>
        ${rows}
      </div>`;
  }

  const pins = ob?.pins || [];
  if (!pins.length) {
    return `<p class="info-connect-summary">${escapeHtml(ob?.pinInfo || t('info.onboardNoPinsNote'))}</p>`;
  }

  const rowsHtml = pins.map((binding) => {
    const claim = extClaims[binding.pinId];
    const roleLabel = binding.roleLabel || binding.pinId;
    const dipNote = binding.dip ? `S1-${binding.dip}` : (binding.hardwired ? t('info.onboardHardwired') : '');
    const statusCls = claim ? 'is-used' : 'is-assigned';
    const statusTxt = claim ? `${binding.pinId} (${claim.compName})` : binding.pinId;
    return `
      <div class="info-pin-row">
        <div class="info-pin-left">
          <span class="info-pin-dot" style="background:${escapeHtml(ob?.accent || '#38bdf8')}"></span>
          <span class="info-pin-name">${escapeHtml(roleLabel)}${dipNote ? ` <span class="info-pin-sub">(${escapeHtml(dipNote)})</span>` : ''}</span>
        </div>
        <div class="info-pin-chips">
          <span class="info-pin-chip ${statusCls}">${escapeHtml(statusTxt)}</span>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="info-pin-grid">
      <div class="info-pin-grid-head">
        <span>${escapeHtml(t('info.pinColModule'))}</span>
        <span>${escapeHtml(t('info.pinColBoard', { board: boardName }))}</span>
      </div>
      ${rowsHtml}
    </div>`;
}

function getOnboardIdeas(obId: string): string[] {
  if (obId === 'onboard_wireless') return t('info.onboardWirelessIdeas').split('|').filter(Boolean);
  if (obId === 'onboard_wifi') return t('info.onboardWifiIdeas').split('|').filter(Boolean);
  if (obId === 'onboard_rgb_led') return t('info.onboardRgbLedIdeas').split('|').filter(Boolean);
  const lookupId = obId === 'onboard_select' ? 'onboard_start' : obId;
  const equiv = CATALOG.components.find((c) => c.onboardEquivalent === lookupId);
  if (equiv) {
    const info = tCompInfo(equiv);
    if (info.ideas?.length) return info.ideas;
  }
  return [];
}

function getFallbackOnboardPhysics(obId: string, board: BoardProfile): {
  electrical: string;
  signalFlow: SignalFlowSpec | null;
  tips: string[];
} {
  if (obId === 'onboard_wireless') {
    return {
      electrical: t('info.onboardWirelessElec'),
      signalFlow: {
        dir: 'bi',
        steps: [board.shortName, 'DIP S1-7,8 (D6/D7)', 'HC-05 / ESP-01', 'Bluetooth / Wi-Fi'],
        note: ''
      },
      tips: [t('info.onboardWirelessTip')]
    };
  }
  if (obId === 'onboard_wifi') {
    return {
      electrical: t('info.onboardWifiElec'),
      signalFlow: {
        dir: 'bi',
        steps: [board.shortName, '2.4 GHz RF Transceiver', 'PCB Antenna', 'Wi-Fi / BLE Network'],
        note: ''
      },
      tips: [t('info.onboardWifiTip')]
    };
  }
  if (obId === 'onboard_rgb_led') {
    return {
      electrical: t('info.onboardRgbLedElec'),
      signalFlow: {
        dir: 'out',
        steps: [board.shortName, 'GPIO48 (800 kHz Data)', 'WS2812B Controller', 'RGB LED'],
        note: ''
      },
      tips: [t('info.onboardRgbLedTip')]
    };
  }
  return { electrical: '', signalFlow: null, tips: [] };
}

function getFallbackOnboardSummary(obId: string, ob: BoardOnboardPeripheral | null, boardName: string): string {
  if (obId === 'onboard_wireless') return t('info.onboardWirelessDesc');
  if (obId === 'onboard_wifi') return t('info.onboardWifiDesc');
  if (obId === 'onboard_rgb_led') return t('info.onboardRgbLedDesc');
  return t('info.onboardGenericDesc', {
    name: ob ? tOnboard(ob, 'name') : obId,
    board: boardName,
    pinInfo: ob?.pinInfo || '—'
  });
}

function buildOnboardBoardCropSvg(board: BoardProfile, obId: string, ariaLabel: string): SVGSVGElement | null {
  const zone = board.onboardZones?.find((z) => z.id === obId);
  if (!zone || !state.boardSvgEl) return null;

  const pad = Math.max(14, Math.round(Math.min(zone.w, zone.h) * 0.22));
  let vx = zone.x - pad;
  let vy = zone.y - pad;
  let vw = zone.w + pad * 2;
  let vh = zone.h + pad * 2;
  // Keep very wide zones (e.g. ESP32-S3 Wi-Fi badge) comfortably framed inside the hero stage
  const minHeight = Math.round(vw * 0.58);
  if (vh < minHeight) {
    const extraH = minHeight - vh;
    vy -= extraH / 2;
    vh = minHeight;
  }

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('class', 'info-svg-preview info-onboard-crop-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', ariaLabel);

  const boardClone = state.boardSvgEl.cloneNode(true) as SVGGElement;
  boardClone.querySelectorAll(
    '#kcomp-pin-highlights, #kcomp-pin-hits, #kcomp-onboard-hit-layer, #kcomp-board-anchors-layer, #kcomp-breadboard-base, #kcomp-breadboard-rails, .kcomp-pin-hit, .hw-flash-group, .pin-drop-target, .pin-drop-snap'
  ).forEach((el) => el.remove());

  const targetHlId = `ob-hl-${obId}`;
  boardClone.querySelectorAll<SVGElement>('.ob-hl, [id^="ob-hl-"]').forEach((el) => {
    const isTarget = el.id === targetHlId;
    el.classList.toggle('active', isTarget);
    if (el.classList.contains('ob-hl')) {
      el.style.opacity = isTarget ? '1' : '0';
    } else {
      el.querySelectorAll<SVGElement>('.wifi-on, .rgb-glow').forEach((glow) => {
        glow.style.opacity = isTarget ? '1' : '0.16';
      });
    }
  });

  // Strip all DOM IDs and interactive attributes so the preview never collides with live workbench selectors
  boardClone.removeAttribute('id');
  boardClone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  boardClone.querySelectorAll('[data-dip], [data-pin], [data-ob-hit]').forEach((el) => {
    el.removeAttribute('data-dip');
    el.removeAttribute('data-pin');
    el.removeAttribute('data-ob-hit');
  });

  svg.appendChild(boardClone);
  return svg;
}

export function openOnboardInfo(obId: string): boolean {
  const board = getActiveBoard();
  const isWirelessSlot = obId === 'onboard_wireless' && Boolean(board.capabilities.hasWirelessSlot);
  const ob = getActiveOnboardDefs().find((o) => o.id === obId) || null;
  if ((!ob && !isWirelessSlot) || !$('#infoModalTitle') || !$('#infoModalBody')) return false;

  const profileId = normalizeCodeProfile(state.codeProfile, board);
  const lang = getLocale();
  const activePack = getDriverPackForProfile(profileId, board.mcu);
  let activeDriver = activePack ? getDriverForComponent(obId, profileId, board.mcu) : null;
  if (obId === 'onboard_oled' && state.oledPaged && activePack) {
    const pagedDrv = activePack.drivers.find((d) => d.driverId === 'oled_paged');
    if (pagedDrv) activeDriver = pagedDrv;
  }

  const cachedApi = getCachedLibraryApi();
  const needsActivePackL10n = Boolean(activePack && !getCachedDriverPackL10n(activePack.packId, lang));
  const needsCanonicalPhysics = !getCachedDriverPackL10n(KCOMP_AVR_V2_PACK.packId, lang);
  if (!cachedApi || needsActivePackL10n || needsCanonicalPhysics) {
    state.openInfoCompId = obId;
    const loaders: Array<Promise<unknown>> = [loadLibraryApiData()];
    if (activePack && needsActivePackL10n) loaders.push(loadDriverPackL10n(activePack.packId, lang));
    if (needsCanonicalPhysics && activePack?.packId !== KCOMP_AVR_V2_PACK.packId) {
      loaders.push(loadDriverPackL10n(KCOMP_AVR_V2_PACK.packId, lang));
    }
    void Promise.all(loaders).then(() => {
      if (state.openInfoCompId === obId) openOnboardInfo(obId);
    });
  }

  const dipStates = computeDipStates();
  const status = isWirelessSlot ? getWirelessSlotStatus(dipStates) : getOnboardStatusSummary(ob!, dipStates);
  const title = isWirelessSlot ? t('onboard.wireless') : tOnboard(ob!, 'name');
  const pinInfo = isWirelessSlot ? 'S1-7,8 · D6/D7' : (ob?.pinInfo || '');
  const accent = isWirelessSlot ? '#c084fc' : (ob?.accent || '#38bdf8');
  const effectiveSram = activeDriver
    ? activeDriver.sramBytes.default
    : (ob?.id === 'onboard_oled' ? (state.oledPaged ? 136 : 1030) : (ob?.sram || 0));

  const physicsGuide = getCachedPhysicsGuide(obId, lang, activePack?.packId);
  const activeL10n = activePack ? getCachedDriverPackL10n(activePack.packId, lang) : null;
  const driverL10n = activeDriver && activeL10n ? activeL10n.drivers[activeDriver.driverId] || null : null;

  $('#infoModalTitle')!.textContent = title;
  $('#infoModalModel')!.textContent = `${board.shortName} · ${t('onboard.label')}${pinInfo ? ` (${pinInfo})` : ''}`;

  const loopCadenceBadge =
    activeDriver?.loopContract.required && activeDriver.loopContract.updateFn && activeDriver.loopContract.maxPeriodMs
      ? `<span class="badge badge-warn">⏱ ${escapeHtml(t('info.loopCadenceBadge', { fn: activeDriver.loopContract.updateFn, ms: activeDriver.loopContract.maxPeriodMs }))}</span>`
      : '';
  const statusBadge = status.extBlocked
    ? `<span class="badge badge-warn">${escapeHtml(t('info.onboardStatusBlocked'))}</span>`
    : status.isOn
      ? `<span class="badge badge-analog">${escapeHtml(t('info.onboardStatusActive'))}</span>`
      : `<span class="badge">${escapeHtml(t('info.onboardStatusInactive'))}</span>`;

  $('#infoModalBadges')!.innerHTML = [
    `<span class="badge badge-onboard" style="--ob-accent:${escapeHtml(accent)}">${escapeHtml(t('onboard.label'))}</span>`,
    statusBadge,
    ob?.dip ? `<span class="badge">DIP S1-${ob.dip}</span>` : '',
    isWirelessSlot ? `<span class="badge">DIP S1-7,8</span>` : '',
    ob?.currentMa ? `<span class="badge">~${ob.currentMa} mA</span>` : '',
    effectiveSram > 0 ? `<span class="badge">~${effectiveSram} B RAM</span>` : '',
    loopCadenceBadge
  ].filter(Boolean).join('');

  const summaryText = driverL10n?.summary || getFallbackOnboardSummary(obId, ob, board.shortName);
  const incs = activeDriver
    ? [`#include <${activeDriver.entrypoint}>`]
    : (ob?.code?.[profileId]?.includes || ob?.code?.['kcomp-avr']?.includes || []);
  const libText = incs.length ? incs.join('\n') : t('info.noLibComment');
  const canCopyLib = incs.length > 0;

  const fallbackOb = getFallbackOnboardPhysics(obId, board);
  const signalFlow: SignalFlowSpec | null = physicsGuide?.flow?.length
    ? {
        dir: physicsGuide.flowDir,
        steps: physicsGuide.flow,
        note: physicsGuide.flowNote || ''
      }
    : fallbackOb.signalFlow;

  const fallbackFacts: HardwareFactItem[] = [
    ...(pinInfo ? [{ label: t('info.factBoardPins'), value: pinInfo }] : []),
    { label: t('info.factVoltage'), value: `${board.electrical.logicVoltage} V (${board.shortName})` },
    ...(ob?.currentMa ? [{ label: t('info.factCurrent'), value: `~${ob.currentMa} mA` }] : []),
    ...(effectiveSram > 0 ? [{ label: t('info.factSram'), value: `~${effectiveSram} B` }] : [])
  ];

  const unified = buildUnifiedInfoSections({
    compKey: obId,
    physicsGuide: physicsGuide || null,
    fallbackElectricalText: physicsGuide?.electrical || fallbackOb.electrical,
    fallbackFacts,
    signalFlow,
    driverPack: activePack || null,
    activeDriver: activeDriver || null,
    driverL10n: driverL10n || null,
    legacyTips: fallbackOb.tips,
    libText,
    canCopyLib
  });

  const ideas = getOnboardIdeas(obId);
  const ideasHtml = ideas.length
    ? `<div class="info-ideas">${ideas.map((item) => `<span class="info-idea-chip">💡 ${escapeHtml(item)}</span>`).join('')}</div>`
    : '';

  const cropSvg = buildOnboardBoardCropSvg(board, obId, title);
  const fallbackEmblemHtml = `
    <div class="info-onboard-emblem" aria-hidden="true">
      <span class="info-onboard-dot"></span>
      <span class="info-onboard-tag">${escapeHtml(board.badge)}</span>
    </div>`;
  const heroDescHtml = unified.heroIntroHtml
    ? `<div class="info-doc-fragment info-hero-rich">${unified.heroIntroHtml}</div>`
    : `<p>${escapeHtml(summaryText)}</p>`;

  const bodyEl = $('#infoModalBody') as HTMLElement;
  bodyEl.innerHTML = `
    <div class="info-hero-grid">
      <div class="info-svg-stage info-onboard-svg-stage" style="--ob-accent:${escapeHtml(accent)}">
        ${cropSvg ? '' : fallbackEmblemHtml}
        <span class="info-svg-tag badge badge-onboard" style="--ob-accent:${escapeHtml(accent)}">${escapeHtml(board.badge)}</span>
      </div>
      <div class="info-hero-text">
        <h3>${escapeHtml(t('info.whatItDoes'))}</h3>
        ${heroDescHtml}
        ${ideasHtml}
      </div>
    </div>

    ${status.extBlocked ? `<div class="comp-warn-note danger">⚠ ${escapeHtml(t('onboard.disabledReason', { name: title, reason: status.blockReason }))}</div>` : ''}

    ${unified.electricalHtml}
    ${unified.factsAndFlowHtml}

    <div class="info-section">
      <h3>🔌 ${escapeHtml(t('info.onboardPinsTitle'))}</h3>
      ${buildOnboardPinTableHtml(ob, isWirelessSlot, board.shortName)}
    </div>

    ${unified.pitfallsHtml}
    ${unified.librarySectionHtml}`;

  if (cropSvg) {
    const stageEl = bodyEl.querySelector('.info-onboard-svg-stage');
    stageEl?.insertBefore(cropSvg, stageEl.firstChild);
  }

  bodyEl.scrollTop = 0;
  bindUnifiedInfoSectionEvents(bodyEl, obId, libText, unified.parsedDriver.examplePlainCode);

  state.openInfoCompId = obId;
  const docLink = $('#infoModalDocLink') as HTMLAnchorElement | null;
  if (docLink) {
    const packPdf = activePack && activeDriver ? resolveDriverPdfLink(activePack, activeDriver, lang) : null;
    if (packPdf) {
      docLink.href = packPdf.url;
      docLink.textContent = `📄 ${packPdf.filename} ↗`;
      docLink.title = t('info.docsOpenTitle', { file: packPdf.filename });
      docLink.className = 'btn btn-primary btn-sm';
    } else {
      docLink.href = 'https://github.com/andkuc/k-comp/tree/main/docs/ModuleDocumentation';
      docLink.textContent = t('info.docsFolder');
      docLink.title = t('info.docsFolderTitle');
      docLink.className = 'btn btn-ghost btn-sm';
    }
  }

  const addBtn = $('#btnInfoAddComp') as HTMLButtonElement | null;
  if (addBtn) {
    addBtn.dataset.compId = obId;
    addBtn.disabled = status.extBlocked;
    addBtn.textContent = status.extBlocked
      ? t('info.onboardStatusBlocked')
      : (status.isOn ? t('info.btnDisableOnboard') : t('info.btnEnableOnboard'));
  }

  $('#compInfoModal')?.classList.remove('hidden');
  return true;
}
