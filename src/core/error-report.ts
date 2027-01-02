// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What an unexpected error says about itself (#213): whether it is one of the app at all, and the text somebody can copy for a report.
// That text holds nothing of the project, and nobody gets it but who copies it.
import { APP_VERSION } from './constants';

export interface ErrorFacts {
  /** `TypeError: …`, one line */
  readonly title: string;
  /** Where it happened, the place itself first */
  readonly places: ReadonlyArray<string>;
}

export interface CountedError extends ErrorFacts {
  readonly times: number;
}

export interface ReportSurroundings {
  readonly time: string;
  readonly browser: string;
  readonly window: string;
  readonly language: string;
  readonly board: string;
  readonly workspace: string;
}

const MAX_TITLE = 300;
const MAX_PLACES = 8;
/** `at draw (https://…:1:2)` in Chrome, `draw@https://…:1:2` in Firefox and Safari */
const PLACE = /^at \S|^\S*@\S+:\d+:\d+$/;
/** A browser extension puts scripts of its own into the page. */
const EXTENSION = /\b[a-z-]*extension:\/\//;
/** The browser says so when a view is laid out again in the next frame. */
const LAYOUT_NOTE = /^(?:Uncaught )?ResizeObserver loop/;

/** Anything can be thrown, not only an `Error`. `origin`: the address of the app, which is no business of a report. */
export function readError(thrown: unknown, origin = ''): ErrorFacts {
  const isObject = typeof thrown === 'object' && thrown !== null;
  const { name, message, stack } = (isObject ? thrown : {}) as Partial<Error>;
  const text = name || message ? `${name || 'Error'}: ${message ?? ''}` : isObject ? Object.prototype.toString.call(thrown) : String(thrown);
  const lines = String(stack ?? '').split('\n').map((line) => line.trim()).filter((line) => PLACE.test(line));
  return {
    // A share link holds a whole project
    title: text.replace(/\s+/g, ' ').replace(/#cfg=\S*/g, '#cfg=…').slice(0, MAX_TITLE),
    places: lines.slice(0, MAX_PLACES).map((line) => (origin ? line.replaceAll(origin, '') : line))
  };
}

/**
 * What nobody has to hear about: somebody cancelled a dialog, the browser talks about its own layout, or the script belongs to an
 * extension. `file` is where the browser saw it, and without a `thrown` it only has a `message`.
 */
export function isNoFault(thrown: unknown, { message = '', file = '' } = {}): boolean {
  if ((thrown as Partial<Error> | null)?.name === 'AbortError' || LAYOUT_NOTE.test(message)) return true;
  // A script of another address says no more than this, and the app has none
  if (!thrown && /^Script error/.test(message)) return true;
  return EXTENSION.test(file) || EXTENSION.test(readError(thrown).places[0] ?? '');
}

/** For whoever looks after the app, so it is English in every language. */
export function writeErrorReport({ time, browser, window, language, board, workspace }: ReportSurroundings, errors: ReadonlyArray<CountedError>): string {
  return [
    `K-Comp Configurator ${APP_VERSION}`,
    `Time: ${time}`,
    `Browser: ${browser}`,
    `Window: ${window}, language ${language}`,
    `Board: ${board}, workspace ${workspace}`,
    ...errors.flatMap(({ title, places, times }) => ['', times > 1 ? `${title} (${times} times)` : title, ...places.map((place) => `  ${place}`)])
  ].join('\n');
}
