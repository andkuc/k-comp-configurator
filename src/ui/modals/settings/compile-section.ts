// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings › Compile: serverless mode, local-only compile server profiles, health probe, ?compiler= confirmation (#65) & collapsed add form (#68)
import { escapeHtml } from '../../../core/html';
import { t } from '../../../i18n/index';
import { probeCompilerServer, type CompilerHealthStatus, type CompilerServerProfile } from '../../../services';
import { settingsStore, type UserSettingsState } from '../../../store/settings';

interface ProbeFeedback {
  serverId: string;
  loading: boolean;
  status?: CompilerHealthStatus;
}

let lastProbe: ProbeFeedback | null = null;
let addServerError: string | null = null;
let addFormOpen = false;

/** Clears the transient add-form error and collapses the add form (called when the modal opens). */
export function resetCompileSectionErrors(): void {
  addServerError = null;
  addFormOpen = false;
}

function renderProbeFeedbackHtml(serverId: string): string {
  if (!lastProbe || lastProbe.serverId !== serverId) return '';
  if (lastProbe.loading) {
    return `<div class="settings-srv-probe is-loading">${escapeHtml(t('settings.compilerTesting'))}</div>`;
  }
  const st = lastProbe.status;
  if (!st) return '';
  if (st.online) {
    const boardsTxt = st.boards && st.boards.length ? st.boards.join(', ') : '—';
    const queueTxt = st.queue ? `${st.queue.active}/${st.queue.maxConcurrent}` : '—';
    const latencyTxt = st.latencyMs !== undefined ? `${st.latencyMs} ms` : '—';
    const verTxt = st.serverVersion ? ` · v${st.serverVersion}` : '';
    return `
      <div class="settings-srv-probe is-ok" role="status">
        <strong>● ${escapeHtml(t('settings.compilerOnline'))}${escapeHtml(verTxt)}</strong>
        <span>${escapeHtml(t('settings.compilerProbeMeta', { latency: latencyTxt, boards: boardsTxt, queue: queueTxt }))}</span>
      </div>`;
  }
  return `
    <div class="settings-srv-probe is-err" role="status">
      <strong>○ ${escapeHtml(t('settings.compilerOffline'))}</strong>
      <span>${escapeHtml(st.message || t('settings.compilerUnreachable'))}</span>
    </div>`;
}

function renderServerRowHtml(srv: CompilerServerProfile, isAct: boolean): string {
  const lockBadge = srv.authToken
    ? `<span class="settings-tag is-adv" title="${escapeHtml(t('settings.compilerTokenSet'))}">🔑</span>`
    : '';
  const builtinBadge = srv.builtin
    ? `<span class="settings-tag is-beta">${escapeHtml(t('settings.compilerBuiltinTag'))}</span>`
    : '';
  const removeBtn = !srv.builtin
    ? `<button type="button" class="btn btn-ghost btn-sm" data-compiler-remove="${escapeHtml(srv.id)}" title="${escapeHtml(t('settings.compilerRemoveTitle'))}">✕</button>`
    : '';
  return `
    <div class="settings-srv-row ${isAct ? 'is-active' : ''}">
      <div class="settings-srv-main">
        <label class="settings-srv-pick">
          <input type="radio" name="settingsCompilerServer" value="${escapeHtml(srv.id)}" ${isAct ? 'checked' : ''} data-compiler-select="${escapeHtml(srv.id)}" />
          <span class="settings-srv-meta">
            <span class="settings-srv-name">${escapeHtml(srv.label)} ${builtinBadge} ${lockBadge}</span>
            <code class="settings-srv-url">${escapeHtml(srv.url)}</code>
          </span>
        </label>
        <div class="settings-srv-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-compiler-test="${escapeHtml(srv.id)}">${escapeHtml(t('settings.compilerTestBtn'))}</button>
          ${removeBtn}
        </div>
      </div>
      ${renderProbeFeedbackHtml(srv.id)}
    </div>`;
}

export function renderCompileSectionHtml(cur: Readonly<UserSettingsState>): string {
  const activeId = cur.activeCompilerServerId;
  const pendingUrl = settingsStore.getPendingCompilerUrl();
  const pendingHtml = pendingUrl
    ? `<div class="settings-srv-pending" role="status">
         <div class="settings-srv-pending-txt">
           <strong>${escapeHtml(t('compiler.urlConfirmTitle'))}</strong>
           <code>${escapeHtml(pendingUrl)}</code>
         </div>
         <div class="settings-srv-pending-actions">
           <button type="button" id="btnSettingsConfirmUrlSrv" class="btn btn-primary btn-sm">${escapeHtml(t('compiler.urlConfirmAccept'))}</button>
           <button type="button" id="btnSettingsDismissUrlSrv" class="btn btn-ghost btn-sm">${escapeHtml(t('compiler.urlConfirmDismiss'))}</button>
         </div>
       </div>`
    : '';

  const serverlessActive = activeId === null;
  const serverlessRow = `
    <div class="settings-srv-row ${serverlessActive ? 'is-active' : ''}">
      <label class="settings-srv-pick">
        <input type="radio" name="settingsCompilerServer" value="" ${serverlessActive ? 'checked' : ''} data-compiler-select="" />
        <span class="settings-srv-meta">
          <span class="settings-srv-name">${escapeHtml(t('settings.compilerNoneTitle'))}</span>
          <span class="settings-srv-url">${escapeHtml(t('settings.compilerNoneDesc'))}</span>
        </span>
      </label>
    </div>`;

  const serverRows = cur.compilerServers.map((srv) => renderServerRowHtml(srv, activeId === srv.id)).join('');
  const errHtml = addServerError
    ? `<div class="settings-srv-form-err" role="alert">${escapeHtml(addServerError)}</div>`
    : '';

  return `
    <section class="settings-group settings-compiler-group">
      <h3 class="settings-group-title">${escapeHtml(t('settings.compilerHeading'))}</h3>
      <p class="settings-compiler-sub">${escapeHtml(t('settings.compilerDesc'))}</p>
      ${pendingHtml}
      <div class="settings-group-list settings-srv-list">
        ${serverlessRow}
        ${serverRows}
      </div>
      <button type="button" id="btnSettingsCompilerAddToggle" class="btn btn-ghost btn-sm settings-srv-add-toggle ${addFormOpen ? 'hidden' : ''}" aria-expanded="${String(addFormOpen)}" aria-controls="settingsCompilerAddForm">+ ${escapeHtml(t('settings.compilerAddToggle'))}</button>
      <form id="settingsCompilerAddForm" class="settings-srv-form ${addFormOpen ? '' : 'hidden'}" autocomplete="off">
        <div class="settings-srv-form-grid">
          <input type="text" id="settingsCompilerLabel" class="settings-input" placeholder="${escapeHtml(t('settings.compilerLabelPh'))}" aria-label="${escapeHtml(t('settings.compilerLabelPh'))}" />
          <input type="url" id="settingsCompilerUrl" class="settings-input" placeholder="${escapeHtml(t('settings.compilerUrlPh'))}" aria-label="${escapeHtml(t('settings.compilerUrlPh'))}" required />
          <input type="password" id="settingsCompilerToken" class="settings-input" placeholder="${escapeHtml(t('settings.compilerTokenPh'))}" aria-label="${escapeHtml(t('settings.compilerTokenPh'))}" />
          <button type="submit" id="btnSettingsCompilerAdd" class="btn btn-primary btn-sm">+ ${escapeHtml(t('settings.compilerAddBtn'))}</button>
        </div>
        ${errHtml}
        <div class="settings-srv-privacy">${escapeHtml(t('settings.compilerTokenLocalNote'))}</div>
      </form>
    </section>`;
}

export function bindCompileSection(body: HTMLElement, rerender: () => void): void {
  body.querySelector<HTMLButtonElement>('#btnSettingsCompilerAddToggle')?.addEventListener('click', () => {
    addFormOpen = true;
    rerender();
    body.querySelector<HTMLInputElement>('#settingsCompilerUrl')?.focus();
  });

  body.querySelectorAll<HTMLInputElement>('[data-compiler-select]').forEach((radio) => {
    radio.addEventListener('change', () => {
      settingsStore.setActiveCompilerServer(radio.dataset.compilerSelect || null);
      rerender();
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-compiler-test]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.compilerTest;
      if (!id) return;
      const srv = settingsStore.getCompilerServers().find((s) => s.id === id);
      if (!srv) return;
      lastProbe = { serverId: id, loading: true };
      rerender();
      void probeCompilerServer(srv).then((status) => {
        if (lastProbe?.serverId === id) {
          lastProbe = { serverId: id, loading: false, status };
          rerender();
        }
      });
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-compiler-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.compilerRemove;
      if (!id) return;
      if (lastProbe?.serverId === id) lastProbe = null;
      settingsStore.removeCompilerServer(id);
      rerender();
    });
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsConfirmUrlSrv')?.addEventListener('click', () => {
    settingsStore.confirmPendingCompilerUrl();
    rerender();
  });

  body.querySelector<HTMLButtonElement>('#btnSettingsDismissUrlSrv')?.addEventListener('click', () => {
    settingsStore.dismissPendingCompilerUrl();
    rerender();
  });

  body.querySelector<HTMLFormElement>('#settingsCompilerAddForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const labelEl = body.querySelector<HTMLInputElement>('#settingsCompilerLabel');
    const urlEl = body.querySelector<HTMLInputElement>('#settingsCompilerUrl');
    const tokenEl = body.querySelector<HTMLInputElement>('#settingsCompilerToken');
    try {
      addServerError = null;
      settingsStore.addCompilerServer(
        { label: labelEl?.value || '', url: urlEl?.value || '', authToken: tokenEl?.value || undefined },
        true
      );
      addFormOpen = false;
    } catch {
      addServerError = t('settings.compilerInvalidUrl');
    }
    rerender();
  });
}
