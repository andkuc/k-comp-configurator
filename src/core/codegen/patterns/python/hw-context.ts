// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Structure Pattern Emitters — Layer 2 Hardware-Context (K-Comp V2 AVR only; never emitted on MicroPython)
import type { PatternContribution } from '../../../../types';
import { createEmptyContribution, type PatternEmitArgs } from '../assembler';

export function emitPyKcompBtnCallbacks({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'kcomp_btn_callbacks');
}

export function emitPyKcompOledGrid({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'kcomp_oled_grid');
}

export function emitPyJoy4Way({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'joy_4way');
}

export function emitPyIrSwitch({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'ir_switch');
}
