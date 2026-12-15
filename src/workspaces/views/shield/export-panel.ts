// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Manufacturing & Lab Export Panel & Client-Side Download/Print Handlers (Serverless 1-Click ZIP, 1:1 Paper, iBOM, CNC)
import {
  buildShieldManufacturingZip,
  generatePrintablePaperTemplateHtml,
  generateShieldCncIsolationSvg,
  generateShieldIBomHtml,
  generateShieldKicadPcb,
  generateShieldPaperTemplateSvg,
  sanitizeFabSlug
} from '../../../core/shield';
import { escapeHtml, getCleanProjectName } from '../../../core/state';
import { appBus } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export type ShieldExportAction = 'zip' | 'paper-print' | 'paper-svg' | 'ibom' | 'cnc-bot' | 'cnc-top' | 'kicad' | 'qr';

function downloadBlob(filename: string, content: string | Uint8Array, mimeType: string): void {
  const part: BlobPart = typeof content === 'string' ? content : Uint8Array.from(content);
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function renderExportSectionHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  if (!store.doc) return '';
  const errs = store.preflight?.errorCount ?? 0;
  const warnHtml =
    errs > 0
      ? `<div class="shield-check-warn">${escapeHtml(t('shield.exportWarnBlocked', { count: errs }))}</div>`
      : '';

  return `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.exportTitle'))}</h4>
      ${warnHtml}
      <div class="shield-export-grid">
        <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip">⬇ ${escapeHtml(t('shield.exportZip'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="paper-print">🖨 ${escapeHtml(t('shield.exportPaper'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="paper-svg">⬇ ${escapeHtml(t('shield.exportPaperSvg'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="ibom">⬇ ${escapeHtml(t('shield.exportIbom'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="cnc-bot">⬇ ${escapeHtml(t('shield.exportCncBot'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="cnc-top">⬇ ${escapeHtml(t('shield.exportCncTop'))}</button>
        <button type="button" class="btn btn-xs" data-shield-export="kicad">⬇ ${escapeHtml(t('shield.exportKicad'))}</button>
        <button type="button" class="btn btn-xs ${store.doc.graphics.some((g) => g.kind === 'qr-project') ? 'active' : ''}" data-shield-export="qr">⊞ ${escapeHtml(t('shield.toggleQr'))}</button>
      </div>
    </div>`;
}

export async function runShieldExportAction(
  action: ShieldExportAction,
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): Promise<void> {
  if (!store.doc || !store.board) return;
  const projectName = getCleanProjectName() || `${store.board.shortName} Shield`;
  const slug = sanitizeFabSlug(projectName);
  const cachedIslands = store.pours?.islands;

  if (action === 'zip') {
    const bundle = await buildShieldManufacturingZip(store.doc, store.board, {
      projectName,
      includeCncSvg: true,
      cachedIslands,
      cachedPreflight: store.preflight
    });
    downloadBlob(bundle.filename, bundle.zipBytes, 'application/zip');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: bundle.filename }) });
    return;
  }

  if (action === 'paper-print') {
    const html = generatePrintablePaperTemplateHtml(store.doc, store.board, projectName);
    const popup = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    if (popup && popup.document) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      return;
    }
    const fname = `${slug}-Paper-1to1-TestFit.html`;
    downloadBlob(fname, html, 'text/html;charset=utf-8');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: fname }) });
    return;
  }

  if (action === 'paper-svg') {
    const svg = generateShieldPaperTemplateSvg(store.doc, store.board, projectName);
    const fname = `${slug}-Paper-1to1-TestFit.svg`;
    downloadBlob(fname, svg, 'image/svg+xml;charset=utf-8');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: fname }) });
    return;
  }

  if (action === 'ibom') {
    const html = generateShieldIBomHtml(store.doc, store.board, projectName);
    const fname = `${slug}-iBOM.html`;
    downloadBlob(fname, html, 'text/html;charset=utf-8');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: fname }) });
    return;
  }

  if (action === 'cnc-bot' || action === 'cnc-top') {
    const layer = action === 'cnc-top' ? 'F.Cu' : 'B.Cu';
    const svg = generateShieldCncIsolationSvg(store.doc, store.board, layer, {
      cachedIslands,
      mirrorX: layer === 'B.Cu'
    });
    const fname = `${slug}-CNC-${layer.replace('.', '_')}-isolation.svg`;
    downloadBlob(fname, svg, 'image/svg+xml;charset=utf-8');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: fname }) });
    return;
  }

  if (action === 'kicad') {
    const kicad = generateShieldKicadPcb(store.doc, store.board, cachedIslands);
    const fname = `${slug}.kicad_pcb`;
    downloadBlob(fname, kicad, 'text/plain;charset=utf-8');
    appBus.emit('ui:toast', { msg: t('shield.exportDone', { file: fname }) });
    return;
  }

  if (action === 'qr') {
    const baseHref = typeof window !== 'undefined' ? window.location.href.split('#')[0] : 'https://andkuc.github.io/k-comp-configurator/';
    store.toggleSilkscreenQr(`${baseHref}#shield=${slug}`);
  }
}
