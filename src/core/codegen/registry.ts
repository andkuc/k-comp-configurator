// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pluggable CodeEmitter registry (maps CodeProfileId -> language-specific emitter)
import type { CodeProfileId } from '../../types';
import { cppEmitter } from './cpp-emitter';
import { micropythonEmitter } from './micropython-emitter';
import type { CodeEmitter } from './types';

const emitters: ReadonlyArray<CodeEmitter> = [micropythonEmitter, cppEmitter];

export function getCodeEmitter(profileId: CodeProfileId): CodeEmitter {
  return emitters.find((e) => e.matchesProfile(profileId)) || cppEmitter;
}
