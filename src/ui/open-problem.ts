// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Why a project from outside was not opened, in words for the user (#93, #211)
import { ShareLinkError } from '../core/document';
import { FormatError } from '../core/format/shape';
import { t } from '../i18n/index';

/** What came of opening the link in the address bar or the draft. `problem` is the reason if there was one that did not open. */
export interface OpenOutcome {
  readonly loaded: boolean;
  readonly problem?: string;
}

/** Long enough to read the place in the file. */
export const PROBLEM_TOAST_MS = 10000;

/** A reason nobody foresaw stays out of the message; the caller writes it to the console. */
function whatIsWrong(err: unknown): string {
  if (err instanceof SyntaxError) return t('open.noJson');
  if (!(err instanceof FormatError)) return '';
  const { place, expected, choices } = err;
  if (!place || place === 'schema') return t('open.noProject');
  return t('open.wrongField', { place, expected: t(`open.expected.${expected}`, { choices: choices.join(', ') }) });
}

/** `notOpened` is the key of the sentence in front of the reason, with its `params`. */
export function describeOpenProblem(err: unknown, notOpened: string, params: Record<string, string> = {}): string {
  if (err instanceof ShareLinkError) return t(err.reason === 'unsupported' ? 'toast.shareLinkUnsupported' : 'toast.shareLinkDamaged');
  return `${t(notOpened, params)} ${whatIsWrong(err)}`.trim();
}
