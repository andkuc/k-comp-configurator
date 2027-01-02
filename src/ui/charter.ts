// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Interactive Fillable Student Project Charter (Proposal) & Optional Part 2 Evaluation Sheet. Its text fields are in charter-fields.ts,
// the work packages in charter-sprint.ts and the pins in charter-pins.ts.
import { APP_VERSION, COPYRIGHT_AUTHOR, COPYRIGHT_YEARS, CONFIGURATOR_REPO_URL } from '../core/constants';
import { html, type Html } from '../core/html';
import { state } from '../store/state';
import { getCleanProjectName } from '../core/project-name';
import { setHtml } from './markup';
import { bindTextFields, buildTextFieldHtml, buildTextMirrorHtml } from './charter-fields';
import { buildLivePinManagementHtml } from './charter-pins';
import { bindSprint, buildSprintHtml, syncSprint } from './charter-sprint';
import { must } from './dom-utils';
import { openDialog } from './layout/dialog';
import { getCompDef, getDisplayLabel } from '../core/hardware';
import { normalizeProposal } from '../core/proposal';
import { carrierOf } from '../boards';
import { takeCleanPicture } from './workbench/clean-picture';
import { t, tOnboard, getLocale } from '../i18n/index';
import { projectStore } from '../store';
import { clearProposal, editProposal, setProjectName } from '../store/project';
import type { DerivedWorkspace, ProjectProposal } from '../types';

function buildPart2GradingHtml(prop: ProjectProposal, today: string): Html {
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
    <div id="charterPart2Box" class="charter-part2 ${!prop.includeGrading && 'hidden'}">
      <div class="charter-banner is-eval">
        <div class="charter-banner-badge">P2</div>
        <div>
          <h3>${t('charter.part2Title')}</h3>
          <p>${t('charter.part2Sub')}</p>
        </div>
      </div>

      <div class="charter-meta-summary">
        ${buildTextMirrorHtml('schoolYear', prop.schoolYear)}
        ${buildTextMirrorHtml('className', prop.className)}
        ${buildTextMirrorHtml('teamName', prop.teamName)}
        ${buildTextMirrorHtml('date', prop.date.trim() || today)}
        ${buildTextMirrorHtml('student1', prop.student1)}
        ${buildTextMirrorHtml('student2', prop.student2)}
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

/** The parts of the board, each ticked if it is in use. */
const buildOnboardChipsHtml = ({ board, onboardStates }: DerivedWorkspace): Html[] => board.onboardPeripherals.map((ob) => {
  const { isOn } = onboardStates[ob.id];
  return html`<span class="charter-ob-chip ${isOn && 'is-on'}"><span>${isOn ? '☑' : '☐'}</span> ${tOnboard(board, ob, 'name')}</span>`;
});

function buildModuleCardsHtml({ uartAssignments }: DerivedWorkspace): Html | Html[] {
  if (!state.active.length) return html`<div class="charter-empty-note">${t('charter.noExternal')}</div>`;
  return state.active.flatMap((inst, idx) => {
    const def = getCompDef(inst.compId);
    if (!def) return [];
    const address = uartAssignments[inst.instanceId]?.badgeLabel ?? def.i2cAddr;
    return html`
      <div class="charter-ext-card">
        <div class="charter-ext-head"><strong>#${idx + 1} ${getDisplayLabel(def)}</strong></div>
        <div><small>${t('charter.extModel')}:</small> ${def.name}</div>
        <div><small>${t('charter.extVoltage')}:</small> ${def.voltage || '—'}</div>
        <div><small>${t('charter.extSignal')}:</small> ${def.interface}${address && ` (${address})`}</div>
      </div>`;
  });
}

/** What makes the project too big or keeps it from working. */
function buildScopeAlertsHtml({ warnings }: DerivedWorkspace): Html | null {
  const alerts = [
    ...(state.active.length > 3 ? [t('charter.scopeWarnTooMany', { count: state.active.length })] : []),
    ...warnings.filter((w) => w.critical).map((w) => w.text)
  ];
  return alerts.length > 0 ? html`
    <div class="print-warn-box">
      <strong>${t('charter.scopeAlertsTitle')}</strong>
      <ul>${alerts.map((a) => html`<li>${a}</li>`)}</ul>
    </div>` : null;
}

function buildCharterHtml(prop: ProjectProposal, derived: DerivedWorkspace, hasPicture: boolean): Html {
  const today = new Date().toLocaleDateString(getLocale() === 'de' ? 'de-AT' : (getLocale() === 'sq' ? 'sq-AL' : undefined));
  const projectName = getCleanProjectName(state);
  return html`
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
          ${buildTextFieldHtml('schoolYear', prop.schoolYear, '2026/27')}
          ${buildTextFieldHtml('className', prop.className)}
          ${buildTextFieldHtml('student1', prop.student1)}
          ${buildTextFieldHtml('teamName', prop.teamName)}
          ${buildTextFieldHtml('date', prop.date || today, today)}
          ${buildTextFieldHtml('student2', prop.student2)}
        </div>
      </div>

      <!-- 2. THE CONCEPT (THE PITCH) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secConcept')}</h4>
        <div class="charter-concept-stack">
          <label class="charter-field">
            <span>${t('charter.lblProjectName')}</span>
            <input type="text" class="charter-input charter-edit-ctrl" id="charterProjectNameInput" value="${projectName}" placeholder="${t('topbar.projectPlaceholder')}" maxlength="60" />
            <span class="charter-print-val" id="charterProjectNamePrint">${projectName || t('print.kpiUntitled')}</span>
          </label>
          ${buildTextFieldHtml('slogan', prop.slogan)}
          ${buildTextFieldHtml('userStories', prop.userStories)}
          ${buildTextFieldHtml('functionalScope', prop.functionalScope)}
        </div>
      </div>

      <!-- 3. HARDWARE ARCHITECTURE & PIN MANAGEMENT (AUTO-SYNCED FROM LIVE BOARD) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secHardware', { board: derived.board.name })}${carrierOf(state) && ' · Breadboard'}</h4>
        ${buildScopeAlertsHtml(derived)}

        <div class="charter-sub-lbl">${t('charter.lblOnboardUsed')}</div>
        <div class="charter-ob-grid">${buildOnboardChipsHtml(derived)}</div>

        <div class="charter-sub-lbl">${t('charter.lblExternalUsed', { count: state.active.length })}</div>
        <div class="charter-ext-grid">${buildModuleCardsHtml(derived)}</div>

        ${hasPicture && html`<div class="print-svg-box charter-svg-box"></div>`}

        <div class="charter-sub-lbl">${t('charter.lblPinMgmt')}</div>
        ${buildLivePinManagementHtml(state, derived)}

        <div style="margin-top:8px;">${buildTextFieldHtml('boardMods', prop.boardMods)}</div>
      </div>

      <!-- 4. IMPLEMENTATION PLAN (THE SPRINT) -->
      <div>
        <h4 class="print-sec-title">${t('charter.secSprint')}</h4>
        ${buildSprintHtml(prop)}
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
    </div>`;
}

/** What is typed goes into the project at once, and from there to all places of the sheet that show it. */
function bindCharter(sheet: HTMLElement): void {
  const projectName = sheet.querySelector<HTMLInputElement>('#charterProjectNameInput');
  projectName?.addEventListener('input', () => {
    setProjectName(projectName.value);
    const printed = sheet.querySelector('#charterProjectNamePrint');
    if (printed) printed.textContent = getCleanProjectName(state) || t('print.kpiUntitled');
  });

  bindTextFields(sheet, (field) => {
    if (field === 'student1' || field === 'student2') syncSprint(sheet, state.proposal);
  });
  bindSprint(sheet, state);

  const part2 = sheet.querySelector<HTMLInputElement>('#chkCharterPart2');
  part2?.addEventListener('change', () => {
    editProposal((p) => { p.includeGrading = part2.checked; });
    sheet.querySelector('#charterPart2Box')?.classList.toggle('hidden', !part2.checked);
  });

  sheet.querySelector('#btnCharterReset')?.addEventListener('click', () => {
    clearProposal();
    openProjectCharter();
  });
}

export function openProjectCharter(): void {
  const picture = takeCleanPicture();

  // Sync modal header & tabs
  must('#printModalHeading').textContent = t('charter.modalTitle');
  must('#printModalSubtitle').textContent = t('charter.modalSubtitle');
  must('#btnPrintTabLab').classList.remove('active');
  must('#btnPrintTabCharter').classList.add('active');
  must('#btnPrintShareLink').classList.remove('hidden');

  const sheet = must('#printSheet');
  setHtml(sheet, buildCharterHtml(normalizeProposal(state.proposal), projectStore.getDerived(), Boolean(picture)));
  if (picture) sheet.querySelector('.charter-svg-box')?.append(picture);
  bindCharter(sheet);
  openDialog(must('#printModal'), sheet);
}
