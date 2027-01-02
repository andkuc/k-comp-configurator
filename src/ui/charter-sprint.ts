// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The plan of the sprint in the project charter: who does which work package, and the hours of the team
import { html, type Html } from '../core/html';
import { CHARTER_WORK_PACKAGES, computeProposalHours } from '../core/proposal';
import { t } from '../i18n/index';
import { editProposal } from '../store/project';
import type { DeepReadonly, ProjectProposal, ProjectView, ProposalWorkPackage } from '../types';
import { setHtml } from './markup';

type Proposal = DeepReadonly<ProjectProposal>;
type StepField = keyof ProposalWorkPackage;
type Student = 'S1' | 'S2';

const STUDENT_KEYS: Readonly<Record<Student, string>> = { S1: 'charter.whoS1', S2: 'charter.whoS2' };

/** The name of a student, or "" as long as nobody entered one. */
const studentName = (p: Proposal, who: Student): string => (who === 'S1' ? p.student1 : p.student2).trim();
const isStudent = (who: string): who is Student => who === 'S1' || who === 'S2';

/** Who it is in the plan on paper: "Ada", or "Student 1" without a name. */
const whoText = (p: Proposal, who: string): string => (isStudent(who) ? studentName(p, who) || t(STUDENT_KEYS[who]) : t('charter.whoBoth'));

/** The same in the list to choose from: "S1: Ada". */
const whoChoice = (p: Proposal, who: string): string => (isStudent(who) && studentName(p, who) ? `${who}: ${studentName(p, who)}` : whoText(p, who));

function printedStep(p: Proposal, idx: number): Record<StepField, string> {
  const { goal, hours, who } = p.workPackages[idx];
  return { goal: goal.trim() ? goal : '—', hours: hours ? `${hours} h` : '___ h', who: whoText(p, who) };
}

function buildHoursHtml(p: Proposal): Html {
  const hours = computeProposalHours(p);
  const tooLong = hours.overLimitIndices.map((i) => `#${i + 1}`).join(', ');
  return html`
    <span class="charter-hrs-pill"><strong>${whoText(p, 'S1')}:</strong> ${hours.s1Hours} h</span>
    <span class="charter-hrs-pill"><strong>${whoText(p, 'S2')}:</strong> ${hours.s2Hours} h</span>
    <span class="charter-hrs-pill"><strong>${t('charter.whoBoth')}:</strong> ${hours.bothHours} h</span>
    <span class="charter-hrs-pill is-total"><strong>${t('charter.totalHours')}:</strong> ${hours.totalTaskHours} h (${hours.totalPersonHours} P-h)</span>
    ${tooLong && html`<span class="charter-hrs-warn">⚠ ${t('charter.wpOver10h', { list: tooLong })}</span>`}`;
}

/** The phases, by the index of the first work package in them. */
const PHASES: Readonly<Record<number, { readonly key: string; readonly steps: number }>> = {
  0: { key: 'charter.phaseSetup', steps: 4 },
  4: { key: 'charter.phaseMerge', steps: 2 },
  6: { key: 'charter.phaseFinals', steps: 2 }
};

function buildStepHtml(p: Proposal, idx: number): Html {
  const { id, taskKey, goalPlaceholderKey } = CHARTER_WORK_PACKAGES[idx];
  const { goal, hours, who } = p.workPackages[idx];
  const printed = printedStep(p, idx);
  const phase = PHASES[idx];
  return html`
    <tr>
      ${phase && html`<td class="ch-phase-cell" rowspan="${phase.steps}">${t(phase.key)}</td>`}
      <td style="text-align:center;font-weight:700;">${id}</td>
      <td>${t(taskKey)}</td>
      <td>
        <input type="text" class="charter-input charter-edit-ctrl" data-wp-idx="${idx}" data-wp-field="goal"
               value="${goal}" placeholder="${t(goalPlaceholderKey)}" maxlength="240" />
        <span class="charter-print-val" data-wp-print="${idx}:goal">${printed.goal}</span>
      </td>
      <td style="width:68px;">
        <input type="number" min="0" max="40" step="0.5" class="charter-input charter-hrs-inp charter-edit-ctrl"
               data-wp-idx="${idx}" data-wp-field="hours" value="${hours}" placeholder="h" />
        <span class="charter-print-val" data-wp-print="${idx}:hours">${printed.hours}</span>
      </td>
      <td style="width:108px;">
        <select class="charter-select charter-edit-ctrl" data-wp-idx="${idx}" data-wp-field="who">
          ${['S1', 'S2', 'BOTH'].map((choice) => html`<option value="${choice}"${choice === who ? ' selected' : ''}>${whoChoice(p, choice)}</option>`)}
        </select>
        <span class="charter-print-val" data-wp-print="${idx}:who">${printed.who}</span>
      </td>
    </tr>`;
}

export const buildSprintHtml = (p: Proposal): Html => html`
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
    <tbody>${CHARTER_WORK_PACKAGES.map((_, idx) => buildStepHtml(p, idx))}</tbody>
  </table>
  <div id="charterHoursSummary" class="charter-hours-summary">${buildHoursHtml(p)}</div>`;

/** Writes names, hours and the version for the printer anew. The fields themselves stay, so the one in use keeps the focus. */
export function syncSprint(sheet: Element, p: Proposal): void {
  CHARTER_WORK_PACKAGES.forEach((_, idx) => {
    for (const [field, text] of Object.entries(printedStep(p, idx))) {
      const printed = sheet.querySelector(`[data-wp-print="${idx}:${field}"]`);
      if (printed) printed.textContent = text;
    }
  });
  sheet.querySelectorAll<HTMLOptionElement>('[data-wp-field="who"] option').forEach((option) => { option.textContent = whoChoice(p, option.value); });
  const summary = sheet.querySelector('#charterHoursSummary');
  if (summary) setHtml(summary, buildHoursHtml(p));
}

export function bindSprint(sheet: Element, project: Pick<ProjectView, 'proposal'>): void {
  CHARTER_WORK_PACKAGES.forEach((_, idx) => {
    for (const field of ['goal', 'hours', 'who'] as const) {
      const input = sheet.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-wp-idx="${idx}"][data-wp-field="${field}"]`);
      input?.addEventListener(field === 'who' ? 'change' : 'input', () => {
        editProposal((p) => { p.workPackages[idx][field] = input.value; });
        syncSprint(sheet, project.proposal);
      });
    }
  });
}
