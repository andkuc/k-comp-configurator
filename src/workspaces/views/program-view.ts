// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Program Workspace View Module (Preview Shell for Blockly + CodeMirror 6 over ProgramIR)
import { html } from '../../core/html';
import { state } from '../../store/state';
import type { DerivedWorkspace } from '../../types';
import { setHtml } from '../../ui/markup';
import type { WorkspaceContext, WorkspaceModule } from '../types';

export function createProgramWorkspaceModule(): WorkspaceModule {
  let host: HTMLElement | null = null;
  let context: WorkspaceContext | null = null;

  function render(derived: DerivedWorkspace): void {
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const modCount = state.active.length;
    const blkCount = (state.codeBlocks || []).length;

    setHtml(host, html`
      <div class="ws-stage-card">
        <div class="ws-stage-head">
          <div>
            <span class="ws-pill-tag">${t('ws.roadmapTag', { ver: context.targetVersion })}</span>
            <h2>${t('ws.programHeading')}</h2>
            <p>${t('ws.programDesc')}</p>
          </div>
          <div class="ws-stage-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-ws-open-code="1">${t('ws.openCodeNow')}</button>
            <button type="button" class="btn btn-primary btn-sm" data-ws-return="hardware">← ${t('ws.backToHardware')}</button>
          </div>
        </div>
        <div class="ws-kpi-grid">
          <div class="ws-kpi"><span class="ws-kpi-lbl">${t('ws.kpiTargetBoard')}</span><strong>${board.name}</strong></div>
          <div class="ws-kpi"><span class="ws-kpi-lbl">${t('ws.kpiCodeProfile')}</span><strong>${state.codeProfile}</strong></div>
          <div class="ws-kpi"><span class="ws-kpi-lbl">${t('ws.kpiActiveModules')}</span><strong>${modCount} · ${blkCount} ${t('ws.blocksLabel')}</strong></div>
          <div class="ws-kpi"><span class="ws-kpi-lbl">Program IR</span><strong>kcomp-ir/1</strong></div>
        </div>
        <div class="ws-feature-grid">
          <div class="ws-feature-box">
            <h3>${t('ws.progFeat1Title')}</h3>
            <p>${t('ws.progFeat1Desc')}</p>
          </div>
          <div class="ws-feature-box">
            <h3>${t('ws.progFeat2Title')}</h3>
            <p>${t('ws.progFeat2Desc')}</p>
          </div>
        </div>
      </div>`);

    host.querySelectorAll<HTMLElement>('[data-ws-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void context?.switchWorkspace('hardware');
      });
    });
    host.querySelectorAll<HTMLElement>('[data-ws-open-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        context?.openHardwareCodeTab();
      });
    });
  }

  return {
    id: 'program',
    mount(container: HTMLElement, ctx: WorkspaceContext): void {
      host = container;
      context = ctx;
      render(ctx.getDerived());
    },
    unmount(): void {
      if (host) setHtml(host, null);
      host = null;
      context = null;
    },
    onProjectChange(derived: DerivedWorkspace): void {
      render(derived);
    },
    onActiveNodeChange(): void {
      if (context) render(context.getDerived());
    }
  };
}
