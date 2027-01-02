// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Mounted Global Side-Drawer Console for the Optional AI Assistant (Read-Only Advisory Mode)
import { html, joinHtml } from '../../core/html';
import { appBus, settingsStore } from '../../store';
import { t } from '../../i18n/index';
import { copyOrSay } from '../../ui/clipboard';
import { setHtml } from '../../ui/markup';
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
      setHtml(listEl, html`
        <div class="ai-empty-state">
          <div class="ai-empty-icon">✦</div>
          <p>${t('ai.welcomeText')}</p>
        </div>`);
      return;
    }

    const copyLbl = t('ai.copyCode');
    setHtml(listEl, html`${messages.map((m) => {
      const bodyHtml =
        m.role === 'assistant'
          ? renderAssistantMarkdown(m.content || (m.streaming ? '…' : ''), copyLbl)
          : html`<p class="ai-md-p">${joinHtml(m.content.split('\n'), html`<br>`)}</p>`;
      const meta = m.contextTokens ? html`<span class="ai-msg-meta">~${m.contextTokens} tok</span>` : '';
      return html`
        <article class="ai-msg is-${m.role}">
          <div class="ai-msg-role">${m.role === 'user' ? t('ai.roleUser') : m.role === 'error' ? t('ai.roleError') : t('ai.roleAssistant')}${meta}</div>
          <div>${bodyHtml}</div>
        </article>`;
    })}`);

    listEl.querySelectorAll<HTMLButtonElement>('[data-ai-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const raw = decodeURIComponent(btn.dataset.aiCopy || '');
        if (!raw || !await copyOrSay(raw)) return;
        btn.textContent = t('ai.copied');
        setTimeout(() => { btn.textContent = copyLbl; }, 1400);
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
      return html`
        <button type="button" class="ai-ctx-chip ${checked ? 'is-on' : ''} ${highlight}" data-ai-chip="${c.key}" aria-pressed="${String(checked)}">
          <span>${checked ? '✓' : '+'}</span> ${t(c.labelKey)}
        </button>`;
    });

    const customCodeHtml = snap.contextSelection.customCode
      ? html`
        <div class="ai-custom-code-box">
          <div class="ai-custom-code-head">
            <span>${t('ai.customCodeLabel')}</span>
            ${compileSnap?.sourceCode ? html`<button type="button" id="btnAiLoadCompiled" class="btn btn-ghost btn-xs">${t('ai.loadCompiledBtn')}</button>` : ''}
          </div>
          <textarea id="aiCustomCodeInput" class="ai-custom-code-input" rows="4" placeholder="${t('ai.customCodePlaceholder')}">${getCustomCodeDraft()}</textarea>
        </div>`
      : '';

    const previewHtml = previewExpanded
      ? html`
        <div class="ai-preview-box">
          <div class="ai-preview-sub">${t('ai.previewSystemLabel')}</div>
          <pre class="ai-preview-pre">${packet.systemInstruction}</pre>
          <div class="ai-preview-sub">${t('ai.previewContextLabel')}</div>
          <pre class="ai-preview-pre">${packet.contextMarkdown}</pre>
        </div>`
      : '';

    const tokenWarningHtml = !snap.hasToken
      ? html`
        <div class="ai-token-prompt">
          <span>${t('ai.missingTokenPrompt')}</span>
          <div class="ai-token-prompt-row">
            <input id="aiQuickToken" type="password" class="settings-input" placeholder="${t('ai.tokenPlaceholder')}" autocomplete="off" />
            <button type="button" id="btnAiQuickTokenSave" class="btn btn-primary btn-xs">${t('ai.tokenSaveBtn')}</button>
          </div>
        </div>`
      : '';

    setHtml(rootEl, html`
      <header class="ai-drawer-head">
        <div class="ai-drawer-title-wrap">
          <strong>✦ ${profile?.label || t('ai.drawerTitle')}</strong>
          <div class="ai-drawer-badges">
            ${profile?.model ? html`<span class="ai-pill">${profile.model}</span>` : ''}
            <span class="ai-pill is-skill">${preset}</span>
            <span class="ai-pill is-ro">${t('ai.readOnlyBadge')}</span>
          </div>
        </div>
        <div class="ai-drawer-actions">
          ${snap.hasToken ? html`<button type="button" id="btnAiDrawerLogout" class="btn btn-ghost btn-xs" title="${t('ai.tokenClearBtn')}">⎋</button>` : ''}
          <button type="button" id="btnAiDrawerSettings" class="btn btn-ghost btn-xs" title="${t('menu.settings')}">⚙</button>
          <button type="button" id="btnAiClearChat" class="btn btn-ghost btn-xs" title="${t('ai.clearChat')}">🗑</button>
          <button type="button" id="btnAiClose" class="btn btn-ghost btn-xs" aria-label="${t('ai.close')}">✕</button>
        </div>
      </header>

      <div class="ai-quick-row">
        <button type="button" class="ai-quick-btn" data-ai-quick="warnings" ${busy ? 'disabled' : ''}>${t('ai.quickWarnings')}</button>
        <button type="button" class="ai-quick-btn ${hasCompileErr ? 'is-alert' : ''}" data-ai-quick="compile" ${busy ? 'disabled' : ''}>${t('ai.quickCompile')}</button>
        <button type="button" class="ai-quick-btn" data-ai-quick="pattern" ${busy ? 'disabled' : ''}>${t('ai.quickPattern')}</button>
        <button type="button" class="ai-quick-btn" data-ai-quick="review" ${busy ? 'disabled' : ''}>${t('ai.quickReview')}</button>
      </div>

      ${tokenWarningHtml}
      <div id="aiMessagesList" class="ai-messages" aria-live="polite"></div>

      <section class="ai-composer-wrap">
        <div class="ai-ctx-bar">
          <div class="ai-ctx-chips">${chipsHtml}</div>
          <button type="button" id="btnAiTogglePreview" class="ai-preview-toggle">
            ${t('ai.inspectContext')} (~${packet.estimatedTokens} tok) ${previewExpanded ? '▾' : '▸'}
          </button>
        </div>
        ${customCodeHtml}
        ${previewHtml}
        <form id="aiChatForm" class="ai-input-row">
          <textarea id="aiPromptInput" class="ai-prompt-input" rows="2" placeholder="${t('ai.inputPlaceholder')}" ${busy ? 'disabled' : ''}>${draftPrompt}</textarea>
          ${busy
            ? html`<button type="button" id="btnAiStop" class="btn btn-danger btn-sm">${t('ai.stopBtn')}</button>`
            : html`<button type="submit" id="btnAiSend" class="btn btn-primary btn-sm">${t('ai.sendBtn')}</button>`}
        </form>
        <div class="ai-disclaimer">${t('ai.disclaimer')}</div>
      </section>`);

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
