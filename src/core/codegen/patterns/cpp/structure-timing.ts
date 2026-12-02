// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C/C++ Structure Pattern Emitters — Structure & Timing (eva, toggle, fsm, step_seq, timer, oneshot)
import type { PatternContribution } from '../../../../types';
import { capFirst, cleanIdent, parseUpperList, toUpperMacro } from '../../../patterns';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitCppEva({ instance }: PatternEmitArgs): PatternContribution {
  return createEmptyContribution(instance.blockId, 'eva');
}

export function emitCppToggle({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'toggle');
  const varName = scope.claimVar(String(config.varName || 'isActive'), 'isActive', 'camel');

  pushHint(c.globals, hints, '// [Active / Pause Toggle]', bid);
  pushLine(c.globals, `bool ${varName} = false;`, bid);

  pushHint(c.logic, hints, '// [Active / Pause Toggle]', bid);
  pushLine(c.logic, `if (${varName}) {`, bid);
  pushHint(c.logic, hints, '  // TODO: Code while ACTIVE', bid);
  pushLine(c.logic, '} else {', bid);
  pushHint(c.logic, hints, '  // TODO: Code while PAUSED / STANDBY', bid);
  pushLine(c.logic, '}', bid);

  c.exports = [{ symbol: varName, kind: 'var', description: 'Active/Pause boolean flag' }];
  return c;
}

export function emitCppFsm({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'fsm');
  const rawStates = parseUpperList(config.states, ['IDLE', 'ACTIVE', 'ERROR']);
  const stateMacros = rawStates.map((st) => scope.claimMacro(`STATE_${st}`, 'STATE_ITEM'));
  const stateVar = scope.claimVar(String(config.varName || 'systemState'), 'systemState', 'camel');

  pushHint(c.defines, hints, '// [State Machine (FSM)]', bid);
  stateMacros.forEach((macro, idx) => {
    pushLine(c.defines, `#define ${macro} ${idx}`, bid);
  });

  pushHint(c.globals, hints, '// [State Machine (FSM)]', bid);
  pushLine(c.globals, `uint8_t ${stateVar} = ${stateMacros[0]};`, bid);

  pushHint(c.logic, hints, '// [State Machine (FSM)]', bid);
  pushLine(c.logic, `switch (${stateVar}) {`, bid);
  for (const macro of stateMacros) {
    pushLine(c.logic, `  case ${macro}:`, bid);
    pushHint(c.logic, hints, `    // TODO: Logic & transitions for ${macro}`, bid);
    pushLine(c.logic, '    break;', bid);
  }
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: stateVar, kind: 'var', description: 'Current FSM state variable' },
    ...stateMacros.map((macro) => ({ symbol: macro, kind: 'macro' as const }))
  ];
  return c;
}

export function emitCppStepSeq({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'step_seq');
  const steps = Number(config.steps || 4);
  const stepVar = scope.claimVar(String(config.name || 'seqStep'), 'seqStep', 'camel');
  const doneVar = scope.claimVar(`${stepVar}Done`, 'stepDone', 'camel');

  pushHint(c.globals, hints, `// [Non-Blocking Sequencer (${steps} steps)]`, bid);
  pushLine(c.globals, `uint8_t ${stepVar} = 0;`, bid);
  pushLine(c.globals, `bool ${doneVar} = false;`, bid);

  pushHint(c.logic, hints, `// [Non-Blocking Sequencer (${steps} steps)]`, bid);
  pushLine(c.logic, `if (${doneVar}) {`, bid);
  pushLine(c.logic, `  ${doneVar} = false;`, bid);
  pushLine(c.logic, `  ${stepVar} = (${stepVar} + 1) % ${steps};`, bid);
  pushLine(c.logic, '}', bid);
  pushLine(c.logic, `switch (${stepVar}) {`, bid);
  for (let s = 0; s < steps; s++) {
    pushLine(c.logic, `  case ${s}:`, bid);
    pushHint(c.logic, hints, `    // TODO: Step ${s} action; set ${doneVar} = true when complete`, bid);
    pushLine(c.logic, '    break;', bid);
  }
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: stepVar, kind: 'var', description: 'Active sequencer step index' },
    { symbol: doneVar, kind: 'var', description: 'Advance trigger for next step' }
  ];
  return c;
}

export function emitCppTimer({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'timer');
  const base = cleanIdent(config.name, 'tick');
  const ms = Number(config.intervalMs || 250);
  const macro = scope.claimMacro(`${toUpperMacro(base, 'TICK')}_INTERVAL_MS`, 'TICK_INTERVAL_MS');
  const lastVar = scope.claimVar(`last${capFirst(base)}Time`, 'lastTickTime', 'camel');

  pushHint(c.globals, hints, `// [Interval Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.globals, `const uint16_t ${macro} = ${ms};`, bid);
  pushLine(c.globals, `unsigned long ${lastVar} = 0;`, bid);

  pushHint(c.logic, hints, `// [Interval Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.logic, `if (millis() - ${lastVar} >= ${macro}) {`, bid);
  pushLine(c.logic, `  ${lastVar} = millis();`, bid);
  pushHint(c.logic, hints, `  // TODO: Runs every ${ms} ms without blocking delay()`, bid);
  pushLine(c.logic, '}', bid);

  c.exports = [{ symbol: lastVar, kind: 'var' }];
  return c;
}

export function emitCppOneshot({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'oneshot');
  const base = cleanIdent(config.name, 'timeout');
  const ms = Number(config.durationMs || 2500);
  const macro = scope.claimMacro(`${toUpperMacro(base, 'TIMEOUT')}_DURATION_MS`, 'TIMEOUT_DURATION_MS');
  const startVar = scope.claimVar(`${base}StartTime`, 'timeoutStartTime', 'camel');
  const activeVar = scope.claimVar(`${base}Active`, 'timeoutActive', 'camel');

  pushHint(c.globals, hints, `// [One-Shot Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.globals, `const uint16_t ${macro} = ${ms};`, bid);
  pushLine(c.globals, `unsigned long ${startVar} = 0;`, bid);
  pushLine(c.globals, `bool ${activeVar} = true;`, bid);

  pushLine(c.setup, `${startVar} = millis();`, bid);

  pushHint(c.logic, hints, `// [One-Shot Timer: ${base} (${ms} ms)]`, bid);
  pushLine(c.logic, `if (${activeVar} && millis() - ${startVar} >= ${macro}) {`, bid);
  pushLine(c.logic, `  ${activeVar} = false;`, bid);
  pushHint(c.logic, hints, `  // TODO: Action when ${base} expires (re-arm: ${startVar} = millis(); ${activeVar} = true;)`, bid);
  pushLine(c.logic, '}', bid);

  c.exports = [
    { symbol: startVar, kind: 'var' },
    { symbol: activeVar, kind: 'var' }
  ];
  return c;
}
