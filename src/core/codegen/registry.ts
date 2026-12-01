// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pluggable CodeEmitter registry (maps CodeProfileId -> language-specific emitter)
import type { CodeProfileId } from '../../types';
import { cppEmitter } from './cpp-emitter';
import { micropythonEmitter } from './micropython-emitter';
import type { CodeEmitter } from './types';

const emitters: CodeEmitter[] = [micropythonEmitter, cppEmitter];

export function registerCodeEmitter(emitter: CodeEmitter): void {
  const idx = emitters.findIndex((e) => e.id === emitter.id);
  if (idx >= 0) {
    emitters[idx] = emitter;
  } else {
    emitters.unshift(emitter);
  }
}

export function getCodeEmitter(profileId: CodeProfileId): CodeEmitter {
  return emitters.find((e) => e.matchesProfile(profileId)) || cppEmitter;
}

export function listCodeEmitters(): ReadonlyArray<CodeEmitter> {
  return emitters;
}
