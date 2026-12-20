// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings › Display: colour theme & language (#67) and independent interface / code-monitor text sizes (#65)
import { escapeHtml } from '../../../core/html';
import { getAvailableLocales, getLocale, getLocaleDef, setLocaleAsync, t } from '../../../i18n/index';
import { appBus } from '../../../store/bus';
import { uiSessionStore } from '../../../store/ui-session';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  UI_SCALE_FACTORS,
  detectMatchingUiScalePreset,
  normalizeFontScale,
  settingsStore,
  type UiScalePreset,
  type UserSettingsState
} from '../../../store/settings';

type FontScaleKind = 'ui' | 'code';

interface UiScaleOptionMeta {
  id: UiScalePreset;
  labelKey: string;
}

const UI_SCALE_OPTIONS: ReadonlyArray<UiScaleOptionMeta> = [
  { id: 'compact', labelKey: 'settings.uiScaleCompact' },
  { id: 'normal',  labelKey: 'settings.uiScaleNormal' },
  { id: 'large',   labelKey: 'settings.uiScaleLarge' }
];

const MIN_PCT = Math.round(FONT_SCALE_MIN * 100);
const MAX_PCT = Math.round(FONT_SCALE_MAX * 100);
const STEP_PCT = Math.round(FONT_SCALE_STEP * 100);

function renderFontScaleRowHtml(kind: FontScaleKind, labelKey: string, descKey: string, value: number): string {
  const norm = normalizeFontScale(value);
  const pct = Math.round(norm * 100);
  const matched = detectMatchingUiScalePreset(norm);
  const presetsHtml = UI_SCALE_OPTIONS.map((opt) => {
    const active = matched === opt.id;
    const optPct = Math.round(UI_SCALE_FACTORS[opt.id] * 100);
    return `
      <button type="button"
              class="settings-scale-btn ${active ? 'active' : ''}"
              data-scale-kind="${kind}"
              data-scale-preset="${opt.id}"
              aria-pressed="${String(active)}">
        <span>${escapeHtml(t(opt.labelKey))}</span>
        <span class="settings-scale-pct">${optPct}%</span>
      </button>`;
  }).join('');

  return `
    <div class="settings-row settings-row-scale" data-scale-row="${kind}">
      <div class="settings-scale-top">
        <div class="settings-row-info">
          <div class="settings-row-title"><span>${escapeHtml(t(labelKey))}</span></div>
          <div class="settings-row-desc">${escapeHtml(t(descKey))}</div>
        </div>
        <div class="settings-scale-group" role="group" aria-label="${escapeHtml(t(labelKey))}">
          ${presetsHtml}
        </div>
      </div>
      <div class="settings-scale-slider-row">
        <button type="button"
                class="settings-scale-step"
                data-scale-kind="${kind}"
                data-scale-delta="-1"
                title="${escapeHtml(t('settings.scaleDecTitle'))}"
                aria-label="${escapeHtml(t('settings.scaleDecTitle'))}"
                ${pct <= MIN_PCT ? 'disabled' : ''}>A−</button>
        <input type="range"
               class="settings-scale-range"
               data-scale-slider="${kind}"
               min="${MIN_PCT}"
               max="${MAX_PCT}"
               step="${STEP_PCT}"
               value="${pct}"
               aria-label="${escapeHtml(t(labelKey))}" />
        <button type="button"
                class="settings-scale-step"
                data-scale-kind="${kind}"
                data-scale-delta="1"
                title="${escapeHtml(t('settings.scaleIncTitle'))}"
                aria-label="${escapeHtml(t('settings.scaleIncTitle'))}"
                ${pct >= MAX_PCT ? 'disabled' : ''}>A+</button>
        <output class="settings-scale-readout" data-scale-readout="${kind}">${pct}%</output>
      </div>
    </div>`;
}

function syncScaleRowDom(body: HTMLElement, kind: FontScaleKind, scale: number): void {
  const row = body.querySelector<HTMLElement>(`[data-scale-row="${kind}"]`);
  if (!row) return;
  const norm = normalizeFontScale(scale);
  const pct = Math.round(norm * 100);
  const matched = detectMatchingUiScalePreset(norm);

  const slider = row.querySelector<HTMLInputElement>(`[data-scale-slider="${kind}"]`);
  if (slider && slider.value !== String(pct)) slider.value = String(pct);

  const out = row.querySelector<HTMLElement>(`[data-scale-readout="${kind}"]`);
  if (out) out.textContent = `${pct}%`;

  row.querySelectorAll<HTMLButtonElement>(`[data-scale-preset]`).forEach((btn) => {
    const active = btn.dataset.scalePreset === matched;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const decBtn = row.querySelector<HTMLButtonElement>('[data-scale-delta="-1"]');
  const incBtn = row.querySelector<HTMLButtonElement>('[data-scale-delta="1"]');
  if (decBtn) decBtn.disabled = pct <= MIN_PCT;
  if (incBtn) incBtn.disabled = pct >= MAX_PCT;
}

type ThemeId = 'dark' | 'light';

const THEME_OPTIONS: ReadonlyArray<{ id: ThemeId; icon: string; labelKey: string }> = [
  { id: 'dark',  icon: '☾', labelKey: 'settings.themeDark' },
  { id: 'light', icon: '☀', labelKey: 'settings.themeLight' }
];

function renderChoiceRowHtml(labelKey: string, descKey: string, buttonsHtml: string): string {
  return `
    <div class="settings-row settings-row-scale">
      <div class="settings-scale-top">
        <div class="settings-row-info">
          <div class="settings-row-title"><span>${escapeHtml(t(labelKey))}</span></div>
          <div class="settings-row-desc">${escapeHtml(t(descKey))}</div>
        </div>
        <div class="settings-scale-group" role="group" aria-label="${escapeHtml(t(labelKey))}">
          ${buttonsHtml}
        </div>
      </div>
    </div>`;
}

function renderAppearanceGroupHtml(): string {
  const theme = uiSessionStore.get().theme;
  const themeBtns = THEME_OPTIONS.map((opt) => {
    const active = theme === opt.id;
    return `
      <button type="button" class="settings-scale-btn ${active ? 'active' : ''}" data-settings-theme="${opt.id}" aria-pressed="${String(active)}">
        <span aria-hidden="true">${opt.icon}</span><span>${escapeHtml(t(opt.labelKey))}</span>
      </button>`;
  }).join('');

  const current = getLocale();
  const langBtns = getAvailableLocales().map((loc) => {
    const active = loc.code === current;
    return `
      <button type="button" class="settings-scale-btn ${active ? 'active' : ''}" data-settings-lang="${escapeHtml(loc.code)}" aria-pressed="${String(active)}" lang="${escapeHtml(loc.code)}">
        <span>${escapeHtml(loc.nativeName)}</span><span class="settings-scale-pct">${escapeHtml(loc.label)}</span>
      </button>`;
  }).join('');

  return `
    <section class="settings-group">
      <h3 class="settings-group-title">${escapeHtml(t('settings.groupAppearance'))}</h3>
      <div class="settings-group-list">
        ${renderChoiceRowHtml('settings.themeLabel', 'settings.themeDesc', themeBtns)}
        ${renderChoiceRowHtml('settings.langLabel', 'settings.langDesc', langBtns)}
      </div>
    </section>`;
}

function isDefaultTextSize(cur: Readonly<UserSettingsState>): boolean {
  return cur.uiFontScale === DEFAULT_FONT_SCALE && cur.codeFontScale === DEFAULT_FONT_SCALE;
}

function syncResetTextSizesButton(body: HTMLElement): void {
  const btn = body.querySelector<HTMLButtonElement>('#btnSettingsResetTextSizes');
  if (btn) btn.disabled = isDefaultTextSize(settingsStore.get());
}

function syncThemeButtons(body: HTMLElement): void {
  const theme = uiSessionStore.get().theme;
  body.querySelectorAll<HTMLButtonElement>('[data-settings-theme]').forEach((btn) => {
    const active = btn.dataset.settingsTheme === theme;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

export function renderDisplaySectionHtml(cur: Readonly<UserSettingsState>): string {
  return `
    ${renderAppearanceGroupHtml()}
    <section class="settings-group">
      <h3 class="settings-group-title">${escapeHtml(t('settings.groupDisplay'))}</h3>
      <div class="settings-group-list">
        ${renderFontScaleRowHtml('ui', 'settings.uiScaleLabel', 'settings.uiScaleDesc', cur.uiFontScale)}
        ${renderFontScaleRowHtml('code', 'settings.codeScaleLabel', 'settings.codeScaleDesc', cur.codeFontScale)}
      </div>
    </section>
    <div class="settings-section-foot">
      <button type="button" id="btnSettingsResetTextSizes" class="btn btn-ghost btn-sm" ${isDefaultTextSize(cur) ? 'disabled' : ''}>↺ ${escapeHtml(t('settings.resetTextSizesBtn'))}</button>
    </div>`;
}

/** Text-size controls update the DOM in place (no full re-render), so slider drags stay smooth. */
export function bindDisplaySection(body: HTMLElement): void {
  // Theme goes through the app bus so top bar and Settings share one code path (wire re-render, toast)
  body.querySelectorAll<HTMLButtonElement>('[data-settings-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.settingsTheme;
      if (theme !== 'dark' && theme !== 'light') return;
      appBus.emit('ui:setTheme', { theme });
      syncThemeButtons(body);
    });
  });

  // A successful locale switch notifies onLocaleChange listeners, which re-render the open modal in the new language
  body.querySelectorAll<HTMLButtonElement>('[data-settings-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.settingsLang;
      if (!code || code === getLocale()) return;
      void setLocaleAsync(code).then((ok) => {
        if (ok) appBus.emit('ui:toast', { msg: t('toast.langSwitched', { name: getLocaleDef(code).nativeName }) });
      });
    });
  });

  const applyScale = (kind: FontScaleKind, nextScale: number, persist: boolean): void => {
    const norm = normalizeFontScale(nextScale);
    if (kind === 'ui') settingsStore.setUiFontScale(norm, persist);
    else settingsStore.setCodeFontScale(norm, persist);
    syncScaleRowDom(body, kind, norm);
    syncResetTextSizesButton(body);
  };

  body.querySelector<HTMLButtonElement>('#btnSettingsResetTextSizes')?.addEventListener('click', () => {
    applyScale('ui', DEFAULT_FONT_SCALE, true);
    applyScale('code', DEFAULT_FONT_SCALE, true);
  });

  body.querySelectorAll<HTMLButtonElement>('[data-scale-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.scaleKind === 'code' ? 'code' : 'ui';
      const p = btn.dataset.scalePreset;
      if (p === 'compact' || p === 'normal' || p === 'large') {
        applyScale(kind, UI_SCALE_FACTORS[p], true);
      }
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-scale-delta]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.scaleKind === 'code' ? 'code' : 'ui';
      const delta = Number(btn.dataset.scaleDelta || 0);
      const current = kind === 'ui' ? settingsStore.getUiFontScale() : settingsStore.getCodeFontScale();
      applyScale(kind, current + delta * FONT_SCALE_STEP, true);
    });
  });

  body.querySelectorAll<HTMLInputElement>('[data-scale-slider]').forEach((slider) => {
    const kind: FontScaleKind = slider.dataset.scaleSlider === 'code' ? 'code' : 'ui';
    slider.addEventListener('input', () => {
      applyScale(kind, Number(slider.value) / 100, false);
    });
    slider.addEventListener('change', () => {
      applyScale(kind, Number(slider.value) / 100, true);
    });
  });
}
