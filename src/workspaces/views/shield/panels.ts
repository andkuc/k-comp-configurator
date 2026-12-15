// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative HTML Panel Renderers for Shield PCB Workspace (Patterns, Breadboard Modules, Parts & Inspector)
import type { FootprintDef } from '../../../types';
import {
  CIRCUIT_PATTERNS,
  getFootprintDef,
  listCompatibleBoardPins,
  listGraduatableModules,
  listPlaceableFootprints,
  umToMm
} from '../../../core/shield';
import { CATALOG } from '../../../catalog';
import { escapeHtml, state } from '../../../core/state';
import { settingsStore } from '../../../store';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import { renderAStarBannerHtml, renderPourControlsHtml, renderPreflightCoachHtml } from './coach-panel';
import { renderExportSectionHtml } from './export-panel';
import type { ShieldSessionStore } from './session-store';

function renderPatternsTabHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const board = store.board;
  if (!board) return '';
  return `<div class="shield-part-list">
    ${CIRCUIT_PATTERNS.map((pat) => {
      const pins = listCompatibleBoardPins(board, pat.needsPinCap);
      const pinSel =
        pat.needsPinCap && pins.length > 0
          ? `<select class="shield-select shield-pat-pin" data-pat-pin="${pat.id}">
               ${pins.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('')}
             </select>`
          : '';
      const physics = pat.previewPhysics(board, pat.defaultParams);
      return `
      <div class="shield-pattern-card" data-pattern-card="${pat.id}">
        <div class="shield-pattern-head">
          <strong>${escapeHtml(pat.name)}</strong>
          <span class="shield-badge">${escapeHtml(pat.category.toUpperCase())}</span>
        </div>
        <div class="shield-pattern-formula">${escapeHtml(physics)}</div>
        <div class="shield-pattern-controls">
          ${pinSel}
          <button type="button" class="btn btn-xs btn-primary" data-add-pattern="${pat.id}">+ ${escapeHtml(t('shield.addPattern'))}</button>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

function renderModulesTabHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  if (!store.doc) return '';
  const catalog = state.catalog || CATALOG;
  const items = listGraduatableModules(state.active, catalog, store.doc);
  if (items.length === 0) {
    return `<div class="shield-inspector-body"><p class="shield-muted">${escapeHtml(t('shield.noModulesHint'))}</p></div>`;
  }
  return `<div class="shield-part-list">
    ${items
      .map((item) => {
        const modeBtns = item.availableModes
          .map((m) => {
            const lbl = m === 'socket-on-shield' ? t('shield.modeSocket') : (m === 'cable-breakout' ? t('shield.modeCable') : t('shield.modeDiscrete'));
            const pri = m === item.defaultMode ? 'btn-primary' : '';
            return `<button type="button" class="btn btn-xs ${pri}" data-grad-inst="${escapeHtml(item.instance.instanceId)}" data-grad-mode="${m}">${escapeHtml(lbl)}</button>`;
          })
          .join('');
        return `
        <div class="shield-pattern-card">
          <div class="shield-pattern-head">
            <strong>${escapeHtml(item.def.name)}</strong>
            <span class="shield-badge">${item.alreadyOnShield ? '✓ Shield' : `${item.wiredPinCount}p`}</span>
          </div>
          <div class="shield-pattern-controls">${modeBtns}</div>
        </div>`;
      })
      .join('')}
  </div>`;
}

function renderPartsTabHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const preset = settingsStore.get().preset;
  const all = listPlaceableFootprints(preset);
  const cats = ['all', 'passive', 'semiconductor', 'ic', 'electromech', 'connector', 'mechanical'] as const;
  const filtered = store.paletteCategory === 'all' ? all : all.filter((f) => f.category === store.paletteCategory);

  const catPills = cats
    .map(
      (c) => `<button type="button" class="shield-cat-btn ${store.paletteCategory === c ? 'active' : ''}" data-shield-cat="${c}">${escapeHtml(c === 'all' ? t('shield.catAll') : c)}</button>`
    )
    .join('');

  const items = filtered
    .map(
      (fp: FootprintDef) => `
    <button type="button" class="shield-part-btn ${store.placingFootprintId === fp.id ? 'active' : ''}" data-place-fp="${escapeHtml(fp.id)}">
      <span class="shield-part-name">${escapeHtml(fp.name)}</span>
      <span class="shield-part-meta">
        <span class="shield-badge">${escapeHtml(fp.mountType.toUpperCase())}</span>
        <span>${fp.pads.length}p</span>
      </span>
    </button>`
    )
    .join('');

  return `<div class="shield-cat-row">${catPills}</div><div class="shield-part-list">${items}</div>`;
}

export function renderShieldPaletteHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const modCount = state.active.length;
  const body =
    store.paletteTab === 'patterns'
      ? renderPatternsTabHtml(store, t)
      : store.paletteTab === 'modules'
        ? renderModulesTabHtml(store, t)
        : renderPartsTabHtml(store, t);

  return `
    <div class="shield-panel-head">
      <div class="shield-tab-strip">
        <button type="button" class="shield-tab-btn ${store.paletteTab === 'patterns' ? 'active' : ''}" data-pal-tab="patterns">${escapeHtml(t('shield.tabPatterns'))}</button>
        <button type="button" class="shield-tab-btn ${store.paletteTab === 'modules' ? 'active' : ''}" data-pal-tab="modules">${escapeHtml(t('shield.tabModules'))}${modCount ? ` (${modCount})` : ''}</button>
        <button type="button" class="shield-tab-btn ${store.paletteTab === 'parts' ? 'active' : ''}" data-pal-tab="parts">${escapeHtml(t('shield.tabParts'))}</button>
      </div>
      <button type="button" class="btn btn-xs" data-shield-side title="${escapeHtml(t('shield.toggleSide'))}">
        ${store.activeSide === 'top' ? 'Top' : 'Bot'}
      </button>
    </div>
    ${body}`;
}

export function renderShieldInspectorHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t'],
  derived: DerivedWorkspace
): string {
  const part = store.getSelectedPart();
  const asm = store.assembly;
  const collisions = asm?.collisions || [];
  const net = derived.netlist;
  const signals = net.shieldSignals || [];

  let partSection = `<p class="shield-muted">${escapeHtml(t('shield.selectHint'))}</p>`;
  if (part) {
    const fp = getFootprintDef(part.footprintId);
    const patInst = part.patternInstanceId ? store.doc?.patterns.find((p) => p.id === part.patternInstanceId) : null;
    partSection = `
      <div class="shield-prop-card">
        <div class="shield-prop-head">
          <strong>${escapeHtml(part.refDes)}</strong>
          <span class="shield-badge">${part.locked ? escapeHtml(t('shield.locked')) : part.side.toUpperCase()}</span>
        </div>
        <div class="shield-prop-sub">${escapeHtml(fp?.name || part.footprintId)}</div>
        ${
          patInst
            ? `<div class="shield-pat-banner">
                 <span>Pattern: <strong>${escapeHtml(patInst.label)}</strong></span>
                 <button type="button" class="btn btn-xs" data-explode-pat="${escapeHtml(patInst.id)}">${escapeHtml(t('shield.explodePattern'))}</button>
               </div>`
            : ''
        }
        <label class="shield-field">
          <span>RefDes</span>
          <input type="text" data-prop-ref value="${escapeHtml(part.refDes)}" ${part.locked ? 'disabled' : ''} />
        </label>
        <label class="shield-field">
          <span>${escapeHtml(t('shield.valueLabel'))}</span>
          <input type="text" data-prop-val value="${escapeHtml(part.valueLabel)}" ${part.locked ? 'disabled' : ''} />
        </label>
        <div class="shield-prop-coords">
          <span>X: ${umToMm(part.xUm).toFixed(2)} mm</span>
          <span>Y: ${umToMm(part.yUm).toFixed(2)} mm</span>
          <span>${part.rotationDeg}°</span>
        </div>
        ${
          part.locked
            ? `<p class="shield-muted">${escapeHtml(t('shield.lockedHeaderHint'))}</p>`
            : `<div class="shield-prop-actions">
                 <button type="button" class="btn btn-xs" data-part-act="rotate">↻ 90° (R)</button>
                 <button type="button" class="btn btn-xs" data-part-act="flip">⇅ Top/Bot (F)</button>
                 <button type="button" class="btn btn-xs btn-danger" data-part-act="delete">✕</button>
               </div>`
        }
      </div>`;
  }

  const signalsHtml =
    signals.length === 0
      ? `<p class="shield-muted">${escapeHtml(t('shield.noSignalsHint'))}</p>`
      : signals
          .map(
            (s) => `<div class="shield-signal-chip">
              <strong>${escapeHtml(s.label)}</strong>
              <span>${escapeHtml(s.boardPinId)} · ${escapeHtml(s.kind)}${s.dividerRatio ? ` ×${s.dividerRatio.toFixed(2)}` : ''}</span>
            </div>`
          )
          .join('');

  const collisionHtml =
    collisions.length === 0
      ? `<div class="shield-check-ok">✓ ${escapeHtml(t('shield.noCollisions'))}</div>`
      : collisions.map((c) => `<div class="shield-check-err">⚠ ${escapeHtml(c.message)}</div>`).join('');

  return `
    <div class="shield-panel-head"><strong>${escapeHtml(t('shield.inspectorTitle'))}</strong></div>
    <div class="shield-inspector-body">
      ${renderAStarBannerHtml(store, t)}
      ${renderPreflightCoachHtml(store, t)}
      ${renderExportSectionHtml(store, t)}
      ${renderPourControlsHtml(store, t)}
      ${partSection}
      <div class="shield-section">
        <h4>${escapeHtml(t('shield.signalsTitle'))} (${signals.length})</h4>
        ${signalsHtml}
      </div>
      <div class="shield-section">
        <h4>${escapeHtml(t('shield.assemblyTitle'))}</h4>
        <div class="shield-kv"><span>${escapeHtml(t('shield.stackHeight'))}</span><strong>${asm ? `${(asm.stackHeightUm / 1000).toFixed(1)} mm` : '—'}</strong></div>
        <div class="shield-kv"><span>${escapeHtml(t('shield.enclosureHints'))}</span><strong>${asm ? asm.enclosureFeatures.length : 0}×</strong></div>
        <div class="shield-kv"><span>${escapeHtml(t('ws.kpiNetlist'))}</span><strong>${net.stats.totalNets} Nets · ${net.stats.totalConnections} Wires</strong></div>
        ${collisionHtml}
      </div>
    </div>`;
}

export function renderUnsupportedShieldHtml(derived: DerivedWorkspace, t: WorkspaceContext['t']): string {
  const mech = derived.board.mechanical;
  return `
    <div class="ws-stage-card">
      <div class="ws-stage-head">
        <div>
          <span class="ws-pill-tag">${escapeHtml(derived.board.shortName)}</span>
          <h2>${escapeHtml(t('shield.unsupportedTitle'))}</h2>
          <p>${escapeHtml(t('shield.unsupportedDesc', { board: derived.board.name }))}</p>
        </div>
        <div class="ws-stage-actions">
          <button type="button" class="btn btn-primary btn-sm" data-ws-return="hardware">← ${escapeHtml(t('ws.backToHardware'))}</button>
        </div>
      </div>
      <div class="ws-kpi-grid">
        <div class="ws-kpi"><span class="ws-kpi-lbl">${escapeHtml(t('ws.kpiBoardDims'))}</span><strong>${mech ? `${mech.widthMm.toFixed(1)} × ${mech.heightMm.toFixed(1)} mm` : '—'}</strong></div>
        <div class="ws-kpi"><span class="ws-kpi-lbl">${escapeHtml(t('shield.enclosureHints'))}</span><strong>${mech?.enclosureFeatures?.length || 0}×</strong></div>
      </div>
    </div>`;
}
