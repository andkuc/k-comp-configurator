// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Scrollable Student Component Info Modal (SVG Hero, Electrical Principle, Signal Flow, Live Pin Map & Inline API)
import { resolveAssetUrl } from '../../core/constants';
import { escapeHtml } from '../../core/html';
import { state } from '../../core/state';
import { $ } from '../dom-utils';
import {
  canAddComponent, formatVolts, getCompDef, countActiveByCompId, getDisplayLabel,
  getEffectiveMaxPerDesign, withPartNames
} from '../../core/hardware';
import { badgeClass } from '../inspector';
import {
  getDriverForComponent,
  getDriverPackForProfile,
  getLocalizedDriverEntry,
  getModuleGuide,
  getModulePhysicsGuide,
  isDriverPackL10nLoaded,
  isModuleGuidesLoaded,
  loadDriverPackL10n,
  loadModuleGuides,
  resolveDriverPdfLink
} from '../../catalog';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { t, tComp, getLocale } from '../../i18n/index';
import { noLibraryComment } from '../api-compat-badge';
import { getActiveBoard } from '../../boards';
import { projectStore } from '../../store';
import type { BoardProfile, ComponentDef, ComponentPinSpec, PinSupplySpec } from '../../types';
import { getInfoDialogId, openInfoDialog } from './info-dialog';
import { bindUnifiedInfoSectionEvents, buildUnifiedInfoSections, type HardwareFactItem, type SignalFlowSpec } from './info-sections';
import { openOnboardInfo } from './onboard-info';

function updateInfoModalDocLink(def: ComponentDef | null | undefined): void {
  if (!def) return;
  const docLink = $('#infoModalDocLink');
  if (!docLink) return;
  const board = getActiveBoard();
  const profileId = normalizeCodeProfile(state.codeProfile, board);
  const activePack = getDriverPackForProfile(profileId, board.mcu, board.defaultDriverPackId);
  const activeDriver = activePack ? getDriverForComponent(def.id, profileId, board.mcu, board.defaultDriverPackId) : null;
  const packPdf = activePack && activeDriver ? resolveDriverPdfLink(activePack, activeDriver, getLocale()) : null;
  if (packPdf) {
    docLink.href = packPdf.url;
    docLink.textContent = `📄 ${packPdf.filename} ↗`;
    docLink.title = t('info.docsOpenTitle', { file: packPdf.filename });
    docLink.className = 'btn btn-primary btn-sm';
  } else {
    docLink.href = def.docUrl || 'https://github.com/andkuc/k-comp/tree/main/docs/ModuleDocumentation';
    docLink.textContent = t('info.docsFolder');
    docLink.title = t('info.docsFolderTitle');
    docLink.className = 'btn btn-ghost btn-sm';
  }
}

const PIN_DISPLAY_ORDER = [
  'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'A0', 'A3'
];

function shortBoardPinText(bpId: string, role?: string): string {
  const meta = getActiveBoard()?.pins?.[bpId];
  if (!meta) return bpId;
  if (role === 'INT') {
    if (bpId === 'D2') return 'D2 (INT0)';
    if (bpId === 'D3') return '~D3 (INT1)';
  }
  const hasPwm = (meta.caps || []).includes('PWM');
  return hasPwm ? `~${bpId}` : bpId;
}

function getAllPossibleSignalPins(pinSpec: ComponentPinSpec): string[] {
  const allowed = pinSpec.allowedTypes || [];
  const allPins = getActiveBoard()?.pins || {};
  const list: string[] = [];
  for (const [bpId, meta] of Object.entries(allPins)) {
    if (meta.blocked) continue;
    const caps = meta.caps || [];
    if (allowed.some((cap: string) => caps.includes(cap))) {
      list.push(bpId);
    }
  }
  list.sort((a, b) => {
    const ia = PIN_DISPLAY_ORDER.indexOf(a);
    const ib = PIN_DISPLAY_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, undefined, { numeric: true });
  });
  return list;
}

function resolveBoardConnectSummary(def: ComponentDef, board: BoardProfile, rawHowToConnect: string): string {
  const isKcompSpecific = /\b(?:K-Comp|H1[–-]H3|Prototyping|Steckfeld|S1-[1-8])\b/i.test(rawHowToConnect);
  if (!rawHowToConnect || (!board.capabilities.hasDipSwitches && isKcompSpecific)) {
    if (def.interface === 'I2C') {
      return t('info.connectBoardI2c', {
        board: board.shortName,
        sda: board.defaultI2cPins?.sda || 'SDA',
        scl: board.defaultI2cPins?.scl || 'SCL'
      });
    }
    return t('info.connectDefault');
  }
  return rawHowToConnect;
}

/** The voltage a battery for this pin may have. */
function renderBatteryChip({ minV, fullV = minV, maxV }: PinSupplySpec): string {
  return `<span class="info-pin-chip is-power">${escapeHtml(t('info.pinSupply', { min: formatVolts(fullV), max: formatVolts(maxV) }))}</span>`;
}

function buildRichPinMappingHtml(def: ComponentDef): string {
  if (!def.pins.length) {
    if (def.requiresDriver === 'tb6612fng') {
      return `
        <div class="info-pin-driver-note">
          <span>⚡</span>
          <span>${escapeHtml(t('info.pinMotorDriverNote'))}</span>
        </div>`;
    }
    return '';
  }

  const { pinOccupancy } = projectStore.getDerived();
  const activeInsts = state.active.filter((i) => i.compId === def.id);
  const assignedInstIds = new Set(activeInsts.map((i) => i.instanceId));
  let hasLiveChips = false;
  let hasAnalogNote = false;
  let hasI2cNote = false;
  let hasUartNote = false;

  const renderLivePinChip = (bpId: string, role: string | undefined, compPinId: string): string => {
    hasLiveChips = true;
    const lbl = shortBoardPinText(bpId, role);
    const { claim: ext, onboard: ob, parts } = pinOccupancy[bpId];
    const assignedHere = activeInsts.some((inst) => inst.pinMap[compPinId] === bpId);

    if (assignedHere) {
      return `<span class="info-pin-chip is-assigned" title="${escapeHtml(t('info.pinTipAssigned', { pin: lbl }))}">${escapeHtml(lbl)}</span>`;
    }
    if (ext && !assignedInstIds.has(ext.instanceId)) {
      return `<span class="info-pin-chip is-used" title="${escapeHtml(t('info.pinTipUsed', { pin: lbl, who: withPartNames(ext.compName, parts) }))}">${escapeHtml(lbl)}</span>`;
    }
    if (ob) {
      const dipHint = ob.dip ? `S1-${ob.dip}` : ob.name;
      return `<span class="info-pin-chip is-onboard" title="${escapeHtml(t('info.pinTipOnboard', { pin: lbl, name: withPartNames(ob.name, parts), tag: dipHint }))}">${escapeHtml(lbl)}<span class="info-pin-sub">${escapeHtml(ob.dip ? `S1-${ob.dip}` : 'OB')}</span></span>`;
    }
    if (parts.length) {
      return `<span class="info-pin-chip is-used" title="${escapeHtml(t('info.pinTipUsed', { pin: lbl, who: parts.join(', ') }))}">${escapeHtml(lbl)}</span>`;
    }
    return `<span class="info-pin-chip is-free" title="${escapeHtml(t('info.pinTipFree', { pin: lbl }))}">${escapeHtml(lbl)}</span>`;
  };

  const activeBoard = getActiveBoard();
  const renderI2cHeaderChips = () => {
    const hdrKeys = activeBoard?.i2cHeaderOrder?.length ? activeBoard.i2cHeaderOrder : Object.keys(activeBoard?.i2cHeaders || {});
    if (!hdrKeys.length) return '';
    hasLiveChips = true;
    hasI2cNote = true;
    return hdrKeys.map((hk) => {
      const holders = state.active.filter((i) => i.i2cHeader === hk);
      const assignedHere = holders.some((i) => i.compId === def.id);
      if (assignedHere) {
        return `<span class="info-pin-chip is-assigned" title="${escapeHtml(t('info.pinTipAssigned', { pin: hk }))}">${hk}</span>`;
      }
      if (holders.length) {
        const who = holders.map((i) => getDisplayLabel(getCompDef(i.compId))).join(' + ');
        return `<span class="info-pin-chip is-used" title="${escapeHtml(t('info.pinTipUsed', { pin: hk, who }))}">${hk}</span>`;
      }
      return `<span class="info-pin-chip is-free" title="${escapeHtml(t('info.pinTipFree', { pin: hk }))}">${hk}</span>`;
    }).join('');
  };

  const rowsHtml = def.pins.map((p: ComponentPinSpec) => {
    let destHtml = '';
    let roleHint = '';

    if (p.role === 'POWER_5V' || p.role === 'I2C_VCC') {
      const is33Only = (def.voltage || '').includes('3.3V ONLY') || (p.label || '').includes('3.3V');
      const supports33 = Array.isArray(def.supportedRails) && def.supportedRails.includes('3V3');
      if (is33Only) {
        destHtml = `<span class="info-pin-chip is-power-warn">3.3V !</span>`;
      } else if (activeBoard.electrical.logicVoltage === 3.3 && supports33) {
        destHtml = `<span class="info-pin-chip is-power">3.3V</span>`;
      } else {
        destHtml = `<span class="info-pin-chip is-power">5V</span>`;
      }
    } else if (p.role === 'POWER_3V3') {
      destHtml = `<span class="info-pin-chip is-power-warn">3.3V !</span>`;
    } else if (p.role === 'GND' || p.role === 'I2C_GND') {
      destHtml = `<span class="info-pin-chip is-power">GND</span>`;
    } else if (p.role === 'RESET') {
      destHtml = `<span class="info-pin-chip is-fixed">RESET (S1-1 ON)</span>`;
    } else if (p.role === 'SLOT') {
      if (p.id === 'VCC' || p.id === '3V3') {
        destHtml = `<span class="info-pin-chip is-power">${p.id === '3V3' ? '3.3V' : '5V'} (${escapeHtml(t('info.pinSlotShort'))})</span>`;
      } else if (p.id === 'GND') {
        destHtml = `<span class="info-pin-chip is-power">GND (${escapeHtml(t('info.pinSlotShort'))})</span>`;
      } else if (p.id === 'TX') {
        destHtml = `<span class="info-pin-chip is-fixed">D6 (S1-7 ON)</span>`;
      } else if (p.id === 'RX') {
        destHtml = `<span class="info-pin-chip is-fixed">D7 (S1-8 ON)</span>`;
      } else {
        destHtml = `<span class="info-pin-chip is-fixed">${escapeHtml(p.label)}</span>`;
      }
    } else if (p.role === 'I2C_SDA' || p.role === 'I2C_SCL') {
      const sdaLbl = activeBoard?.defaultI2cPins?.sda || 'A4';
      const sclLbl = activeBoard?.defaultI2cPins?.scl || 'A5';
      const busTag = p.role === 'I2C_SDA' ? `SDA (${sdaLbl})` : `SCL (${sclLbl})`;
      const hdrChips = renderI2cHeaderChips();
      destHtml = hdrChips
        ? `<span class="info-pin-bus-tag">${escapeHtml(busTag)}</span><span class="info-pin-via">${escapeHtml(t('info.pinViaHeaders'))}</span>${hdrChips}`
        : `<span class="info-pin-bus-tag">${escapeHtml(busTag)}</span>`;
    } else if (p.selectable) {
      if (p.role === 'ANALOG') hasAnalogNote = true;
      if (p.role === 'UART_RX') { hasUartNote = true; roleHint = '→ K-Comp RX'; }
      if (p.role === 'UART_TX') { hasUartNote = true; roleHint = '→ K-Comp TX'; }
      if (p.role === 'PWM') roleHint = 'PWM';
      if (p.role === 'INT') roleHint = activeBoard.mcu.family === 'avr' ? 'INT0/1' : 'INT';
      const candidates = getAllPossibleSignalPins(p);
      destHtml = candidates.map((bpId) => renderLivePinChip(bpId, p.role, p.id)).join('');
    } else {
      destHtml = `<span class="info-pin-chip is-fixed">${escapeHtml(p.label)}</span>`;
    }
    if (p.supply) destHtml = `${p.tier === 'supply' ? '' : destHtml}${renderBatteryChip(p.supply)}`;

    return `
      <div class="info-pin-row">
        <div class="info-pin-left">
          <span class="pin-dot" style="background:${p.color}"></span>
          <span class="info-pin-name">${escapeHtml(p.id)}</span>
          ${roleHint ? `<span class="info-pin-role">${escapeHtml(roleHint)}</span>` : ''}
        </div>
        <div class="info-pin-chips">${destHtml}</div>
      </div>`;
  }).join('');

  const extraNotes = [];
  if (hasAnalogNote && activeBoard.capabilities.hasDipSwitches) extraNotes.push(t('info.pinAnalogNote'));
  if (hasI2cNote && activeBoard.capabilities.hasBreadboard && (activeBoard.i2cHeaderOrder?.length || 0) >= 3) {
    extraNotes.push(t('info.pinI2cHubNote'));
  }
  if (hasUartNote && activeBoard.capabilities.hardwareUartCount <= 1) extraNotes.push(t('info.pinUartCross'));

  const legendHtml = hasLiveChips ? `
    <div class="info-pin-legend">
      <span class="ip-leg"><span class="ip-dot is-free"></span>${escapeHtml(t('info.pinLegendFree'))}</span>
      ${activeBoard.capabilities.hasOnboardPeripherals ? `<span class="ip-leg"><span class="ip-dot is-onboard"></span>${escapeHtml(t(activeBoard.capabilities.hasDipSwitches ? 'info.pinLegendOnboard' : 'info.pinLegendOnboardNoDip'))}</span>` : ''}
      <span class="ip-leg"><span class="ip-dot is-used"></span>${escapeHtml(t('info.pinLegendUsed'))}</span>
      ${activeInsts.length ? `<span class="ip-leg"><span class="ip-dot is-assigned"></span>${escapeHtml(t('info.pinLegendAssigned'))}</span>` : ''}
    </div>` : '';

  const notesHtml = extraNotes.length
    ? `<div class="info-pin-notes">${extraNotes.map((n) => `<span>ℹ ${escapeHtml(n)}</span>`).join('')}</div>`
    : '';

  return `
    <div class="info-pin-grid">
      <div class="info-pin-grid-head">
        <span>${escapeHtml(t('info.pinColModule'))}</span>
        <span>${escapeHtml(t('info.pinColBoard', { board: activeBoard.shortName }))}</span>
      </div>
      ${rowsHtml}
    </div>
    ${legendHtml}
    ${notesHtml}`;
}

export function openComponentInfo(compId: string): void {
  const def = getCompDef(compId);
  if (!def) {
    openOnboardInfo(compId);
    return;
  }
  if (!$('#infoModalTitle') || !$('#infoModalBody')) return;
  const board = getActiveBoard();
  const profileId = normalizeCodeProfile(state.codeProfile, board);
  const lang = getLocale();
  const activePack = getDriverPackForProfile(profileId, board.mcu, board.defaultDriverPackId);
  const activeDriver = activePack ? getDriverForComponent(def.id, profileId, board.mcu, board.defaultDriverPackId) : null;

  const needsGuides = !isModuleGuidesLoaded(lang);
  const needsActivePackL10n = Boolean(activePack && !isDriverPackL10nLoaded(activePack.packId, lang));

  if (needsGuides || needsActivePackL10n) {
    const loaders: Array<Promise<unknown>> = [];
    if (needsGuides) loaders.push(loadModuleGuides(lang));
    if (activePack && needsActivePackL10n) loaders.push(loadDriverPackL10n(activePack.packId, lang));
    void Promise.all(loaders).then(() => {
      if (getInfoDialogId() === def.id) openComponentInfo(def.id);
    });
  }

  // Layer-1 Hardware Physics SSOT: strictly from catalog/modules/<id>/guide.<lang>.md (EN-first fallback)
  const modGuide = getModuleGuide(def.id, lang);
  const physicsGuide = getModulePhysicsGuide(def.id, lang);
  const driverL10n = activePack && activeDriver ? getLocalizedDriverEntry(activePack.packId, activeDriver.driverId, lang) : null;

  const roleTitle = getDisplayLabel(def);
  const cnt = countActiveByCompId(state, def.id);
  const effLimit = getEffectiveMaxPerDesign(state, def.id);
  const max = effLimit.max;
  const maxed = !canAddComponent(state, def.id);
  const effectiveSram = activeDriver ? activeDriver.sramBytes.default : (def.sram || 0);

  $('#infoModalTitle').textContent = roleTitle;
  $('#infoModalModel').textContent = `${def.name} — ${tComp(def, 'subtitle')}`;

  const driverCardBadge = activeDriver
    ? (activeDriver.cardinality.maxInstances === 1
        ? `<span class="badge badge-warn">${escapeHtml(t('info.cardinalitySingleton'))}</span>`
        : (activeDriver.cardinality.maxInstances !== null
            ? `<span class="badge">${escapeHtml(t('info.cardinalityMulti', { max: activeDriver.cardinality.maxInstances }))}</span>`
            : ''))
    : '';
  const loopCadenceBadge = (activeDriver?.loopContract.required && activeDriver.loopContract.updateFn && activeDriver.loopContract.maxPeriodMs)
    ? `<span class="badge badge-warn">⏱ ${escapeHtml(t('info.loopCadenceBadge', { fn: activeDriver.loopContract.updateFn, ms: activeDriver.loopContract.maxPeriodMs }))}</span>`
    : '';

  const showProtoNote = Boolean(def.protoArea && board.capabilities.hasBreadboard);
  const badges = [
    `<span class="badge ${badgeClass(def.interface)}">${def.interface}</span>`,
    def.i2cAddr ? `<span class="badge">I²C ${def.i2cAddr}</span>` : '',
    `<span class="badge ${(def.voltage || '').includes('ONLY') ? 'badge-warn' : ''}">${def.voltage || ''}</span>`,
    `<span class="badge">~${def.currentMa || 0} mA</span>`,
    `<span class="badge">~${effectiveSram} B RAM</span>`,
    `<span class="badge">Max ${max}×</span>`,
    driverCardBadge,
    loopCadenceBadge,
    showProtoNote ? `<span class="badge badge-proto">${escapeHtml(t('info.badgeProto'))}</span>` : ''
  ].filter(Boolean).join('');
  $('#infoModalBadges').innerHTML = badges;

  const ideasList = physicsGuide?.ideas?.length ? physicsGuide.ideas : (modGuide?.ideas || []);
  const ideasHtml = ideasList.length
    ? `<div class="info-ideas">${ideasList.map((id: string) => `<span class="info-idea-chip">💡 ${escapeHtml(id)}</span>`).join('')}</div>`
    : '';

  const elecText = physicsGuide?.electrical || '';
  const rawFlowSteps: ReadonlyArray<string> = physicsGuide?.flow || [];
  const flowSteps = rawFlowSteps.map((s) => s.replace(/\bK-Comp(?:\s+V2)?\b/g, board.shortName));
  const signalFlow: SignalFlowSpec | null = flowSteps.length
    ? {
        dir: (physicsGuide?.flowDir === 'out' || physicsGuide?.flowDir === 'bi' ? physicsGuide.flowDir : 'in'),
        steps: flowSteps,
        note: physicsGuide?.flowNote || ''
      }
    : null;

  const fallbackFacts: HardwareFactItem[] = [
    { label: t('info.factInterface'), value: def.interface },
    ...(def.i2cAddr
      ? [{ label: t('info.factI2cAddr'), value: def.secondI2cAddr ? `${def.i2cAddr} (Alt: ${def.secondI2cAddr})` : def.i2cAddr }]
      : []),
    ...(def.voltage ? [{ label: t('info.factVoltage'), value: def.voltage }] : []),
    { label: t('info.factCurrent'), value: `~${def.currentMa || 0} mA` },
    ...(effectiveSram > 0 ? [{ label: t('info.factSram'), value: `~${effectiveSram} B` }] : [])
  ];

  const legacyTips: string[] = [];
  const locMaxReason = tComp(def, 'maxReason');
  if (locMaxReason) {
    legacyTips.push(t('info.maxPerBoard', { max, reason: locMaxReason }));
  }

  const packTpl = activeDriver?.codeTemplates?.[def.id] || activeDriver?.codeTemplates?.default;
  const packIncs = packTpl?.includes || packTpl?.imports || [];
  const incs = packIncs.length
    ? packIncs
    : (activeDriver
        ? [activeDriver.entrypoint.endsWith('.h') ? `#include <${activeDriver.entrypoint}>` : activeDriver.entrypoint]
        : ((def.code && def.code.includes) ? def.code.includes : []));
  let libText = '';
  if (incs.length) {
    libText = incs.join('\n');
  } else if (def.requiresDriver === 'tb6612fng') {
    libText = '#include <kcomp_motor_i2c.h> // via TB6612FNG Motor Driver Shield';
  } else {
    libText = noLibraryComment(def.id);
  }
  const canCopyLib = incs.length > 0 || def.requiresDriver === 'tb6612fng';

  const unified = buildUnifiedInfoSections({
    compKey: def.id,
    physicsGuide: physicsGuide || null,
    fallbackElectricalText: elecText,
    fallbackFacts,
    signalFlow,
    driverPack: activePack || null,
    activeDriver: activeDriver || null,
    driverL10n: driverL10n || null,
    legacyTips,
    libText,
    canCopyLib
  });

  const pinMappingHtml = buildRichPinMappingHtml(def);
  const connectSummary = resolveBoardConnectSummary(def, board, modGuide?.howToConnect || '');
  const heroDescHtml = unified.heroIntroHtml
    ? `<div class="info-doc-fragment info-hero-rich">${unified.heroIntroHtml}</div>`
    : `<p>${escapeHtml(modGuide?.summary || tComp(def, 'subtitle'))}</p>`;

  const bodyEl = $('#infoModalBody');
  bodyEl.innerHTML = `
    <div class="info-hero-grid">
      <div class="info-svg-stage">
        <img class="info-svg-preview" src="${resolveAssetUrl(def.svgFile)}" alt="${escapeHtml(roleTitle)}" />
        ${showProtoNote ? `<span class="info-svg-tag badge badge-proto">${escapeHtml(t('info.badgeProto'))}</span>` : ''}
      </div>
      <div class="info-hero-text">
        <h3>${escapeHtml(t('info.whatItDoes'))}</h3>
        ${heroDescHtml}
        ${ideasHtml}
      </div>
    </div>

    ${showProtoNote ? `<div class="comp-warn-note danger">🔴 <strong>${escapeHtml(t('info.protoArea'))}</strong> ${escapeHtml(tComp(def, 'protoNote') || t('info.protoDefault'))}</div>` : ''}

    ${unified.electricalHtml}
    ${unified.factsAndFlowHtml}

    <div class="info-section">
      <h3>🔌 ${escapeHtml(t('info.pinMappingBoardTitle', { board: board.shortName }))}</h3>
      <p class="info-connect-summary">${escapeHtml(connectSummary)}</p>
      ${pinMappingHtml}
    </div>

    ${unified.pitfallsHtml}
    ${unified.librarySectionHtml}`;

  bodyEl.scrollTop = 0;
  bindUnifiedInfoSectionEvents(bodyEl, def.id, libText, unified.examplePlainCode);

  updateInfoModalDocLink(def);

  const addBtn = $('#btnInfoAddComp');
  addBtn.dataset.compId = def.id;
  addBtn.disabled = maxed;
  addBtn.textContent = maxed
    ? t('info.btnAdded', { cnt, max })
    : (cnt ? t('info.btnAddAnother', { cnt, max }) : t('info.btnAdd'));

  openInfoDialog(def.id);
}

/** Draws the open info dialog again, e.g. in another language. */
export function refreshComponentInfo(): void {
  const id = getInfoDialogId();
  if (id) openComponentInfo(id);
}

// Categorize wire color hex into standard classroom jumper color buckets
