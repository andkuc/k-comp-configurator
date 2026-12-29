// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Onboard Peripheral Info Modal Renderer (Declarative Board Pin Bindings, DIP Switch, Driver Pack v3 API & Guides)
import { boardOf, getActiveOnboardVariant, getOnboardDipIds } from '../../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  getCachedPhysicsGuide,
  getDriverById,
  getDriverForComponent,
  getDriverPackForProfile,
  getLocalizedDriverEntry,
  isDriverPackL10nLoaded,
  loadDriverPackL10n,
  resolveDriverPdfLink
} from '../../catalog';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { html, type Html } from '../../core/html';
import { state } from '../../store/state';
import { getLocale, t, tCompInfo, tOnboard, tOnboardInfo } from '../../i18n/index';
import { projectStore } from '../../store';
import type { BoardOnboardPeripheral, BoardProfile, DerivedWorkspace } from '../../types';
import { $ } from '../dom-utils';
import { setHtml } from '../markup';
import { buildOnboardBoardCropSvg } from '../onboard-crop-svg';
import { onboardBlockedText } from '../onboard-text';
import { getInfoDialogId, openInfoDialog } from './info-dialog';
import { bindUnifiedInfoSectionEvents, buildUnifiedInfoSections, type HardwareFactItem, type SignalFlowSpec } from './info-sections';

function buildOnboardPinTableHtml(ob: BoardOnboardPeripheral, { board, pinClaims }: DerivedWorkspace): Html {
  const pins = ob.pins || [];
  if (!pins.length) {
    return html`<p class="info-connect-summary">${ob.pinInfo || t('info.onboardNoPinsNote')}</p>`;
  }

  const rowsHtml = pins.map((binding) => {
    const claim = pinClaims[binding.pinId];
    const roleLabel = binding.roleLabel || binding.pinId;
    const dipNote = binding.dip ? `S1-${binding.dip}` : (binding.hardwired ? t('info.onboardHardwired') : '');
    const statusCls = claim ? 'is-used' : 'is-assigned';
    const statusTxt = claim ? `${binding.pinId} (${claim.compName})` : binding.pinId;
    return html`
      <div class="info-pin-row">
        <div class="info-pin-left">
          <span class="pin-dot" style="background:${ob.accent || '#38bdf8'}"></span>
          <span class="info-pin-name">${roleLabel}${dipNote ? html` <span class="info-pin-sub">(${dipNote})</span>` : ''}</span>
        </div>
        <div class="info-pin-chips">
          <span class="info-pin-chip ${statusCls}">${statusTxt}</span>
        </div>
      </div>`;
  });

  return html`
    <div class="info-pin-grid">
      <div class="info-pin-grid-head">
        <span>${t('info.pinColModule')}</span>
        <span>${t('info.pinColBoard', { board: board.shortName })}</span>
      </div>
      ${rowsHtml}
    </div>`;
}

function getFallbackOnboardIdeas(board: BoardProfile, ob: BoardOnboardPeripheral): string[] {
  const localized = tOnboardInfo(board, ob);
  if (localized.ideas?.length) return localized.ideas;
  const equiv = CATALOG.components.find((c) => c.onboardEquivalent === ob.id)
    || (ob.selftestRole === 'digital-pullup' ? CATALOG.components.find((c) => c.id === 'push-button') : undefined);
  if (equiv) {
    const info = tCompInfo(equiv);
    if (info.ideas?.length) return info.ideas;
  }
  return [];
}

export function openOnboardInfo(obId: string): boolean {
  const board = boardOf(state);
  const ob = board.onboardPeripherals.find((o) => o.id === obId) || null;
  if (!ob || !$('#infoModalTitle') || !$('#infoModalBody')) return false;

  const profileId = normalizeCodeProfile(state.codeProfile, board);
  const lang = getLocale();
  const activePack = getDriverPackForProfile(profileId, board.mcu, board.defaultDriverPackId);
  const activeVariant = getActiveOnboardVariant(ob, state.onboardVariants);
  let activeDriver = activePack
    ? ((activeVariant?.driverId ? getDriverById(activeVariant.driverId, activePack.packId) : null)
      || (ob.driverId ? getDriverById(ob.driverId, activePack.packId) : null)
      || getDriverForComponent(obId, profileId, board.mcu, board.defaultDriverPackId))
    : null;

  const needsActivePackL10n = Boolean(activePack && !isDriverPackL10nLoaded(activePack.packId, lang));
  const needsCanonicalPhysics = !ob.info?.electrical && !isDriverPackL10nLoaded(KCOMP_AVR_V2_PACK.packId, lang);
  if (needsActivePackL10n || needsCanonicalPhysics) {
    const loaders: Array<Promise<unknown>> = [];
    if (activePack && needsActivePackL10n) loaders.push(loadDriverPackL10n(activePack.packId, lang));
    if (needsCanonicalPhysics && activePack?.packId !== KCOMP_AVR_V2_PACK.packId) {
      loaders.push(loadDriverPackL10n(KCOMP_AVR_V2_PACK.packId, lang));
    }
    void Promise.all(loaders).then(() => {
      if (getInfoDialogId() === obId) openOnboardInfo(obId);
    });
  }

  const derived = projectStore.getDerived();
  const status = derived.onboardStates[ob.id];
  const title = tOnboard(board, ob, 'name');
  const pinInfo = ob.pinInfo || '';
  const accent = ob.accent || '#38bdf8';
  const effectiveSram = activeDriver
    ? activeDriver.sramBytes.default
    : (activeVariant ? activeVariant.sramBytes : (ob.sram || 0));

  const boardInfo = tOnboardInfo(board, ob);
  const physicsGuide = getCachedPhysicsGuide(obId, lang, activePack?.packId);
  const driverL10n = activePack && activeDriver ? getLocalizedDriverEntry(activePack.packId, activeDriver.driverId, lang) : null;

  $('#infoModalTitle')!.textContent = title;
  $('#infoModalModel')!.textContent = `${board.shortName} · ${t('onboard.label')}${pinInfo ? ` (${pinInfo})` : ''}`;

  const loopCadenceBadge =
    activeDriver?.loopContract.required && activeDriver.loopContract.updateFn && activeDriver.loopContract.maxPeriodMs
      ? html`<span class="badge badge-warn">⏱ ${t('info.loopCadenceBadge', { fn: activeDriver.loopContract.updateFn, ms: activeDriver.loopContract.maxPeriodMs })}</span>`
      : '';
  const statusBadge = status.isBlocked
    ? html`<span class="badge badge-warn">${t('info.onboardStatusBlocked')}</span>`
    : status.isOn
      ? html`<span class="badge badge-analog">${t('info.onboardStatusActive')}</span>`
      : html`<span class="badge">${t('info.onboardStatusInactive')}</span>`;

  const dipIds = getOnboardDipIds(ob);
  setHtml($('#infoModalBadges')!, html`${[
    html`<span class="badge badge-onboard" style="--ob-accent:${accent}">${t('onboard.label')}</span>`,
    statusBadge,
    dipIds.length ? html`<span class="badge">DIP S1-${dipIds.join(',')}</span>` : '',
    ob.currentMa ? html`<span class="badge">~${ob.currentMa} mA</span>` : '',
    effectiveSram > 0 ? html`<span class="badge">~${effectiveSram} B RAM</span>` : '',
    loopCadenceBadge
  ]}`);

  const summaryText =
    driverL10n?.summary
    || boardInfo.summary
    || t('info.onboardGenericDesc', { name: title, board: board.shortName, pinInfo: pinInfo || '—' });

  const incs: string[] = activeDriver
    ? [`#include <${activeDriver.entrypoint}>`]
    : (activeVariant?.code?.includes || ob.code?.includes || []);
  const libText = incs.length ? incs.join('\n') : t('info.noLibComment');
  const canCopyLib = incs.length > 0;

  const signalFlow: SignalFlowSpec | null = physicsGuide?.flow?.length
    ? { dir: physicsGuide.flowDir, steps: physicsGuide.flow, note: physicsGuide.flowNote || '' }
    : (boardInfo.signalFlow
        ? { dir: boardInfo.signalFlow.dir, steps: boardInfo.signalFlow.steps, note: boardInfo.signalFlow.note || '' }
        : null);

  const fallbackFacts: HardwareFactItem[] = [
    ...(pinInfo ? [{ label: t('info.factBoardPins'), value: pinInfo }] : []),
    { label: t('info.factVoltage'), value: `${board.electrical.logicVoltage} V (${board.shortName})` },
    ...(ob.currentMa ? [{ label: t('info.factCurrent'), value: `~${ob.currentMa} mA` }] : []),
    ...(effectiveSram > 0 ? [{ label: t('info.factSram'), value: `~${effectiveSram} B` }] : [])
  ];

  const unified = buildUnifiedInfoSections({
    compKey: obId,
    physicsGuide: physicsGuide || null,
    fallbackElectricalText: physicsGuide?.electrical || boardInfo.electrical || '',
    fallbackFacts,
    signalFlow,
    driverPack: activePack || null,
    activeDriver: activeDriver || null,
    driverL10n: driverL10n || null,
    legacyTips: boardInfo.tips || [],
    libText,
    canCopyLib
  });

  const ideas = physicsGuide?.ideas?.length ? physicsGuide.ideas : getFallbackOnboardIdeas(board, ob);
  const ideasHtml = ideas.length
    ? html`<div class="info-ideas">${ideas.map((item) => html`<span class="info-idea-chip">💡 ${item}</span>`)}</div>`
    : '';

  const cropSvg = buildOnboardBoardCropSvg(board, obId, title);
  const fallbackEmblemHtml = html`
    <div class="info-onboard-emblem" aria-hidden="true">
      <span class="info-onboard-dot"></span>
      <span class="info-onboard-tag">${board.badge}</span>
    </div>`;
  const heroDescHtml = unified.heroIntroHtml
    ? html`<div class="info-doc-fragment info-hero-rich">${unified.heroIntroHtml}</div>`
    : html`<p>${summaryText}</p>`;

  const bodyEl = $('#infoModalBody') as HTMLElement;
  setHtml(bodyEl, html`
    <div class="info-hero-grid">
      <div class="info-svg-stage info-onboard-svg-stage" style="--ob-accent:${accent}">
        ${cropSvg ? '' : fallbackEmblemHtml}
        <span class="info-svg-tag badge badge-onboard" style="--ob-accent:${accent}">${board.badge}</span>
      </div>
      <div class="info-hero-text">
        <h3>${t('info.whatItDoes')}</h3>
        ${heroDescHtml}
        ${ideasHtml}
      </div>
    </div>

    ${status.isBlocked ? html`<div class="comp-warn-note danger">⚠ ${onboardBlockedText(board, ob, status)}</div>` : ''}

    ${unified.electricalHtml}
    ${unified.factsAndFlowHtml}

    <div class="info-section">
      <h3>🔌 ${t('info.onboardPinsTitle')}</h3>
      ${buildOnboardPinTableHtml(ob, derived)}
    </div>

    ${unified.pitfallsHtml}
    ${unified.librarySectionHtml}`);

  if (cropSvg) {
    const stageEl = bodyEl.querySelector('.info-onboard-svg-stage');
    stageEl?.insertBefore(cropSvg, stageEl.firstChild);
  }

  bodyEl.scrollTop = 0;
  bindUnifiedInfoSectionEvents(bodyEl, obId, libText, unified.examplePlainCode);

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
    addBtn.disabled = status.isBlocked;
    addBtn.textContent = status.isBlocked
      ? t('info.onboardStatusBlocked')
      : (status.isOn ? t('info.btnDisableOnboard') : t('info.btnEnableOnboard'));
  }

  openInfoDialog(obId);
  return true;
}
