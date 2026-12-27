// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Didactic Pre-Flight Coach, Copper Pour Controls & Single-Net A* Assist Inspector Panel
import { escapeHtml } from '../../../core/html';
import type { ShieldDiagnosticIssue } from '../../../core/shield';
import type { WorkspaceContext } from '../../types';
import { measurePlacedHolder } from './holder-inspector';
import type { ShieldSessionStore } from './session-store';

export function renderPourControlsHtml(
  store: ShieldSessionStore,
  t: WorkspaceContext['t'],
  isPro = true
): string {
  const doc = store.doc;
  if (!doc) return '';
  const botZone = doc.zones.find((z) => z.netId === 'NET_GND' && z.layer === 'B.Cu');
  const topZone = doc.zones.find((z) => z.netId === 'NET_GND' && z.layer === 'F.Cu');
  const activeZone = botZone || topZone;
  const pour = store.pours;

  const statsLine =
    pour && pour.islands.length > 0
      ? `<div class="shield-kv"><span>${escapeHtml(t('shield.pourArea'))}</span><strong>${pour.totalAreaMm2.toFixed(1)} mm² · ${pour.islands.length}×${pour.removedDeadIslands > 0 ? ` (−${pour.removedDeadIslands} dead)` : ''}</strong></div>`
      : '';

  const optsHtml =
    activeZone && isPro
      ? `<div class="shield-pour-opts">
           <label class="shield-chk"><input type="checkbox" data-pour-opt="thermal" ${activeZone.thermalRelief ? 'checked' : ''} /> ${escapeHtml(t('shield.thermalReliefs'))}</label>
           <label class="shield-chk"><input type="checkbox" data-pour-opt="dead" ${activeZone.removeDeadCopper ? 'checked' : ''} /> ${escapeHtml(t('shield.deadCopper'))}</label>
         </div>`
      : '';

  return `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.gndPourTitle'))}</h4>
      <div class="shield-prop-actions">
        <button type="button" class="btn btn-xs ${botZone ? 'btn-primary' : ''}" data-toggle-pour="B.Cu">${escapeHtml(t('shield.pourBotBtn'))}</button>
        <button type="button" class="btn btn-xs ${topZone ? 'btn-primary' : ''}" data-toggle-pour="F.Cu">${escapeHtml(t('shield.pourTopBtn'))}</button>
      </div>
      ${optsHtml}
      ${statsLine}
    </div>`;
}

export function renderAStarBannerHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const pre = store.astarPreview;
  if (!pre) return '';
  const tightHtml = pre.tight.length > 0 ? `<p class="shield-astar-tight">⚠ ${escapeHtml(t('shield.astarTight'))}</p>` : '';
  return `
    <div class="shield-astar-banner ${tightHtml ? 'is-tight' : ''}">
      <div class="shield-astar-text">
        <strong>A* Assist: ${escapeHtml(pre.netLabel)}</strong>
        <span>${pre.traces.length} seg · ${pre.vias.length} via</span>
      </div>
      ${tightHtml}
      <div class="shield-prop-actions">
        <button type="button" class="btn btn-xs btn-primary" data-astar-act="accept">${escapeHtml(t('shield.astarAccept'))}</button>
        <button type="button" class="btn btn-xs" data-astar-act="cancel">${escapeHtml(t('shield.astarCancel'))}</button>
      </div>
    </div>`;
}

/** Findings about heights, covered joints and wire vias without room are easier to understand from the side (#163, #189). */
const isSeenInSection = (iss: ShieldDiagnosticIssue): boolean =>
  (iss.category === 'mechanics' || iss.code === 'DRC_COVERED_JOINT' || iss.code === 'DRC_VIA_NO_ROOM') && iss.xUm !== undefined && iss.yUm !== undefined;

/** Cards at once: the most serious ones, the rest is only counted. */
const MAX_COACH_CARDS = 12;

export function renderPreflightCoachHtml(store: ShieldSessionStore, t: WorkspaceContext['t']): string {
  const pf = store.preflight;
  if (!pf) return '';

  const statusCls =
    pf.status === 'ready' ? 'shield-check-ok' : (pf.status === 'warnings' ? 'shield-check-warn' : 'shield-check-err');
  const statusIcon = pf.status === 'ready' ? '✓' : (pf.status === 'warnings' ? '!' : '⚠');

  const conn = pf.connectivity;
  const issuesHtml =
    pf.issues.length === 0
      ? ''
      : pf.issues
          .slice(0, MAX_COACH_CARDS)
          .map((iss) => {
            const sevCls = iss.severity === 'error' ? 'is-err' : (iss.severity === 'warning' ? 'is-warn' : '');
            const focusedCls = store.focusedIssueId === iss.id ? 'is-focused' : '';
            const fixBtn = iss.fix
              ? `<button type="button" class="btn btn-xs btn-primary shield-coach-fix" data-coach-fix="${escapeHtml(iss.id)}">${escapeHtml(iss.fix.label)}</button>`
              : '';
            return `
            <div class="shield-coach-card ${sevCls} ${focusedCls}" data-coach-focus="${escapeHtml(iss.id)}">
              <div class="shield-coach-head">
                <span class="shield-badge">${escapeHtml(iss.category.toUpperCase())}</span>
                <strong>${escapeHtml(iss.title)}</strong>
              </div>
              <p class="shield-coach-exp">${escapeHtml(iss.explanation)}</p>
              ${fixBtn}
              ${isSeenInSection(iss) ? `<button type="button" class="btn btn-xs shield-coach-fix" data-coach-section="${escapeHtml(iss.id)}">${escapeHtml(t('shield.showInSection'))}</button>` : ''}
            </div>`;
          })
          .join('');
  const hidden = pf.issues.length - MAX_COACH_CARDS;
  const moreHtml = hidden > 0 ? `<p class="shield-muted">${escapeHtml(t('shield.coachMore', { count: hidden }))}</p>` : '';

  return `
    <div class="shield-section">
      <h4>${escapeHtml(t('shield.coachTitle'))} (${pf.errorCount}E / ${pf.warningCount}W)</h4>
      <div class="${statusCls}">${statusIcon} ${escapeHtml(pf.coachSummary)}</div>
      <div class="shield-kv">
        <span>${escapeHtml(t('shield.routedNets'))}</span>
        <strong>${conn.routedNetCount}/${conn.totalRoutableNets} · ${conn.totalAirwires} ${escapeHtml(t('shield.airwires'))}</strong>
      </div>
      ${issuesHtml}
      ${moreHtml}
    </div>`;
}

export function bindCoachFixes(host: HTMLElement, store: ShieldSessionStore, onRefresh: () => void): void {
  host.querySelectorAll<HTMLElement>('[data-coach-fix]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const fix = store.preflight?.issues.find((i) => i.id === btn.dataset.coachFix)?.fix;
      if (!fix) return;
      if (fix.kind === 'measure-holder') {
        measurePlacedHolder(store, fix.partId, onRefresh);
        return;
      }
      store.applyCoachFix(fix);
      onRefresh();
    });
  });
}

/** "Show in section" on a card of the coach (#163). The click goes on to the shell: on a phone it brings the board into view. */
export function bindShowInSection(host: HTMLElement, store: ShieldSessionStore, onRefresh: () => void): void {
  host.querySelectorAll<HTMLElement>('[data-coach-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iss = store.preflight?.issues.find((i) => i.id === btn.dataset.coachSection);
      if (iss?.xUm === undefined || iss.yUm === undefined) return;
      store.focusedIssueId = iss.id;
      store.showInSection({ xUm: iss.xUm, yUm: iss.yUm });
      onRefresh();
    });
  });
}
