// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What came of opening a project from outside, in words for the user (#93, #207, #211)
import { ShareLinkError } from '../core/document';
import { FormatError } from '../core/format/shape';
import { t } from '../i18n/index';
import type { ToastOptions } from '../store/bus';
import { UnknownBoardError, type OpenedProject } from '../store/project';
import { showToast } from './dom-utils';

/** `problem` is the reason if there was a file, a link or a draft that did not open. */
export interface OpenOutcome extends OpenedProject {
  readonly problem?: string;
}

export const NOT_OPENED: OpenOutcome = { loaded: false, notes: [] };

/** Long enough to read the place in the file, or what of it is left out. */
const READING_MS = 10000;

/** Says it all in one message, a line for each thing. `opened` is the line when it worked. */
export function announceOutcomes(outcomes: ReadonlyArray<OpenOutcome & { readonly opened: string }>, opts: ToastOptions = {}): void {
  const lines = outcomes.flatMap(({ loaded, opened, notes, problem }) => [...(problem ? [problem] : []), ...(loaded ? [opened, ...notes] : [])]);
  if (!lines.length) return;
  const isMoreToRead = outcomes.some(({ notes, problem }) => problem || notes.length);
  showToast(lines.join('\n'), isMoreToRead ? { ...opts, duration: READING_MS } : opts);
}

/** A reason nobody foresaw stays out of the message; the caller writes it to the console. */
function whatIsWrong(err: unknown): string {
  if (err instanceof SyntaxError) return t('open.noJson');
  if (err instanceof UnknownBoardError) return t('open.unknownBoard', { board: err.boardId });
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
