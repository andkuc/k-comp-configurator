// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 4-Phase Navigation Header, Contextual Mini-Toolbar & Floating Canvas HUD Templates for Shield PCB Editor
import { escapeHtml } from '../../../core/state';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export function renderShieldHeaderHtml(
  store: ShieldSessionStore,
  derived: DerivedWorkspace,
  t: WorkspaceContext['t'],
  isPro: boolean
): string {
  const doc = store.doc;
  const mech = derived.board.mechanical;
  if (!doc || !mech) return '';

  const syncedPartsCount = doc.parts.filter(
    (p) => p.role !== 'base-header' && p.role !== 'mounting-hole' && p.role !== 'standoff' && p.role !== 'jumper' && p.role !== 'testpoint'
  ).length;
  const openAir = store.preflight?.connectivity.totalAirwires ?? 0;
  const totalRoutable = store.preflight?.connectivity.totalRoutableNets ?? 0;
  const errCount = store.preflight?.errorCount ?? 0;
  const warnCount = store.preflight?.warningCount ?? 0;

  const routeBadge =
    totalRoutable === 0
      ? ''
      : openAir === 0
        ? `<span class="shield-step-badge is-ok">✓ ${escapeHtml(t('shield.allRoutedBadge'))}</span>`
        : `<span class="shield-step-badge is-warn">${escapeHtml(t('shield.openAirwiresBadge', { count: openAir }))}</span>`;

  const checkBadge =
    errCount > 0
      ? `<span class="shield-step-badge is-err">⚠ ${errCount}</span>`
      : warnCount > 0
        ? `<span class="shield-step-badge is-warn">! ${warnCount}</span>`
        : `<span class="shield-step-badge is-ok">✓</span>`;

  const presets = mech.shieldPresets || [];
  const presetOpts = presets
    .map((p) => `<option value="${escapeHtml(p.id)}" ${doc.outline.presetId === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`)
    .join('');

  const gridChoices = isPro
    ? [
        { um: 2540, label: '2.54 mm' },
        { um: 1270, label: '1.27 mm' },
        { um: 635, label: '0.635 mm' },
        { um: 100, label: '0.10 mm' }
      ]
    : [
        { um: 2540, label: '2.54 mm' },
        { um: 1270, label: '1.27 mm' },
        { um: 635, label: '0.635 mm' }
      ];
  const gridOpts = gridChoices
    .map((g) => `<option value="${g.um}" ${store.gridUm === g.um ? 'selected' : ''}>Grid ${g.label}</option>`)
    .join('');

  const hasBotPour = doc.zones.some((z) => z.netId === 'NET_GND' && z.layer === 'B.Cu');
  const layerLabel = store.activeLayer === 'F.Cu' ? t('shield.layerTopShort') : t('shield.layerBotShort');

  let contextRow = '';
  if (store.phase === 'place') {
    contextRow = `
      ${presets.length ? `<select class="shield-select" data-shield-preset aria-label="Shield Preset">${presetOpts}</select>` : ''}
      <select class="shield-select" data-shield-grid aria-label="Grid">${gridOpts}</select>
      ${
        isPro
          ? `<select class="shield-select" data-shield-rules aria-label="Manufacturing Profile">
               <option value="fab-standard-2layer" ${doc.rules.profileId === 'fab-standard-2layer' ? 'selected' : ''}>${escapeHtml(t('shield.fabStandard'))}</option>
               <option value="lab-cnc-mill" ${doc.rules.profileId === 'lab-cnc-mill' ? 'selected' : ''}>${escapeHtml(t('shield.fabCnc'))}</option>
             </select>`
          : ''
      }
      <button type="button" class="btn btn-xs" data-shield-side title="${escapeHtml(t('shield.toggleSide'))}">
        ${store.activeSide === 'top' ? 'Top' : 'Bot'}
      </button>`;
  } else if (store.phase === 'route') {
    contextRow = `
      <button type="button" class="btn btn-xs ${store.toolMode === 'select' ? 'btn-primary' : ''}" data-tool-mode="select">${escapeHtml(t('shield.toolSelect'))}</button>
      <button type="button" class="btn btn-xs ${store.toolMode === 'route' ? 'btn-primary' : ''}" data-tool-mode="route" title="${escapeHtml(t('shield.routeHint'))}">${escapeHtml(t('shield.toolRoute'))} (W)</button>
      <button type="button" class="btn btn-xs ${store.toolMode === 'via' ? 'btn-primary' : ''}" data-tool-mode="via" title="Via + Layer Flip (V)">Via (V)</button>
      <button type="button" class="btn btn-xs shield-layer-btn ${store.activeLayer === 'F.Cu' ? 'is-layer-top' : 'is-layer-bot'}" data-toggle-layer title="${escapeHtml(t('shield.toggleLayer'))}">${escapeHtml(layerLabel)}</button>
      <span class="shield-tb-sep"></span>
      <button type="button" class="btn btn-xs" data-act="astar" title="${escapeHtml(t('shield.astarHint'))}">✨ ${escapeHtml(t('shield.astarBtn'))}</button>
      <button type="button" class="btn btn-xs ${hasBotPour ? 'active' : ''}" data-act="gnd-pour" title="${escapeHtml(t('shield.gndPourTitle'))}">GND Pour</button>
      <select class="shield-select" data-shield-grid aria-label="Grid">${gridOpts}</select>`;
  } else if (store.phase === 'check') {
    contextRow = `
      <button type="button" class="btn btn-xs ${store.viewMode === '2d' ? 'btn-primary' : ''}" data-view-mode="2d">2D</button>
      <button type="button" class="btn btn-xs ${store.viewMode === '3d' ? 'btn-primary' : ''}" data-view-mode="3d">${escapeHtml(t('shield.view3d'))}</button>
      <button type="button" class="btn btn-xs ${store.viewMode === 'stackup' ? 'btn-primary' : ''}" data-view-mode="stackup">2.5D Stack-Up</button>
      ${
        store.viewMode === 'stackup'
          ? `<button type="button" class="btn btn-xs" data-stackup-axis>${store.stackupAxis === 'front' ? 'X–Z Front' : 'Y–Z Side'}</button>`
          : ''
      }
      ${
        isPro && store.viewMode === '2d'
          ? `<button type="button" class="btn btn-xs ${store.showIpcOverlay ? 'active' : ''}" data-toggle="ipc" title="${escapeHtml(t('shield.ipcHint'))}">IPC-2221</button>`
          : ''
      }`;
  } else {
    contextRow = `
      ${
        isPro
          ? `<select class="shield-select" data-shield-rules aria-label="Manufacturing Profile">
               <option value="fab-standard-2layer" ${doc.rules.profileId === 'fab-standard-2layer' ? 'selected' : ''}>${escapeHtml(t('shield.fabStandard'))}</option>
               <option value="lab-cnc-mill" ${doc.rules.profileId === 'lab-cnc-mill' ? 'selected' : ''}>${escapeHtml(t('shield.fabCnc'))}</option>
             </select>`
          : `<span class="shield-tb-meta">${escapeHtml(t('shield.fabStandard'))}</span>`
      }
      <button type="button" class="btn btn-xs btn-primary" data-shield-export="zip">⬇ ${escapeHtml(t('shield.exportZip'))}</button>
      <button type="button" class="btn btn-xs" data-shield-export="paper-print">🖨 ${escapeHtml(t('shield.exportPaper'))}</button>`;
  }

  const hdrSummary = `${mech.headers.length}× (${mech.headers.map((h) => `${h.pinCount}p @ ${h.pitchMm}mm`).join(', ')})`;
  return `
    <div class="shield-header-bar">
      <div class="shield-header-top">
        <span class="shield-tb-board" title="${escapeHtml(hdrSummary)}">${escapeHtml(derived.board.shortName)} · ${mech.widthMm.toFixed(1)} × ${mech.heightMm.toFixed(1)} mm</span>
        <nav class="shield-stepper" role="tablist" aria-label="Shield PCB Workflow">
          <button type="button" class="shield-step-btn ${store.phase === 'place' ? 'active' : ''}" data-shield-phase="place" role="tab" aria-selected="${store.phase === 'place'}">
            <span>${escapeHtml(t('shield.phasePlace'))}</span>
            <span class="shield-step-badge">${syncedPartsCount}</span>
          </button>
          <button type="button" class="shield-step-btn ${store.phase === 'route' ? 'active' : ''}" data-shield-phase="route" role="tab" aria-selected="${store.phase === 'route'}">
            <span>${escapeHtml(t('shield.phaseRoute'))}</span>
            ${routeBadge}
          </button>
          <button type="button" class="shield-step-btn ${store.phase === 'check' ? 'active' : ''}" data-shield-phase="check" role="tab" aria-selected="${store.phase === 'check'}">
            <span>${escapeHtml(t('shield.phaseCheck'))}</span>
            ${checkBadge}
          </button>
          <button type="button" class="shield-step-btn ${store.phase === 'fabricate' ? 'active' : ''}" data-shield-phase="fabricate" role="tab" aria-selected="${store.phase === 'fabricate'}">
            <span>${escapeHtml(t('shield.phaseFabricate'))}</span>
          </button>
        </nav>
        <div class="shield-header-actions">
          <button type="button" class="btn btn-xs" data-act="undo" ${store.commands.canUndo() ? '' : 'disabled'} title="Undo (Ctrl+Z)">↶</button>
          <button type="button" class="btn btn-xs" data-act="redo" ${store.commands.canRedo() ? '' : 'disabled'} title="Redo (Ctrl+Y)">↷</button>
          <button type="button" class="btn btn-xs" data-ws-return="hardware">← ${escapeHtml(t('shield.backToHardwareShort'))}</button>
        </div>
      </div>
      <div class="shield-context-bar">
        ${contextRow}
      </div>
    </div>`;
}

export function renderCanvasHudHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): string {
  const electricalCount = (store.doc?.parts || []).filter(
    (p) => p.role !== 'base-header' && p.role !== 'mounting-hole' && p.role !== 'standoff' && p.role !== 'jumper' && p.role !== 'testpoint'
  ).length;

  const legendHtml =
    store.viewMode === '2d' && store.canvasStyle === 'cad'
      ? `<div class="shield-canvas-legend" aria-label="Layer legend">
           <span class="shield-leg-item"><span class="shield-leg-dot is-top"></span>${escapeHtml(t('shield.legendTop'))}</span>
           <span class="shield-leg-item"><span class="shield-leg-dot is-bot"></span>${escapeHtml(t('shield.legendBot'))}</span>
           <span class="shield-leg-item"><span class="shield-leg-dot is-air"></span>${escapeHtml(t('shield.legendAir'))}</span>
         </div>`
      : '';

  const emptyHintHtml =
    electricalCount === 0 && store.viewMode === '2d'
      ? `<div class="shield-empty-banner">
           <span>${escapeHtml(t('shield.emptyCanvasHint'))}</span>
           <button type="button" class="btn btn-xs btn-primary" data-ws-return="hardware">← ${escapeHtml(t('shield.goToHardware'))}</button>
         </div>`
      : '';

  const viewControls =
    store.viewMode === '2d'
      ? `<button type="button" class="shield-hud-btn ${store.canvasStyle === 'cad' ? 'active' : ''}" data-canvas-style="cad">${escapeHtml(t('shield.viewCad'))}</button>
         <button type="button" class="shield-hud-btn ${store.canvasStyle === 'preview' ? 'active' : ''}" data-canvas-style="preview">${escapeHtml(t('shield.viewBoardPreview'))}</button>
         <span class="shield-hud-sep"></span>
         <button type="button" class="shield-hud-btn ${store.showXRay ? 'active' : ''}" data-toggle="xray">X-Ray</button>
         <button type="button" class="shield-hud-btn ${store.showKeepOuts ? 'active' : ''}" data-toggle="keepouts">Keep-Outs</button>
         <span class="shield-hud-sep"></span>
         <button type="button" class="shield-hud-btn" data-act="zoom-out" title="Zoom out">−</button>
         <button type="button" class="shield-hud-btn" data-act="zoom-in" title="Zoom in">+</button>
         <button type="button" class="shield-hud-btn" data-act="fit">${escapeHtml(t('shield.fit'))}</button>`
      : store.viewMode === '3d'
        ? `<button type="button" class="shield-hud-btn" data-cam3d="iso">${escapeHtml(t('shield.camIso'))}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="top">${escapeHtml(t('shield.camTop'))}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="front">${escapeHtml(t('shield.camFront'))}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="side">${escapeHtml(t('shield.camSide'))}</button>
           <span class="shield-hud-sep"></span>
           <label class="shield-explode-wrap">
             <span>${escapeHtml(t('shield.explodeLabel'))}</span>
             <input type="range" min="0" max="100" step="1" value="${Math.round(store.explodeFactor * 100)}" data-shield-explode aria-label="${escapeHtml(t('shield.explodeLabel'))}" />
           </label>`
        : `<button type="button" class="shield-hud-btn" data-stackup-axis>${store.stackupAxis === 'front' ? 'X–Z Front' : 'Y–Z Side'}</button>`;

  return `
    ${legendHtml}
    ${emptyHintHtml}
    <div class="shield-canvas-tooltip hidden" data-shield-tooltip></div>
    <div class="shield-canvas-hud">
      <button type="button" class="shield-hud-btn ${store.viewMode === '2d' ? 'active' : ''}" data-view-mode="2d">2D</button>
      <button type="button" class="shield-hud-btn ${store.viewMode === '3d' ? 'active' : ''}" data-view-mode="3d">${escapeHtml(t('shield.view3d'))}</button>
      <button type="button" class="shield-hud-btn ${store.viewMode === 'stackup' ? 'active' : ''}" data-view-mode="stackup">2.5D Stack-Up</button>
      <span class="shield-hud-sep"></span>
      ${viewControls}
    </div>`;
}
