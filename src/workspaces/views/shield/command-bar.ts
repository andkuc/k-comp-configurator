// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Compact Eagle-Style Command Line UI Bar (Tab Autocomplete, Up/Down History, Inline Feedback & Skill-Tier Gating)
import {
  ShieldCliHistory,
  completeShieldCliInput,
  executeShieldCliCommand,
  type ShieldCliHost,
  type ShieldCliResult
} from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type { WorkspaceContext } from '../../types';
import { buildShieldCliAutocompleteContext } from './cli-host';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities, ShieldSkillLevel } from './skill-capabilities';

export interface ShieldCommandBarCallbacks {
  readonly onRefresh: (kind: ShieldCliResult['refresh']) => void;
  readonly onToggleOpen: () => void;
}

export interface ShieldCommandBarController {
  isOpen(caps: ShieldSkillCapabilities): boolean;
  isAutoTypeEnabled(caps: ShieldSkillCapabilities): boolean;
  toggle(caps: ShieldSkillCapabilities): boolean;
  toggleAutoType(): boolean;
  renderInto(slot: HTMLElement, caps: ShieldSkillCapabilities, t: WorkspaceContext['t']): void;
  focus(slot: HTMLElement | null, caps: ShieldSkillCapabilities): boolean;
  captureKey(slot: HTMLElement | null, caps: ShieldSkillCapabilities, char: string): boolean;
  reset(): void;
}

export function renderShieldCommandBarHtml(params: {
  readonly open: boolean;
  readonly autoType?: boolean;
  readonly caps: ShieldSkillCapabilities;
  readonly feedback: ShieldCliResult | null;
  readonly candidates: ReadonlyArray<string>;
  readonly t: WorkspaceContext['t'];
}): string {
  const { open, autoType = true, caps, feedback, candidates, t } = params;
  if (!caps.showCommandLineToggle || !open) return '';

  const candHtml =
    candidates.length > 1
      ? `<div class="shield-cli-suggest" data-shield-cli-suggest>${candidates
          .slice(0, 8)
          .map((c) => `<button type="button" class="shield-cli-chip" data-cli-pick="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
          .join('')}</div>`
      : '';

  const fbCls = feedback ? `is-${feedback.severity}` : '';
  const fbText = feedback ? feedback.message : t('shield.cliReadyHint');
  const autoTip = autoType ? t('shield.cliAutoTypeTipOn') : t('shield.cliAutoTypeTipOff');

  return `
    <div class="shield-cli-bar" data-shield-cli-bar>
      <div class="shield-cli-row">
        <span class="shield-cli-prompt" aria-hidden="true">&gt;</span>
        <input
          type="text"
          class="shield-cli-input"
          data-shield-cli-input
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          enterkeyhint="go"
          spellcheck="false"
          placeholder="${escapeHtml(t('shield.cliPlaceholder'))}"
          aria-label="${escapeHtml(t('shield.cliLabel'))}"
        />
        <span class="shield-cli-feedback ${fbCls}" data-shield-cli-feedback role="status">${escapeHtml(fbText)}</span>
        <button type="button" class="btn btn-xs shield-cli-autotype ${autoType ? 'active' : ''}" data-shield-cli-autotype aria-pressed="${autoType}" title="${escapeHtml(autoTip)}">${escapeHtml(t('shield.cliAutoTypeBtn'))}</button>
        <button type="button" class="btn btn-xs shield-cli-close" data-shield-cli-close title="${escapeHtml(t('shield.cliToggleTip'))}" aria-label="Close">✕</button>
      </div>
      ${candHtml}
    </div>`;
}

export function createShieldCommandBarController(
  store: ShieldSessionStore,
  host: ShieldCliHost,
  cb: ShieldCommandBarCallbacks
): ShieldCommandBarController {
  const history = new ShieldCliHistory(60);
  let lastSkillLevel: ShieldSkillLevel | null = null;
  let openOverride: boolean | null = null;
  let autoType = true;
  let lastFeedback: ShieldCliResult | null = null;
  let lastCandidates: ReadonlyArray<string> = [];

  const isOpen = (caps: ShieldSkillCapabilities): boolean => {
    if (!caps.showCommandLineToggle) return false;
    if (lastSkillLevel !== caps.level) {
      lastSkillLevel = caps.level;
      openOverride = null;
    }
    return openOverride !== null ? openOverride : caps.commandLineDefaultOpen;
  };

  const isAutoTypeEnabled = (caps: ShieldSkillCapabilities): boolean => isOpen(caps) && autoType;

  const toggle = (caps: ShieldSkillCapabilities): boolean => {
    if (!caps.showCommandLineToggle) return false;
    const next = !isOpen(caps);
    openOverride = next;
    lastCandidates = [];
    return next;
  };

  const toggleAutoType = (): boolean => {
    autoType = !autoType;
    return autoType;
  };

  const updateInlineUi = (slot: HTMLElement, t: WorkspaceContext['t']): void => {
    const fbEl = slot.querySelector<HTMLElement>('[data-shield-cli-feedback]');
    if (fbEl) {
      fbEl.className = `shield-cli-feedback ${lastFeedback ? `is-${lastFeedback.severity}` : ''}`;
      fbEl.textContent = lastFeedback ? lastFeedback.message : t('shield.cliReadyHint');
    }
    const autoBtn = slot.querySelector<HTMLButtonElement>('[data-shield-cli-autotype]');
    if (autoBtn) {
      autoBtn.classList.toggle('active', autoType);
      autoBtn.setAttribute('aria-pressed', String(autoType));
      autoBtn.title = autoType ? t('shield.cliAutoTypeTipOn') : t('shield.cliAutoTypeTipOff');
      autoBtn.textContent = t('shield.cliAutoTypeBtn');
    }
    const bar = slot.querySelector<HTMLElement>('[data-shield-cli-bar]');
    if (!bar) return;
    bar.querySelector('[data-shield-cli-suggest]')?.remove();
    if (lastCandidates.length > 1) {
      const div = document.createElement('div');
      div.className = 'shield-cli-suggest';
      div.setAttribute('data-shield-cli-suggest', '');
      div.innerHTML = lastCandidates
        .slice(0, 8)
        .map((c) => `<button type="button" class="shield-cli-chip" data-cli-pick="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
        .join('');
      bar.appendChild(div);
      bindSuggestionPicks(slot, t);
    }
  };

  const bindSuggestionPicks = (slot: HTMLElement, t: WorkspaceContext['t']): void => {
    const inp = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    if (!inp) return;
    slot.querySelectorAll<HTMLElement>('[data-cli-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pick = btn.dataset.cliPick || '';
        if (!pick) return;
        const val = inp.value;
        const endsSpace = /\s$/.test(val);
        const parts = val.trim() ? val.trim().split(/\s+/) : [];
        if (parts.length <= 1 && !endsSpace) {
          inp.value = `${pick} `;
        } else if (endsSpace) {
          inp.value = `${val}${pick} `;
        } else {
          const base = val.slice(0, val.length - parts[parts.length - 1].length);
          inp.value = `${base}${pick} `;
        }
        lastCandidates = [];
        updateInlineUi(slot, t);
        inp.focus();
      });
    });
  };

  const renderInto = (slot: HTMLElement, caps: ShieldSkillCapabilities, t: WorkspaceContext['t']): void => {
    const open = isOpen(caps);
    if (!open) {
      if (slot.innerHTML !== '') slot.innerHTML = '';
      return;
    }

    // Preserve active <input> DOM node across panel refreshes so consecutive commands keep focus seamlessly
    const existingInput = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    if (existingInput) {
      existingInput.placeholder = t('shield.cliPlaceholder');
      updateInlineUi(slot, t);
      return;
    }

    slot.innerHTML = renderShieldCommandBarHtml({
      open,
      autoType,
      caps,
      feedback: lastFeedback,
      candidates: lastCandidates,
      t
    });

    const inp = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    const autoBtn = slot.querySelector<HTMLButtonElement>('[data-shield-cli-autotype]');
    const closeBtn = slot.querySelector<HTMLElement>('[data-shield-cli-close]');

    autoBtn?.addEventListener('click', () => {
      autoType = !autoType;
      updateInlineUi(slot, t);
    });

    closeBtn?.addEventListener('click', () => {
      openOverride = false;
      lastCandidates = [];
      cb.onToggleOpen();
    });

    inp?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const raw = inp.value.trim();
        if (!raw) return;
        history.push(raw);
        lastCandidates = [];
        const res = executeShieldCliCommand(raw, host);
        lastFeedback = res;
        if (res.ok) inp.value = '';
        updateInlineUi(slot, t);
        cb.onRefresh(res.refresh);
        inp.focus();
      } else if (ev.key === 'Tab') {
        ev.preventDefault();
        const ac = completeShieldCliInput(inp.value, buildShieldCliAutocompleteContext(store, caps));
        if (ac.changed) inp.value = ac.completed;
        lastCandidates = ac.candidates.length > 1 ? ac.candidates : [];
        updateInlineUi(slot, t);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        const prev = history.prev(inp.value);
        if (prev !== null) {
          inp.value = prev;
          inp.setSelectionRange(prev.length, prev.length);
        }
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        const next = history.next();
        if (next !== null) {
          inp.value = next;
          inp.setSelectionRange(next.length, next.length);
        }
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        if (lastCandidates.length > 0) {
          lastCandidates = [];
          updateInlineUi(slot, t);
        } else if (inp.value.length > 0) {
          inp.value = '';
          history.resetNavigation();
        } else {
          inp.blur();
        }
      }
    });

    inp?.addEventListener('input', () => {
      history.resetNavigation();
      if (lastCandidates.length > 0) {
        lastCandidates = [];
        updateInlineUi(slot, t);
      }
    });

    bindSuggestionPicks(slot, t);
  };

  const focus = (slot: HTMLElement | null, caps: ShieldSkillCapabilities): boolean => {
    if (!slot || !caps.showCommandLineToggle) return false;
    if (!isOpen(caps)) {
      openOverride = true;
      cb.onToggleOpen();
    }
    const inp = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    if (!inp) return false;
    inp.focus();
    inp.select();
    return true;
  };

  const captureKey = (slot: HTMLElement | null, caps: ShieldSkillCapabilities, char: string): boolean => {
    if (!slot || !isAutoTypeEnabled(caps) || char.length !== 1) return false;
    if (typeof document !== 'undefined' && document.querySelector('.modal-backdrop.open, [aria-modal="true"]:not(.hidden)')) {
      return false;
    }
    const inp = slot.querySelector<HTMLInputElement>('[data-shield-cli-input]');
    if (!inp) return false;
    inp.focus();
    const start = inp.selectionStart ?? inp.value.length;
    const end = inp.selectionEnd ?? inp.value.length;
    inp.value = `${inp.value.slice(0, start)}${char}${inp.value.slice(end)}`;
    const nextPos = start + char.length;
    inp.setSelectionRange(nextPos, nextPos);
    history.resetNavigation();
    lastCandidates = [];
    return true;
  };

  const reset = (): void => {
    lastFeedback = null;
    lastCandidates = [];
    history.resetNavigation();
  };

  return { isOpen, isAutoTypeEnabled, toggle, toggleAutoType, renderInto, focus, captureKey, reset };
}
