// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Isolated Settings Panel for the Optional AI Assistant (Mounts into Generic #settingsExtensionSlots)
import { escapeHtml } from '../../core/html';
import { t } from '../../i18n/index';
import { aiStore } from './ai-store';
import { probeAiServer } from './http-client';
import type { AiProbeResult } from './types';

interface ProbeUiState {
  profileId: string;
  loading: boolean;
  result?: AiProbeResult;
}

let probeState: ProbeUiState | null = null;
let formError: string | null = null;
let discoveredModels: string[] = [];

function renderProbeHtml(profileId: string): string {
  if (!probeState || probeState.profileId !== profileId) return '';
  if (probeState.loading) {
    return `<div class="settings-srv-probe is-loading">${escapeHtml(t('ai.testing'))}</div>`;
  }
  const r = probeState.result;
  if (!r) return '';
  if (r.online) {
    const latency = r.latencyMs !== undefined ? `${r.latencyMs} ms` : '—';
    const count = r.models.length;
    return `
      <div class="settings-srv-probe is-ok" role="status">
        <strong>● ${escapeHtml(t('ai.online'))} (${escapeHtml(latency)})</strong>
        <span>${escapeHtml(t('ai.modelsFound', { count: String(count) }))}</span>
      </div>`;
  }
  const errMsg = r.authError ? t('ai.errAuth') : (r.error || t('ai.errNetwork'));
  return `
    <div class="settings-srv-probe is-err" role="status">
      <strong>○ ${escapeHtml(t('ai.offline'))}</strong>
      <span>${escapeHtml(errMsg)}</span>
    </div>`;
}

export function renderAiSettingsPanel(slotContainer: HTMLElement): void {
  const snap = aiStore.get();
  const pending = aiStore.getPendingUrlConfig();

  const pendingHtml = pending
    ? `
      <div class="settings-srv-pending" role="alert">
        <div class="settings-srv-pending-txt">
          <strong>${escapeHtml(t('ai.urlPendingTitle'))}</strong>
          <code class="ai-srv-link">${escapeHtml(pending.baseUrl)}${pending.model ? ` · ${escapeHtml(pending.model)}` : ''}</code>
        </div>
        <div class="settings-srv-pending-actions">
          <button type="button" id="btnAiConfirmUrl" class="btn btn-primary btn-sm">${escapeHtml(t('ai.urlAccept'))}</button>
          <button type="button" id="btnAiDismissUrl" class="btn btn-ghost btn-sm">${escapeHtml(t('ai.urlDismiss'))}</button>
        </div>
      </div>`
    : '';

  const profilesHtml = snap.profiles.length
    ? snap.profiles
        .map((p) => {
          const active = snap.activeProfileId === p.id;
          return `
            <div class="settings-srv-row ${active ? 'is-active' : ''}">
              <div class="settings-srv-main">
                <label class="settings-srv-pick">
                  <input type="radio" name="aiServerActive" value="${escapeHtml(p.id)}" data-ai-select="${escapeHtml(p.id)}" ${active ? 'checked' : ''} />
                  <span class="settings-srv-meta">
                    <span class="settings-srv-name ai-srv-name">${escapeHtml(p.label)} ${p.model ? `<span class="ai-pill" title="${escapeHtml(p.model)}">${escapeHtml(p.model)}</span>` : ''}</span>
                    <code class="settings-srv-url">${escapeHtml(p.baseUrl)}</code>
                  </span>
                </label>
                <div class="settings-srv-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-ai-test="${escapeHtml(p.id)}">${escapeHtml(t('ai.testBtn'))}</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-ai-remove="${escapeHtml(p.id)}" title="${escapeHtml(t('ai.removeBtn'))}">✕</button>
                </div>
              </div>
              ${renderProbeHtml(p.id)}
            </div>`;
        })
        .join('')
    : `<div class="settings-srv-row"><span class="settings-row-desc">${escapeHtml(t('ai.noProfiles'))}</span></div>`;

  const datalistHtml = discoveredModels.length
    ? `<datalist id="aiDiscoveredModels">${discoveredModels.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('')}</datalist>`
    : '';

  const tokenStatus = snap.hasToken
    ? (snap.rememberToken ? t('ai.tokenSavedLocal') : t('ai.tokenSavedSession'))
    : t('ai.tokenNotSet');

  const errHtml = formError ? `<div class="settings-srv-form-err" role="alert">${escapeHtml(formError)}</div>` : '';

  slotContainer.innerHTML = `
    <section class="settings-group">
      <div class="ai-settings-head-row">
        <h3 class="settings-group-title">${escapeHtml(t('ai.settingsTitle'))} <span class="settings-tag is-beta">${escapeHtml(t('ai.optionalTag'))}</span></h3>
        <button type="button" id="btnAiEnableToggle" class="settings-switch ${snap.enabled ? 'is-on' : ''}" role="switch" aria-checked="${snap.enabled}">
          <span class="settings-switch-thumb"></span>
        </button>
      </div>
      <p class="settings-compiler-sub">${escapeHtml(t('ai.settingsDesc'))}</p>
      ${pendingHtml}
      <div class="settings-group-list">${profilesHtml}</div>

      <div class="ai-token-box">
        <div class="ai-token-head">
          <strong>${escapeHtml(t('ai.tokenHeading'))}</strong>
          <span class="ai-token-status ${snap.hasToken ? 'is-ok' : ''}">${escapeHtml(tokenStatus)}</span>
        </div>
        <div class="ai-token-row">
          <input id="aiTokenInput" type="password" class="settings-input" placeholder="${escapeHtml(t('ai.tokenPlaceholder'))}" value="${escapeHtml(aiStore.getToken())}" autocomplete="off" />
          <button type="button" id="btnAiSaveToken" class="btn btn-ghost btn-sm">${escapeHtml(t('ai.tokenSaveBtn'))}</button>
          <button type="button" id="btnAiClearToken" class="btn btn-ghost btn-sm" ${snap.hasToken ? '' : 'disabled'}>${escapeHtml(t('ai.tokenClearBtn'))}</button>
        </div>
        <label class="ai-remember-label">
          <input id="aiRememberToken" type="checkbox" ${snap.rememberToken ? 'checked' : ''} />
          <span>${escapeHtml(t('ai.tokenRememberLabel'))}</span>
        </label>
      </div>

      <form id="aiAddProfileForm" class="settings-srv-form" autocomplete="off">
        <div class="settings-row-title">${escapeHtml(t('ai.addProfileTitle'))}</div>
        <div class="settings-srv-form-grid">
          <input id="aiProfLabel" type="text" class="settings-input" placeholder="${escapeHtml(t('ai.labelPlaceholder'))}" maxlength="48" />
          <input id="aiProfUrl" type="text" class="settings-input" placeholder="https://host/api or /ai-api/local-llm" required />
          <input id="aiProfModel" type="text" class="settings-input" list="aiDiscoveredModels" placeholder="${escapeHtml(t('ai.modelPlaceholder'))}" required />
          <button type="submit" class="btn btn-primary btn-sm">+ ${escapeHtml(t('ai.addProfileBtn'))}</button>
        </div>
        ${datalistHtml}
        ${errHtml}
        <div class="settings-srv-privacy">${escapeHtml(t('ai.privacyNote'))}</div>
      </form>
    </section>`;

  const rerender = () => renderAiSettingsPanel(slotContainer);

  slotContainer.querySelector<HTMLButtonElement>('#btnAiEnableToggle')?.addEventListener('click', () => {
    aiStore.setEnabled(!aiStore.get().enabled);
    rerender();
  });

  slotContainer.querySelector<HTMLButtonElement>('#btnAiConfirmUrl')?.addEventListener('click', () => {
    aiStore.confirmPendingUrlConfig();
    rerender();
  });

  slotContainer.querySelector<HTMLButtonElement>('#btnAiDismissUrl')?.addEventListener('click', () => {
    aiStore.dismissPendingUrlConfig();
    rerender();
  });

  slotContainer.querySelectorAll<HTMLInputElement>('[data-ai-select]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const id = radio.dataset.aiSelect || null;
      aiStore.setActiveProfile(id);
      if (id) aiStore.setEnabled(true);
      rerender();
    });
  });

  slotContainer.querySelectorAll<HTMLButtonElement>('[data-ai-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.aiRemove;
      if (!id) return;
      if (probeState?.profileId === id) probeState = null;
      aiStore.removeProfile(id);
      rerender();
    });
  });

  slotContainer.querySelectorAll<HTMLButtonElement>('[data-ai-test]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.aiTest;
      if (!id) return;
      const prof = aiStore.get().profiles.find((p) => p.id === id);
      if (!prof) return;
      const typedToken = slotContainer.querySelector<HTMLInputElement>('#aiTokenInput')?.value.trim() || '';
      if (typedToken && typedToken !== aiStore.getToken()) {
        aiStore.setToken(typedToken);
      }
      probeState = { profileId: id, loading: true };
      rerender();
      void probeAiServer(prof.baseUrl, aiStore.getToken()).then((result) => {
        if (probeState?.profileId !== id) return;
        probeState = { profileId: id, loading: false, result };
        if (result.online && result.models.length > 0) {
          discoveredModels = [...result.models];
          if (!prof.model && result.models[0]) {
            aiStore.updateProfile(prof.id, { model: result.models[0] });
          }
        }
        rerender();
      });
    });
  });

  slotContainer.querySelector<HTMLButtonElement>('#btnAiSaveToken')?.addEventListener('click', () => {
    const val = slotContainer.querySelector<HTMLInputElement>('#aiTokenInput')?.value || '';
    const rem = slotContainer.querySelector<HTMLInputElement>('#aiRememberToken')?.checked === true;
    aiStore.setToken(val, rem);
    rerender();
  });

  slotContainer.querySelector<HTMLButtonElement>('#btnAiClearToken')?.addEventListener('click', () => {
    aiStore.clearToken();
    rerender();
  });

  slotContainer.querySelector<HTMLInputElement>('#aiRememberToken')?.addEventListener('change', (ev) => {
    const checked = (ev.currentTarget as HTMLInputElement).checked;
    aiStore.setRememberToken(checked);
    rerender();
  });

  slotContainer.querySelector<HTMLFormElement>('#aiAddProfileForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const label = slotContainer.querySelector<HTMLInputElement>('#aiProfLabel')?.value || '';
    const url = slotContainer.querySelector<HTMLInputElement>('#aiProfUrl')?.value || '';
    const model = slotContainer.querySelector<HTMLInputElement>('#aiProfModel')?.value || '';
    try {
      formError = null;
      aiStore.addProfile({ label, baseUrl: url, model }, true);
      rerender();
    } catch {
      formError = t('ai.invalidUrl');
      rerender();
    }
  });
}
