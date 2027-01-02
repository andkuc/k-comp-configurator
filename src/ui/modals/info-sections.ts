// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Unified Info Modal Section Renderers (Structured Physics, Signal Flow, Pitfalls, Library, API & Example)

import { highlightCppCode } from '../../core/codegen/cpp-highlighter';
import { mergeInfoPitfalls, type MergedInfoPitfall } from '../../core/doc-sections';
import { html, rawHtml, type Html } from '../../core/html';
import { t } from '../../i18n/index';
import type {
  ComponentDef,
  DriverPackCore,
  DriverSpec,
  LocalizedDocSection,
  LocalizedDriverEntry,
  LocalizedFactItem,
  LocalizedPhysicsGuide,
  SignalFlowDirection
} from '../../types';
import { bindApiCard, buildApiCardHtml } from '../api-card';
import type { LibrarySetup } from '../api-entries';
import { copyOrSay } from '../clipboard';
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
  /** Board and code profile whose library is shown. */
  setup: LibrarySetup;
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
  heroIntroHtml: Html | null;
  electricalHtml: Html | null;
  factsAndFlowHtml: Html | null;
  pitfallsHtml: Html | null;
  librarySectionHtml: Html;
  examplePlainCode: string;
  pitfalls: MergedInfoPitfall[];
}

/** What the catalog says about a module, for a guide without facts of its own. An empty value is not shown. */
export function listModuleFacts(def: ComponentDef, sramBytes: number): HardwareFactItem[] {
  const address = def.secondI2cAddr ? `${def.i2cAddr} (Alt: ${def.secondI2cAddr})` : def.i2cAddr;
  return [
    { label: t('info.factInterface'), value: def.interface },
    { label: t('info.factI2cAddr'), value: address ?? '' },
    { label: t('info.factVoltage'), value: def.voltage ?? '' },
    { label: t('info.factCurrent'), value: `~${def.currentMa || 0} mA` },
    { label: t('info.factSram'), value: sramBytes > 0 ? `~${sramBytes} B` : '' }
  ];
}

function buildSignalFlowChainHtml(flow: SignalFlowSpec | null): Html | null {
  if (!flow || !flow.steps.length) return null;
  const dir = flow.dir || 'in';
  const arrow = dir === 'bi' ? '⇄' : '→';
  const dirLabel = dir === 'out' ? t('info.flowOut') : (dir === 'bi' ? t('info.flowBi') : t('info.flowIn'));

  const chainHtml = flow.steps.map((step, idx) => {
    const isLast = idx === flow.steps.length - 1;
    const isMcu = /^(?:k-comp|mcu|esp32)/i.test(step.trim()) || /k-comp/i.test(step);
    const cls = `info-flow-node${isMcu ? ' is-kcomp' : ''}`;
    return html`<span class="${cls}">${step}</span>${isLast ? '' : html`<span class="info-flow-arrow" aria-hidden="true">${arrow}</span>`}`;
  });

  return html`
    <div class="info-flow-subblock">
      <div class="info-sec-head info-flow-subhead">
        <h4>🔀 ${t('info.signalFlowTitle')}</h4>
        <span class="info-dir-badge is-${dir}">${dirLabel}</span>
      </div>
      <div class="info-flow-chain">${chainHtml}</div>
      ${flow.note ? html`<p class="info-flow-note">${flow.note}</p>` : ''}
    </div>`;
}

/** A part of a guide that a driver pack brings along, finished as markup. */
const renderPackFragment = ({ bodyHtml }: LocalizedDocSection): Html => html`<div class="info-doc-fragment">${rawHtml(bodyHtml)}</div>`;

function renderElectricalBlockHtml(
  sections: ReadonlyArray<LocalizedDocSection> | undefined,
  fallbackText: string
): Html | null {
  if (sections && sections.length) {
    const blocks = sections.map((sec) => {
      const heading = sec.title?.trim() || `⚡ ${t('info.electricalTitle')}`;
      return html`
      <div class="info-elec-subsection">
        <h3>${heading}</h3>
        ${renderPackFragment(sec)}
      </div>`;
    });
    return html`<div class="info-section info-elec-box">${blocks}</div>`;
  }
  if (!fallbackText) return null;
  return html`
    <div class="info-section info-elec-box">
      <h3>⚡ ${t('info.electricalTitle')}</h3>
      <p>${fallbackText}</p>
    </div>`;
}

function buildFactsListHtml(items: ReadonlyArray<LocalizedFactItem | HardwareFactItem> | undefined): Html | null {
  if (!items || !items.length) return null;
  const lis = items
    .filter((f) => f.label && f.value)
    .map((f) => html`<li><strong>${f.label}:</strong> ${f.value}</li>`);
  return lis.length > 0 ? html`<ul>${lis}</ul>` : null;
}

function renderFactsAndFlowHtml(
  structuredFacts: ReadonlyArray<LocalizedFactItem> | undefined,
  fallbackFacts: HardwareFactItem[] | undefined,
  signalFlow: SignalFlowSpec | null
): Html | null {
  const factsHtml = buildFactsListHtml(structuredFacts) || buildFactsListHtml(fallbackFacts);
  const flowHtml = buildSignalFlowChainHtml(signalFlow);
  if (!factsHtml && !flowHtml) return null;

  if (!factsHtml) {
    return html`<div class="info-section info-flow-card">${flowHtml}</div>`;
  }

  return html`
    <div class="info-section info-facts-card">
      <h3>📋 ${t('info.hardwareFactsTitle')}</h3>
      <div class="info-doc-fragment info-facts-list">${factsHtml}</div>
      ${flowHtml}
    </div>`;
}

function severityLabel(severity: MergedInfoPitfall['severity']): string {
  if (severity === 'critical') return t('info.severityCritical');
  if (severity === 'warning') return t('info.severityWarning');
  return t('info.severityTip');
}

function renderPitfallsDetailsHtml(pitfalls: MergedInfoPitfall[]): Html | null {
  if (!pitfalls.length) return null;
  const itemsHtml = pitfalls.map((pf) => html`
    <li class="info-pitfall-item">
      <span class="info-pitfall-sev is-${pf.severity}">${severityLabel(pf.severity)}</span>
      <span>${pf.text}</span>
    </li>`);

  return html`
    <details class="info-section info-pitfalls-details">
      <summary class="info-details-summary">
        <span class="info-details-caret" aria-hidden="true">▸</span>
        <span class="info-details-title">⚠ ${t('info.pitfallsSummary', { count: pitfalls.length })}</span>
      </summary>
      <ul class="info-pitfall-list">${itemsHtml}</ul>
    </details>`;
}

function renderUnifiedLibrarySectionHtml(
  input: UnifiedInfoSectionsInput,
  examplePlainCode: string
): Html {
  const sectionTitle = input.driverPack && input.activeDriver
    ? `${t('info.driverPackSection')} (${input.driverPack.packId})`
    : t('info.libApiSection');

  const introText = input.driverL10n?.intro || input.driverL10n?.summary || '';
  const introHtml = introText
    ? html`<p class="info-connect-summary info-driver-intro">${introText}</p>`
    : '';

  const metaHints: Html[] = [];
  if (input.driverL10n?.cardinalityNote) {
    metaHints.push(html`<p class="info-driver-meta"><strong>ℹ</strong> ${input.driverL10n.cardinalityNote}</p>`);
  }
  if (input.driverL10n?.loopHint) {
    metaHints.push(html`<p class="info-driver-meta"><strong>⏱</strong> ${input.driverL10n.loopHint}</p>`);
  }

  const extraRefsHtml = (input.driverL10n?.sections || []).map((sec) => html`
    <div class="info-driver-ref-block">
      <h4>${sec.title}</h4>
      ${renderPackFragment(sec)}
    </div>`);

  const exampleTitle = input.driverL10n?.exampleTitle || `📝 ${t('info.exampleShow')}`;
  const exampleNoteHtml = input.driverL10n?.exampleNote
    ? html`<p>${input.driverL10n.exampleNote}</p>`
    : '';
  const exampleHtml = examplePlainCode ? html`
    <details class="info-example-details">
      <summary class="info-details-summary">
        <span class="info-details-caret" aria-hidden="true">▸</span>
        <span class="info-details-title">${exampleTitle}</span>
        <button id="btnInfoCopyExample" class="btn btn-ghost btn-sm info-copy-btn info-example-copy-btn" type="button">${t('info.copyExample')}</button>
      </summary>
      <div class="info-doc-fragment info-example-body">
        ${exampleNoteHtml}
        <pre><code>${highlightCppCode(examplePlainCode)}</code></pre>
      </div>
    </details>` : '';

  return html`
    <div class="info-section info-library-section">
      <h3>📚 ${sectionTitle}</h3>
      ${introHtml}
      ${metaHints}
      <div class="info-lib-row">
        <code class="info-lib-code">${input.libText}</code>
        ${input.canCopyLib ? html`<button id="btnInfoCopyLib" class="btn btn-ghost btn-sm info-copy-btn" type="button">${t('info.copyInclude')}</button>` : ''}
      </div>
      ${buildApiCardHtml(input.setup, input.compKey)}
      ${extraRefsHtml}
      ${exampleHtml}
    </div>`;
}

export function buildUnifiedInfoSections(input: UnifiedInfoSectionsInput): UnifiedInfoSectionsOutput {
  const pitfalls = mergeInfoPitfalls(
    input.physicsGuide?.hardwarePitfalls,
    input.driverL10n?.pitfalls,
    input.legacyTips
  );
  const examplePlainCode = (input.activeDriver?.example?.code || '').trim();
  const heroIntroHtml = input.physicsGuide?.summary
    ? html`<p>${input.physicsGuide.summary}</p>`
    : null;

  return {
    heroIntroHtml,
    electricalHtml: renderElectricalBlockHtml(input.physicsGuide?.electricalSections, input.fallbackElectricalText),
    factsAndFlowHtml: renderFactsAndFlowHtml(input.physicsGuide?.facts, input.fallbackFacts, input.signalFlow),
    pitfallsHtml: renderPitfallsDetailsHtml(pitfalls),
    librarySectionHtml: renderUnifiedLibrarySectionHtml(input, examplePlainCode),
    examplePlainCode,
    pitfalls
  };
}

export function bindUnifiedInfoSectionEvents(
  bodyEl: HTMLElement,
  libText: string,
  examplePlainCode: string
): void {
  bodyEl.querySelector('#btnInfoCopyLib')?.addEventListener('click', async (e: Event) => {
    const btn = e.currentTarget as HTMLElement | null;
    if (!await copyOrSay(libText)) return;
    if (btn) {
      btn.textContent = t('info.copiedInclude');
      setTimeout(() => { btn.textContent = t('info.copyInclude'); }, 1200);
    }
    showToast(t('api.toastCopied', { item: libText.split('\n')[0] }));
  });

  const exBtn = bodyEl.querySelector('#btnInfoCopyExample');
  if (exBtn && examplePlainCode) {
    exBtn.addEventListener('click', async (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget as HTMLElement | null;
      if (!await copyOrSay(examplePlainCode)) return;
      if (btn) {
        btn.textContent = t('info.copiedExample');
        setTimeout(() => { btn.textContent = t('info.copyExample'); }, 1200);
      }
      showToast(t('api.toastCopied', { item: t('info.exampleShow') }));
    });
  }

  bindApiCard(bodyEl);
}
