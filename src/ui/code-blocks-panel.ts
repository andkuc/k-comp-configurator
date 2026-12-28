// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Structure Patterns UI Panel — Declarative Config-Schema Form Renderer, Active Chips & Code Spotlight
import type { CodeBlockInstance, DeepReadonly, PatternConfigField, PatternEvalContext } from '../types';
import { escapeHtml } from '../core/html';
import { state } from '../store/state';
import { $ } from './dom-utils';
import {
  buildPatternContext,
  getPatternSpec,
  normalizePatternConfig
} from '../core/code-blocks';
import { resolveFieldBounds, resolveFieldOptions } from '../core/patterns';
import { getLocale, t } from '../i18n/index';
import { projectStore } from '../store';
import { appBus } from '../store/bus';
import { removeCodeBlock, setCodeBlockField, setViewSetting } from '../store/project';
import { uiSessionStore } from '../store/ui-session';
import { isApiDrawerOpen } from './api-browser';

export function setSpotlightBlock(blockId: string | null): void {
  const codePre = $('#codeOutput') as HTMLElement | null;
  if (!codePre) return;
  codePre.querySelectorAll('.code-line.is-spotlit').forEach((el) => el.classList.remove('is-spotlit'));
  if (!blockId) {
    codePre.classList.remove('code-block-hovering');
    return;
  }
  codePre.classList.add('code-block-hovering');
  codePre.querySelectorAll(`.code-line[data-block-id="${blockId}"]`).forEach((el) => {
    el.classList.add('is-spotlit');
  });
}

function renderConfigFieldHtml(
  field: PatternConfigField,
  value: unknown,
  ctx: PatternEvalContext
): string {
  const label = escapeHtml(t(field.labelKey));
  const keyAttr = `data-cb-key="${escapeHtml(field.key)}" data-cb-type="${field.type}"`;

  if (field.type === 'checkbox') {
    const checked = Boolean(value) ? 'checked' : '';
    return `
      <label class="cb-check">
        <input type="checkbox" ${keyAttr} ${checked} />
        <span>${label}</span>
      </label>`;
  }

  if (field.type === 'select') {
    const options = resolveFieldOptions(field, ctx);
    const curVal = String(value ?? '');
    const optsHtml = options
      .map((opt) => {
        const optLabel = opt.labelKey ? t(opt.labelKey) : (opt.label ?? opt.value);
        const sel = opt.value === curVal ? 'selected' : '';
        return `<option value="${escapeHtml(opt.value)}" ${sel}>${escapeHtml(optLabel)}</option>`;
      })
      .join('');
    return `
      <label class="cb-field">
        <span>${label}</span>
        <select ${keyAttr}>${optsHtml}</select>
      </label>`;
  }

  if (field.type === 'number') {
    const { min, max } = resolveFieldBounds(field, ctx);
    const stepAttr = field.step ? ` step="${field.step}"` : '';
    return `
      <label class="cb-field cb-field-num">
        <span>${label}</span>
        <input type="number" min="${min}" max="${max}"${stepAttr} ${keyAttr} value="${escapeHtml(String(value ?? min))}" />
      </label>`;
  }

  const phAttr = field.placeholder ? ` placeholder="${escapeHtml(field.placeholder)}"` : '';
  return `
    <label class="cb-field">
      <span>${label}</span>
      <input type="text" ${keyAttr} value="${escapeHtml(String(value ?? ''))}"${phAttr} />
    </label>`;
}

export function buildPatternConfigEditorHtml(
  blk: DeepReadonly<CodeBlockInstance>,
  ctx: PatternEvalContext
): string {
  const spec = getPatternSpec(blk.type);
  if (!spec || spec.configSchema.length === 0) return '';

  const normalized = normalizePatternConfig(spec, blk.config || {}, ctx);
  const parts: string[] = [];
  let i = 0;

  while (i < spec.configSchema.length) {
    const field = spec.configSchema[i];
    if (field.rowGroup) {
      const grp = field.rowGroup;
      const rowHtml: string[] = [];
      while (i < spec.configSchema.length && spec.configSchema[i].rowGroup === grp) {
        const f = spec.configSchema[i];
        rowHtml.push(renderConfigFieldHtml(f, normalized[f.key], ctx));
        i++;
      }
      parts.push(`<div class="cb-field-row">${rowHtml.join('')}</div>`);
    } else {
      parts.push(renderConfigFieldHtml(field, normalized[field.key], ctx));
      i++;
    }
  }

  return `
    <div class="cb-editor-head">
      <span>${spec.icon} <strong>${escapeHtml(t(`cb.${spec.id}.name`))}</strong></span>
      <button type="button" class="cb-editor-close" id="btnCloseCbEditor" title="${escapeHtml(t('modal.close'))}" aria-label="${escapeHtml(t('modal.close'))}">✕</button>
    </div>
    <div class="cb-editor-body">${parts.join('')}</div>`;
}

type EditorField = HTMLInputElement | HTMLSelectElement;

/** Counts how often somebody went into a field: what is typed during one visit is one undo step. */
let fieldVisits = 0;

function readField(field: EditorField): string | number | boolean {
  if (field instanceof HTMLInputElement && field.type === 'checkbox') return field.checked;
  if (field.type === 'number') return field.value === '' ? '' : Number(field.value);
  return field.value;
}

/** The values in the open editor. As long as the block has the same ones, nobody but the editor changed them. */
let shownConfig = '';

export function renderCodeBlocksUI(): void {
  const hintsBtn = $('#btnCodeHints') as HTMLElement | null;
  const activeBar = $('#codeBlocksActive') as HTMLElement | null;
  const editorBox = $('#codeBlockEditor') as HTMLElement | null;
  const countBadge = $('#blocksCountBadge') as HTMLElement | null;
  if (!activeBar) return;

  if (hintsBtn) {
    hintsBtn.classList.toggle('active', !!state.codeHints);
    hintsBtn.setAttribute('aria-pressed', String(!!state.codeHints));
  }

  const ctx = buildPatternContext(state, projectStore.getDerived());
  const blocks = state.codeBlocks || [];
  const { editingBlockId } = uiSessionStore.get();

  if (countBadge) {
    countBadge.textContent = String(blocks.length);
    countBadge.classList.toggle('hidden', blocks.length === 0);
  }

  if (!blocks.length) {
    activeBar.classList.add('is-empty');
    activeBar.classList.toggle('is-collapsed-empty', isApiDrawerOpen());
    activeBar.innerHTML = `<span class="cb-drop-hint">${escapeHtml(t('cb.dropHint'))}</span>`;
  } else {
    activeBar.classList.remove('is-empty', 'is-collapsed-empty');
    activeBar.innerHTML = blocks
      .map((blk) => {
        const spec = getPatternSpec(blk.type);
        if (!spec) return '';
        const normCfg = normalizePatternConfig(spec, blk.config || {}, ctx);
        const sum = spec.summary(normCfg, ctx);
        const warnObj = spec.validate(normCfg, ctx);
        const warnText = warnObj ? t(warnObj.key, warnObj.params || null) : null;
        const ram = spec.estimateSram(normCfg, ctx);
        const isEditing = editingBlockId === blk.blockId;
        const cfgBtn =
          spec.configSchema.length > 0
            ? `<button type="button" class="cb-chip-btn ${isEditing ? 'is-active' : ''}" data-cb-edit="${blk.blockId}" title="${escapeHtml(t('cb.editTitle'))}" aria-label="${escapeHtml(t('cb.editTitle'))}">⚙</button>`
            : '';
        return `
          <div class="cb-chip ${warnText ? 'has-warn' : ''} ${isEditing ? 'is-editing' : ''}"
               style="--cb-accent:${spec.color}"
               data-cb-chip="${blk.blockId}"
               title="${escapeHtml(warnText || `${t(`cb.${spec.id}.desc`)}${ram ? ` (+${ram} B SRAM)` : ''}`)}">
            <span class="cb-chip-ico">${spec.icon}</span>
            <span>${escapeHtml(t(`cb.${spec.id}.short`))}${sum ? ` <span class="cb-chip-meta">${escapeHtml(sum)}</span>` : ''}</span>
            ${warnText ? `<span class="cb-chip-warn" aria-label="Warning">!</span>` : ''}
            <button type="button" class="cb-chip-btn cb-chip-info" data-cb-info="${spec.id}" title="${escapeHtml(t('bguide.infoTitle', { name: t(`cb.${spec.id}.name`) }))}" aria-label="${escapeHtml(t('bguide.infoTitle', { name: t(`cb.${spec.id}.name`) }))}">i</button>
            ${cfgBtn}
            <button type="button" class="cb-chip-btn cb-chip-del" data-cb-del="${blk.blockId}" title="${escapeHtml(t('inspector.remove'))}" aria-label="${escapeHtml(t('inspector.remove'))}">✕</button>
          </div>`;
      })
      .join('');

    activeBar.querySelectorAll<HTMLElement>('[data-cb-chip]').forEach((chip) => {
      const bid = chip.dataset.cbChip || null;
      chip.addEventListener('mouseenter', () => setSpotlightBlock(bid));
      chip.addEventListener('mouseleave', () => setSpotlightBlock(null));
    });
    activeBar.querySelectorAll<HTMLElement>('[data-cb-info]').forEach((btn) => {
      btn.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        const type = btn.dataset.cbInfo;
        if (type) appBus.emit('modal:openBlockInfo', { type });
      });
    });
    activeBar.querySelectorAll<HTMLElement>('[data-cb-edit]').forEach((btn) => {
      btn.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        const bid = btn.dataset.cbEdit || null;
        uiSessionStore.patch({ editingBlockId: editingBlockId === bid ? null : bid });
        renderCodeBlocksUI();
      });
    });
    activeBar.querySelectorAll<HTMLElement>('[data-cb-del]').forEach((btn) => {
      btn.addEventListener('click', (e: MouseEvent) => {
        e.stopPropagation();
        const bid = btn.dataset.cbDel;
        if (bid) removeCodeBlock(bid);
      });
    });
  }

  const editBlk = blocks.find((b) => b.blockId === editingBlockId);
  if (editorBox) {
    if (!editBlk) {
      editorBox.classList.add('hidden');
      editorBox.removeAttribute('data-editing-block');
      editorBox.removeAttribute('data-editing-lang');
      editorBox.innerHTML = '';
      return;
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const isFocusedInside = Boolean(activeEl && editorBox.contains(activeEl));
    const currentLang = getLocale();
    const sameEditor =
      editorBox.dataset.editingBlock === editBlk.blockId &&
      editorBox.dataset.editingLang === currentLang &&
      !editorBox.classList.contains('hidden');

    // The fields stay while somebody types in them, except when undo gave the block other values.
    if (sameEditor && isFocusedInside && JSON.stringify(editBlk.config) === shownConfig) return;
    const focusedKey = isFocusedInside ? (activeEl as HTMLElement).dataset.cbKey : undefined;

    const html = buildPatternConfigEditorHtml(editBlk, ctx);
    if (!html) {
      uiSessionStore.patch({ editingBlockId: null });
      editorBox.classList.add('hidden');
      editorBox.innerHTML = '';
      return;
    }

    editorBox.classList.remove('hidden');
    editorBox.dataset.editingBlock = editBlk.blockId;
    editorBox.dataset.editingLang = currentLang;
    editorBox.innerHTML = html;
    shownConfig = JSON.stringify(editBlk.config);

    editorBox.querySelector<HTMLElement>('#btnCloseCbEditor')?.addEventListener('click', () => {
      uiSessionStore.patch({ editingBlockId: null });
      renderCodeBlocksUI();
    });

    editorBox.querySelectorAll<EditorField>('[data-cb-key]').forEach((inp) => {
      const key = inp.dataset.cbKey;
      if (!key) return;
      const evt = inp.tagName === 'SELECT' || inp.type === 'checkbox' ? 'change' : 'input';
      inp.addEventListener('focus', () => { fieldVisits++; });
      inp.addEventListener(evt, () => {
        const block = state.codeBlocks.find((b) => b.blockId === editBlk.blockId);
        if (!block) return;
        shownConfig = JSON.stringify({ ...block.config, [key]: readField(inp) });
        setCodeBlockField(block.blockId, key, readField(inp), `${block.blockId}:${key}:${fieldVisits}`);
      });
      if (key === focusedKey) inp.focus();
    });
  }
}

export function bindCodeBlocksEvents(): void {
  const blocksBtn = $('#btnToggleBlocksDrawer') as HTMLElement | null;
  if (blocksBtn) {
    blocksBtn.addEventListener('click', () => {
      appBus.emit('modal:openBlocksOverview');
    });
  }

  const hintsBtn = $('#btnCodeHints') as HTMLElement | null;
  if (hintsBtn) {
    hintsBtn.addEventListener('click', () => {
      setViewSetting('codeHints', !state.codeHints);
    });
  }
}
