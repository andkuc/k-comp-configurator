// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Program Structure Blocks emitter (100% Flat-C: FSM, timers, buttons, EVA, parsers, OLED grid, motor/HID guards)
import { state } from '../state';
import {
  clampInt,
  cleanIdent,
  parseCharList,
  parseStateList,
  resolveParserSource,
  toUpperMacro
} from '../code-blocks';
import type { CodeBlockInstance } from '../../types';
import {
  capFirst,
  makeLine,
  trimTrailingEmpty,
  type SketchBuffers,
  type SketchContext,
  type SketchLine
} from './types';

interface TimerBlockMeta {
  blk: CodeBlockInstance;
  base: string;
  ms: number;
  macro: string;
  varName: string;
}

interface OneshotBlockMeta {
  blk: CodeBlockInstance;
  base: string;
  ms: number;
  macro: string;
  startVar: string;
  activeVar: string;
}

export interface BlockEmissionResult {
  evaBlk: CodeBlockInstance | null;
  inputSection: SketchLine[];
  logicSection: SketchLine[];
  outputSection: SketchLine[];
}

export function emitProgramStructureBlocks(
  buf: SketchBuffers,
  blocks: ReadonlyArray<CodeBlockInstance>,
  ctx: SketchContext
): BlockEmissionResult {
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

  const inputSection: SketchLine[] = [];
  const logicSection: SketchLine[] = [];
  const outputSection: SketchLine[] = [];

  // A. State Machine (FSM)
  const fsmStates = fsmBlk ? parseStateList(fsmBlk.config?.states) : [];
  if (fsmBlk) {
    const bid = fsmBlk.blockId;
    buf.pushHint(buf.globals, '// [State Machine]', bid);
    fsmStates.forEach((st, idx) => buf.pushGlobal(`#define STATE_${st} ${idx}`, bid));
    buf.pushGlobal(`uint8_t gameState = STATE_${fsmStates[0]};`, bid);
  }

  // B. Active / Pause Toggle
  const toggleVar = toggleBlk ? cleanIdent(toggleBlk.config?.varName, 'isRunning') : 'isRunning';
  if (toggleBlk) {
    const bid = toggleBlk.blockId;
    buf.pushHint(buf.globals, '// [Active / Pause Toggle]', bid);
    buf.pushGlobal(`bool ${toggleVar} = false;`, bid);
  }

  // C. Deadman Clutch (CH9329 HID Guard)
  if (hidBlk) {
    const bid = hidBlk.blockId;
    buf.pushHint(buf.globals, '// [CH9329 Deadman Safety Guard]', bid);
    buf.pushGlobal('bool hidEnabled = false;', bid);
  }

  // D. Interval Timers (multiple instances with unique variable names)
  const usedTimerNames = new Set<string>();
  const timerMeta: TimerBlockMeta[] = timerBlks.map((blk, idx) => {
    let base = cleanIdent(blk.config?.name, idx === 0 ? 'tick' : `timer${idx + 1}`);
    if (usedTimerNames.has(base)) base = `${base}${idx + 1}`;
    usedTimerNames.add(base);
    const ms = clampInt(blk.config?.intervalMs, 10, 60000, 250);
    return { blk, base, ms, macro: `${toUpperMacro(base, 'TICK')}_INTERVAL_MS`, varName: `last${capFirst(base)}Time` };
  });
  for (const tm of timerMeta) {
    const bid = tm.blk.blockId;
    buf.pushHint(buf.globals, `// [Interval Timer: ${tm.base} (${tm.ms} ms)]`, bid);
    buf.pushGlobal(`const uint16_t ${tm.macro} = ${tm.ms};`, bid);
    buf.pushGlobal(`unsigned long ${tm.varName} = 0;`, bid);
  }

  // E. One-Shot / Splash Timers
  const usedOneshotNames = new Set<string>();
  const oneshotMeta: OneshotBlockMeta[] = oneshotBlks.map((blk, idx) => {
    let base = cleanIdent(blk.config?.name, idx === 0 ? 'splash' : `oneshot${idx + 1}`);
    if (usedOneshotNames.has(base)) base = `${base}${idx + 1}`;
    usedOneshotNames.add(base);
    const ms = clampInt(blk.config?.durationMs, 50, 60000, 2500);
    return {
      blk,
      base,
      ms,
      macro: `${toUpperMacro(base, 'SPLASH')}_DURATION_MS`,
      startVar: `${base}StartTime`,
      activeVar: `${base}Active`
    };
  });
  for (const os of oneshotMeta) {
    const bid = os.blk.blockId;
    buf.pushHint(buf.globals, `// [One-Shot Timer: ${os.base} (${os.ms} ms)]`, bid);
    buf.pushGlobal(`const uint16_t ${os.macro} = ${os.ms};`, bid);
    buf.pushGlobal(`unsigned long ${os.startVar} = 0;`, bid);
    buf.pushGlobal(`bool ${os.activeVar} = true;`, bid);
    buf.pushSetup(`${os.startVar} = millis();`, bid);
  }

  // F. Serial Debug Heartbeat
  if (debugBlk) {
    const bid = debugBlk.blockId;
    const ms = clampInt(debugBlk.config?.intervalMs, 100, 10000, 500);
    buf.pushHint(buf.globals, `// [Serial Debug Heartbeat (${ms} ms)]`, bid);
    buf.pushGlobal(`const uint16_t DEBUG_INTERVAL_MS = ${ms};`, bid);
    buf.pushGlobal('unsigned long lastDebugTime = 0;', bid);
  }

  // G. 4-Way Joystick & H. Motor Step Sequence
  if (joyBlk) {
    buf.pushHint(buf.globals, '// [4-Way Joystick Lock]', joyBlk.blockId);
    buf.pushGlobal('bool joyNeutral = true;', joyBlk.blockId);
  }
  if (motorBlk) {
    buf.pushHint(buf.globals, '// [Motor Step Sequence]', motorBlk.blockId);
    buf.pushGlobal('uint8_t driveStep = 0;', motorBlk.blockId);
  }

  // I. OLED Grid Engine
  if (gridBlk) {
    const bid = gridBlk.blockId;
    const cols = clampInt(gridBlk.config?.cols, 2, 16, 3);
    const rows = clampInt(gridBlk.config?.rows, 2, 8, 3);
    const cell = clampInt(gridBlk.config?.cellSize, 6, 30, 20);
    const showCursor = gridBlk.config?.cursor !== false;
    const offX = Math.max(0, Math.floor((128 - cols * cell) / 2));
    const offY = Math.max(0, Math.floor((64 - rows * cell) / 2));

    buf.pushInclude('#include <kcomp_oled_grid.h>', bid);
    buf.pushHint(buf.globals, `// [OLED Grid Engine (${cols}x${rows})]`, bid);
    buf.pushGlobal(`uint8_t gameMemory[GRID_MEM_SIZE(${cols}, ${rows})] = {0};`, bid);

    buf.pushHint(buf.helpers, `// [OLED Grid Engine] Draw each cell value (0 = empty, 1..n = pieces)`, bid);
    buf.helpers.push(makeLine('void drawPieces(int16_t x, int16_t y, int16_t w, int16_t h, uint8_t cellState) {', bid));
    buf.helpers.push(makeLine('  if (cellState == 1) {', bid));
    buf.pushHint(buf.helpers, '    // TODO: Draw piece 1 (e.g. drawLine / fillRect)', bid);
    buf.helpers.push(makeLine('  } else if (cellState == 2) {', bid));
    buf.pushHint(buf.helpers, '    // TODO: Draw piece 2 (e.g. drawCircle)', bid);
    buf.helpers.push(makeLine('  }', bid));
    buf.helpers.push(makeLine('}', bid));
    buf.helpers.push(makeLine('', bid));

    if (showCursor) {
      buf.helpers.push(makeLine('void drawCursor(int16_t x, int16_t y, int16_t w, int16_t h) {', bid));
      buf.helpers.push(makeLine('  drawRect(x + 1, y + 1, w - 2, h - 2, OLED_COLOR_INVERT);', bid));
      buf.helpers.push(makeLine('}', bid));
      buf.helpers.push(makeLine('', bid));
    }

    buf.pushSetup(`initGrid(${rows}, ${cols}, ${cell}, ${cell}, ${offX}, ${offY}, gameMemory);`, bid);
    buf.pushSetup('attachGridRender(drawPieces);', bid);
    if (showCursor) {
      buf.pushSetup('attachGridCursorRender(drawCursor);', bid);
      buf.pushSetup('setGridCursorEnabled(true);', bid);
    }
  }

  // J. Button Callbacks (START / SELECT)
  const needStartCb = Boolean((btnBlk && (btnBlk.config?.buttons || 'both') !== 'select') || hidBlk);
  const needSelectCb = Boolean(btnBlk && (btnBlk.config?.buttons || 'both') !== 'start');
  if (needStartCb || needSelectCb) {
    const startOwner: string | null = btnBlk ? btnBlk.blockId : hidBlk ? hidBlk.blockId : null;
    if (needStartCb) {
      buf.pushInclude('#include <kcomp_button_start.h>', startOwner);
      if (!buf.setupLines.some((l) => l.text.includes('initButtonStart()'))) {
        buf.pushSetup('initButtonStart();', startOwner);
      }
      buf.pushSetup('attachButtonStartClick(onStartClicked);', startOwner);
      buf.pushService('updateButtonStart();', startOwner);

      buf.pushHint(buf.helpers, '// [Button Callback: START]', startOwner);
      buf.helpers.push(makeLine('void onStartClicked() {', startOwner));
      if (hidBlk) {
        buf.helpers.push(makeLine('  hidEnabled = !hidEnabled;', hidBlk.blockId));
        buf.pushHint(buf.helpers, '  // Safety: press START to enable/pause USB mouse & keyboard output', hidBlk.blockId);
      }
      if (toggleBlk) {
        buf.helpers.push(makeLine(`  ${toggleVar} = !${toggleVar};`, toggleBlk.blockId));
      }
      if (fsmBlk && fsmStates.length >= 2) {
        buf.pushHint(buf.helpers, `  // TODO: Switch state (e.g. gameState = STATE_${fsmStates[1]};)`, startOwner);
      } else if (!hidBlk && !toggleBlk) {
        buf.pushHint(buf.helpers, '  // TODO: Action when START is clicked (e.g. start or reset)', startOwner);
      }
      buf.helpers.push(makeLine('}', startOwner));
      buf.helpers.push(makeLine('', startOwner));
    }

    if (needSelectCb && btnBlk) {
      const selOwner = btnBlk.blockId;
      buf.pushInclude('#include <kcomp_button_select.h>', selOwner);
      if (!buf.setupLines.some((l) => l.text.includes('initButtonSelect()'))) {
        buf.pushSetup('initButtonSelect();', selOwner);
      }
      buf.pushSetup('attachButtonSelectClick(onSelectClicked);', selOwner);
      buf.pushService('updateButtonSelect();', selOwner);

      buf.pushHint(buf.helpers, '// [Button Callback: SELECT]', selOwner);
      buf.helpers.push(makeLine('void onSelectClicked() {', selOwner));
      if (gridBlk) {
        buf.helpers.push(makeLine('  uint8_t row = getGridCursorRow();', selOwner));
        buf.helpers.push(makeLine('  uint8_t col = getGridCursorCol();', selOwner));
        buf.helpers.push(makeLine('  if (getGridCell(row, col) == 0) {', selOwner));
        buf.pushHint(buf.helpers, '    // TODO: Place piece -> setGridCell(row, col, 1);', selOwner);
        buf.helpers.push(makeLine('  }', selOwner));
      } else {
        buf.pushHint(buf.helpers, '  // TODO: Action when SELECT is clicked (confirm / trigger)', selOwner);
      }
      buf.helpers.push(makeLine('}', selOwner));
      buf.helpers.push(makeLine('', selOwner));
    }
  }

  // K. Input Section Blocks (Single-Char Parser, IR Switch, 4-Way Joystick)
  if (parserBlk) {
    const bid = parserBlk.blockId;
    const src = resolveParserSource(parserBlk.config?.source);
    const chars = parseCharList(parserBlk.config?.chars);
    buf.pushHint(inputSection, `// [Single-Char Parser: ${src} (array-free)]`, bid);

    if (src === 'cardkb') {
      inputSection.push(makeLine('Wire.requestFrom(CARDKB_ADDR, 1);', bid));
      inputSection.push(makeLine('if (Wire.available()) {', bid));
      inputSection.push(makeLine('  char cmd = Wire.read();', bid));
      inputSection.push(makeLine('  if (cmd != 0) {', bid));
      inputSection.push(makeLine('    switch (cmd) {', bid));
      chars.forEach((ch) => {
        inputSection.push(makeLine(`      case '${ch}':`, bid));
        buf.pushHint(inputSection, `        // TODO: Handle key '${ch}'`, bid);
        inputSection.push(makeLine('        break;', bid));
      });
      inputSection.push(makeLine('    }', bid));
      inputSection.push(makeLine('  }', bid));
      inputSection.push(makeLine('}', bid));
    } else {
      const streamName = src === 'hc12' ? 'hc12' : src === 'bt' ? 'btSerial' : 'Serial';
      inputSection.push(makeLine(`if (${streamName}.available()) {`, bid));
      inputSection.push(makeLine(`  char cmd = ${streamName}.read();`, bid));
      inputSection.push(makeLine('  switch (cmd) {', bid));
      chars.forEach((ch) => {
        inputSection.push(makeLine(`    case '${ch}':`, bid));
        buf.pushHint(inputSection, `      // TODO: Handle command '${ch}'`, bid);
        inputSection.push(makeLine('      break;', bid));
      });
      inputSection.push(makeLine('  }', bid));
      inputSection.push(makeLine('}', bid));
    }
    inputSection.push(makeLine('', bid));
  }

  if (irBlk) {
    const bid = irBlk.blockId;
    buf.pushHint(inputSection, '// [IR Remote Switch (21-Button NEC)]', bid);
    inputSection.push(makeLine('if (isIRAvailable()) {', bid));
    inputSection.push(makeLine('  uint32_t irCmd = getIRCommand();', bid));
    inputSection.push(makeLine('  switch (irCmd) {', bid));
    ['IR_BTN_POWER', 'IR_BTN_PLAY', 'IR_BTN_VOL_UP', 'IR_BTN_VOL_DOWN'].forEach((btnMacro) => {
      inputSection.push(makeLine(`    case ${btnMacro}:`, bid));
      buf.pushHint(inputSection, `      // TODO: Action for ${btnMacro}`, bid);
      inputSection.push(makeLine('      break;', bid));
    });
    inputSection.push(makeLine('  }', bid));
    inputSection.push(makeLine('}', bid));
    inputSection.push(makeLine('', bid));
  }

  if (joyBlk) {
    const bid = joyBlk.blockId;
    const thr = clampInt(joyBlk.config?.threshold, 50, 480, 250);
    const dead = Math.round(thr * 0.6);
    buf.pushHint(inputSection, '// [4-Way Joystick (1 step per tilt)]', bid);
    inputSection.push(makeLine('int joyX = getJoystickXValue();', bid));
    inputSection.push(makeLine('int joyY = getJoystickYValue();', bid));
    inputSection.push(makeLine('if (joyNeutral) {', bid));
    inputSection.push(makeLine(`  if (joyY < -${thr}) {`, bid));
    inputSection.push(makeLine(gridBlk ? '    moveGridCursor(-1, 0);' : '    // TODO: UP action', bid));
    inputSection.push(makeLine('    joyNeutral = false;', bid));
    inputSection.push(makeLine(`  } else if (joyY > ${thr}) {`, bid));
    inputSection.push(makeLine(gridBlk ? '    moveGridCursor(1, 0);' : '    // TODO: DOWN action', bid));
    inputSection.push(makeLine('    joyNeutral = false;', bid));
    inputSection.push(makeLine(`  } else if (joyX < -${thr}) {`, bid));
    inputSection.push(makeLine(gridBlk ? '    moveGridCursor(0, -1);' : '    // TODO: LEFT action', bid));
    inputSection.push(makeLine('    joyNeutral = false;', bid));
    inputSection.push(makeLine(`  } else if (joyX > ${thr}) {`, bid));
    inputSection.push(makeLine(gridBlk ? '    moveGridCursor(0, 1);' : '    // TODO: RIGHT action', bid));
    inputSection.push(makeLine('    joyNeutral = false;', bid));
    inputSection.push(makeLine('  }', bid));
    inputSection.push(makeLine(`} else if (joyX > -${dead} && joyX < ${dead} && joyY > -${dead} && joyY < ${dead}) {`, bid));
    inputSection.push(makeLine('  joyNeutral = true;', bid));
    inputSection.push(makeLine('}', bid));
    inputSection.push(makeLine('', bid));
  }

  // L. Logic Section Blocks (One-Shot, FSM, Toggle, Interval Timers, Motor Sequence, HID Guard)
  for (const os of oneshotMeta) {
    const bid = os.blk.blockId;
    buf.pushHint(logicSection, `// [One-Shot Timer: ${os.base}]`, bid);
    logicSection.push(makeLine(`if (${os.activeVar} && millis() - ${os.startVar} >= ${os.macro}) {`, bid));
    logicSection.push(makeLine(`  ${os.activeVar} = false;`, bid));
    if (fsmBlk && fsmStates.length >= 2 && os.base === 'splash') {
      logicSection.push(makeLine(`  gameState = STATE_${fsmStates[1]};`, bid));
    } else {
      buf.pushHint(logicSection, `  // TODO: Action when ${os.base} timer finishes`, bid);
    }
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  if (fsmBlk) {
    const bid = fsmBlk.blockId;
    buf.pushHint(logicSection, '// [State Machine]', bid);
    logicSection.push(makeLine('switch (gameState) {', bid));
    fsmStates.forEach((st, idx) => {
      logicSection.push(makeLine(`  case STATE_${st}:`, bid));
      if (idx === 1 && timerMeta.length > 0) {
        const tm = timerMeta[0];
        logicSection.push(makeLine(`    if (millis() - ${tm.varName} >= ${tm.macro}) {`, tm.blk.blockId));
        logicSection.push(makeLine(`      ${tm.varName} = millis();`, tm.blk.blockId));
        buf.pushHint(logicSection, `      // TODO: Periodic action in STATE_${st} (every ${tm.ms} ms)`, tm.blk.blockId);
        logicSection.push(makeLine('    }', tm.blk.blockId));
      } else {
        buf.pushHint(logicSection, `    // TODO: Logic for STATE_${st}`, bid);
      }
      logicSection.push(makeLine('    break;', bid));
    });
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  if (toggleBlk) {
    const bid = toggleBlk.blockId;
    buf.pushHint(logicSection, '// [Active / Pause Toggle]', bid);
    logicSection.push(makeLine(`if (${toggleVar}) {`, bid));
    buf.pushHint(logicSection, '  // TODO: Code while ACTIVE', bid);
    logicSection.push(makeLine('} else {', bid));
    buf.pushHint(logicSection, '  // TODO: Code while PAUSED / STANDBY', bid);
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  const startTimerIdx = fsmBlk && fsmStates.length >= 2 ? 1 : 0;
  for (let i = startTimerIdx; i < timerMeta.length; i++) {
    const tm = timerMeta[i];
    const bid = tm.blk.blockId;
    buf.pushHint(logicSection, `// [Interval Timer: ${tm.base} (${tm.ms} ms)]`, bid);
    logicSection.push(makeLine(`if (millis() - ${tm.varName} >= ${tm.macro}) {`, bid));
    logicSection.push(makeLine(`  ${tm.varName} = millis();`, bid));
    buf.pushHint(logicSection, `  // TODO: Runs every ${tm.ms} ms without blocking delay()`, bid);
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  if (motorBlk) {
    const bid = motorBlk.blockId;
    const steps = clampInt(motorBlk.config?.steps, 2, 8, 4);
    buf.pushHint(logicSection, '// [Motor Step Sequence (non-blocking)]', bid);
    logicSection.push(makeLine('if (!isMotorBusy()) {', bid));
    logicSection.push(makeLine('  switch (driveStep) {', bid));
    for (let s = 0; s < steps; s++) {
      logicSection.push(makeLine(`    case ${s}:`, bid));
      buf.pushHint(
        logicSection,
        s % 2 === 0 ? '      // TODO: e.g. driveMotorForward(100, 1000);' : '      // TODO: e.g. turnMotorRight(80, 500);',
        bid
      );
      logicSection.push(makeLine(`      driveStep = ${(s + 1) % steps};`, bid));
      logicSection.push(makeLine('      break;', bid));
    }
    logicSection.push(makeLine('  }', bid));
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  if (hidBlk) {
    const bid = hidBlk.blockId;
    buf.pushHint(logicSection, '// [CH9329 Deadman Safety Guard]', bid);
    logicSection.push(makeLine('if (hidEnabled) {', bid));
    buf.pushHint(logicSection, '  // TODO: Send moveCH9329Mouse(dx, dy) / clickCH9329Mouse(1) safely while enabled', bid);
    logicSection.push(makeLine('}', bid));
    logicSection.push(makeLine('', bid));
  }

  // M. Output Section Blocks (OLED Grid Full/Paged + Serial Debug Heartbeat)
  if (gridBlk) {
    const bid = gridBlk.blockId;
    buf.pushHint(outputSection, `// [OLED Grid Engine (${state.oledPaged ? 'Paged' : 'Full'} mode)]`, bid);
    if (state.oledPaged) {
      outputSection.push(makeLine('firstPage();', bid));
      outputSection.push(makeLine('do {', bid));
      outputSection.push(makeLine('  renderGrid();', bid));
      buf.pushHint(outputSection, '  // TODO: Draw HUD text here (no logic inside paging loop!)', bid);
      outputSection.push(makeLine('} while (nextPage());', bid));
    } else {
      outputSection.push(makeLine('clearDisplay();', bid));
      outputSection.push(makeLine('renderGrid();', bid));
      buf.pushHint(outputSection, '  // TODO: Draw status text (setCursor / printText)', bid);
      outputSection.push(makeLine('updateDisplay();', bid));
    }
    outputSection.push(makeLine('', bid));
  } else if (evaBlk && ctx.isOnboardActive('onboard_oled')) {
    const bid = evaBlk.blockId;
    if (state.oledPaged) {
      outputSection.push(makeLine('firstPage();', bid));
      outputSection.push(makeLine('do {', bid));
      buf.pushHint(outputSection, '  // TODO: Draw on OLED (Paged mode)', bid);
      outputSection.push(makeLine('} while (nextPage());', bid));
    } else {
      outputSection.push(makeLine('clearDisplay();', bid));
      buf.pushHint(outputSection, '// TODO: Draw on OLED (setCursor / printText)', bid);
      outputSection.push(makeLine('updateDisplay();', bid));
    }
    outputSection.push(makeLine('', bid));
  }

  if (debugBlk) {
    const bid = debugBlk.blockId;
    buf.pushHint(outputSection, '// [Serial Debug Heartbeat]', bid);
    outputSection.push(makeLine('if (millis() - lastDebugTime >= DEBUG_INTERVAL_MS) {', bid));
    outputSection.push(makeLine('  lastDebugTime = millis();', bid));
    buf.pushHint(outputSection, '  // TODO: Serial.println(...); (clean output without flooding)', bid);
    outputSection.push(makeLine('}', bid));
    outputSection.push(makeLine('', bid));
  }

  trimTrailingEmpty(inputSection);
  trimTrailingEmpty(logicSection);
  trimTrailingEmpty(outputSection);
  trimTrailingEmpty(buf.helpers);

  return { evaBlk, inputSection, logicSection, outputSection };
}
