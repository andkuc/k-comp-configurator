// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Guided 3-Step Manufacturing & Lab Export Cards & Client-Side Download/Print Handlers
import {
  buildShieldManufacturingZip,
  generatePrintablePaperTemplateHtml,
  generateShieldCncIsolationSvg,
  generateShieldIBomHtml,
  generateShieldKicadPcb,
  generateShieldPaperTemplateSvg,
  sanitizeFabSlug
} from '../../../core/shield';
import { escapeHtml } from '../../../core/html';
import { getCleanProjectName } from '../../../core/project-name';
import { state } from '../../../store/state';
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

export function renderExportSectionHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t'],
  isPro = true
): string {
  if (!store.doc) return '';
  const errs = store.preflight?.errorCount ?? 0;
  const hasQr = store.doc.graphics.some((g) => g.kind === 'qr-project');
  const statusBanner =
    errs > 0
      ? `<div class="shield-check-warn">⚠ ${escapeHtml(t('shield.exportWarnBlocked', { count: errs }))}</div>`
      : `<div class="shield-check-ok">✓ ${escapeHtml(store.preflight?.coachSummary || t('shield.exportTitle'))}</div>`;

  const proCard = isPro
    ? `<div class="shield-fab-card">
         <div class="shield-fab-head">${escapeHtml(t('shield.fabStep3Title'))}</div>
         <div class="shield-export-grid">
           <button type="button" class="btn btn-xs" data-shield-export="cnc-bot">⬇ ${escapeHtml(t('shield.exportCncBot'))}</button>
           <button type="button" class="btn btn-xs" data-shield-export="cnc-top">⬇ ${escapeHtml(t('shield.exportCncTop'))}</button>
           <button type="button" class="btn btn-xs" data-shield-export="kicad">⬇ ${escapeHtml(t('shield.exportKicad'))}</button>
         </div>
       </div>`
    : '';

  return `
    <div class="shield-fab-flow">
      ${statusBanner}
      <div class="shield-fab-card">
        <div class="shield-fab-head">${escapeHtml(t('shield.fabStep1Title'))}</div>
        <p class="shield-muted">${escapeHtml(t('shield.fabStep1Desc'))}</p>
        <div class="shield-export-grid">
          <button type="button" class="btn btn-xs btn-primary" data-shield-export="paper-print">🖨 ${escapeHtml(t('shield.exportPaper'))}</button>
          <button type="button" class="btn btn-xs" data-shield-export="paper-svg">⬇ ${escapeHtml(t('shield.exportPaperSvg'))}</button>
        </div>
      </div>
      <div class="shield-fab-card">
        <div class="shield-fab-head">${escapeHtml(t('shield.fabStep2Title'))}</div>
        <p class="shield-muted">${escapeHtml(t('shield.fabStep2Desc'))}</p>
        <div class="shield-export-grid">
          <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip">⬇ ${escapeHtml(t('shield.exportZip'))}</button>
          <button type="button" class="btn btn-xs" data-shield-export="ibom">⬇ ${escapeHtml(t('shield.exportIbom'))}</button>
          <button type="button" class="btn btn-xs ${hasQr ? 'active' : ''}" data-shield-export="qr">⊞ ${escapeHtml(t('shield.toggleQr'))}</button>
        </div>
      </div>
      ${proCard}
    </div>`;
}

export async function runShieldExportAction(
  action: ShieldExportAction,
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): Promise<void> {
  if (!store.doc || !store.board) return;
  const projectName = getCleanProjectName(state) || `${store.board.shortName} Shield`;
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
    const kicad = generateShieldKicadPcb(store.doc, store.board, store.pours ?? undefined);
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
