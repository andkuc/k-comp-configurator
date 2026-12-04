// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Unified Info Modal Section Renderers (Hardware/Physics, Signal Flow, Collapsible Pitfalls, Unified Library & API)

import {
  mergeInfoPitfalls,
  parseDriverGuideHtml,
  parsePhysicsGuideHtml,
  type DocHtmlSection,
  type MergedInfoPitfall,
  type ParsedDriverGuide,
  type ParsedPhysicsGuide
} from '../../core/doc-sections';
import { escapeHtml } from '../../core/state';
import { t } from '../../i18n/index';
import type { DriverPackCore, DriverSpec, LocalizedDriverEntry, LocalizedPhysicsGuide, SignalFlowDirection } from '../../types';
import { bindComponentApiCardEvents, buildComponentApiCardHtml } from '../api-browser';
import { showToast } from '../dom-utils';

export interface SignalFlowSpec {
  dir: SignalFlowDirection;
  steps: ReadonlyArray<string>;
  note: string;
}

export interface HardwareFactItem {
  label: string;
  value: string;
}

export interface UnifiedInfoSectionsInput {
  compKey: string;
  physicsGuide: LocalizedPhysicsGuide | null;
  fallbackElectricalText: string;
  fallbackFacts?: HardwareFactItem[];
  signalFlow: SignalFlowSpec | null;
  driverPack: DriverPackCore | null;
  activeDriver: DriverSpec | null;
  driverL10n: LocalizedDriverEntry | null;
  legacyTips: string[];
  libText: string;
  canCopyLib: boolean;
}

export interface UnifiedInfoSectionsOutput {
  heroIntroHtml: string;
  electricalHtml: string;
  factsAndFlowHtml: string;
  pitfallsHtml: string;
  librarySectionHtml: string;
  parsedPhysics: ParsedPhysicsGuide;
  parsedDriver: ParsedDriverGuide;
  pitfalls: MergedInfoPitfall[];
}

function buildSignalFlowChainHtml(flow: SignalFlowSpec | null): string {
  if (!flow || !flow.steps.length) return '';
  const dir = flow.dir || 'in';
  const arrow = dir === 'bi' ? '⇄' : '→';
  const dirLabel = dir === 'out' ? t('info.flowOut') : (dir === 'bi' ? t('info.flowBi') : t('info.flowIn'));

  const chainHtml = flow.steps.map((step, idx) => {
    const isLast = idx === flow.steps.length - 1;
    const isMcu = /^(?:k-comp|mcu|esp32)/i.test(step.trim()) || /k-comp/i.test(step);
    const cls = `info-flow-node${isMcu ? ' is-kcomp' : ''}${idx === 0 ? ' is-start' : ''}${isLast ? ' is-end' : ''}`;
    return `<span class="${cls}">${escapeHtml(step)}</span>${isLast ? '' : `<span class="info-flow-arrow" aria-hidden="true">${arrow}</span>`}`;
  }).join('');

  return `
    <div class="info-flow-subblock">
      <div class="info-sec-head info-flow-subhead">
        <h4>🔀 ${escapeHtml(t('info.signalFlowTitle'))}</h4>
        <span class="info-dir-badge is-${dir}">${escapeHtml(dirLabel)}</span>
      </div>
      <div class="info-flow-chain">${chainHtml}</div>
      ${flow.note ? `<p class="info-flow-note">${escapeHtml(flow.note)}</p>` : ''}
    </div>`;
}

function renderElectricalBlockHtml(sections: DocHtmlSection[], fallbackText: string): string {
  if (sections.length) {
    const blocks = sections.map((sec) => `
      <div class="info-elec-subsection">
        <h3>${sec.titleHtml}</h3>
        <div class="info-doc-fragment">${sec.bodyHtml}</div>
      </div>`).join('');
    return `<div class="info-section info-elec-box">${blocks}</div>`;
  }
  if (!fallbackText) return '';
  return `
    <div class="info-section info-elec-box">
      <h3>⚡ ${escapeHtml(t('info.electricalTitle'))}</h3>
      <p>${escapeHtml(fallbackText)}</p>
    </div>`;
}

function buildFallbackFactsHtml(items: HardwareFactItem[] | undefined): string {
  if (!items || !items.length) return '';
  const lis = items
    .filter((f) => f.label && f.value)
    .map((f) => `<li><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(f.value)}</li>`)
    .join('');
  return lis ? `<ul>${lis}</ul>` : '';
}

function renderFactsAndFlowHtml(
  parsedPhysics: ParsedPhysicsGuide,
  fallbackFacts: HardwareFactItem[] | undefined,
  signalFlow: SignalFlowSpec | null
): string {
  const factsHtml = parsedPhysics.factsHtml || buildFallbackFactsHtml(fallbackFacts);
  const flowHtml = buildSignalFlowChainHtml(signalFlow);
  if (!factsHtml && !flowHtml) return '';

  if (!factsHtml) {
    return `<div class="info-section info-flow-card">${flowHtml}</div>`;
  }

  const titleHtml = parsedPhysics.factsTitleHtml || escapeHtml(t('info.hardwareFactsTitle'));
  return `
    <div class="info-section info-facts-card">
      <h3>📋 ${titleHtml}</h3>
      <div class="info-doc-fragment info-facts-list">${factsHtml}</div>
      ${flowHtml}
    </div>`;
}

function severityLabel(severity: MergedInfoPitfall['severity']): string {
  if (severity === 'critical') return t('info.severityCritical');
  if (severity === 'warning') return t('info.severityWarning');
  return t('info.severityTip');
}

function renderPitfallsDetailsHtml(pitfalls: MergedInfoPitfall[]): string {
  if (!pitfalls.length) return '';
  const itemsHtml = pitfalls.map((pf) => `
    <li class="info-pitfall-item is-${pf.severity}">
      <span class="info-pitfall-sev is-${pf.severity}">${escapeHtml(severityLabel(pf.severity))}</span>
      <span class="info-pitfall-text">${escapeHtml(pf.text)}</span>
    </li>`).join('');

  return `
    <details class="info-section info-pitfalls-details">
      <summary class="info-details-summary">
        <span class="info-details-caret" aria-hidden="true">▸</span>
        <span class="info-details-title">⚠ ${escapeHtml(t('info.pitfallsSummary', { count: pitfalls.length }))}</span>
      </summary>
      <ul class="info-pitfall-list">${itemsHtml}</ul>
    </details>`;
}

function renderUnifiedLibrarySectionHtml(
  input: UnifiedInfoSectionsInput,
  parsedDriver: ParsedDriverGuide
): string {
  const sectionTitle = input.driverPack && input.activeDriver
    ? `${t('info.driverPackSection')} (${input.driverPack.packId})`
    : t('info.libApiSection');

  const introHtml = parsedDriver.introHtml
    ? `<div class="info-doc-fragment info-driver-intro">${parsedDriver.introHtml}</div>`
    : (input.driverL10n?.summary ? `<p class="info-connect-summary">${escapeHtml(input.driverL10n.summary)}</p>` : '');

  const metaHints: string[] = [];
  if (input.driverL10n?.cardinalityNote) {
    metaHints.push(`<p class="info-driver-meta"><strong>ℹ</strong> ${escapeHtml(input.driverL10n.cardinalityNote)}</p>`);
  }
  if (input.driverL10n?.loopHint) {
    metaHints.push(`<p class="info-driver-meta"><strong>⏱</strong> ${escapeHtml(input.driverL10n.loopHint)}</p>`);
  }

  const apiCardHtml = buildComponentApiCardHtml(input.compKey);

  const extraRefsHtml = parsedDriver.extraSections.map((sec) => `
    <div class="info-driver-ref-block">
      <h4>${sec.titleHtml}</h4>
      <div class="info-doc-fragment">${sec.bodyHtml}</div>
    </div>`).join('');

  const exampleTitleHtml = parsedDriver.exampleTitleHtml || `📝 ${escapeHtml(t('info.exampleShow'))}`;
  const exampleHtml = parsedDriver.exampleHtml ? `
    <details class="info-example-details">
      <summary class="info-details-summary">
        <span class="info-details-caret" aria-hidden="true">▸</span>
        <span class="info-details-title">${exampleTitleHtml}</span>
        ${parsedDriver.examplePlainCode
          ? `<button id="btnInfoCopyExample" class="btn btn-ghost btn-sm info-copy-btn info-example-copy-btn" type="button">${escapeHtml(t('info.copyExample'))}</button>`
          : ''}
      </summary>
      <div class="info-doc-fragment info-example-body">${parsedDriver.exampleHtml}</div>
    </details>` : '';

  return `
    <div class="info-section info-library-section">
      <h3>📚 ${escapeHtml(sectionTitle)}</h3>
      ${introHtml}
      ${metaHints.join('')}
      <div class="info-lib-row">
        <code class="info-lib-code">${escapeHtml(input.libText)}</code>
        ${input.canCopyLib ? `<button id="btnInfoCopyLib" class="btn btn-ghost btn-sm info-copy-btn" type="button">${escapeHtml(t('info.copyInclude'))}</button>` : ''}
      </div>
      ${apiCardHtml}
      ${extraRefsHtml}
      ${exampleHtml}
    </div>`;
}

export function buildUnifiedInfoSections(input: UnifiedInfoSectionsInput): UnifiedInfoSectionsOutput {
  const parsedPhysics = parsePhysicsGuideHtml(input.physicsGuide?.guideHtml);
  const parsedDriver = parseDriverGuideHtml(input.driverL10n?.guideHtml);
  const pitfalls = mergeInfoPitfalls(
    input.physicsGuide?.hardwarePitfalls,
    input.driverL10n?.pitfalls,
    input.legacyTips
  );

  return {
    heroIntroHtml: parsedPhysics.introHtml,
    electricalHtml: renderElectricalBlockHtml(parsedPhysics.electricalSections, input.fallbackElectricalText),
    factsAndFlowHtml: renderFactsAndFlowHtml(parsedPhysics, input.fallbackFacts, input.signalFlow),
    pitfallsHtml: renderPitfallsDetailsHtml(pitfalls),
    librarySectionHtml: renderUnifiedLibrarySectionHtml(input, parsedDriver),
    parsedPhysics,
    parsedDriver,
    pitfalls
  };
}

export function bindUnifiedInfoSectionEvents(
  bodyEl: HTMLElement,
  compKey: string,
  libText: string,
  examplePlainCode: string
): void {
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

  const exBtn = bodyEl.querySelector('#btnInfoCopyExample');
  if (exBtn && examplePlainCode) {
    exBtn.addEventListener('click', async (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget as HTMLElement | null;
      try {
        await navigator.clipboard.writeText(examplePlainCode);
        if (btn) {
          btn.textContent = t('info.copiedExample');
          setTimeout(() => { btn.textContent = t('info.copyExample'); }, 1200);
        }
        showToast(t('api.toastCopied', { item: t('info.exampleShow') }));
      } catch (_) {}
    });
  }

  bindComponentApiCardEvents(bodyEl, compKey);
}
