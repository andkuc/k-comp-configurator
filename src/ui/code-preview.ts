// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Inspector Code Preview Renderer — Multi-Language Syntax Highlighting, Jump Anchors & UI Sync
import type { DipSwitchState } from '../types';
import { buildSketchRenderData } from '../core/codegen';
import { escapeHtml } from '../core/html';
import { state } from '../core/state';
import { t } from '../i18n/index';
import { $ } from './dom-utils';

export function renderSketchCode(dipStates: ReadonlyArray<DipSwitchState>): void {
  const { emitter, model } = buildSketchRenderData(dipStates);
  state.latestSketch = model.plainText;

  // Sync language-aware UI labels (jump anchor, download button & tab badge)
  const incBtn = $('#codeJumpBar [data-jump-target="includes"]') as HTMLElement | null;
  if (incBtn) incBtn.textContent = emitter.importsJumpLabel;
  const dlBtn = $('#btnDownloadIno') as HTMLElement | null;
  if (dlBtn) {
    dlBtn.textContent = emitter.fileExt === '.py' ? t('inspector.downloadPy') : t('inspector.downloadIno');
  }
  const tabLbl = $('[data-tab="tabCode"] span') as HTMLElement | null;
  if (tabLbl) {
    tabLbl.textContent = emitter.fileExt === '.py' ? t('inspector.tabCodePy') : t('inspector.tabCode');
  }

  const codeEl = $('#codeOutput code') as HTMLElement | null;
  if (!codeEl) return;

  // Render per-line spans with line numbers, Multi-Spot Hover Highlighting, TODO zones & jump anchors
  let seenInc = false;
  const html = model.lines
    .map((ln, idx) => {
      const inner = ln.text ? emitter.highlightLine(ln.text) : '';
      const cls = `code-line${ln.isTodo ? ' is-todo' : ''}${ln.hwId ? ' has-hw-link' : ''}`;
      const attr = ln.blockId ? ` data-block-id="${escapeHtml(ln.blockId)}"` : '';
      const hwAttr = ln.hwId ? ` data-hw-id="${escapeHtml(ln.hwId)}"` : '';
      const trimmed = (ln.text || '').trim();
      const jump = emitter.detectJumpAnchor(trimmed, seenInc);
      if (jump === 'includes') seenInc = true;
      const jumpAttr = jump ? ` data-jump="${jump}"` : '';
      return `<span class="${cls}" data-ln="${idx + 1}"${attr}${hwAttr}${jumpAttr}>${inner}</span>`;
    })
    .join('\n');

  codeEl.innerHTML = html;
}
