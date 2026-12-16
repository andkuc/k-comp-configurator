// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Layout-Only Shield Left Sidebar (Synced BOM + Mechanics) & Contextual Phase-Driven Right Inspector
import { CATALOG } from '../../../catalog';
import { getDiscretePartDef } from '../../../core/circuit';
import { buildStandoffFootprintId, getFootprintDef, makeDefaultStandoffParams, umToMm } from '../../../core/shield';
import { escapeHtml, state } from '../../../core/state';
import type { DerivedWorkspace } from '../../../store/bus';
import type { PlacedShieldPart } from '../../../types';
import type { WorkspaceContext } from '../../types';
import { renderAStarBannerHtml, renderPourControlsHtml, renderPreflightCoachHtml } from './coach-panel';
import { renderExportSectionHtml } from './export-panel';
import { renderMechPartControlsHtml } from './mech-inspector';
import { renderOutlineInspectorHtml } from './outline-inspector';
import type { ShieldSessionStore } from './session-store';

function isElectricalPart(part: PlacedShieldPart): boolean {
  return (
    part.role !== 'base-header' &&
    part.role !== 'mounting-hole' &&
    part.role !== 'standoff' &&
    part.role !== 'jumper' &&
    part.role !== 'testpoint'
  );
}

export function renderShieldPaletteHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const doc = store.doc;
  if (!doc) return '';

  const electricalParts = doc.parts.filter(isElectricalPart);
  const bomItems =
    electricalParts.length === 0
      ? `<p class="shield-muted">${escapeHtml(t('shield.bomEmpty'))}</p>
         <button type="button" class="btn btn-xs btn-primary" data-ws-return="hardware">← ${escapeHtml(t('shield.goToHardware'))}</button>`
      : electricalParts
          .map((p) => {
            const fp = getFootprintDef(p.footprintId);
            const activeCls = store.selectedPartId === p.id ? 'active' : '';
            const badge =
              p.role === 'module-bridge'
                ? (p.moduleBridgeMode === 'cable-breakout'
                    ? t('shield.modeCable')
                    : p.moduleBridgeMode === 'solder-on-shield'
                      ? t('shield.modeSolder')
                      : t('shield.modeSocket'))
                : (fp?.mountType.toUpperCase() || 'THT');
            return `
              <button type="button" class="shield-part-btn ${activeCls}" data-select-shield-part="${escapeHtml(p.id)}">
                <span class="shield-part-name">${escapeHtml(p.refDes)} · ${escapeHtml(p.valueLabel || fp?.name || p.footprintId)}</span>
                <span class="shield-part-meta">
                  <span>${escapeHtml(fp?.name || p.footprintId)}</span>
                  <span class="shield-badge">${escapeHtml(badge)}</span>
                </span>
              </button>`;
          })
          .join('');

  const hasQr = doc.graphics.some((g) => g.kind === 'qr-project');
  const existingLabel = doc.graphics.find((g) => g.kind === 'text')?.text || '';
  const stackMm = store.assembly ? Math.round((store.assembly.stackHeightUm / 1000) * 10) / 10 : 11;
  const defaultStandoffFp = buildStandoffFootprintId(makeDefaultStandoffParams(stackMm, 'M3'));
  const boardHoleCount = doc.parts.filter((p) => p.role === 'mounting-hole' && p.locked).length;
  const equippedHoleCount = doc.parts.filter((p) => p.role === 'mounting-hole' && p.locked && p.standoff).length;
  const placedMechItems = doc.parts
    .filter(
      (p) =>
        p.role === 'standoff' ||
        p.role === 'jumper' ||
        (p.role === 'mounting-hole' && (!p.locked || Boolean(p.standoff)))
    )
    .map((p) => {
      const activeCls = store.selectedPartId === p.id ? 'active' : '';
      const icon = p.role === 'jumper' ? '⌒' : p.standoff ? (p.standoff.form === 'hex' ? '⬡' : '◯') : '◎';
      const detail =
        p.role === 'jumper'
          ? `${p.valueLabel}${p.padNets['1'] ? ` · ${p.padNets['1'].replace(/^NET_/, '')}` : ''}`
          : p.standoff
            ? `${p.standoff.thread} × ${p.standoff.lengthMm} mm${p.standoff.form === 'hex' ? ` ${p.standoff.gender.toUpperCase()}` : ''} · ${p.side === 'bottom' ? 'Bot' : 'Top'}`
            : p.valueLabel || p.footprintId;
      return `
        <button type="button" class="shield-part-btn ${activeCls}" data-select-shield-part="${escapeHtml(p.id)}">
          <span class="shield-part-name">${icon} ${escapeHtml(p.refDes)} · ${escapeHtml(detail)}</span>
          <span class="shield-part-meta"><span>${escapeHtml(p.role === 'jumper' ? '0 Ω' : p.standoff ? p.standoff.material : 'NPTH')}</span><span class="shield-badge">${p.role === 'jumper' ? 'JP' : 'MECH'}</span></span>
        </button>`;
    })
    .join('');

  return `
    <div class="shield-panel-head">
      <strong>${escapeHtml(t('shield.bomTitle'))}</strong>
      <span class="shield-badge">${electricalParts.length}</span>
    </div>
    <div class="shield-part-list">
      ${bomItems}
      <div class="shield-mech-section">
        <div class="shield-mech-title">${escapeHtml(t('shield.mechTitle'))}</div>
        <button type="button" class="shield-part-btn ${store.placingFootprintId === defaultStandoffFp ? 'active' : ''}" data-place-fp="${escapeHtml(defaultStandoffFp)}">
          <span class="shield-part-name">⬡ ${escapeHtml(t('shield.addStandoff'))}</span>
          <span class="shield-part-meta"><span>M2–M5 · ${stackMm} mm</span><span class="shield-badge">MECH</span></span>
        </button>
        ${
          boardHoleCount > 0
            ? `<button type="button" class="shield-part-btn ${equippedHoleCount === boardHoleCount ? 'active' : ''}" data-mech-equip-all>
                 <span class="shield-part-name">⬡ ${escapeHtml(t('shield.equipAllHoles'))}</span>
                 <span class="shield-part-meta"><span>${equippedHoleCount}/${boardHoleCount} · M3 × ${stackMm} mm</span><span class="shield-badge">1-CLICK</span></span>
               </button>`
            : ''
        }
        <button type="button" class="shield-part-btn ${store.placingFootprintId === 'MountingHole_M3' ? 'active' : ''}" data-place-fp="MountingHole_M3">
          <span class="shield-part-name">◎ ${escapeHtml(t('shield.addM3Hole'))}</span>
          <span class="shield-part-meta"><span>NPTH M2–M5 / Ø</span><span class="shield-badge">MECH</span></span>
        </button>
        <button type="button" class="shield-part-btn ${store.placingFootprintId === 'Jumper_Wire_RM10.16mm' ? 'active' : ''}" data-place-fp="Jumper_Wire_RM10.16mm">
          <span class="shield-part-name">⌒ ${escapeHtml(t('shield.addJumper'))}</span>
          <span class="shield-part-meta"><span>THT RM 5–20 mm</span><span class="shield-badge">0 Ω</span></span>
        </button>
        <button type="button" class="shield-part-btn ${store.placingFootprintId === 'TestPoint_1mm' ? 'active' : ''}" data-place-fp="TestPoint_1mm">
          <span class="shield-part-name">◉ ${escapeHtml(t('shield.addTestPoint'))}</span>
          <span class="shield-part-meta"><span>THT 1.0 mm</span><span class="shield-badge">TP</span></span>
        </button>
        <button type="button" class="shield-part-btn ${hasQr ? 'active' : ''}" data-shield-export="qr">
          <span class="shield-part-name">⊞ ${escapeHtml(t('shield.toggleQr'))}</span>
          <span class="shield-part-meta"><span>F.SilkS</span><span class="shield-badge">${hasQr ? 'ON' : 'OFF'}</span></span>
        </button>
        <div class="shield-silk-box">
          <input type="text" class="shield-silk-input" data-silk-text-input value="${escapeHtml(existingLabel)}" placeholder="${escapeHtml(t('shield.silkTextPlaceholder'))}" maxlength="32"/>
          <button type="button" class="btn btn-xs" data-silk-text-apply>${escapeHtml(t('shield.addSilkText'))}</button>
        </div>
        ${placedMechItems}
      </div>
    </div>`;
}

function renderSelectedPartCardHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const part = store.getSelectedPart();
  if (!part) return '';

  const fp = getFootprintDef(part.footprintId);
  const partDef = part.partDefId ? getDiscretePartDef(part.partDefId, state.circuit?.customParts) : undefined;
  const isSyncedElectrical = Boolean(part.sourceModuleInstanceId || part.sourceCircuitPartId);

  // Physical Package Switcher (THT <-> SMD 0805, TO-220 <-> TO-92, etc.)
  let packageSelectorHtml = '';
  if (partDef && partDef.supportedPackages.length > 1) {
    const pkgOpts = partDef.supportedPackages
      .map((pkgId) => {
        const pfp = getFootprintDef(pkgId);
        return `<option value="${escapeHtml(pkgId)}" ${pkgId === part.footprintId ? 'selected' : ''}>${escapeHtml(pfp?.name || pkgId)}</option>`;
      })
      .join('');
    packageSelectorHtml = `
      <label class="shield-field">
        <span>${escapeHtml(t('shield.packageLabel'))}</span>
        <select class="shield-select shield-select-full" data-change-pkg="${escapeHtml(part.id)}">${pkgOpts}</select>
      </label>`;
  }

  // Module Mounting Mode Switcher (Socket on Shield <-> Direct Solder with Pin Header <-> Cable Breakout)
  const modDef = part.sourceModuleCompId
    ? (state.catalog || CATALOG).components.find((c) => c.id === part.sourceModuleCompId)
    : undefined;
  const canDirectSolder = Boolean(
    modDef &&
      (modDef.shieldBridge?.defaultMode === 'socket-on-shield' ||
        modDef.shieldBridge?.defaultMode === 'solder-on-shield' ||
        modDef.interface === 'I2C' ||
        modDef.protoArea)
  );
  const curModMode = part.moduleBridgeMode || 'socket-on-shield';
  const mountModeHtml =
    part.role === 'module-bridge'
      ? `<div class="shield-field">
           <span>${escapeHtml(t('shield.mountModeLabel'))}</span>
           <div class="shield-prop-actions">
             <button type="button" class="btn btn-xs ${curModMode === 'socket-on-shield' ? 'btn-primary' : ''}" data-change-mod-mode="${escapeHtml(part.id)}" data-mod-mode="socket-on-shield" title="${escapeHtml(t('shield.modeSocketTip'))}">${escapeHtml(t('shield.modeSocket'))}</button>
             ${
               canDirectSolder
                 ? `<button type="button" class="btn btn-xs ${curModMode === 'solder-on-shield' ? 'btn-primary' : ''}" data-change-mod-mode="${escapeHtml(part.id)}" data-mod-mode="solder-on-shield" title="${escapeHtml(t('shield.modeSolderTip'))}">${escapeHtml(t('shield.modeSolder'))}</button>`
                 : ''
             }
             <button type="button" class="btn btn-xs ${curModMode === 'cable-breakout' ? 'btn-primary' : ''}" data-change-mod-mode="${escapeHtml(part.id)}" data-mod-mode="cable-breakout" title="${escapeHtml(t('shield.modeCableTip'))}">${escapeHtml(t('shield.modeCable'))}</button>
           </div>
         </div>`
      : '';

  return `
    <div class="shield-prop-card">
      <div class="shield-prop-head">
        <strong>${escapeHtml(part.refDes)}</strong>
        <span class="shield-badge">${part.locked ? escapeHtml(t('shield.locked')) : part.side.toUpperCase()}</span>
      </div>
      <div class="shield-prop-sub">${escapeHtml(part.valueLabel || fp?.name || part.footprintId)}</div>
      ${packageSelectorHtml}
      ${mountModeHtml}
      ${renderMechPartControlsHtml(part, store, t)}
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
               ${!isSyncedElectrical ? `<button type="button" class="btn btn-xs btn-danger" data-part-act="delete">✕</button>` : ''}
             </div>`
      }
    </div>`;
}

export function renderShieldInspectorHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t'],
  derived: DerivedWorkspace,
  isPro: boolean
): string {
  const asm = store.assembly;
  const collisions = asm?.collisions || [];
  const net = derived.netlist;
  const signals = net.shieldSignals || [];
  const selectedHtml = renderSelectedPartCardHtml(store, t);

  const collisionHtml =
    collisions.length === 0
      ? `<div class="shield-check-ok">✓ ${escapeHtml(t('shield.noCollisions'))}</div>`
      : collisions.map((c) => `<div class="shield-check-err">⚠ ${escapeHtml(c.message)}</div>`).join('');

  const assemblyHtml = `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.assemblyTitle'))}</h4>
      <div class="shield-kv"><span>${escapeHtml(t('shield.stackHeight'))}</span><strong>${asm ? `${(asm.stackHeightUm / 1000).toFixed(1)} mm` : '—'}</strong></div>
      <div class="shield-kv"><span>${escapeHtml(t('shield.enclosureHints'))}</span><strong>${asm ? asm.enclosureFeatures.length : 0}×</strong></div>
      ${collisionHtml}
    </div>`;

  let phaseBody = '';
  if (store.phase === 'place') {
    const syncCount = (store.doc?.parts || []).filter(isElectricalPart).length;
    const signalsHtml =
      signals.length === 0
        ? ''
        : `<div class="shield-section">
             <h4>${escapeHtml(t('shield.signalsTitle'))} (${signals.length})</h4>
             ${signals
               .map(
                 (s) => `<div class="shield-signal-chip">
                   <strong>${escapeHtml(s.label)}</strong>
                   <span>${escapeHtml(s.boardPinId)} · ${escapeHtml(s.kind)}${s.dividerRatio ? ` ×${s.dividerRatio.toFixed(2)}` : ''}</span>
                 </div>`
               )
               .join('')}
           </div>`;
    phaseBody = `
      ${selectedHtml || `<p class="shield-muted">${escapeHtml(t('shield.selectHint'))}</p>`}
      ${renderOutlineInspectorHtml(store, t)}
      <div class="shield-section">
        <div class="shield-kv"><span>Hardware Sync</span><strong>${escapeHtml(t('shield.syncStatus', { count: syncCount }))}</strong></div>
        <div class="shield-kv"><span>${escapeHtml(t('ws.kpiNetlist'))}</span><strong>${net.stats.totalNets} Nets · ${net.stats.totalConnections} Wires</strong></div>
      </div>
      ${assemblyHtml}
      ${signalsHtml}`;
  } else if (store.phase === 'route') {
    const conn = store.preflight?.connectivity;
    phaseBody = `
      ${renderAStarBannerHtml(store, t)}
      ${selectedHtml}
      <div class="shield-section">
        <h4>${escapeHtml(t('shield.routedNets'))}</h4>
        <div class="shield-kv">
          <span>Status</span>
          <strong>${conn ? `${conn.routedNetCount}/${conn.totalRoutableNets} · ${conn.totalAirwires} ${escapeHtml(t('shield.airwires'))}` : '—'}</strong>
        </div>
      </div>
      ${renderPourControlsHtml(store, t, isPro)}`;
  } else if (store.phase === 'check') {
    phaseBody = `
      ${selectedHtml}
      ${renderPreflightCoachHtml(store, t)}
      ${assemblyHtml}`;
  } else {
    phaseBody = `
      ${renderExportSectionHtml(store, t, isPro)}
      ${selectedHtml}`;
  }

  return `
    <div class="shield-panel-head"><strong>${escapeHtml(t('shield.inspectorTitle'))}</strong></div>
    <div class="shield-inspector-body">${phaseBody}</div>`;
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
