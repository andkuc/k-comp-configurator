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

export interface SketchLine {
  text: string;
  blockId: string | null;
  hwId: string | null;
  isTodo: boolean;
}
