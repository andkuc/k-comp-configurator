// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython Program Structure Blocks emitter (FSM, ticks_ms timers, toggles, EVA, parsers, guards)
import {
  clampInt,
  cleanIdent,
  parseCharList,
  parseStateList,
  resolveParserSource,
  toUpperMacro
} from '../code-blocks';
import type { CodeBlockInstance } from '../../types';
import { makeLine, trimTrailingEmpty, type SketchContext, type SketchLine } from './types';

interface PyTimerMeta {
  blk: CodeBlockInstance;
  base: string;
  ms: number;
  constName: string;
  varName: string;
}

interface PyOneshotMeta {
  blk: CodeBlockInstance;
  base: string;
  ms: number;
  constName: string;
  startVar: string;
  activeVar: string;
}

export interface PyBlockEmissionResult {
  evaBlk: CodeBlockInstance | null;
  globals: SketchLine[];
  helpers: SketchLine[];
  setupLines: SketchLine[];
  inputSection: SketchLine[];
  logicSection: SketchLine[];
  outputSection: SketchLine[];
  inputGlobals: string[];
  logicGlobals: string[];
  outputGlobals: string[];
  setupGlobals: string[];
  needsI2cCardkb: boolean;
}

function toSnake(raw: string, fallback: string): string {
  const cleaned = cleanIdent(raw, fallback);
  const snake = cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .toLowerCase()
    .replace(/^_+|_+$/g, '');
  return snake || fallback;
}

export function emitMicroPythonBlocks(
  blocks: ReadonlyArray<CodeBlockInstance>,
  ctx: SketchContext
): PyBlockEmissionResult {
  const { hints } = ctx;
  const findBlock = (type: string): CodeBlockInstance | null => blocks.find((b) => b.type === type) || null;
  const findBlocks = (type: string): CodeBlockInstance[] => blocks.filter((b) => b.type === type);

  const evaBlk = findBlock('eva');
  const fsmBlk = findBlock('fsm');
  const toggleBlk = findBlock('toggle');
  const timerBlks = findBlocks('timer');
  const oneshotBlks = findBlocks('oneshot');
  const debugBlk = findBlock('debug_tick');
  const btnBlk = findBlock('btn_callbacks');
  const gridBlk = findBlock('oled_grid');
  const parserBlk = findBlock('char_parser');
  const joyBlk = findBlock('joy_4way');
  const irBlk = findBlock('ir_switch');
  const motorBlk = findBlock('motor_seq');
  const hidBlk = findBlock('hid_guard');

  const globals: SketchLine[] = [];
  const helpers: SketchLine[] = [];
  const setupLines: SketchLine[] = [];
  const inputSection: SketchLine[] = [];
  const logicSection: SketchLine[] = [];
  const outputSection: SketchLine[] = [];
  const inputGlobals = new Set<string>();
  const logicGlobals = new Set<string>();
  const outputGlobals = new Set<string>();
  const setupGlobals = new Set<string>();
  let needsI2cCardkb = false;

  const pushHint = (arr: SketchLine[], text: string, bid: string | null = null): void => {
    if (hints) arr.push(makeLine(text, bid));
  };

  // A. State Machine (FSM)
  const fsmStates = fsmBlk ? parseStateList(fsmBlk.config?.states) : [];
  if (fsmBlk) {
    const bid = fsmBlk.blockId;
    pushHint(globals, '# [State Machine]', bid);
    fsmStates.forEach((st, idx) => globals.push(makeLine(`STATE_${st} = ${idx}`, bid)));
    globals.push(makeLine(`game_state = STATE_${fsmStates[0]}`, bid));
  }

  // B. Active / Pause Toggle
  const toggleVar = toggleBlk ? toSnake(String(toggleBlk.config?.varName || ''), 'is_running') : 'is_running';
  if (toggleBlk) {
    const bid = toggleBlk.blockId;
    pushHint(globals, '# [Active / Pause Toggle]', bid);
    globals.push(makeLine(`${toggleVar} = False`, bid));
  }

  // C. Deadman Clutch (CH9329 HID Guard)
  if (hidBlk) {
    const bid = hidBlk.blockId;
    pushHint(globals, '# [CH9329 Deadman Safety Guard]', bid);
    globals.push(makeLine('hid_enabled = False', bid));
  }

  // D. Interval Timers (non-blocking time.ticks_ms / time.ticks_diff)
  const usedTimerNames = new Set<string>();
  const timerMeta: PyTimerMeta[] = timerBlks.map((blk, idx) => {
    let base = toSnake(String(blk.config?.name || ''), idx === 0 ? 'tick' : `timer_${idx + 1}`);
    if (usedTimerNames.has(base)) base = `${base}_${idx + 1}`;
    usedTimerNames.add(base);
    const ms = clampInt(blk.config?.intervalMs, 10, 60000, 250);
    return {
      blk,
      base,
      ms,
      constName: `${toUpperMacro(base, 'TICK')}_INTERVAL_MS`,
      varName: `last_${base}_ms`
    };
  });
  for (const tm of timerMeta) {
    const bid = tm.blk.blockId;
    pushHint(globals, `# [Interval Timer: ${tm.base} (${tm.ms} ms)]`, bid);
    globals.push(makeLine(`${tm.constName} = ${tm.ms}`, bid));
    globals.push(makeLine(`${tm.varName} = 0`, bid));
    setupGlobals.add(tm.varName);
    setupLines.push(makeLine(`${tm.varName} = time.ticks_ms()`, bid));
  }

  // E. One-Shot / Splash Timers
  const usedOneshotNames = new Set<string>();
  const oneshotMeta: PyOneshotMeta[] = oneshotBlks.map((blk, idx) => {
    let base = toSnake(String(blk.config?.name || ''), idx === 0 ? 'splash' : `oneshot_${idx + 1}`);
    if (usedOneshotNames.has(base)) base = `${base}_${idx + 1}`;
    usedOneshotNames.add(base);
    const ms = clampInt(blk.config?.durationMs, 50, 60000, 2500);
    return {
      blk,
      base,
      ms,
      constName: `${toUpperMacro(base, 'SPLASH')}_DURATION_MS`,
      startVar: `${base}_start_ms`,
      activeVar: `${base}_active`
    };
  });
  for (const os of oneshotMeta) {
    const bid = os.blk.blockId;
    pushHint(globals, `# [One-Shot Timer: ${os.base} (${os.ms} ms)]`, bid);
    globals.push(makeLine(`${os.constName} = ${os.ms}`, bid));
    globals.push(makeLine(`${os.startVar} = 0`, bid));
    globals.push(makeLine(`${os.activeVar} = True`, bid));
    setupGlobals.add(os.startVar);
    setupLines.push(makeLine(`${os.startVar} = time.ticks_ms()`, bid));
  }

  // F. Serial Debug Heartbeat
  if (debugBlk) {
    const bid = debugBlk.blockId;
    const ms = clampInt(debugBlk.config?.intervalMs, 100, 10000, 500);
    pushHint(globals, `# [Serial Debug Heartbeat (${ms} ms)]`, bid);
    globals.push(makeLine(`DEBUG_INTERVAL_MS = ${ms}`, bid));
    globals.push(makeLine('last_debug_ms = 0', bid));
    setupGlobals.add('last_debug_ms');
    setupLines.push(makeLine('last_debug_ms = time.ticks_ms()', bid));
  }

  // G. 4-Way Joystick Lock & H. Motor Step Sequence
  if (joyBlk) {
    pushHint(globals, '# [4-Way Joystick Lock]', joyBlk.blockId);
    globals.push(makeLine('joy_neutral = True', joyBlk.blockId));
  }
  if (motorBlk) {
    pushHint(globals, '# [Motor Step Sequence]', motorBlk.blockId);
    globals.push(makeLine('drive_step = 0', motorBlk.blockId));
  }

  // I. OLED Grid Engine (lightweight matrix scaffold in Python)
  if (gridBlk) {
    const bid = gridBlk.blockId;
    const cols = clampInt(gridBlk.config?.cols, 2, 16, 3);
    const rows = clampInt(gridBlk.config?.rows, 2, 8, 3);
    pushHint(globals, `# [OLED Grid Matrix (${cols}x${rows})]`, bid);
    globals.push(makeLine(`GRID_ROWS, GRID_COLS = ${rows}, ${cols}`, bid));
    globals.push(makeLine('grid_cells = [[0] * GRID_COLS for _ in range(GRID_ROWS)]', bid));
  }

  // J. Button Callbacks (START / SELECT helpers)
  const needStartCb = Boolean((btnBlk && (btnBlk.config?.buttons || 'both') !== 'select') || hidBlk);
  const needSelectCb = Boolean(btnBlk && (btnBlk.config?.buttons || 'both') !== 'start');
  if (needStartCb) {
    const startOwner = btnBlk ? btnBlk.blockId : hidBlk ? hidBlk.blockId : null;
    pushHint(helpers, '# [Button Callback: START] Bind via pin.irq(trigger=Pin.IRQ_FALLING, handler=...)', startOwner);
    helpers.push(makeLine('def on_start_clicked(_pin=None):', startOwner));
    const cbGlobals: string[] = [];
    if (hidBlk) cbGlobals.push('hid_enabled');
    if (toggleBlk) cbGlobals.push(toggleVar);
    if (cbGlobals.length) {
      helpers.push(makeLine(`    global ${cbGlobals.join(', ')}`, startOwner));
    }
    if (hidBlk) {
      helpers.push(makeLine('    hid_enabled = not hid_enabled', hidBlk.blockId));
      pushHint(helpers, '    # Safety: press START to enable/pause USB HID output', hidBlk.blockId);
    }
    if (toggleBlk) {
      helpers.push(makeLine(`    ${toggleVar} = not ${toggleVar}`, toggleBlk.blockId));
    }
    if (fsmBlk && fsmStates.length >= 2) {
      pushHint(helpers, `    # TODO: Switch state (e.g. game_state = STATE_${fsmStates[1]})`, startOwner);
    }
    if (!hidBlk && !toggleBlk) {
      pushHint(helpers, '    # TODO: Action when START is clicked (e.g. start or reset)', startOwner);
      helpers.push(makeLine('    pass', startOwner));
    }
    helpers.push(makeLine('', startOwner));
  }
  if (needSelectCb && btnBlk) {
    const selOwner = btnBlk.blockId;
    pushHint(helpers, '# [Button Callback: SELECT]', selOwner);
    helpers.push(makeLine('def on_select_clicked(_pin=None):', selOwner));
    pushHint(helpers, '    # TODO: Action when SELECT is clicked (confirm / trigger)', selOwner);
    helpers.push(makeLine('    pass', selOwner));
    helpers.push(makeLine('', selOwner));
  }

  // K. Input Section Blocks
  if (parserBlk) {
    const bid = parserBlk.blockId;
    const src = resolveParserSource(parserBlk.config?.source);
    const chars = parseCharList(parserBlk.config?.chars);
    pushHint(inputSection, `# [Single-Char Parser: ${src}]`, bid);
    if (src === 'cardkb') {
      needsI2cCardkb = true;
      inputSection.push(makeLine('raw_key = i2c.readfrom(0x5F, 1)[0]', bid));
      inputSection.push(makeLine('if raw_key != 0:', bid));
      inputSection.push(makeLine('    cmd = chr(raw_key)', bid));
      chars.forEach((ch, idx) => {
        const kw = idx === 0 ? 'if' : 'elif';
        inputSection.push(makeLine(`    ${kw} cmd == '${ch}':`, bid));
        pushHint(inputSection, `        # TODO: Handle key '${ch}'`, bid);
        inputSection.push(makeLine('        pass', bid));
      });
    } else {
      pushHint(inputSection, '# Read a single command byte from UART (e.g. uart.read(1)) or REPL stdin', bid);
      inputSection.push(makeLine("cmd = ''  # TODO: assign received command character", bid));
      chars.forEach((ch, idx) => {
        const kw = idx === 0 ? 'if' : 'elif';
        inputSection.push(makeLine(`${kw} cmd == '${ch}':`, bid));
        pushHint(inputSection, `    # TODO: Handle command '${ch}'`, bid);
        inputSection.push(makeLine('    pass', bid));
      });
    }
    inputSection.push(makeLine('', bid));
  }

  if (irBlk) {
    const bid = irBlk.blockId;
    pushHint(inputSection, '# [IR Remote Switch (NEC)]', bid);
    pushHint(inputSection, '# TODO: Decode NEC IR command and dispatch actions', bid);
    inputSection.push(makeLine('', bid));
  }

  if (joyBlk) {
    const bid = joyBlk.blockId;
    const thr = clampInt(joyBlk.config?.threshold, 50, 1800, 800);
    const dead = Math.round(thr * 0.6);
    inputGlobals.add('joy_neutral');
    pushHint(inputSection, '# [4-Way Joystick (1 step per tilt, centered around 0)]', bid);
    inputSection.push(makeLine('joy_x, joy_y = 0, 0  # TODO: read ADC X/Y centered around 2048', bid));
    inputSection.push(makeLine('if joy_neutral:', bid));
    inputSection.push(makeLine(`    if joy_y < -${thr}:`, bid));
    pushHint(inputSection, '        # TODO: UP action', bid);
    inputSection.push(makeLine('        joy_neutral = False', bid));
    inputSection.push(makeLine(`    elif joy_y > ${thr}:`, bid));
    pushHint(inputSection, '        # TODO: DOWN action', bid);
    inputSection.push(makeLine('        joy_neutral = False', bid));
    inputSection.push(makeLine(`    elif joy_x < -${thr}:`, bid));
    pushHint(inputSection, '        # TODO: LEFT action', bid);
    inputSection.push(makeLine('        joy_neutral = False', bid));
    inputSection.push(makeLine(`    elif joy_x > ${thr}:`, bid));
    pushHint(inputSection, '        # TODO: RIGHT action', bid);
    inputSection.push(makeLine('        joy_neutral = False', bid));
    inputSection.push(makeLine(`elif -${dead} < joy_x < ${dead} and -${dead} < joy_y < ${dead}:`, bid));
    inputSection.push(makeLine('    joy_neutral = True', bid));
    inputSection.push(makeLine('', bid));
  }

  // L. Logic Section Blocks
  const needsLogicNow = oneshotMeta.length > 0 || timerMeta.length > 0;
  if (needsLogicNow) {
    logicSection.push(makeLine('now = time.ticks_ms()'));
  }

  for (const os of oneshotMeta) {
    const bid = os.blk.blockId;
    logicGlobals.add(os.activeVar);
    pushHint(logicSection, `# [One-Shot Timer: ${os.base}]`, bid);
    logicSection.push(makeLine(`if ${os.activeVar} and time.ticks_diff(now, ${os.startVar}) >= ${os.constName}:`, bid));
    logicSection.push(makeLine(`    ${os.activeVar} = False`, bid));
    if (fsmBlk && fsmStates.length >= 2 && os.base === 'splash') {
      logicGlobals.add('game_state');
      logicSection.push(makeLine(`    game_state = STATE_${fsmStates[1]}`, bid));
    } else {
      pushHint(logicSection, `    # TODO: Action when ${os.base} timer finishes`, bid);
    }
    logicSection.push(makeLine('', bid));
  }

  if (fsmBlk) {
    const bid = fsmBlk.blockId;
    pushHint(logicSection, '# [State Machine]', bid);
    fsmStates.forEach((st, idx) => {
      const kw = idx === 0 ? 'if' : 'elif';
      logicSection.push(makeLine(`${kw} game_state == STATE_${st}:`, bid));
      if (idx === 1 && timerMeta.length > 0) {
        const tm = timerMeta[0];
        logicGlobals.add(tm.varName);
        logicSection.push(
          makeLine(`    if time.ticks_diff(now, ${tm.varName}) >= ${tm.constName}:`, tm.blk.blockId)
        );
        logicSection.push(makeLine(`        ${tm.varName} = now`, tm.blk.blockId));
        pushHint(logicSection, `        # TODO: Periodic action in STATE_${st} (every ${tm.ms} ms)`, tm.blk.blockId);
      } else {
        pushHint(logicSection, `    # TODO: Logic for STATE_${st}`, bid);
        logicSection.push(makeLine('    pass', bid));
      }
    });
    logicSection.push(makeLine('', bid));
  }

  if (toggleBlk) {
    const bid = toggleBlk.blockId;
    pushHint(logicSection, '# [Active / Pause Toggle]', bid);
    logicSection.push(makeLine(`if ${toggleVar}:`, bid));
    pushHint(logicSection, '    # TODO: Code while ACTIVE', bid);
    logicSection.push(makeLine('    pass', bid));
    logicSection.push(makeLine('else:', bid));
    pushHint(logicSection, '    # TODO: Code while PAUSED / STANDBY', bid);
    logicSection.push(makeLine('    pass', bid));
    logicSection.push(makeLine('', bid));
  }

  const startTimerIdx = fsmBlk && fsmStates.length >= 2 ? 1 : 0;
  for (let i = startTimerIdx; i < timerMeta.length; i++) {
    const tm = timerMeta[i];
    const bid = tm.blk.blockId;
    logicGlobals.add(tm.varName);
    pushHint(logicSection, `# [Interval Timer: ${tm.base} (${tm.ms} ms)]`, bid);
    logicSection.push(makeLine(`if time.ticks_diff(now, ${tm.varName}) >= ${tm.constName}:`, bid));
    logicSection.push(makeLine(`    ${tm.varName} = now`, bid));
    pushHint(logicSection, `    # TODO: Runs every ${tm.ms} ms without blocking time.sleep()`, bid);
    logicSection.push(makeLine('', bid));
  }

  if (motorBlk) {
    const bid = motorBlk.blockId;
    const steps = clampInt(motorBlk.config?.steps, 2, 8, 4);
    logicGlobals.add('drive_step');
    pushHint(logicSection, '# [Motor Step Sequence (non-blocking)]', bid);
    for (let s = 0; s < steps; s++) {
      const kw = s === 0 ? 'if' : 'elif';
      logicSection.push(makeLine(`${kw} drive_step == ${s}:`, bid));
      pushHint(logicSection, s % 2 === 0 ? '    # TODO: Drive forward step' : '    # TODO: Turn step', bid);
      logicSection.push(makeLine(`    drive_step = ${(s + 1) % steps}`, bid));
    }
    logicSection.push(makeLine('', bid));
  }

  if (hidBlk) {
    const bid = hidBlk.blockId;
    pushHint(logicSection, '# [CH9329 Deadman Safety Guard]', bid);
    logicSection.push(makeLine('if hid_enabled:', bid));
    pushHint(logicSection, '    # TODO: Send HID commands safely while enabled', bid);
    logicSection.push(makeLine('    pass', bid));
    logicSection.push(makeLine('', bid));
  }

  // M. Output Section Blocks
  if (debugBlk) {
    const bid = debugBlk.blockId;
    outputGlobals.add('last_debug_ms');
    pushHint(outputSection, '# [Serial Debug Heartbeat]', bid);
    outputSection.push(makeLine('now_dbg = time.ticks_ms()', bid));
    outputSection.push(makeLine('if time.ticks_diff(now_dbg, last_debug_ms) >= DEBUG_INTERVAL_MS:', bid));
    outputSection.push(makeLine('    last_debug_ms = now_dbg', bid));
    pushHint(outputSection, '    # TODO: print("status:", ...)  # clean REPL output without flooding', bid);
    outputSection.push(makeLine('', bid));
  }

  trimTrailingEmpty(globals);
  trimTrailingEmpty(helpers);
  trimTrailingEmpty(setupLines);
  trimTrailingEmpty(inputSection);
  trimTrailingEmpty(logicSection);
  trimTrailingEmpty(outputSection);

  return {
    evaBlk,
    globals,
    helpers,
    setupLines,
    inputSection,
    logicSection,
    outputSection,
    inputGlobals: [...inputGlobals],
    logicGlobals: [...logicGlobals],
    outputGlobals: [...outputGlobals],
    setupGlobals: [...setupGlobals],
    needsI2cCardkb
  };
}
