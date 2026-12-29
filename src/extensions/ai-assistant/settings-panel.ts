// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Isolated Settings Panel for the Optional AI Assistant (Mounts into Generic #settingsExtensionSlots)
import { html, type Html } from '../../core/html';
import { t } from '../../i18n/index';
import { setHtml } from '../../ui/markup';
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

function renderProbeHtml(profileId: string): Html | null {
  if (!probeState || probeState.profileId !== profileId) return null;
  if (probeState.loading) {
    return html`<div class="settings-srv-probe is-loading">${t('ai.testing')}</div>`;
  }
  const r = probeState.result;
  if (!r) return null;
  if (r.online) {
    const latency = r.latencyMs !== undefined ? `${r.latencyMs} ms` : '—';
    const count = r.models.length;
    return html`
      <div class="settings-srv-probe is-ok" role="status">
        <strong>● ${t('ai.online')} (${latency})</strong>
        <span>${t('ai.modelsFound', { count: String(count) })}</span>
      </div>`;
  }
  const errMsg = r.authError ? t('ai.errAuth') : (r.error || t('ai.errNetwork'));
  return html`
    <div class="settings-srv-probe is-err" role="status">
      <strong>○ ${t('ai.offline')}</strong>
      <span>${errMsg}</span>
    </div>`;
}

export function renderAiSettingsPanel(slotContainer: HTMLElement): void {
  const snap = aiStore.get();
  const pending = aiStore.getPendingUrlConfig();

  const pendingHtml = pending
    ? html`
      <div class="settings-srv-pending" role="alert">
        <div class="settings-srv-pending-txt">
          <strong>${t('ai.urlPendingTitle')}</strong>
          <code>${pending.baseUrl}${pending.model ? ` · ${pending.model}` : ''}</code>
        </div>
        <div class="settings-srv-pending-actions">
          <button type="button" id="btnAiConfirmUrl" class="btn btn-primary btn-sm">${t('ai.urlAccept')}</button>
          <button type="button" id="btnAiDismissUrl" class="btn btn-ghost btn-sm">${t('ai.urlDismiss')}</button>
        </div>
      </div>`
    : '';

  const profilesHtml = snap.profiles.length
    ? snap.profiles
        .map((p) => {
          const active = snap.activeProfileId === p.id;
          return html`
            <div class="settings-srv-row ${active ? 'is-active' : ''}">
              <div class="settings-srv-main">
                <label class="settings-srv-pick">
                  <input type="radio" name="aiServerActive" value="${p.id}" data-ai-select="${p.id}" ${active ? 'checked' : ''} />
                  <span class="settings-srv-meta">
                    <span class="settings-srv-name ai-srv-name">${p.label} ${p.model ? html`<span class="ai-pill" title="${p.model}">${p.model}</span>` : ''}</span>
                    <code class="settings-srv-url">${p.baseUrl}</code>
                  </span>
                </label>
                <div class="settings-srv-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-ai-test="${p.id}">${t('ai.testBtn')}</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-ai-remove="${p.id}" title="${t('ai.removeBtn')}">✕</button>
                </div>
              </div>
              ${renderProbeHtml(p.id)}
            </div>`;
        })
    : html`<div class="settings-srv-row"><span class="settings-row-desc">${t('ai.noProfiles')}</span></div>`;

  const datalistHtml = discoveredModels.length
    ? html`<datalist id="aiDiscoveredModels">${discoveredModels.map((m) => html`<option value="${m}"></option>`)}</datalist>`
    : '';

  const tokenStatus = snap.hasToken
    ? (snap.rememberToken ? t('ai.tokenSavedLocal') : t('ai.tokenSavedSession'))
    : t('ai.tokenNotSet');

  const errHtml = formError ? html`<div class="settings-srv-form-err" role="alert">${formError}</div>` : '';

  setHtml(slotContainer, html`
    <section class="settings-group">
      <div class="ai-settings-head-row">
        <h3 class="settings-group-title">${t('ai.settingsTitle')} <span class="settings-tag is-beta">${t('ai.optionalTag')}</span></h3>
        <button type="button" id="btnAiEnableToggle" class="settings-switch ${snap.enabled ? 'is-on' : ''}" role="switch" aria-checked="${String(snap.enabled)}">
          <span class="settings-switch-thumb"></span>
        </button>
      </div>
      <p class="settings-compiler-sub">${t('ai.settingsDesc')}</p>
      ${pendingHtml}
      <div class="settings-group-list">${profilesHtml}</div>

      <div class="ai-token-box">
        <div class="ai-token-head">
          <strong>${t('ai.tokenHeading')}</strong>
          <span class="ai-token-status ${snap.hasToken ? 'is-ok' : ''}">${tokenStatus}</span>
        </div>
        <div class="ai-token-row">
          <input id="aiTokenInput" type="password" class="settings-input" placeholder="${t('ai.tokenPlaceholder')}" value="${aiStore.getToken()}" autocomplete="off" />
          <button type="button" id="btnAiSaveToken" class="btn btn-ghost btn-sm">${t('ai.tokenSaveBtn')}</button>
          <button type="button" id="btnAiClearToken" class="btn btn-ghost btn-sm" ${snap.hasToken ? '' : 'disabled'}>${t('ai.tokenClearBtn')}</button>
        </div>
        <label class="ai-remember-label">
          <input id="aiRememberToken" type="checkbox" ${snap.rememberToken ? 'checked' : ''} />
          <span>${t('ai.tokenRememberLabel')}</span>
        </label>
      </div>

      <form id="aiAddProfileForm" class="settings-srv-form" autocomplete="off">
        <div class="settings-row-title">${t('ai.addProfileTitle')}</div>
        <div class="settings-srv-form-grid">
          <input id="aiProfLabel" type="text" class="settings-input" placeholder="${t('ai.labelPlaceholder')}" maxlength="48" />
          <input id="aiProfUrl" type="text" class="settings-input" placeholder="https://host/api or /ai-api/local-llm" required />
          <input id="aiProfModel" type="text" class="settings-input" list="aiDiscoveredModels" placeholder="${t('ai.modelPlaceholder')}" required />
          <button type="submit" class="btn btn-primary btn-sm">+ ${t('ai.addProfileBtn')}</button>
        </div>
        ${datalistHtml}
        ${errHtml}
        <div class="settings-srv-privacy">${t('ai.privacyNote')}</div>
      </form>
    </section>`);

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
