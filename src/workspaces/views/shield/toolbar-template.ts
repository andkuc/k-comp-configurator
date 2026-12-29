// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// 4-Phase Header, Unified Canvas View HUD & Interactive Status Bar Templates for Shield PCB Editor
import { countHiddenShieldLayers, formatGridButtonSummary } from '../../../core/shield';
import { html, type Html } from '../../../core/html';
import type { DerivedWorkspace } from '../../../types';
import type { WorkspaceContext } from '../../types';
import type { Shield3DBoards, ShieldSessionStore, ShieldViewMode } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

/** Parts of the circuit and its modules: without headers, mechanics, jumpers and test points. */
export function countBomParts(doc: ShieldSessionStore['doc']): number {
  return (doc?.parts ?? []).filter(
    (p) => p.role !== 'base-header' && p.role !== 'mounting-hole' && p.role !== 'standoff' && p.role !== 'jumper' && p.role !== 'testpoint'
  ).length;
}

export function renderShieldHeaderHtml(
  store: ShieldSessionStore,
  derived: DerivedWorkspace,
  t: WorkspaceContext['t']
): Html | null {
  const doc = store.doc;
  const mech = derived.board.mechanical;
  if (!doc || !mech) return null;

  const syncedPartsCount = countBomParts(doc);
  const openAir = store.preflight?.connectivity.totalAirwires ?? 0;
  const totalRoutable = store.preflight?.connectivity.totalRoutableNets ?? 0;
  const errCount = store.preflight?.errorCount ?? 0;
  const warnCount = store.preflight?.warningCount ?? 0;

  const routeBadge =
    totalRoutable === 0
      ? ''
      : openAir === 0
        ? html`<span class="shield-step-badge is-ok">✓ ${t('shield.allRoutedBadge')}</span>`
        : html`<span class="shield-step-badge is-warn">${t('shield.openAirwiresBadge', { count: openAir })}</span>`;

  const checkBadge =
    errCount > 0
      ? html`<span class="shield-step-badge is-err">⚠ ${errCount}</span>`
      : warnCount > 0
        ? html`<span class="shield-step-badge is-warn">! ${warnCount}</span>`
        : html`<span class="shield-step-badge is-ok">✓</span>`;

  const hdrSummary = `${mech.headers.length}× (${mech.headers.map((h) => `${h.pinCount}p @ ${h.pitchMm}mm`).join(', ')})`;
  return html`
    <div class="shield-header-top">
      <span class="shield-tb-board" title="${hdrSummary}">${derived.board.shortName} · ${mech.widthMm.toFixed(1)} × ${mech.heightMm.toFixed(1)} mm</span>
      <nav class="shield-stepper" role="tablist" aria-label="Shield PCB Workflow">
        <button type="button" class="shield-step-btn ${store.phase === 'place' ? 'active' : ''}" data-shield-phase="place" role="tab" aria-selected="${String(store.phase === 'place')}">
          <span>${t('shield.phasePlace')}</span>
          <span class="shield-step-badge">${syncedPartsCount}</span>
        </button>
        <button type="button" class="shield-step-btn ${store.phase === 'route' ? 'active' : ''}" data-shield-phase="route" role="tab" aria-selected="${String(store.phase === 'route')}">
          <span>${t('shield.phaseRoute')}</span>
          ${routeBadge}
        </button>
        <button type="button" class="shield-step-btn ${store.phase === 'check' ? 'active' : ''}" data-shield-phase="check" role="tab" aria-selected="${String(store.phase === 'check')}">
          <span>${t('shield.phaseCheck')}</span>
          ${checkBadge}
        </button>
        <button type="button" class="shield-step-btn ${store.phase === 'fabricate' ? 'active' : ''}" data-shield-phase="fabricate" role="tab" aria-selected="${String(store.phase === 'fabricate')}">
          <span>${t('shield.phaseFabricate')}</span>
        </button>
      </nav>
      <div class="shield-header-actions">
        <button type="button" class="btn btn-xs" data-act="undo" ${store.commands.canUndo() ? '' : 'disabled'} title="Undo (Ctrl+Z)" aria-label="Undo (Ctrl+Z)">↶</button>
        <button type="button" class="btn btn-xs" data-act="redo" ${store.commands.canRedo() ? '' : 'disabled'} title="Redo (Ctrl+Y)" aria-label="Redo (Ctrl+Y)">↷</button>
        <button type="button" class="btn btn-xs" data-ws-return="hardware">← ${t('shield.backToHardwareShort')}</button>
      </div>
    </div>`;
}

const BOARDS_3D: ReadonlyArray<readonly [id: Shield3DBoards, labelKey: string]> = [
  ['both', 'shield.boards3dBoth'],
  ['shield', 'shield.boards3dShield'],
  ['board', 'shield.boards3dBoard']
];

export function renderCanvasHudHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): Html {
  const legItems: Html[] = [];
  if (store.layerVisibility['F.Cu']) {
    legItems.push(html`<span class="shield-leg-item"><span class="shield-leg-dot is-top"></span>${t('shield.legendTop')}</span>`);
  }
  if (store.layerVisibility['B.Cu']) {
    legItems.push(html`<span class="shield-leg-item"><span class="shield-leg-dot is-bot"></span>${t('shield.legendBot')}</span>`);
  }
  if (store.showRatsnest) {
    legItems.push(html`<span class="shield-leg-item"><span class="shield-leg-dot is-air"></span>${t('shield.legendAir')}</span>`);
  }

  const legendHtml =
    store.viewMode === '2d' && store.canvasStyle === 'cad' && legItems.length > 0
      ? html`<div class="shield-canvas-legend" aria-label="Layer legend">${legItems}</div>`
      : '';

  const boardsHtml =
    store.viewMode === '3d'
      ? html`<div class="shield-boards3d" role="group" aria-label="${t('shield.boards3dLabel')}">${BOARDS_3D.map(([id, labelKey]) =>
          html`<button type="button" class="shield-hud-btn ${store.boards3d === id ? 'active' : ''}" data-boards3d="${id}" aria-pressed="${String(store.boards3d === id)}">${t(labelKey)}</button>`)}</div>`
      : '';

  const viewControls =
    store.viewMode === '2d'
      ? html`<button type="button" class="shield-hud-btn ${store.canvasStyle === 'cad' ? 'active' : ''}" data-canvas-style="cad">${t('shield.viewCad')}</button>
         <button type="button" class="shield-hud-btn ${store.canvasStyle === 'preview' ? 'active' : ''}" data-canvas-style="preview">${t('shield.viewBoardPreview')}</button>
         <button type="button" class="shield-hud-btn ${store.viewFromBelow ? 'active' : ''}" data-act="view-below" aria-pressed="${String(store.viewFromBelow)}" title="${t('shield.viewFromBelowTip')}">⇋ ${t('shield.viewFromBelow')}</button>
         <span class="shield-hud-sep"></span>
         <button type="button" class="shield-hud-btn" data-act="zoom-out" title="Zoom out" aria-label="Zoom out">−</button>
         <button type="button" class="shield-hud-btn" data-act="zoom-in" title="Zoom in" aria-label="Zoom in">+</button>
         <button type="button" class="shield-hud-btn" data-act="fit">${t('shield.fit')}</button>`
      : store.viewMode === '3d'
        ? html`<button type="button" class="shield-hud-btn" data-cam3d="iso">${t('shield.camIso')}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="top">${t('shield.camTop')}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="front">${t('shield.camFront')}</button>
           <button type="button" class="shield-hud-btn" data-cam3d="side">${t('shield.camSide')}</button>
           <span class="shield-hud-sep"></span>
           <label class="shield-explode-wrap">
             <span>${t('shield.explodeLabel')}</span>
             <input type="range" min="0" max="100" step="1" value="${Math.round(store.explodeFactor * 100)}" data-shield-explode aria-label="${t('shield.explodeLabel')}" ${store.boards3d === 'both' ? '' : 'disabled'} />
           </label>`
        : ''; // the section view has its own switches beside the pictures

  // Unmissable hint so the mirrored solder-side view (#73) is never mistaken for the top side
  const belowBadge =
    store.viewMode === '2d' && store.viewFromBelow
      ? html`<div class="shield-view-below-badge" role="status" data-shield-view-below>⇋ ${t('shield.viewFromBelowBadge')}</div>`
      : '';

  return html`
    ${legendHtml}
    ${boardsHtml}
    ${belowBadge}
    <div class="shield-canvas-tooltip hidden" data-shield-tooltip></div>
    <div class="shield-canvas-hud">
      <button type="button" class="shield-hud-btn ${store.viewMode === '2d' ? 'active' : ''}" data-view-mode="2d">2D</button>
      <button type="button" class="shield-hud-btn ${store.viewMode === '3d' ? 'active' : ''}" data-view-mode="3d">${t('shield.view3d')}</button>
      <button type="button" class="shield-hud-btn ${store.viewMode === 'section' ? 'active' : ''}" data-view-mode="section">${t('shield.viewSection')}</button>
      ${viewControls ? html`<span class="shield-hud-sep"></span>${viewControls}` : ''}
    </div>`;
}

/** What the mouse and the keys do in each view, in the status bar. */
export const SHORTCUT_HINTS: Readonly<Record<ShieldViewMode, string>> = {
  '2d': 'shield.shortcutBar',
  '3d': 'shield.view3dHint',
  section: 'shield.cutHint'
};

export function renderShieldStatusBarHtml(
  store: ShieldSessionStore,
  caps: ShieldSkillCapabilities,
  t: WorkspaceContext['t'],
  cliOpen = false
): Html {
  const gridSummary = formatGridButtonSummary({ ...store.gridConfig, unit: store.unit }, store.altGridActive && caps.allowAltGrid);
  const gridOff = store.gridConfig.style === 'off';
  const hiddenLayers = countHiddenShieldLayers(store.layerVisibility, caps.availableLayers);
  const layerBadge = hiddenLayers > 0 ? html`<span class="shield-status-pill-badge">−${hiddenLayers}</span>` : '';
  const cliToggleHtml = caps.showCommandLineToggle
    ? html`<button type="button" class="shield-status-btn ${cliOpen ? 'active' : ''}" data-toggle-cli aria-expanded="${String(cliOpen)}" title="${t('shield.cliToggleTip')}" aria-label="${t('shield.cliToggleTip')}">&gt;_</button>`
    : '';

  return html`
    <div class="shield-status-hud">
      <div class="shield-status-left">
        <button type="button" class="shield-status-btn ${store.openPopover === 'grid' ? 'active' : ''} ${store.altGridActive && caps.allowAltGrid ? 'is-alt' : ''}" data-toggle-popover="grid" aria-expanded="${String(store.openPopover === 'grid')}" title="${t('shield.gridButtonTip')}">
          ⊞ ${gridSummary}${gridOff ? ` · ${t('shield.gridOff')}` : ''}
        </button>
        <button type="button" class="shield-status-btn ${store.openPopover === 'layers' ? 'active' : ''}" data-toggle-popover="layers" aria-expanded="${String(store.openPopover === 'layers')}" title="${t('shield.layersButtonTip')}">
          ⧉ ${t('shield.layersButtonLabel')}${layerBadge}
        </button>
        ${cliToggleHtml}
        <span data-shield-hud-stats>—</span>
      </div>
      <span class="shield-status-hint" data-shield-shortcut-hint>${t(SHORTCUT_HINTS[store.viewMode])}</span>
      <span data-shield-cursor>—</span>
    </div>`;
}
