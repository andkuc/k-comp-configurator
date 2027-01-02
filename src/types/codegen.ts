// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type DriverCompat = 'verified' | 'portable-untested' | 'avr-only' | 'unsupported';

export type CodeLanguage = 'cpp' | 'c' | 'python';

export type CodeDeployMode = 'compile-flash' | 'micropython-repl' | 'host-runtime';

export type CodeProfileId =
  | 'board-driver-cpp'
  | 'generic-scaffold'
  | 'micropython-esp32'
  | 'kcomp-portable'
  | 'oss-standard'
  | 'bare-metal'
  | 'python-node';

export interface CodeProfileMeta {
  id: CodeProfileId;
  labelKey: string;
  descKey: string;
  available: boolean;
  beta?: boolean;
  fileExt: string;
  language: CodeLanguage;
  deployMode?: CodeDeployMode;
}

/** What a driver, a part of the board or a module adds to the sketch, by the place where it belongs. */
export interface CodeTemplate {
  readonly includes?: ReadonlyArray<string>;
  readonly imports?: ReadonlyArray<string>;
  readonly defines?: ReadonlyArray<string>;
  readonly globals?: ReadonlyArray<string>;
  readonly setup?: ReadonlyArray<string>;
  readonly loop?: ReadonlyArray<string>;
  readonly helpers?: ReadonlyArray<string>;
}

export interface SketchLine {
  text: string;
  blockId: string | null;
  hwId: string | null;
  isTodo: boolean;
}
