// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Onboard Peripheral Info Modal Renderer (Board Pin Bindings, DIP Switch, Driver Pack v3 API, Pitfalls & Guides)
import { getActiveBoard } from '../../boards';
import {
  KCOMP_AVR_V2_PACK,
  getCachedDriverPackL10n,
  getCachedPhysicsGuide,
  getDriverForComponent,
  getDriverPackForProfile,
  loadDriverPackL10n,
  resolveDriverPdfLink
} from '../../catalog';
import { getCachedLibraryApi, loadLibraryApiData } from '../../catalog/lazy-data';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { computeDipStates, getExternalPinClaims } from '../../core/hardware';
import { escapeHtml, getActiveOnboardDefs, state } from '../../core/state';
import { getLocale, t, tOnboard } from '../../i18n/index';
import type { BoardOnboardPeripheral, DipSwitchState } from '../../types';
import { bindComponentApiCardEvents, buildComponentApiCardHtml } from '../api-browser';
import { $, showToast } from '../dom-utils';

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

function buildOnboardPinTableHtml(ob: BoardOnboardPeripheral | null, isWirelessSlot: boolean): string {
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
          <span>${escapeHtml(t('info.pinColKcomp'))}</span>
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
        <span>${escapeHtml(t('info.pinColKcomp'))}</span>
      </div>
      ${rowsHtml}
    </div>`;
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

export function openOnboardInfo(obId: string): boolean {
  const board = getActiveBoard();
  const isWirelessSlot = obId === 'onboard_wireless' && Boolean(board.capabilities.hasWirelessSlot);
  const ob = getActiveOnboardDefs().find((o) => o.id === obId) || null;
  if (!ob && !isWirelessSlot) return false;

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
  const electricalHtml = physicsGuide?.electrical
    ? `<div class="info-section info-elec-box"><h3>⚡ ${escapeHtml(t('info.electricalTitle'))}</h3><p>${escapeHtml(physicsGuide.electrical)}</p></div>`
    : '';
  const physicsRefHtml = physicsGuide?.guideHtml
    ? `<details class="info-section info-doc-details"><summary><strong>📘 ${escapeHtml(t('info.physicsRefTitle'))}</strong></summary><div class="info-doc-fragment">${physicsGuide.guideHtml}</div></details>`
    : '';
  const driverPitfallsHtml = driverL10n?.pitfalls?.length
    ? `<div class="info-section info-tips-box"><h3>🧩 ${escapeHtml(t('info.driverPitfallsTitle', { pack: activePack?.packId || '' }))}</h3><ul class="info-tip-list">${driverL10n.pitfalls.map((pf) => `<li><strong>[${escapeHtml(pf.severity.toUpperCase())}]</strong> ${escapeHtml(pf.text)}</li>`).join('')}</ul></div>`
    : '';
  const driverRefHtml = driverL10n?.guideHtml
    ? `<details class="info-doc-details info-driver-details"><summary><strong>📖 ${escapeHtml(t('info.driverRefTitle'))}</strong></summary><div class="info-doc-fragment">${driverL10n.guideHtml}</div></details>`
    : '';
  const labTasksHtml = driverL10n?.labTasksHtml
    ? `<details class="info-section info-doc-details"><summary><strong>🧪 ${escapeHtml(t('info.labTasksTitle'))}</strong></summary><div class="info-doc-fragment">${driverL10n.labTasksHtml}</div></details>`
    : '';

  const incs = activeDriver
    ? [`#include <${activeDriver.entrypoint}>`]
    : (ob?.code?.[profileId]?.includes || ob?.code?.['kcomp-avr']?.includes || []);
  const libText = incs.length ? incs.join('\n') : t('info.noLibComment');
  const canCopyLib = incs.length > 0;
  const apiHtml = buildComponentApiCardHtml(obId);

  const driverMetaParts: string[] = [];
  if (driverL10n?.cardinalityNote) {
    driverMetaParts.push(`<p class="info-connect-summary"><strong>ℹ</strong> ${escapeHtml(driverL10n.cardinalityNote)}</p>`);
  }
  if (driverL10n?.loopHint) {
    driverMetaParts.push(`<p class="info-connect-summary"><strong>⏱</strong> ${escapeHtml(driverL10n.loopHint)}</p>`);
  }

  const bodyEl = $('#infoModalBody') as HTMLElement;
  bodyEl.innerHTML = `
    <div class="info-onboard-hero" style="--ob-accent:${escapeHtml(accent)}">
      <div class="info-onboard-emblem" aria-hidden="true">
        <span class="info-onboard-dot"></span>
        <span class="info-onboard-tag">${escapeHtml(board.badge)}</span>
      </div>
      <div class="info-hero-text">
        <h3>${escapeHtml(t('info.whatItDoes'))}</h3>
        <p>${escapeHtml(summaryText)}</p>
      </div>
    </div>

    ${status.extBlocked ? `<div class="comp-warn-note danger">⚠ ${escapeHtml(t('onboard.disabledReason', { name: title, reason: status.blockReason }))}</div>` : ''}

    ${electricalHtml}
    ${physicsRefHtml}

    <div class="info-section">
      <h3>🔌 ${escapeHtml(t('info.onboardPinsTitle'))}</h3>
      ${buildOnboardPinTableHtml(ob, isWirelessSlot)}
    </div>

    ${driverPitfallsHtml}

    <div class="info-section">
      <h3>📚 ${escapeHtml(activePack && activeDriver ? `${t('info.driverPackSection')} (${activePack.packId})` : t('info.libApiSection'))}</h3>
      ${driverMetaParts.join('')}
      <div class="info-lib-row">
        <code class="info-lib-code">${escapeHtml(libText)}</code>
        ${canCopyLib ? `<button id="btnInfoCopyLib" class="btn btn-ghost btn-sm info-copy-btn" type="button">${escapeHtml(t('info.copyInclude'))}</button>` : ''}
      </div>
      ${apiHtml}
      ${driverRefHtml}
    </div>

    ${labTasksHtml}`;

  bodyEl.scrollTop = 0;

  bodyEl.querySelector('#btnInfoCopyLib')?.addEventListener('click', async (e: Event) => {
    const btn = e.currentTarget as HTMLElement | null;
    try {
      await navigator.clipboard.writeText(libText);
      if (btn) {
        btn.textContent = t('info.copiedInclude');
        setTimeout(() => { btn.textContent = t('info.copyInclude'); }, 1200);
      }
      showToast(t('api.toastCopied', { item: libText.split('\n')[0] }));
    } catch (_) {}
  });

  bindComponentApiCardEvents(bodyEl, obId);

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
