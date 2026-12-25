// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Layout-Only Shield Left Sidebar (Synced BOM + Mechanics) & Contextual Phase-Driven Right Inspector
import { CATALOG } from '../../../catalog';
import { getDiscretePartDef } from '../../../core/circuit';
import { buildStandoffFootprintId, formatShieldCoordValue, getFootprintDef, makeDefaultStandoffParams } from '../../../core/shield';
import { escapeHtml } from '../../../core/html';
import { state } from '../../../core/state';
import type { DerivedWorkspace } from '../../../store/bus';
import type { CopperLayerId, PlacedShieldPart, ShieldModuleMountMode } from '../../../types';
import type { WorkspaceContext } from '../../types';
import { bindShowInSection, renderAStarBannerHtml, renderPourControlsHtml, renderPreflightCoachHtml } from './coach-panel';
import { renderExportSectionHtml, type ShieldExportAction } from './export-panel';
import { bindSelectedGraphicCardEvents, renderSelectedGraphicCardHtml } from './graphic-inspector';
import { bindMechInspectorEvents, renderMechPartControlsHtml } from './mech-inspector';
import type { ShieldSessionStore } from './session-store';
import type { ShieldSkillCapabilities } from './skill-capabilities';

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
      <div class="shield-panel-head-r">
        <span class="shield-badge">${electricalParts.length}</span>
        <button type="button" class="btn btn-xs shield-panel-close" data-toggle-bom title="${escapeHtml(t('shield.toggleBomPanel'))}" aria-label="Close">✕</button>
      </div>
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
        <span>X: ${formatShieldCoordValue(part.xUm, store.unit)} ${store.unit}</span>
        <span>Y: ${formatShieldCoordValue(part.yUm, store.unit)} ${store.unit}</span>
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

/** Properties of the selected part or graphic, empty without one. */
export function renderShieldSelectionCardHtml(store: ShieldSessionStore, caps: ShieldSkillCapabilities, t: WorkspaceContext['t']): string {
  return renderSelectedPartCardHtml(store, t) || renderSelectedGraphicCardHtml(store, caps, t);
}

function renderAssemblyHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const asm = store.assembly;
  const collisions = asm?.collisions || [];
  const collisionHtml =
    collisions.length === 0
      ? `<div class="shield-check-ok">✓ ${escapeHtml(t('shield.noCollisions'))}</div>`
      : collisions
          .map((c) => `<div class="shield-check-${c.severity === 'error' ? 'err' : 'warn'}">⚠ ${escapeHtml(c.message)}</div>`)
          .join('');

  return `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.assemblyTitle'))}</h4>
      <div class="shield-kv"><span>${escapeHtml(t('shield.stackHeight'))}</span><strong>${asm ? `${(asm.stackHeightUm / 1000).toFixed(1)} mm` : '—'}</strong></div>
      <div class="shield-kv"><span>${escapeHtml(t('shield.enclosureHints'))}</span><strong>${asm ? asm.enclosureFeatures.length : 0}×</strong></div>
      ${collisionHtml}
    </div>`;
}

const inspectorHtml = (body: string, t: WorkspaceContext['t']): string => `
    <div class="shield-panel-head"><strong>${escapeHtml(t('shield.inspectorTitle'))}</strong></div>
    <div class="shield-inspector-body">${body}</div>`;

/** Section "Check" below the desktop width (#96): the coach at any time, without changing the phase. */
export function renderShieldCheckHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  return inspectorHtml(renderPreflightCoachHtml(store, t) + renderAssemblyHtml(store, t), t);
}

export function renderShieldInspectorHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t'],
  derived: DerivedWorkspace,
  caps: ShieldSkillCapabilities
): string {
  const net = derived.netlist;
  const signals = net.shieldSignals || [];
  const selectedHtml = renderShieldSelectionCardHtml(store, caps, t);
  const assemblyHtml = renderAssemblyHtml(store, t);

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
      ${renderPourControlsHtml(store, t, caps.allowPourAdvancedOptions)}`;
  } else if (store.phase === 'check') {
    phaseBody = `
      ${selectedHtml}
      ${renderPreflightCoachHtml(store, t)}
      ${assemblyHtml}`;
  } else {
    phaseBody = `
      ${renderExportSectionHtml(store, t, caps.allowCncFabProfile)}
      ${selectedHtml}`;
  }

  return inspectorHtml(phaseBody, t);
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

export interface ShieldPanelEventHandlers {
  onRefresh: () => void;
  onCloseBom: () => void;
  onPanTo: (xUm: number, yUm: number) => void;
  onExport: (act: ShieldExportAction) => void;
  onReturnHardware: () => void;
}

export function bindShieldPanelEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  handlers: ShieldPanelEventHandlers
): void {
  host.querySelector<HTMLElement>('.shield-palette [data-toggle-bom]')?.addEventListener('click', handlers.onCloseBom);
  host.querySelectorAll<HTMLElement>('[data-select-shield-part]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.selectShieldPart;
      const part = store.doc?.parts.find((p) => p.id === pid);
      if (!part) return;
      store.selectedPartId = part.id;
      store.viewMode = '2d';
      handlers.onPanTo(part.xUm, part.yUm);
      handlers.onRefresh();
    });
  });
  host.querySelectorAll<HTMLElement>('[data-place-fp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fpId = btn.dataset.placeFp || null;
      const wasSame = store.placingFootprintId === fpId;
      store.setToolMode('select');
      store.placingFootprintId = wasSame ? null : fpId;
      if (store.placingFootprintId) store.viewMode = '2d';
      handlers.onRefresh();
    });
  });
  host.querySelector<HTMLSelectElement>('[data-change-pkg]')?.addEventListener('change', (ev) => {
    const sel = ev.currentTarget as HTMLSelectElement;
    const pid = sel.dataset.changePkg;
    if (pid && sel.value) {
      store.changePartPackage(pid, sel.value);
      handlers.onRefresh();
    }
  });
  host.querySelectorAll<HTMLElement>('[data-change-mod-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.dataset.changeModMode;
      const mode = btn.dataset.modMode as ShieldModuleMountMode | undefined;
      if (pid && mode) {
        store.changeModuleBridgeMode(pid, mode);
        handlers.onRefresh();
      }
    });
  });
  host.querySelectorAll<HTMLElement>('.shield-inspector [data-part-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.partAct;
      if (act === 'rotate') store.rotateSelected(90);
      else if (act === 'flip') store.flipSelectedSide();
      else if (act === 'delete') store.deleteSelected();
      handlers.onRefresh();
    });
  });
  bindMechInspectorEvents(host, store, handlers.onRefresh);
  bindSelectedGraphicCardEvents(host, store, handlers.onRefresh);
  host.querySelectorAll<HTMLElement>('[data-toggle-pour]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.toggleGndPour(btn.dataset.togglePour as CopperLayerId);
      handlers.onRefresh();
    });
  });
  host.querySelectorAll<HTMLInputElement>('[data-pour-opt]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const patch = chk.dataset.pourOpt === 'thermal' ? { thermalRelief: chk.checked } : { removeDeadCopper: chk.checked };
      for (const z of store.doc?.zones || []) {
        if (z.netId === 'NET_GND') store.updateGndPourOption(z.layer, patch);
      }
      handlers.onRefresh();
    });
  });
  host.querySelectorAll<HTMLElement>('[data-astar-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.astarAct === 'accept') store.acceptAStarPreview();
      else store.cancelDrafts();
      handlers.onRefresh();
    });
  });
  host.querySelectorAll<HTMLElement>('[data-coach-fix]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const iss = store.preflight?.issues.find((i) => i.id === btn.dataset.coachFix);
      if (iss?.fix) {
        store.applyCoachFix(iss.fix);
        handlers.onRefresh();
      }
    });
  });
  bindShowInSection(host, store, () => handlers.onRefresh());
  host.querySelectorAll<HTMLElement>('[data-coach-focus]').forEach((card) => {
    card.addEventListener('click', (ev) => {
      if ((ev.target as Element).closest('[data-coach-section]')) return; // the card itself goes to the place in 2D
      const iss = store.preflight?.issues.find((i) => i.id === card.dataset.coachFocus);
      if (!iss) return;
      store.focusedIssueId = iss.id;
      if (iss.xUm !== undefined && iss.yUm !== undefined) {
        store.viewMode = '2d';
        handlers.onPanTo(iss.xUm, iss.yUm);
      }
      handlers.onRefresh();
    });
  });
  host.querySelectorAll<HTMLElement>('.shield-palette [data-shield-export], .shield-inspector [data-shield-export]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.shieldExport as ShieldExportAction | undefined;
      if (act) handlers.onExport(act);
    });
  });
  host.querySelectorAll<HTMLElement>('.shield-palette [data-ws-return]').forEach((btn) => {
    btn.addEventListener('click', handlers.onReturnHardware);
  });
}
