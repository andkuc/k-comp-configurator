// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Mounted Global Side-Drawer Console for the Optional AI Assistant (Read-Only Advisory Mode)
import { escapeHtml } from '../../core/state';
import { appBus, settingsStore } from '../../store';
import { t } from '../../i18n/index';
import { aiStore } from './ai-store';
import { streamAiChatCompletion } from './http-client';
import { renderAssistantMarkdown } from './markdown-render';
import {
  collectLiveAiContextPacket,
  getCustomCodeDraft,
  getLatestCompileSnapshot,
  setCustomCodeDraft
} from './live-collector';
import type {
  AiChatMessage,
  AiChatRequestMessage,
  AiClientError,
  AiContextSelection
} from './types';

const MAX_HISTORY_TURNS = 8;

const CONTEXT_CHIPS: ReadonlyArray<{ key: keyof AiContextSelection; labelKey: string }> = [
  { key: 'hardware', labelKey: 'ai.chipHardware' },
  { key: 'apis', labelKey: 'ai.chipApis' },
  { key: 'code', labelKey: 'ai.chipCode' },
  { key: 'compiler', labelKey: 'ai.chipCompiler' },
  { key: 'serial', labelKey: 'ai.chipSerial' },
  { key: 'customCode', labelKey: 'ai.chipCustomCode' }
];

export interface AiDrawerController {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  refreshContext(): void;
  dispose(): void;
}

function formatClientError(err: AiClientError | undefined): string {
  if (!err) return t('ai.errNetwork');
  if (err.code === 'auth') return t('ai.errAuth');
  if (err.code === 'rate_limit') return t('ai.errRateLimit');
  if (err.code === 'aborted') return t('ai.errAborted');
  if (err.code === 'network') return `${t('ai.errNetwork')} (${err.message})`;
  return err.message;
}

export function createAiDrawer(): AiDrawerController {
  let rootEl: HTMLElement | null = null;
  let openState = false;
  let previewExpanded = false;
  let messages: AiChatMessage[] = [];
  let activeAbort: AbortController | null = null;
  let draftPrompt = '';

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && openState) {
      close();
    }
  };

  function ensureMounted(): HTMLElement {
    if (rootEl) return rootEl;
    const el = document.createElement('aside');
    el.id = 'aiAssistantDrawer';
    el.className = 'ai-drawer hidden';
    el.setAttribute('aria-label', t('ai.drawerTitle'));
    document.body.appendChild(el);
    document.addEventListener('keydown', onKeyDown);
    rootEl = el;
    return el;
  }

  function renderMessagesList(host: HTMLElement): void {
    const listEl = host.querySelector<HTMLElement>('#aiMessagesList');
    if (!listEl) return;
    if (messages.length === 0) {
      listEl.innerHTML = `
        <div class="ai-empty-state">
          <div class="ai-empty-icon">✦</div>
          <p>${escapeHtml(t('ai.welcomeText'))}</p>
        </div>`;
      return;
    }

    const copyLbl = t('ai.copyCode');
    listEl.innerHTML = messages
      .map((m) => {
        const bodyHtml =
          m.role === 'assistant'
            ? renderAssistantMarkdown(m.content || (m.streaming ? '…' : ''), copyLbl)
            : `<p class="ai-md-p">${escapeHtml(m.content).replace(/\n/g, '<br>')}</p>`;
        const meta = m.contextTokens ? `<span class="ai-msg-meta">~${m.contextTokens} tok</span>` : '';
        return `
          <article class="ai-msg is-${m.role} ${m.streaming ? 'is-streaming' : ''}">
            <div class="ai-msg-role">${escapeHtml(m.role === 'user' ? t('ai.roleUser') : m.role === 'error' ? t('ai.roleError') : t('ai.roleAssistant'))}${meta}</div>
            <div class="ai-msg-body">${bodyHtml}</div>
          </article>`;
      })
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-ai-copy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = decodeURIComponent(btn.dataset.aiCopy || '');
        if (!raw) return;
        void navigator.clipboard?.writeText(raw).then(() => {
          btn.textContent = t('ai.copied');
          setTimeout(() => { btn.textContent = copyLbl; }, 1400);
        });
      });
    });

    listEl.scrollTop = listEl.scrollHeight;
  }

  function render(): void {
    if (!rootEl || !openState) return;
    rootEl.setAttribute('aria-label', t('ai.drawerTitle'));
    const snap = aiStore.get();
    const profile = aiStore.getActiveProfile();
    const packet = collectLiveAiContextPacket();
    const preset = settingsStore.getPreset();
    const compileSnap = getLatestCompileSnapshot();
    const hasCompileErr = Boolean(compileSnap && !compileSnap.ok);
    const busy = activeAbort !== null;

    const chipsHtml = CONTEXT_CHIPS.map((c) => {
      const checked = snap.contextSelection[c.key];
      const highlight = c.key === 'compiler' && hasCompileErr ? 'is-alert' : '';
      return `
        <button type="button" class="ai-ctx-chip ${checked ? 'is-on' : ''} ${highlight}" data-ai-chip="${c.key}" aria-pressed="${checked}">
          <span>${checked ? '✓' : '+'}</span> ${escapeHtml(t(c.labelKey))}
        </button>`;
    }).join('');

    const customCodeHtml = snap.contextSelection.customCode
      ? `
        <div class="ai-custom-code-box">
          <div class="ai-custom-code-head">
            <span>${escapeHtml(t('ai.customCodeLabel'))}</span>
            ${compileSnap?.sourceCode ? `<button type="button" id="btnAiLoadCompiled" class="btn btn-ghost btn-xs">${escapeHtml(t('ai.loadCompiledBtn'))}</button>` : ''}
          </div>
          <textarea id="aiCustomCodeInput" class="ai-custom-code-input" rows="4" placeholder="${escapeHtml(t('ai.customCodePlaceholder'))}">${escapeHtml(getCustomCodeDraft())}</textarea>
        </div>`
      : '';

    const previewHtml = previewExpanded
      ? `
        <div class="ai-preview-box">
          <div class="ai-preview-sub">${escapeHtml(t('ai.previewSystemLabel'))}</div>
          <pre class="ai-preview-pre">${escapeHtml(packet.systemInstruction)}</pre>
          <div class="ai-preview-sub">${escapeHtml(t('ai.previewContextLabel'))}</div>
          <pre class="ai-preview-pre">${escapeHtml(packet.contextMarkdown)}</pre>
        </div>`
      : '';

    const tokenWarningHtml = !snap.hasToken
      ? `
        <div class="ai-token-prompt">
          <span>${escapeHtml(t('ai.missingTokenPrompt'))}</span>
          <div class="ai-token-prompt-row">
            <input id="aiQuickToken" type="password" class="settings-srv-input" placeholder="${escapeHtml(t('ai.tokenPlaceholder'))}" autocomplete="off" />
            <button type="button" id="btnAiQuickTokenSave" class="btn btn-primary btn-xs">${escapeHtml(t('ai.tokenSaveBtn'))}</button>
          </div>
        </div>`
      : '';

    rootEl.innerHTML = `
      <header class="ai-drawer-head">
        <div class="ai-drawer-title-wrap">
          <strong>✦ ${escapeHtml(profile?.label || t('ai.drawerTitle'))}</strong>
          <div class="ai-drawer-badges">
            ${profile?.model ? `<span class="ai-pill">${escapeHtml(profile.model)}</span>` : ''}
            <span class="ai-pill is-skill">${escapeHtml(preset)}</span>
            <span class="ai-pill is-ro">${escapeHtml(t('ai.readOnlyBadge'))}</span>
          </div>
        </div>
        <div class="ai-drawer-actions">
          ${snap.hasToken ? `<button type="button" id="btnAiDrawerLogout" class="btn btn-ghost btn-xs" title="${escapeHtml(t('ai.tokenClearBtn'))}">⎋</button>` : ''}
          <button type="button" id="btnAiDrawerSettings" class="btn btn-ghost btn-xs" title="${escapeHtml(t('menu.settings'))}">⚙</button>
          <button type="button" id="btnAiClearChat" class="btn btn-ghost btn-xs" title="${escapeHtml(t('ai.clearChat'))}">🗑</button>
          <button type="button" id="btnAiClose" class="btn btn-ghost btn-xs" aria-label="${escapeHtml(t('ai.close'))}">✕</button>
        </div>
      </header>

      <div class="ai-quick-row">
        <button type="button" class="ai-quick-btn" data-ai-quick="warnings" ${busy ? 'disabled' : ''}>${escapeHtml(t('ai.quickWarnings'))}</button>
        <button type="button" class="ai-quick-btn ${hasCompileErr ? 'is-alert' : ''}" data-ai-quick="compile" ${busy ? 'disabled' : ''}>${escapeHtml(t('ai.quickCompile'))}</button>
        <button type="button" class="ai-quick-btn" data-ai-quick="pattern" ${busy ? 'disabled' : ''}>${escapeHtml(t('ai.quickPattern'))}</button>
        <button type="button" class="ai-quick-btn" data-ai-quick="review" ${busy ? 'disabled' : ''}>${escapeHtml(t('ai.quickReview'))}</button>
      </div>

      ${tokenWarningHtml}
      <div id="aiMessagesList" class="ai-messages" aria-live="polite"></div>

      <section class="ai-composer-wrap">
        <div class="ai-ctx-bar">
          <div class="ai-ctx-chips">${chipsHtml}</div>
          <button type="button" id="btnAiTogglePreview" class="ai-preview-toggle">
            ${escapeHtml(t('ai.inspectContext'))} (~${packet.estimatedTokens} tok) ${previewExpanded ? '▾' : '▸'}
          </button>
        </div>
        ${customCodeHtml}
        ${previewHtml}
        <form id="aiChatForm" class="ai-input-row">
          <textarea id="aiPromptInput" class="ai-prompt-input" rows="2" placeholder="${escapeHtml(t('ai.inputPlaceholder'))}" ${busy ? 'disabled' : ''}>${escapeHtml(draftPrompt)}</textarea>
          ${busy
            ? `<button type="button" id="btnAiStop" class="btn btn-danger btn-sm">${escapeHtml(t('ai.stopBtn'))}</button>`
            : `<button type="submit" id="btnAiSend" class="btn btn-primary btn-sm">${escapeHtml(t('ai.sendBtn'))}</button>`}
        </form>
        <div class="ai-disclaimer">${escapeHtml(t('ai.disclaimer'))}</div>
      </section>`;

    renderMessagesList(rootEl);
    bindDrawerEvents(rootEl);
  }

  function bindDrawerEvents(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnAiClose')?.addEventListener('click', close);
    host.querySelector<HTMLButtonElement>('#btnAiDrawerSettings')?.addEventListener('click', () => {
      appBus.emit('modal:openSettings', { section: 'extensions' });
    });
    host.querySelector<HTMLButtonElement>('#btnAiDrawerLogout')?.addEventListener('click', () => {
      aiStore.clearToken();
      render();
    });
    host.querySelector<HTMLButtonElement>('#btnAiClearChat')?.addEventListener('click', () => {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
      messages = [];
      render();
    });
    host.querySelector<HTMLButtonElement>('#btnAiQuickTokenSave')?.addEventListener('click', () => {
      const val = host.querySelector<HTMLInputElement>('#aiQuickToken')?.value || '';
      if (val.trim()) {
        aiStore.setToken(val.trim());
        render();
      }
    });
    host.querySelector<HTMLButtonElement>('#btnAiTogglePreview')?.addEventListener('click', () => {
      previewExpanded = !previewExpanded;
      render();
    });
    host.querySelectorAll<HTMLButtonElement>('[data-ai-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.aiChip as keyof AiContextSelection | undefined;
        if (!key) return;
        aiStore.setContextFlag(key, !aiStore.get().contextSelection[key]);
        render();
      });
    });
    host.querySelector<HTMLTextAreaElement>('#aiCustomCodeInput')?.addEventListener('input', (ev) => {
      setCustomCodeDraft((ev.currentTarget as HTMLTextAreaElement).value);
    });
    host.querySelector<HTMLButtonElement>('#btnAiLoadCompiled')?.addEventListener('click', () => {
      const src = getLatestCompileSnapshot()?.sourceCode || '';
      if (src) {
        setCustomCodeDraft(src);
        render();
      }
    });
    host.querySelectorAll<HTMLButtonElement>('[data-ai-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.aiQuick;
        if (kind === 'compile') aiStore.setContextFlag('compiler', true);
        if (kind === 'warnings') aiStore.setContextFlag('hardware', true);
        const promptMap: Record<string, string> = {
          warnings: t('ai.quickWarningsPrompt'),
          compile: t('ai.quickCompilePrompt'),
          pattern: t('ai.quickPatternPrompt'),
          review: t('ai.quickReviewPrompt')
        };
        const text = kind ? promptMap[kind] : '';
        if (text) void sendPrompt(text);
      });
    });

    const inputEl = host.querySelector<HTMLTextAreaElement>('#aiPromptInput');
    inputEl?.addEventListener('input', () => {
      draftPrompt = inputEl.value;
    });
    inputEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        const txt = inputEl.value.trim();
        if (txt) void sendPrompt(txt);
      }
    });

    host.querySelector<HTMLFormElement>('#aiChatForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const txt = (host.querySelector<HTMLTextAreaElement>('#aiPromptInput')?.value || '').trim();
      if (txt) void sendPrompt(txt);
    });

    host.querySelector<HTMLButtonElement>('#btnAiStop')?.addEventListener('click', () => {
      activeAbort?.abort();
    });
  }

  async function sendPrompt(userText: string): Promise<void> {
    if (activeAbort) return;
    const profile = aiStore.getActiveProfile();
    if (!profile || !profile.model) {
      messages = [
        ...messages,
        { id: `e_${Date.now()}`, role: 'error', content: t('ai.notConfigured'), timestampMs: Date.now() }
      ];
      render();
      return;
    }

    const packet = collectLiveAiContextPacket();
    const now = Date.now();
    const userMsg: AiChatMessage = {
      id: `u_${now}`,
      role: 'user',
      content: userText,
      timestampMs: now,
      contextTokens: packet.estimatedTokens
    };
    const asstId = `a_${now + 1}`;
    const asstMsg: AiChatMessage = {
      id: asstId,
      role: 'assistant',
      content: '',
      timestampMs: now + 1,
      streaming: true
    };

    const historyForApi: AiChatRequestMessage[] = [
      { role: 'system', content: `${packet.systemInstruction}\n\n${packet.contextMarkdown}` }
    ];
    const prior = messages.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-MAX_HISTORY_TURNS);
    for (const pm of prior) {
      historyForApi.push({ role: pm.role === 'user' ? 'user' : 'assistant', content: pm.content });
    }
    historyForApi.push({ role: 'user', content: userText });

    draftPrompt = '';
    messages = [...messages, userMsg, asstMsg];
    const ac = new AbortController();
    activeAbort = ac;
    render();

    const result = await streamAiChatCompletion({
      profile,
      token: aiStore.getToken(),
      messages: historyForApi,
      signal: ac.signal,
      onDelta: (_chunk, full) => {
        messages = messages.map((m) => (m.id === asstId ? { ...m, content: full } : m));
        if (rootEl && openState) renderMessagesList(rootEl);
      }
    });

    activeAbort = null;
    if (result.ok) {
      messages = messages.map((m) => (m.id === asstId ? { ...m, content: result.content, streaming: false } : m));
    } else if (result.error?.code === 'aborted' && result.content) {
      messages = messages.map((m) => (m.id === asstId ? { ...m, content: result.content, streaming: false } : m));
    } else {
      messages = messages
        .filter((m) => m.id !== asstId)
        .concat({
          id: `e_${Date.now()}`,
          role: 'error',
          content: formatClientError(result.error),
          timestampMs: Date.now()
        });
    }
    render();
  }

  function open(): void {
    const el = ensureMounted();
    openState = true;
    el.classList.remove('hidden');
    render();
    el.querySelector<HTMLTextAreaElement>('#aiPromptInput')?.focus();
  }

  function close(): void {
    openState = false;
    rootEl?.classList.add('hidden');
  }

  return {
    open,
    close,
    toggle: () => (openState ? close() : open()),
    isOpen: () => openState,
    refreshContext: () => {
      if (openState && !activeAbort) render();
    },
    dispose(): void {
      activeAbort?.abort();
      activeAbort = null;
      document.removeEventListener('keydown', onKeyDown);
      rootEl?.remove();
      rootEl = null;
      openState = false;
    }
  };
}
