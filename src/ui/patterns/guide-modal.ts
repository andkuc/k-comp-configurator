// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Modular Language-Adaptive Structure Patterns Guide & Overview Modal (Filter/Group, Anti-Patterns & SVG Diagrams)
import {
  PATTERN_CATEGORIES,
  type PatternEvalContext,
  type PatternId,
  type PatternSpec,
  type PatternTier
} from '../../types';
import { escapeHtml } from '../../core/html';
import { state, isLightTheme } from '../../core/state';
import { $ } from '../dom-utils';
import { closeDialog, openDialog } from '../layout/dialog';
import {
  addCodeBlock,
  buildPatternEvalContextFromState,
  getPatternSpec,
  listAvailablePatterns,
  removeCodeBlock,
  resolveDefaultPatternConfig
} from '../../core/code-blocks';
import { getPatternGuideSnippet } from '../../core/patterns';
import { highlightCppCode, highlightPythonCode } from '../../core/codegen';
import { settingsStore } from '../../store';
import { t } from '../../i18n/index';
import { renderPatternDiagramSvg } from './diagrams';

type TierFilter = 'all' | PatternTier;
type GroupMode = 'category' | 'tier';

const TIERS: ReadonlyArray<PatternTier> = ['L1', 'L2', 'L3'];

let activeTierFilter: TierFilter = 'all';
let activeGroupMode: GroupMode = 'category';

function getRecommendedTier(): PatternTier {
  const preset = settingsStore.getBasePreset();
  if (preset === 'beginner') return 'L1';
  if (preset === 'intermediate') return 'L2';
  return 'L3';
}

function splitI18nList(key: string): string[] {
  const raw = t(key);
  if (!raw || raw === key) return [];
  return raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

function highlightForLang(code: string, isPython: boolean): string {
  return code
    .split('\n')
    .map((line) => (isPython ? highlightPythonCode(line) : highlightCppCode(line)))
    .join('\n');
}

function getProfileBadgeLabel(ctx: PatternEvalContext): string {
  if (ctx.language === 'python') return t('bguide.badgeMicroPython');
  if (ctx.codeProfile === 'board-driver-cpp') return t('bguide.badgeFlatC');
  return t('bguide.badgeCpp');
}

function renderOverviewCard(spec: PatternSpec, ctx: PatternEvalContext, recTier: PatternTier | null): string {
  const activeBlocks = state.codeBlocks || [];
  const cnt = activeBlocks.filter((b) => b.type === spec.id).length;
  const ram = spec.estimateSram(resolveDefaultPatternConfig(spec, ctx, cnt), ctx);
  const isRec = recTier === spec.tier && spec.layer === 'universal';

  return `
    <button type="button" class="bguide-ov-card ${cnt ? 'is-active' : ''} ${isRec ? 'is-tier-rec' : ''}"
            style="--cb-accent:${spec.color}" data-bguide-open="${spec.id}">
      <div class="bguide-ov-head">
        <span class="bguide-ov-ico">${spec.icon}</span>
        <strong class="bguide-ov-name">${escapeHtml(t(`cb.${spec.id}.name`))}</strong>
        <span class="badge bguide-tier-badge is-${spec.tier.toLowerCase()}">${spec.tier}</span>
        <span class="badge">${ram > 0 ? `+${ram} B` : '0 B'}</span>
        ${cnt ? `<span class="badge badge-pwm">✓ ${cnt}</span>` : ''}
      </div>
      <p class="bguide-ov-desc">${escapeHtml(t(`cb.${spec.id}.desc`))}</p>
    </button>`;
}

const el = (sel: string): HTMLElement | null => $(sel) as HTMLElement | null;

export function closeBlockInfoModal(): void {
  state.openBlockInfo = null;
  closeDialog(el('#blockInfoModal'));
}

export function openBlocksOverview(): void {
  state.openBlockInfo = '__overview__';
  const modal = el('#blockInfoModal');
  const bodyEl = el('#blockModalBody');
  if (!modal || !bodyEl) return;

  const iconEl = el('#blockModalIcon');
  const titleEl = el('#blockModalTitle');
  const subEl = el('#blockModalSub');
  const badgesEl = el('#blockModalBadges');
  if (iconEl) iconEl.textContent = '📖';
  if (titleEl) titleEl.textContent = t('bguide.overviewTitle');
  if (subEl) subEl.textContent = t('bguide.overviewSub');
  if (badgesEl) badgesEl.innerHTML = '';

  for (const id of ['#btnBlockBackOverview', '#blockNavGroup', '#btnBlockModalAdd', '#btnBlockModalRemove']) {
    el(id)?.classList.add('hidden');
  }

  const ctx = buildPatternEvalContextFromState();
  const available = listAvailablePatterns(ctx);
  const recTier = getRecommendedTier();
  const matchesTier = (s: PatternSpec): boolean => activeTierFilter === 'all' || s.tier === activeTierFilter;

  const universal = available.filter((s) => s.layer === 'universal' && matchesTier(s));
  const hwContext = available.filter((s) => s.layer === 'hw_context' && matchesTier(s));

  const filterBarHtml = `
    <div class="bguide-toolbar">
      <div class="bguide-pill-group" role="group" aria-label="Tier filter">
        ${(['all', 'L1', 'L2', 'L3'] as const)
          .map((tier) => {
            const lbl = tier === 'all' ? t('bguide.filterAll') : t(`bguide.filter${tier}`);
            const recDot = tier !== 'all' && tier === recTier ? ' ★' : '';
            return `<button type="button" class="bguide-pill ${activeTierFilter === tier ? 'is-active' : ''}" data-pguide-tier="${tier}">${escapeHtml(lbl)}${recDot}</button>`;
          })
          .join('')}
      </div>
      <div class="bguide-pill-group" role="group" aria-label="Group mode">
        <button type="button" class="bguide-pill ${activeGroupMode === 'category' ? 'is-active' : ''}" data-pguide-group="category">${escapeHtml(t('bguide.groupCategory'))}</button>
        <button type="button" class="bguide-pill ${activeGroupMode === 'tier' ? 'is-active' : ''}" data-pguide-group="tier">${escapeHtml(t('bguide.groupTier'))}</button>
      </div>
    </div>`;

  let sectionsHtml = '';
  if (activeGroupMode === 'category') {
    sectionsHtml = PATTERN_CATEGORIES.filter((cat) => cat !== 'hw_context')
      .map((cat) => {
        const specs = universal.filter((s) => s.category === cat);
        if (!specs.length) return '';
        return `
          <div class="bguide-ov-section">
            <h3>${escapeHtml(t(`cb.group.${cat}`))}</h3>
            <div class="bguide-ov-grid">${specs.map((s) => renderOverviewCard(s, ctx, recTier)).join('')}</div>
          </div>`;
      })
      .filter(Boolean)
      .join('');
  } else {
    sectionsHtml = TIERS.map((tier) => {
      const specs = universal.filter((s) => s.tier === tier);
      if (!specs.length) return '';
      const recTag = tier === recTier ? ` <span class="badge badge-pwm">${escapeHtml(t('bguide.presetRec'))}</span>` : '';
      return `
        <div class="bguide-ov-section">
          <h3>${escapeHtml(t(`bguide.tier.${tier}`))}${recTag}</h3>
          <div class="bguide-ov-grid">${specs.map((s) => renderOverviewCard(s, ctx, recTier)).join('')}</div>
        </div>`;
    })
      .filter(Boolean)
      .join('');
  }

  const hwSectionHtml = hwContext.length
    ? `
      <div class="bguide-ov-section bguide-hw-section">
        <h3>${escapeHtml(t('cb.group.hw_context'))}</h3>
        <p class="bguide-hw-note">${escapeHtml(t('bguide.hwContextNote'))}</p>
        <div class="bguide-ov-grid">${hwContext.map((s) => renderOverviewCard(s, ctx, null)).join('')}</div>
      </div>`
    : '';

  bodyEl.innerHTML = `${filterBarHtml}${sectionsHtml}${hwSectionHtml}`;

  bodyEl.querySelectorAll<HTMLElement>('[data-pguide-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTierFilter = (btn.dataset.pguideTier as TierFilter) || 'all';
      openBlocksOverview();
    });
  });
  bodyEl.querySelectorAll<HTMLElement>('[data-pguide-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeGroupMode = (btn.dataset.pguideGroup as GroupMode) || 'category';
      openBlocksOverview();
    });
  });
  bodyEl.querySelectorAll<HTMLElement>('[data-bguide-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.bguideOpen;
      if (target) openBlockInfo(target);
    });
  });

  openDialog(modal, bodyEl);
}

export function openBlockInfo(type: string): void {
  const spec = getPatternSpec(type);
  if (!spec) {
    openBlocksOverview();
    return;
  }

  state.openBlockInfo = spec.id;
  const modal = el('#blockInfoModal');
  const bodyEl = el('#blockModalBody');
  if (!modal || !bodyEl) return;

  const ctx = buildPatternEvalContextFromState();
  const isPython = ctx.language === 'python';
  const available = listAvailablePatterns(ctx);
  const activeBlocks = state.codeBlocks || [];
  const cnt = activeBlocks.filter((b) => b.type === spec.id).length;
  const maxed = cnt >= spec.maxInstances;
  const ram = spec.estimateSram(resolveDefaultPatternConfig(spec, ctx, cnt), ctx);
  const snippet = getPatternGuideSnippet(spec.id);

  const iconEl = el('#blockModalIcon');
  const titleEl = el('#blockModalTitle');
  const subEl = el('#blockModalSub');
  const badgesEl = el('#blockModalBadges');
  if (iconEl) iconEl.textContent = spec.icon;
  if (titleEl) titleEl.textContent = t(`cb.${spec.id}.name`);
  if (subEl) subEl.textContent = t(`cb.${spec.id}.desc`);

  if (badgesEl) {
    badgesEl.innerHTML = [
      `<span class="badge badge-i2c">${escapeHtml(t(`cb.group.${spec.category}`))}</span>`,
      `<span class="badge bguide-tier-badge is-${spec.tier.toLowerCase()}">${escapeHtml(t(`bguide.tier.${spec.tier}`))}</span>`,
      `<span class="badge">${ram > 0 ? `~${ram} B SRAM` : '0 B SRAM'}</span>`,
      `<span class="badge badge-pwm">${escapeHtml(getProfileBadgeLabel(ctx))}</span>`,
      `<span class="badge">${escapeHtml(t('bguide.badgeNonBlocking'))}</span>`,
      spec.maxInstances > 1 ? `<span class="badge">Max ${spec.maxInstances}×</span>` : ''
    ]
      .filter(Boolean)
      .join('');
  }

  const howText = t(`cb.${spec.id}.how`);
  const whyText = t(`cb.${spec.id}.why`);
  const uses = splitI18nList(`cb.${spec.id}.uses`);
  const tips = splitI18nList(`cb.${spec.id}.tips`);

  const badCode = isPython ? snippet.antiPattern.pyBad : snippet.antiPattern.cppBad;
  const goodCode = isPython ? snippet.antiPattern.pyGood : snippet.antiPattern.cppGood;
  const previewCode = isPython ? snippet.python : snippet.cpp;
  const pyMemNote =
    isPython && snippet.hasPythonMemoryNote && t(`cb.${spec.id}.pyNote`) !== `cb.${spec.id}.pyNote`
      ? `<p class="bguide-mem-note">ℹ️ ${escapeHtml(t(`cb.${spec.id}.pyNote`))}</p>`
      : '';

  const usesHtml = uses.length
    ? `<div class="info-ideas">${uses.map((u) => `<span class="info-idea-chip">💡 ${escapeHtml(u)}</span>`).join('')}</div>`
    : '';
  const tipsHtml = tips.length
    ? `<ul class="info-tip-list">${tips.map((tp) => `<li>${escapeHtml(tp)}</li>`).join('')}</ul>`
    : '';

  bodyEl.innerHTML = `
    <div class="bguide-diagram-wrap">
      ${renderPatternDiagramSvg(spec.id, spec.color, isLightTheme())}
    </div>
    <div class="info-section">
      <h3>${escapeHtml(t('bguide.secHow'))}</h3>
      <p>${escapeHtml(howText !== `cb.${spec.id}.how` ? howText : t(`cb.${spec.id}.desc`))}</p>
    </div>
    <div class="info-section">
      <h3>${escapeHtml(t('bguide.secAntiPattern'))}</h3>
      <div class="bguide-anti-grid">
        <div class="bguide-anti-box is-bad">
          <div class="bguide-anti-head">❌ ${escapeHtml(t('bguide.antiBad'))}</div>
          <pre class="code-block bguide-code"><code>${highlightForLang(badCode, isPython)}</code></pre>
        </div>
        <div class="bguide-anti-box is-good">
          <div class="bguide-anti-head">✅ ${escapeHtml(t('bguide.antiGood'))}</div>
          <pre class="code-block bguide-code"><code>${highlightForLang(goodCode, isPython)}</code></pre>
        </div>
      </div>
      ${whyText !== `cb.${spec.id}.why` ? `<p class="bguide-why-note">${escapeHtml(whyText)}</p>` : ''}
    </div>
    <div class="info-section">
      <h3>${escapeHtml(t('bguide.secPattern'))} (${escapeHtml(isPython ? 'MicroPython' : 'C/C++')})</h3>
      <pre class="code-block bguide-code"><code>${highlightForLang(previewCode, isPython)}</code></pre>
      ${pyMemNote}
    </div>
    ${usesHtml ? `<div class="info-section"><h3>${escapeHtml(t('bguide.secUses'))}</h3>${usesHtml}</div>` : ''}
    ${tipsHtml ? `<div class="info-section"><h3>${escapeHtml(t('bguide.secTips'))}</h3>${tipsHtml}</div>` : ''}`;

  el('#btnBlockBackOverview')?.classList.remove('hidden');
  el('#blockNavGroup')?.classList.remove('hidden');

  const navList = available.length ? available : [spec];
  const idx = Math.max(0, navList.findIndex((b) => b.id === spec.id));
  const prevDef = navList[(idx - 1 + navList.length) % navList.length];
  const nextDef = navList[(idx + 1) % navList.length];

  const prevBtn = el('#btnBlockPrev');
  const nextBtn = el('#btnBlockNext');
  if (prevBtn) { prevBtn.dataset.target = prevDef.id; prevBtn.title = t(`cb.${prevDef.id}.name`); }
  if (nextBtn) { nextBtn.dataset.target = nextDef.id; nextBtn.title = t(`cb.${nextDef.id}.name`); }

  const removeBtn = el('#btnBlockModalRemove') as HTMLButtonElement | null;
  if (removeBtn) {
    removeBtn.classList.toggle('hidden', cnt === 0);
    removeBtn.dataset.blockType = spec.id;
    removeBtn.textContent = `✕ ${t('inspector.remove')}`;
  }

  const addBtn = el('#btnBlockModalAdd') as HTMLButtonElement | null;
  if (addBtn) {
    addBtn.classList.remove('hidden');
    addBtn.dataset.blockType = spec.id;
    addBtn.disabled = maxed;
    addBtn.textContent = maxed
      ? t('bguide.btnAdded', { cnt, max: spec.maxInstances })
      : cnt
        ? t('bguide.btnAddAnother', { cnt, max: spec.maxInstances })
        : t('bguide.btnAdd');
  }

  openDialog(modal, bodyEl);
}

export function refreshOpenBlockInfo(): void {
  if (!state.openBlockInfo || el('#blockInfoModal')?.classList.contains('hidden')) return;
  if (state.openBlockInfo === '__overview__') openBlocksOverview();
  else openBlockInfo(state.openBlockInfo);
}

export function bindBlockGuideEvents(): void {
  el('#btnCloseBlockModal')?.addEventListener('click', closeBlockInfoModal);
  const modal = el('#blockInfoModal');
  modal?.addEventListener('click', (e: MouseEvent) => { if (e.target === modal) closeBlockInfoModal(); });
  el('#btnBlockBackOverview')?.addEventListener('click', openBlocksOverview);
  el('#btnBlockPrev')?.addEventListener('click', () => { const tgt = el('#btnBlockPrev')?.dataset.target; if (tgt) openBlockInfo(tgt); });
  el('#btnBlockNext')?.addEventListener('click', () => { const tgt = el('#btnBlockNext')?.dataset.target; if (tgt) openBlockInfo(tgt); });
  el('#btnBlockModalRemove')?.addEventListener('click', () => {
    const btype = el('#btnBlockModalRemove')?.dataset.blockType as PatternId | undefined;
    if (!btype) return;
    const match = [...(state.codeBlocks || [])].reverse().find((b) => b.type === btype);
    if (match) { removeCodeBlock(match.blockId); openBlockInfo(btype); }
  });
  el('#btnBlockModalAdd')?.addEventListener('click', () => {
    const btype = el('#btnBlockModalAdd')?.dataset.blockType;
    if (!btype) return;
    addCodeBlock(btype);
    closeBlockInfoModal();
  });
}
