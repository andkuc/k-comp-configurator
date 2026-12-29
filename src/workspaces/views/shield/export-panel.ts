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
import { html, type Html } from '../../../core/html';
import { getCleanProjectName } from '../../../core/project-name';
import { state } from '../../../store/state';
import { appBus } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export type ShieldExportAction = 'zip' | 'paper-print' | 'paper-svg' | 'ibom' | 'cnc-bot' | 'cnc-top' | 'kicad' | 'qr';

/** Shows a page in a window of its own, where its button prints it. Returns false when the browser does not allow a window. */
function openToPrint(markup: string): boolean {
  const popup = window.open('', '_blank');
  if (!popup) return false;
  popup.document.open();
  popup.document.write(markup);
  popup.document.close();
  // The policy of the app (index.html) holds in this window, too: no script in the markup would run
  const button = popup.document.getElementById('print');
  if (button) {
    button.hidden = false;
    button.addEventListener('click', () => popup.print());
  }
  return true;
}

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
): Html | null {
  if (!store.doc) return null;
  const errs = store.preflight?.errorCount ?? 0;
  const hasQr = store.doc.graphics.some((g) => g.kind === 'qr-project');
  const statusBanner =
    errs > 0
      ? html`<div class="shield-check-warn">⚠ ${t('shield.exportWarnBlocked', { count: errs })}</div>`
      : html`<div class="shield-check-ok">✓ ${store.preflight?.coachSummary || t('shield.exportTitle')}</div>`;

  const proCard = isPro
    ? html`<div class="shield-fab-card">
         <div class="shield-fab-head">${t('shield.fabStep3Title')}</div>
         <div class="shield-export-grid">
           <button type="button" class="btn btn-xs" data-shield-export="cnc-bot">⬇ ${t('shield.exportCncBot')}</button>
           <button type="button" class="btn btn-xs" data-shield-export="cnc-top">⬇ ${t('shield.exportCncTop')}</button>
           <button type="button" class="btn btn-xs" data-shield-export="kicad">⬇ ${t('shield.exportKicad')}</button>
         </div>
       </div>`
    : '';

  return html`
    <div class="shield-fab-flow">
      ${statusBanner}
      <div class="shield-fab-card">
        <div class="shield-fab-head">${t('shield.fabStep1Title')}</div>
        <p class="shield-muted">${t('shield.fabStep1Desc')}</p>
        <div class="shield-export-grid">
          <button type="button" class="btn btn-xs btn-primary" data-shield-export="paper-print">🖨 ${t('shield.exportPaper')}</button>
          <button type="button" class="btn btn-xs" data-shield-export="paper-svg">⬇ ${t('shield.exportPaperSvg')}</button>
        </div>
      </div>
      <div class="shield-fab-card">
        <div class="shield-fab-head">${t('shield.fabStep2Title')}</div>
        <p class="shield-muted">${t('shield.fabStep2Desc')}</p>
        <div class="shield-export-grid">
          <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip">⬇ ${t('shield.exportZip')}</button>
          <button type="button" class="btn btn-xs" data-shield-export="ibom">⬇ ${t('shield.exportIbom')}</button>
          <button type="button" class="btn btn-xs ${hasQr ? 'active' : ''}" data-shield-export="qr">⊞ ${t('shield.toggleQr')}</button>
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
    if (openToPrint(html)) return;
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
