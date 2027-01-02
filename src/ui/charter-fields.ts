// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The text fields of the project charter. What is typed stands in the project, in the version for the printer and on the second page.
import { html, type Html } from '../core/html';
import { t } from '../i18n/index';
import { editProposal } from '../store/project';
import type { ProjectProposal } from '../types';

export type TextField = { [K in keyof ProjectProposal]: ProjectProposal[K] extends string ? K : never }[keyof ProjectProposal];

interface FieldSpec {
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength: number;
  /** What is printed where nobody typed anything: a line to write on, for the most part. */
  readonly blank: string;
  /** Several lines to type into. */
  readonly rows?: number;
  readonly hint?: string;
}

const SHORT_LINE = '_______________';
const LINE = '_______________________';
const NOTHING = '—';

const FIELDS: Readonly<Record<TextField, FieldSpec>> = {
  schoolYear: { label: 'charter.lblSchoolYear', maxLength: 20, blank: NOTHING },
  className: { label: 'charter.lblClass', placeholder: 'charter.phClass', maxLength: 32, blank: SHORT_LINE },
  teamName: { label: 'charter.lblTeam', placeholder: 'charter.phTeam', maxLength: 64, blank: LINE },
  date: { label: 'charter.lblDate', maxLength: 32, blank: NOTHING },
  student1: { label: 'charter.lblStudent1', placeholder: 'charter.phStudent1', maxLength: 64, blank: LINE },
  student2: { label: 'charter.lblStudent2', placeholder: 'charter.phStudent2', maxLength: 64, blank: LINE },
  slogan: { label: 'charter.lblSlogan', placeholder: 'charter.phSlogan', maxLength: 240, blank: NOTHING },
  userStories: { label: 'charter.lblUserStories', hint: 'charter.hintUserStories', placeholder: 'charter.phUserStories', maxLength: 2000, blank: NOTHING, rows: 3 },
  functionalScope: { label: 'charter.lblScope', hint: 'charter.hintScope', placeholder: 'charter.phScope', maxLength: 2000, blank: NOTHING, rows: 3 },
  boardMods: { label: 'charter.lblBoardMods', placeholder: 'charter.phBoardMods', maxLength: 1000, blank: NOTHING, rows: 2 }
};
const TEXT_FIELDS = Object.keys(FIELDS) as TextField[];

/** A field with its label, and the same text for the printer. `example` stands in the empty field instead of a translation. */
export function buildTextFieldHtml(field: TextField, value: string, example = ''): Html {
  const { label, placeholder, maxLength, blank, rows, hint } = FIELDS[field];
  const inField = placeholder ? t(placeholder) : example;
  return html`
    <label class="charter-field">
      <span>${t(label)}${hint && html` <small class="charter-field-hint">${t(hint)}</small>`}</span>
      ${rows ? html`
        <textarea class="charter-textarea charter-edit-ctrl" rows="${rows}" data-ch-field="${field}" placeholder="${inField}" maxlength="${maxLength}">${value}</textarea>
        <div class="charter-print-val is-multiline" data-ch-print="${field}">${value || blank}</div>` : html`
        <input type="text" class="charter-input charter-edit-ctrl" data-ch-field="${field}" value="${value}" placeholder="${inField}" maxlength="${maxLength}" />
        <span class="charter-print-val" data-ch-print="${field}">${value || blank}</span>`}
    </label>`;
}

/** What somebody entered on the first page, for the head of the second. */
export const buildTextMirrorHtml = (field: TextField, value: string): Html =>
  html`<div><strong>${t(FIELDS[field].label)}:</strong> <span data-p2-sync="${field}">${value || NOTHING}</span></div>`;

export function bindTextFields(sheet: Element, onChange: (field: TextField) => void): void {
  for (const field of TEXT_FIELDS) {
    const input = sheet.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-ch-field="${field}"]`);
    input?.addEventListener('input', () => {
      const text = input.value;
      editProposal((p) => { p[field] = text; });
      sheet.querySelectorAll(`[data-ch-print="${field}"], [data-p2-sync="${field}"]`).forEach((el) => { el.textContent = text.trim() ? text : NOTHING; });
      onChange(field);
    });
  }
}
