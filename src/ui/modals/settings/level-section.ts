// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings › Experience Level: preset cards, "Based on … · n changes · Restore" and the Customize switches with per-preset icon dots (#65, #66)
import { escapeHtml } from '../../../core/html';
import { t } from '../../../i18n/index';
import {
  DEFAULT_SKILL_PRESET,
  SKILL_PRESETS,
  diffFromPreset,
  settingsStore,
  type FeatureKey,
  type NamedSkillPreset,
  type UserSettingsState
} from '../../../store/settings';

interface PresetCardMeta {
  id: NamedSkillPreset;
  icon: string;
  titleKey: string;
  descKey: string;
}

interface FeatureRowMeta {
  key: FeatureKey;
  labelKey: string;
  descKey: string;
}

interface FeatureGroupMeta {
  titleKey: string;
  items: FeatureRowMeta[];
}

const PRESET_CARDS: ReadonlyArray<PresetCardMeta> = [
  { id: 'beginner',     icon: '🌱', titleKey: 'settings.presetBeginner',     descKey: 'settings.presetBeginnerDesc' },
  { id: 'intermediate', icon: '🔧', titleKey: 'settings.presetIntermediate', descKey: 'settings.presetIntermediateDesc' },
  { id: 'professional', icon: '🚀', titleKey: 'settings.presetPro',          descKey: 'settings.presetProDesc' }
];

/** Switches grouped by the workspace they affect (`docs/archive/SETTINGS_CONCEPT.md` §3). */
export const FEATURE_GROUPS: ReadonlyArray<FeatureGroupMeta> = [
  {
    titleKey: 'settings.groupHardware',
    items: [
      { key: 'optionalPins',      labelKey: 'settings.featOptionalPins',     descKey: 'settings.featOptionalPinsDesc' },
      { key: 'powerRailSwitch',   labelKey: 'settings.featPowerRail',        descKey: 'settings.featPowerRailDesc' },
      { key: 'i2cAddressSwitch',  labelKey: 'settings.featI2cAddr',          descKey: 'settings.featI2cAddrDesc' },
      { key: 'advancedWireTools', labelKey: 'settings.featWireTools',        descKey: 'settings.featWireToolsDesc' },
      { key: 'discreteCircuits',  labelKey: 'settings.featDiscreteCircuits', descKey: 'settings.featDiscreteCircuitsDesc' },
      { key: 'powerSources',      labelKey: 'settings.featPowerSources',     descKey: 'settings.featPowerSourcesDesc' }
    ]
  },
  {
    titleKey: 'settings.groupCode',
    items: [
      { key: 'codeBlocks',        labelKey: 'settings.featCodeBlocks',       descKey: 'settings.featCodeBlocksDesc' },
      { key: 'apiBrowser',        labelKey: 'settings.featApiBrowser',       descKey: 'settings.featApiBrowserDesc' },
      { key: 'codeProfiles',      labelKey: 'settings.featCodeProfiles',     descKey: 'settings.featCodeProfilesDesc' }
    ]
  },
  {
    titleKey: 'settings.groupDevice',
    items: [
      { key: 'deviceWorkspace',   labelKey: 'settings.featDeviceWs',         descKey: 'settings.featDeviceWsDesc' },
      { key: 'plotterFft',        labelKey: 'settings.featPlotterFft',       descKey: 'settings.featPlotterFftDesc' }
    ]
  },
  {
    titleKey: 'settings.groupShield',
    items: [
      { key: 'shieldWorkspace',   labelKey: 'settings.featShieldWs',         descKey: 'settings.featShieldWsDesc' }
    ]
  },
  {
    titleKey: 'settings.groupPreview',
    items: [
      { key: 'previewWorkspaces', labelKey: 'settings.featPreviewWs',        descKey: 'settings.featPreviewWsDesc' }
    ]
  }
];

/** `null` = automatic (open while the user has overrides); otherwise the user's last toggle this session. */
let customizeOpen: boolean | null = null;

/** Restores the automatic Customize state (unit tests). */
export function resetLevelSectionUiState(): void {
  customizeOpen = null;
}

function presetTitle(id: NamedSkillPreset): string {
  const card = PRESET_CARDS.find((c) => c.id === id);
  return card ? t(card.titleKey) : id;
}

function renderLevelDotsHtml(key: FeatureKey): string {
  const onIn = PRESET_CARDS.filter((c) => SKILL_PRESETS[c.id][key]);
  const label = t('settings.levelOnIn', { levels: onIn.map((c) => t(c.titleKey)).join(', ') });
  const dots = PRESET_CARDS.map((c) => {
    const on = SKILL_PRESETS[c.id][key];
    return `<span class="settings-lvl-dot${on ? ' is-on' : ''}" data-lvl="${c.id}">${c.icon}</span>`;
  }).join('');
  return `<span class="settings-lvl-dots" role="img" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${dots}</span>`;
}

function renderFeatureGroupsHtml(cur: Readonly<UserSettingsState>, overrides: ReadonlySet<FeatureKey>): string {
  return FEATURE_GROUPS.map((grp) => {
    const rows = grp.items.map((item) => {
      const on = cur.features[item.key];
      const changed = overrides.has(item.key);
      const changedHtml = changed
        ? `<span class="settings-override-tag">${escapeHtml(t('settings.overrideTag'))}</span>`
        : '';
      return `
        <div class="settings-row ${changed ? 'is-override' : ''}" data-feature-row="${item.key}">
          <div class="settings-row-info">
            <div class="settings-row-title">
              <span>${escapeHtml(t(item.labelKey))}</span>
              ${changedHtml}
            </div>
            <div class="settings-row-desc">${escapeHtml(t(item.descKey))}</div>
          </div>
          ${renderLevelDotsHtml(item.key)}
          <button type="button"
                  class="settings-switch ${on ? 'is-on' : ''}"
                  role="switch"
                  aria-checked="${String(on)}"
                  aria-label="${escapeHtml(t(item.labelKey))}"
                  data-settings-feature="${item.key}">
            <span class="settings-switch-thumb" aria-hidden="true"></span>
          </button>
        </div>`;
    }).join('');
    return `
      <section class="settings-group">
        <h3 class="settings-group-title">${escapeHtml(t(grp.titleKey))}</h3>
        <div class="settings-group-list">${rows}</div>
      </section>`;
  }).join('');
}

export function renderLevelSectionHtml(cur: Readonly<UserSettingsState>): string {
  const overrides = diffFromPreset(cur.basePreset, cur.features);
  const overrideSet = new Set(overrides);

  const presetsHtml = PRESET_CARDS.map((p) => {
    const isBase = cur.basePreset === p.id;
    const mark = isBase
      ? (overrides.length > 0
          ? `<span class="sp-card-mod" aria-hidden="true">+${overrides.length}</span>`
          : '<span class="sp-card-check" aria-hidden="true">✓</span>')
      : '';
    return `
      <button type="button"
              class="settings-preset-card ${isBase ? 'active' : ''} ${isBase && overrides.length > 0 ? 'is-modified' : ''}"
              data-settings-preset="${p.id}"
              aria-pressed="${String(isBase)}">
        <div class="sp-card-top">
          <span class="sp-card-ico" aria-hidden="true">${p.icon}</span>
          <strong>${escapeHtml(t(p.titleKey))}</strong>
          ${mark}
        </div>
        <span class="sp-card-desc">${escapeHtml(t(p.descKey))}</span>
      </button>`;
  }).join('');

  const baseName = presetTitle(cur.basePreset);
  const baseRowHtml = overrides.length > 0
    ? `
      <div class="settings-base-row" role="status">
        <span class="settings-base-txt">${escapeHtml(t(overrides.length === 1 ? 'settings.basedOnOne' : 'settings.basedOnMany', { preset: baseName, count: overrides.length }))}</span>
        <button type="button" id="btnSettingsRestoreBase" class="btn btn-ghost btn-sm">↺ ${escapeHtml(t('settings.restoreBase', { preset: baseName }))}</button>
      </div>`
    : '';

  const open = customizeOpen ?? overrides.length > 0;
  return `
    <div class="settings-section-head">
      <span>${escapeHtml(t('settings.presetsHeading'))}</span>
    </div>
    <div class="settings-preset-grid" role="group" aria-label="${escapeHtml(t('settings.presetsHeading'))}">
      ${presetsHtml}
    </div>
    ${baseRowHtml}
    <details class="settings-customize" id="settingsCustomize" ${open ? 'open' : ''}>
      <summary class="settings-customize-summary">${escapeHtml(t('settings.customizeSummary'))}</summary>
      <p class="settings-customize-hint">${escapeHtml(t('settings.customizeHint'))}</p>
      <div class="settings-groups-wrap">
        ${renderFeatureGroupsHtml(cur, overrideSet)}
      </div>
    </details>
    <div class="settings-section-foot">
      <button type="button" id="btnSettingsResetLevel" class="btn btn-ghost btn-sm" ${cur.basePreset === DEFAULT_SKILL_PRESET && overrides.length === 0 ? 'disabled' : ''}>↺ ${escapeHtml(t('settings.resetLevelBtn', { preset: presetTitle(DEFAULT_SKILL_PRESET) }))}</button>
    </div>`;
}

/**
 * Re-renders and keeps the toggled row at the same screen position with its switch focused: the full re-render
 * resets the panel scroll and the "Based on …" row can appear or vanish above, which otherwise moves a different
 * switch under the pointer so the next click toggles the wrong feature.
 */
function rerenderKeepingRow(body: HTMLElement, key: FeatureKey, rerender: () => void): void {
  const rowSel = `[data-feature-row="${key}"]`;
  const before = body.querySelector<HTMLElement>(rowSel)?.getBoundingClientRect().top;
  rerender();
  const row = body.querySelector<HTMLElement>(rowSel);
  const scroller = body.querySelector<HTMLElement>('.settings-panels');
  if (!row) return;
  if (before !== undefined && scroller) scroller.scrollTop += row.getBoundingClientRect().top - before;
  row.querySelector<HTMLButtonElement>('[data-settings-feature]')?.focus({ preventScroll: true });
}

export function bindLevelSection(body: HTMLElement, rerender: () => void): void {
  body.querySelectorAll<HTMLButtonElement>('[data-settings-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.settingsPreset;
      if (p === 'beginner' || p === 'intermediate' || p === 'professional') {
        settingsStore.applyPreset(p);
        rerender();
      }
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-settings-feature]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.settingsFeature as FeatureKey | undefined;
      if (!k) return;
      customizeOpen = true;
      settingsStore.setFeature(k, !settingsStore.getFeature(k));
      rerenderKeepingRow(body, k, rerender);
    });
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsResetLevel')?.addEventListener('click', () => {
    settingsStore.applyPreset(DEFAULT_SKILL_PRESET);
    rerender();
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsRestoreBase')?.addEventListener('click', () => {
    settingsStore.restoreBasePreset();
    rerender();
  });

  const details = body.querySelector<HTMLDetailsElement>('#settingsCustomize');
  details?.addEventListener('toggle', () => {
    customizeOpen = details.open;
  });
}
