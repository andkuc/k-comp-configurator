// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Fillable Student Project Charter (Proposal) & Optional Part 2 Evaluation Sheet
import { APP_VERSION, COPYRIGHT_AUTHOR, COPYRIGHT_YEARS, CONFIGURATOR_REPO_URL } from '../core/constants';
import { html, type Html } from '../core/html';
import { state } from '../store/state';
import { getCleanProjectName } from '../core/project-name';
import { setHtml } from './markup';
import { buildLivePinManagementHtml } from './charter-pins';
import { $ } from './dom-utils';
import { openDialog } from './layout/dialog';
import { getCompDef, getDisplayLabel } from '../core/hardware';
import { CHARTER_WORK_PACKAGES, computeProposalHours, normalizeProposal } from '../core/proposal';
import { carrierOf } from '../boards';
import { takeCleanPicture } from './workbench/clean-picture';
import { t, tOnboard, getLocale } from '../i18n/index';
import { projectStore } from '../store';
import { clearProposal, editProposal, setProjectName } from '../store/project';

function buildHoursSummaryHtml(prop: any): Html {
  const hrs = computeProposalHours(prop);
  const s1Lbl = (prop.student1 || '').trim() || t('charter.whoS1');
  const s2Lbl = (prop.student2 || '').trim() || t('charter.whoS2');
  const overWarn = hrs.overLimitIndices.length
    ? html`<span class="charter-hrs-warn">⚠ ${t('charter.wpOver10h', { list: hrs.overLimitIndices.map((i) => `#${i + 1}`).join(', ') })}</span>`
    : '';
  return html`
    <span class="charter-hrs-pill"><strong>${s1Lbl}:</strong> ${hrs.s1Hours} h</span>
    <span class="charter-hrs-pill"><strong>${s2Lbl}:</strong> ${hrs.s2Hours} h</span>
    <span class="charter-hrs-pill"><strong>${t('charter.whoBoth')}:</strong> ${hrs.bothHours} h</span>
    <span class="charter-hrs-pill is-total"><strong>${t('charter.totalHours')}:</strong> ${hrs.totalTaskHours} h (${hrs.totalPersonHours} P-h)</span>
    ${overWarn}`;
}

function buildPart2GradingHtml(prop: any, todayFallback: string): Html {
  const dateVal = (prop.date || '').trim() || todayFallback;
  const rowsTech = [
    ['charter.evalTech1Title', 'charter.evalTech1Desc'],
    ['charter.evalTech2Title', 'charter.evalTech2Desc'],
    ['charter.evalTech3Title', 'charter.evalTech3Desc'],
    ['charter.evalTech4Title', 'charter.evalTech4Desc']
  ];
  const rowsProc = [
    ['charter.evalProc1Title', 'charter.evalProc1Desc'],
    ['charter.evalProc2Title', 'charter.evalProc2Desc'],
    ['charter.evalProc3Title', 'charter.evalProc3Desc']
  ];
  const rowsProd = [
    ['charter.evalProd1Title', 'charter.evalProd1Desc'],
    ['charter.evalProd2Title', 'charter.evalProd2Desc'],
    ['charter.evalProd3Title', 'charter.evalProd3Desc']
  ];

  const renderSection = (titleKey: string, items: string[][]) => html`
    <h4 class="print-sec-title">${t(titleKey)}</h4>
    <table class="print-table">
      <thead>
        <tr>
          <th>${t('charter.evalColCriteria')}</th>
          <th style="width:86px;text-align:center">${t('charter.evalColRating')}</th>
          <th style="width:32%">${t('charter.evalColNotes')}</th>
        </tr>
      </thead>
      <tbody>
        ${items.map(([tk, dk]) => html`
          <tr>
            <td><strong>${t(tk)}:</strong> ${t(dk)}</td>
            <td style="text-align:center;font-family:var(--mono);color:#64748b;">___ / 10</td>
            <td></td>
          </tr>`)}
      </tbody>
    </table>`;

  return html`
    <div id="charterPart2Box" class="charter-part2 ${prop.includeGrading ? '' : 'hidden'}">
      <div class="charter-banner is-eval">
        <div class="charter-banner-badge">P2</div>
        <div>
          <h3>${t('charter.part2Title')}</h3>
          <p>${t('charter.part2Sub')}</p>
        </div>
      </div>

      <div class="charter-meta-summary">
        <div><strong>${t('charter.lblSchoolYear')}:</strong> <span data-p2-sync="schoolYear">${prop.schoolYear || '—'}</span></div>
        <div><strong>${t('charter.lblClass')}:</strong> <span data-p2-sync="className">${prop.className || '—'}</span></div>
        <div><strong>${t('charter.lblTeam')}:</strong> <span data-p2-sync="teamName">${prop.teamName || '—'}</span></div>
        <div><strong>${t('charter.lblDate')}:</strong> <span data-p2-sync="date">${dateVal}</span></div>
        <div><strong>${t('charter.lblStudent1')}:</strong> <span data-p2-sync="student1">${prop.student1 || '—'}</span></div>
        <div><strong>${t('charter.lblStudent2')}:</strong> <span data-p2-sync="student2">${prop.student2 || '—'}</span></div>
      </div>

      ${renderSection('charter.evalSecTech', rowsTech)}
      ${renderSection('charter.evalSecProc', rowsProc)}
      ${renderSection('charter.evalSecProd', rowsProd)}

      <div class="charter-grade-footer">
        <div class="charter-grade-box">${t('charter.evalTotalScore')}: <strong>_______ / 100</strong></div>
        <div class="charter-grade-box">${t('charter.evalGrade')}: <strong>___________</strong></div>
      </div>
    </div>`;
}

export function openProjectCharter() {
  const prop = normalizeProposal(state.proposal);
  const derived = projectStore.getDerived();
  const { board, onboardStates, warnings, uartAssignments } = derived;
  const carrierActive = Boolean(carrierOf(state));
  const picture = takeCleanPicture();
  const today = new Date().toLocaleDateString(getLocale() === 'de' ? 'de-AT' : (getLocale() === 'sq' ? 'sq-AL' : undefined));

  // Sync modal header & tabs
  const heading = $('#printModalHeading');
  const subtitle = $('#printModalSubtitle');
  if (heading) heading.textContent = t('charter.modalTitle');
  if (subtitle) subtitle.textContent = t('charter.modalSubtitle');
  $('#btnPrintTabLab')?.classList.remove('active');
  $('#btnPrintTabCharter')?.classList.add('active');
  $('#btnPrintShareLink')?.classList.remove('hidden');

  // Onboard components checklist (auto-synced from active board)
  const onboardChipsHtml = board.onboardPeripherals.map((ob) => {
    const { isOn } = onboardStates[ob.id];
    const lbl = tOnboard(board, ob, 'name');
    return html`<span class="charter-ob-chip ${isOn ? 'is-on' : ''}"><span>${isOn ? '☑' : '☐'}</span> ${lbl}</span>`;
  });

  // External components summary (scope advisory if > 3 modules)
  const extCardsHtml = state.active.length
    ? state.active.map((inst, idx) => {
        const def = getCompDef(inst.compId);
        if (!def) return '';
        const uInfo = uartAssignments[inst.instanceId];
        const sigStr = uInfo
          ? `${def.interface} (${uInfo.badgeLabel})`
          : (def.i2cAddr ? `${def.interface} (${def.i2cAddr})` : def.interface);
        return html`
          <div class="charter-ext-card">
            <div class="charter-ext-head"><strong>#${idx + 1} ${getDisplayLabel(def)}</strong></div>
            <div><small>${t('charter.extModel')}:</small> ${def.name}</div>
            <div><small>${t('charter.extVoltage')}:</small> ${def.voltage || '—'}</div>
            <div><small>${t('charter.extSignal')}:</small> ${sigStr}</div>
          </div>`;
      })
    : html`<div class="charter-empty-note">${t('charter.noExternal')}</div>`;

  const critWarns = warnings.filter((w) => w.critical);
  const scopeAlerts: string[] = [];
  if (state.active.length > 3) {
    scopeAlerts.push(t('charter.scopeWarnTooMany', { count: state.active.length }));
  }
  for (const w of critWarns) scopeAlerts.push(w.text);

  // Sprint Work Packages (8 predefined tasks across 3 phases)
  const s1OptLabel = (prop.student1 || '').trim() ? `S1: ${prop.student1.trim()}` : t('charter.whoS1');
  const s2OptLabel = (prop.student2 || '').trim() ? `S2: ${prop.student2.trim()}` : t('charter.whoS2');

  const phaseRowspans: Record<number, { key: string; span: number }> = {
    0: { key: 'charter.phaseSetup', span: 4 },
    4: { key: 'charter.phaseMerge', span: 2 },
    6: { key: 'charter.phaseFinals', span: 2 }
  };

  const wpRowsHtml = CHARTER_WORK_PACKAGES.map((tpl, idx) => {
    const wp = prop.workPackages[idx] || { goal: '', hours: '', who: tpl.defaultWho };
    const phaseCell = phaseRowspans[idx]
      ? html`<td class="ch-phase-cell" rowspan="${phaseRowspans[idx].span}">${t(phaseRowspans[idx].key)}</td>`
      : '';
    const whoPrint = wp.who === 'S1'
      ? ((prop.student1 || '').trim() || t('charter.whoS1'))
      : (wp.who === 'S2' ? ((prop.student2 || '').trim() || t('charter.whoS2')) : t('charter.whoBoth'));
    return html`
      <tr>
        ${phaseCell}
        <td style="text-align:center;font-weight:700;">${tpl.id}</td>
        <td>${t(tpl.taskKey)}</td>
        <td>
          <input type="text" class="charter-input charter-edit-ctrl" data-wp-idx="${idx}" data-wp-field="goal"
                 value="${wp.goal}" placeholder="${t(tpl.goalPlaceholderKey)}" maxlength="240" />
          <span class="charter-print-val" data-wp-print="${idx}:goal">${wp.goal || '—'}</span>
        </td>
        <td style="width:68px;">
          <input type="number" min="0" max="40" step="0.5" class="charter-input charter-hrs-inp charter-edit-ctrl"
                 data-wp-idx="${idx}" data-wp-field="hours" value="${wp.hours}" placeholder="h" />
          <span class="charter-print-val" data-wp-print="${idx}:hours">${wp.hours ? `${wp.hours} h` : '___ h'}</span>
        </td>
        <td style="width:108px;">
          <select class="charter-select charter-edit-ctrl" data-wp-idx="${idx}" data-wp-field="who">
            <option value="S1"${wp.who === 'S1' ? ' selected' : ''}>${s1OptLabel}</option>
            <option value="S2"${wp.who === 'S2' ? ' selected' : ''}>${s2OptLabel}</option>
            <option value="BOTH"${wp.who === 'BOTH' ? ' selected' : ''}>${t('charter.whoBoth')}</option>
          </select>
          <span class="charter-print-val" data-wp-print="${idx}:who">${whoPrint}</span>
        </td>
      </tr>`;
  });

  const sheet = $('#printSheet');
  if (!sheet) return;
  setHtml(sheet, html`
    <div class="charter-sheet">
      <!-- Interactive toolbar (hidden on print) -->
      <div class="charter-toolbar no-print">
        <div>
          <span>📝 ${t('charter.editHint')}</span>
        </div>
        <div class="charter-toolbar-actions">
          <label class="charter-check-toggle">
            <input type="checkbox" id="chkCharterPart2" ${prop.includeGrading ? 'checked' : ''} />
            <span>${t('charter.includePart2')}</span>
          </label>
          <button type="button" id="btnCharterReset" class="btn btn-ghost btn-sm">${t('charter.btnResetFields')}</button>
        </div>
      </div>

      <!-- PART 1 HEADER -->
      <div class="charter-banner">
        <div class="charter-banner-badge">P1</div>
        <div>
          <h3>${t('charter.part1Title')}</h3>
          <p>${t('charter.part1Sub')}</p>
        </div>
      </div>

      <!-- 1. GENERAL INFORMATION -->
      <div>
        <h4 class="print-sec-title">${t('charter.secGeneral')}</h4>
        <div class="charter-form-grid">
          <label class="charter-field">
            <span>${t('charter.lblSchoolYear')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="schoolYear" value="${prop.schoolYear}" placeholder="2026/27" maxlength="20" />
            <span class="charter-print-val" data-ch-print="schoolYear">${prop.schoolYear || '—'}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblClass')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="className" value="${prop.className}" placeholder="${t('charter.phClass')}" maxlength="32" />
            <span class="charter-print-val" data-ch-print="className">${prop.className || '_______________'}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblStudent1')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="student1" value="${prop.student1}" placeholder="${t('charter.phStudent1')}" maxlength="64" />
            <span class="charter-print-val" data-ch-print="student1">${prop.student1 || '_______________________'}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblTeam')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="teamName" value="${prop.teamName}" placeholder="${t('charter.phTeam')}" maxlength="64" />
            <span class="charter-print-val" data-ch-print="teamName">${prop.teamName || '_______________________'}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblDate')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="date" value="${prop.date || today}" placeholder="${today}" maxlength="32" />
            <span class="charter-print-val" data-ch-print="date">${prop.date || today}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblStudent2')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="student2" value="${prop.student2}" placeholder="${t('charter.phStudent2')}" maxlength="64" />
            <span class="charter-print-val" data-ch-print="student2">${prop.student2 || '_______________________'}</span>
          </label>
        </div>
      </div>

      <!-- 2. THE CONCEPT (THE PITCH) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secConcept')}</h4>
        <div class="charter-concept-stack">
          <label class="charter-field">
            <span>${t('charter.lblProjectName')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" id="charterProjectNameInput" value="${getCleanProjectName(state)}" placeholder="${t('topbar.projectPlaceholder')}" maxlength="60" />
            <span class="charter-print-val" id="charterProjectNamePrint">${getCleanProjectName(state) || t('print.kpiUntitled')}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblSlogan')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="slogan" value="${prop.slogan}" placeholder="${t('charter.phSlogan')}" maxlength="240" />
            <span class="charter-print-val" data-ch-print="slogan">${prop.slogan || '—'}</span>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblUserStories')} <small class="charter-field-hint">${t('charter.hintUserStories')}</small></span>
            <textarea class="charter-textarea charter-edit-ctrl" rows="3" data-ch-field="userStories" placeholder="${t('charter.phUserStories')}" maxlength="2000">${prop.userStories}</textarea>
            <div class="charter-print-val is-multiline" data-ch-print="userStories">${prop.userStories || '—'}</div>
          </label>
          <label class="charter-field">
            <span>${t('charter.lblScope')} <small class="charter-field-hint">${t('charter.hintScope')}</small></span>
            <textarea class="charter-textarea charter-edit-ctrl" rows="3" data-ch-field="functionalScope" placeholder="${t('charter.phScope')}" maxlength="2000">${prop.functionalScope}</textarea>
            <div class="charter-print-val is-multiline" data-ch-print="functionalScope">${prop.functionalScope || '—'}</div>
          </label>
        </div>
      </div>

      <!-- 3. HARDWARE ARCHITECTURE & PIN MANAGEMENT (AUTO-SYNCED FROM LIVE BOARD) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secHardware', { board: board.name })}${carrierActive ? ' · Breadboard' : ''}</h4>
        ${scopeAlerts.length ? html`
          <div class="print-warn-box">
            <strong>${t('charter.scopeAlertsTitle')}</strong>
            <ul>${scopeAlerts.map((a) => html`<li>${a}</li>`)}</ul>
          </div>` : ''}

        <div class="charter-sub-lbl">${t('charter.lblOnboardUsed')}</div>
        <div class="charter-ob-grid">${onboardChipsHtml}</div>

        <div class="charter-sub-lbl">${t('charter.lblExternalUsed', { count: state.active.length })}</div>
        <div class="charter-ext-grid">${extCardsHtml}</div>

        ${picture && html`<div class="print-svg-box charter-svg-box"></div>`}

        <div class="charter-sub-lbl">${t('charter.lblPinMgmt')}</div>
        ${buildLivePinManagementHtml(state, derived)}

        <label class="charter-field" style="margin-top:8px;">
          <span>${t('charter.lblBoardMods')}</span>
          <textarea class="charter-textarea charter-edit-ctrl" rows="2" data-ch-field="boardMods" placeholder="${t('charter.phBoardMods')}" maxlength="1000">${prop.boardMods}</textarea>
          <div class="charter-print-val is-multiline" data-ch-print="boardMods">${prop.boardMods || '—'}</div>
        </label>
      </div>

      <!-- 4. IMPLEMENTATION PLAN (THE SPRINT) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secSprint')}</h4>
        <table class="print-table charter-wp-table">
          <thead>
            <tr>
              <th style="width:76px">${t('charter.wpColPhase')}</th>
              <th style="width:28px;text-align:center">#</th>
              <th style="width:28%">${t('charter.wpColTask')}</th>
              <th>${t('charter.wpColGoal')}</th>
              <th style="width:68px">${t('charter.wpColHours')}</th>
              <th style="width:108px">${t('charter.wpColWho')}</th>
            </tr>
          </thead>
          <tbody>${wpRowsHtml}</tbody>
        </table>
        <div id="charterHoursSummary" class="charter-hours-summary">${buildHoursSummaryHtml(prop)}</div>
      </div>

      <!-- 5. DEFINITION OF DONE & TEACHER APPROVAL -->
      <div>
        <h4 class="print-sec-title">${t('charter.secDod')}</h4>
        <ul class="charter-dod-list">
          <li>☐ ${t('charter.dod1')}</li>
          <li>☐ ${t('charter.dod2')}</li>
          <li>☐ ${t('charter.dod3')}</li>
          <li>☐ ${t('charter.dod4')}</li>
        </ul>

        <div class="charter-approval-box">
          <div><strong>${t('charter.approvalTitle')}</strong></div>
          <div class="charter-approval-opts">
            <span>☐ ${t('charter.approvalOk')}</span>
            <span>☐ ${t('charter.approvalRevise')}</span>
            <span>☐ ${t('charter.approvalSimple')}</span>
            <span>☐ ${t('charter.approvalComplex')}</span>
          </div>
          <div class="charter-teacher-sig">${t('charter.approvalTeacherSig')}: ________________________________________</div>
          <div class="charter-risk-note">${t('charter.approvalRiskNote')}</div>
          <div class="charter-student-sigs">
            <div>${t('charter.sigStudent1')}: ___________________________</div>
            <div>${t('charter.sigStudent2')}: ___________________________</div>
          </div>
        </div>
      </div>

      <!-- OPTIONAL PART 2: EVALUATION & GRADING (100 PTS) -->
      ${buildPart2GradingHtml(prop, today)}

      <div class="print-copyright-foot">
        <span>K-Comp Configurator v${APP_VERSION} · © ${COPYRIGHT_YEARS} ${COPYRIGHT_AUTHOR}</span>
        <span>${CONFIGURATOR_REPO_URL.replace('https://', '')}</span>
      </div>
    </div>`);
  if (picture) sheet.querySelector('.charter-svg-box')?.append(picture);

  // Bind live reactive inputs (update state.proposal, print mirrors, Part 2 mirrors, hours summary, and auto-save!)
  const updateWhoLabels = () => {
    const s1 = (state.proposal.student1 || '').trim() ? `S1: ${state.proposal.student1.trim()}` : t('charter.whoS1');
    const s2 = (state.proposal.student2 || '').trim() ? `S2: ${state.proposal.student2.trim()}` : t('charter.whoS2');
    sheet.querySelectorAll('[data-wp-field="who"]').forEach((sel: any) => {
      const idx = parseInt(sel.dataset.wpIdx, 10);
      if (sel.options[0]) sel.options[0].textContent = s1;
      if (sel.options[1]) sel.options[1].textContent = s2;
      const wp = state.proposal.workPackages[idx];
      const pr = sheet.querySelector(`[data-wp-print="${idx}:who"]`);
      if (pr && wp) {
        pr.textContent = wp.who === 'S1'
          ? ((state.proposal.student1 || '').trim() || t('charter.whoS1'))
          : (wp.who === 'S2' ? ((state.proposal.student2 || '').trim() || t('charter.whoS2')) : t('charter.whoBoth'));
      }
    });
  };

  const refreshHours = () => {
    const box = sheet.querySelector('#charterHoursSummary');
    if (box) setHtml(box, buildHoursSummaryHtml(state.proposal));
  };

  const projNameInp = sheet.querySelector('#charterProjectNameInput');
  projNameInp?.addEventListener('input', (e: any) => {
    setProjectName(e.target.value);
    const pr = sheet.querySelector('#charterProjectNamePrint');
    if (pr) pr.textContent = getCleanProjectName(state) || t('print.kpiUntitled');
  });

  sheet.querySelectorAll('[data-ch-field]').forEach((el: any) => {
    el.addEventListener('input', (e: any) => {
      const field = el.dataset.chField;
      const val = e.target.value;
      editProposal((p) => { (p as any)[field] = val; });
      const pr = sheet.querySelector(`[data-ch-print="${field}"]`);
      if (pr) pr.textContent = val.trim() ? val : '—';
      const p2 = sheet.querySelector(`[data-p2-sync="${field}"]`);
      if (p2) p2.textContent = val.trim() ? val : '—';
      if (field === 'student1' || field === 'student2') {
        updateWhoLabels();
        refreshHours();
      }
    });
  });

  sheet.querySelectorAll('[data-wp-idx]').forEach((el: any) => {
    const evtName = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evtName, (e: any) => {
      const idx = parseInt(el.dataset.wpIdx, 10);
      const field = el.dataset.wpField;
      const val = e.target.value;
      if (!state.proposal.workPackages[idx]) return;
      editProposal((p) => { (p.workPackages[idx] as any)[field] = val; });
      const pr = sheet.querySelector(`[data-wp-print="${idx}:${field}"]`);
      if (pr) {
        if (field === 'hours') pr.textContent = val ? `${val} h` : '___ h';
        else if (field === 'who') {
          pr.textContent = val === 'S1'
            ? ((state.proposal.student1 || '').trim() || t('charter.whoS1'))
            : (val === 'S2' ? ((state.proposal.student2 || '').trim() || t('charter.whoS2')) : t('charter.whoBoth'));
        } else {
          pr.textContent = val.trim() ? val : '—';
        }
      }
      if (field === 'hours' || field === 'who') refreshHours();
    });
  });

  sheet.querySelector('#chkCharterPart2')?.addEventListener('change', (e: any) => {
    editProposal((p) => { p.includeGrading = !!e.target.checked; });
    sheet.querySelector('#charterPart2Box')?.classList.toggle('hidden', !state.proposal.includeGrading);
  });

  sheet.querySelector('#btnCharterReset')?.addEventListener('click', () => {
    clearProposal();
    openProjectCharter();
  });

  openDialog($('#printModal'), $('#printSheet'));
}
