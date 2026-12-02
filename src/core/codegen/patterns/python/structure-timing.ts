// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Structure Pattern Emitters — Structure & Timing (eva, toggle, fsm, step_seq, timer, oneshot)
import type { PatternContribution } from '../../../../types';
import { parseUpperList, toSnakeIdent, toUpperMacro } from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitPyEva({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'eva');
}

export function emitPyToggle({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'toggle');
  const varName = scope.claimVar(String(config.varName || 'is_active'), 'is_active', 'snake');

  pushHint(c.globals, hints, '# [Active / Pause Toggle]', bid);
  pushLine(c.globals, `${varName} = False`, bid);

  pushHint(c.logic, hints, '# [Active / Pause Toggle]', bid);
  pushLine(c.logic, `if ${varName}:`, bid);
  pushHint(c.logic, hints, '    # TODO: Code while ACTIVE', bid);
  pushLine(c.logic, '    pass', bid);
  pushLine(c.logic, 'else:', bid);
  pushHint(c.logic, hints, '    # TODO: Code while PAUSED / STANDBY', bid);
  pushLine(c.logic, '    pass', bid);

  c.exports = [{ symbol: varName, kind: 'var' }];
  return c;
}

export function emitPyFsm({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'fsm');
  const rawStates = parseUpperList(config.states, ['IDLE', 'ACTIVE', 'ERROR']);
  const stateConsts = rawStates.map((st) => scope.claimMacro(`STATE_${st}`, 'STATE_ITEM'));
  const stateVar = scope.claimVar(String(config.varName || 'system_state'), 'system_state', 'snake');

  pushHint(c.defines, hints, '# [State Machine (FSM)]', bid);
  stateConsts.forEach((cn, idx) => {
    pushLine(c.defines, `${cn} = ${idx}`, bid);
  });

  pushHint(c.globals, hints, '# [State Machine (FSM)]', bid);
  pushLine(c.globals, `${stateVar} = ${stateConsts[0]}`, bid);

  pushHint(c.logic, hints, '# [State Machine (FSM)]', bid);
  stateConsts.forEach((cn, idx) => {
    const kw = idx === 0 ? 'if' : 'elif';
    pushLine(c.logic, `${kw} ${stateVar} == ${cn}:`, bid);
    pushHint(c.logic, hints, `    # TODO: Logic & transitions for ${cn}`, bid);
    pushLine(c.logic, '    pass', bid);
  });

  c.exports = [
    { symbol: stateVar, kind: 'var' },
    ...stateConsts.map((cn) => ({ symbol: cn, kind: 'macro' as const }))
  ];
  return c;
}

export function emitPyStepSeq({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'step_seq');
  const steps = Number(config.steps || 4);
  const stepVar = scope.claimVar(String(config.name || 'seq_step'), 'seq_step', 'snake');
  const doneVar = scope.claimVar(`${stepVar}_done`, 'step_done', 'snake');

  pushHint(c.globals, hints, `# [Non-Blocking Sequencer (${steps} steps)]`, bid);
  pushLine(c.globals, `${stepVar} = 0`, bid);
  pushLine(c.globals, `${doneVar} = False`, bid);

  pushHint(c.logic, hints, `# [Non-Blocking Sequencer (${steps} steps)]`, bid);
  pushLine(c.logic, `if ${doneVar}:`, bid);
  pushLine(c.logic, `    ${doneVar} = False`, bid);
  pushLine(c.logic, `    ${stepVar} = (${stepVar} + 1) % ${steps}`, bid);
  for (let s = 0; s < steps; s++) {
    const kw = s === 0 ? 'if' : 'elif';
    pushLine(c.logic, `${kw} ${stepVar} == ${s}:`, bid);
    pushHint(c.logic, hints, `    # TODO: Step ${s} action; set ${doneVar} = True when complete`, bid);
    pushLine(c.logic, '    pass', bid);
  }

  c.pythonMeta = { logicGlobals: [stepVar, doneVar] };
  c.exports = [
    { symbol: stepVar, kind: 'var' },
    { symbol: doneVar, kind: 'var' }
  ];
  return c;
}

export function emitPyTimer({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'timer');
  const base = toSnakeIdent(config.name, 'tick');
  const ms = Number(config.intervalMs || 250);
  const constName = scope.claimMacro(`${toUpperMacro(base, 'TICK')}_INTERVAL_MS`, 'TICK_INTERVAL_MS');
  const lastVar = scope.claimVar(`last_${base}_ms`, 'last_tick_ms', 'snake');

  pushHint(c.defines, hints, `# [Interval Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.defines, `${constName} = ${ms}`, bid);

  pushLine(c.globals, `${lastVar} = 0`, bid);
  pushLine(c.setup, `${lastVar} = time.ticks_ms()`, bid);

  pushHint(c.logic, hints, `# [Interval Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.logic, `if time.ticks_diff(now, ${lastVar}) >= ${constName}:`, bid);
  pushLine(c.logic, `    ${lastVar} = now`, bid);
  pushHint(c.logic, hints, `    # TODO: Runs every ${ms} ms without blocking time.sleep()`, bid);

  c.pythonMeta = {
    stdImports: ['time'],
    setupGlobals: [lastVar],
    logicGlobals: [lastVar],
    needsLogicNow: true
  };
  return c;
}

export function emitPyOneshot({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'oneshot');
  const base = toSnakeIdent(config.name, 'timeout');
  const ms = Number(config.durationMs || 2500);
  const constName = scope.claimMacro(`${toUpperMacro(base, 'TIMEOUT')}_DURATION_MS`, 'TIMEOUT_DURATION_MS');
  const startVar = scope.claimVar(`${base}_start_ms`, 'timeout_start_ms', 'snake');
  const activeVar = scope.claimVar(`${base}_active`, 'timeout_active', 'snake');

  pushHint(c.defines, hints, `# [One-Shot Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.defines, `${constName} = ${ms}`, bid);

  pushLine(c.globals, `${startVar} = 0`, bid);
  pushLine(c.globals, `${activeVar} = True`, bid);
  pushLine(c.setup, `${startVar} = time.ticks_ms()`, bid);

  pushHint(c.logic, hints, `# [One-Shot Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.logic, `if ${activeVar} and time.ticks_diff(now, ${startVar}) >= ${constName}:`, bid);
  pushLine(c.logic, `    ${activeVar} = False`, bid);
  pushHint(c.logic, hints, `    # TODO: Action when ${base} expires (re-arm: ${startVar} = now; ${activeVar} = True)`, bid);

  c.pythonMeta = {
    stdImports: ['time'],
    setupGlobals: [startVar],
    logicGlobals: [activeVar],
    needsLogicNow: true
  };
  return c;
}
