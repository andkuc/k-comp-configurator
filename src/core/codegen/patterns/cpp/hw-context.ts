// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C/C++ Structure Pattern Emitters — Layer 2 Hardware-Context Patterns (K-Comp V2 AVR only)
import type { PatternContribution } from '../../../../types';
import {
  createEmptyContribution,
  pushHint,
  pushLine,
  type PatternEmitArgs
} from '../assembler';

export function emitCppKcompBtnCallbacks({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'kcomp_btn_callbacks');
  const mode = String(config.buttons || 'both');
  const needStart = mode !== 'select';
  const needSelect = mode !== 'start';

  if (needStart) {
    const startFn = scope.claimFn('onStartClicked', 'onStartClicked', 'camel');
    pushLine(c.includes, '#include <kcomp_button_start.h>', bid);
    pushLine(c.setup, 'initButtonStart();', bid);
    pushLine(c.setup, `attachButtonStartClick(${startFn});`, bid);
    pushLine(c.service, 'updateButtonStart();', bid);

    pushHint(c.helpers, hints, '// [Button Callback: START]', bid);
    pushLine(c.helpers, `void ${startFn}() {`, bid);
    pushHint(c.helpers, hints, '  // TODO: Action when START is clicked', bid);
    pushLine(c.helpers, '}', bid);
  }

  if (needSelect) {
    const selectFn = scope.claimFn('onSelectClicked', 'onSelectClicked', 'camel');
    pushLine(c.includes, '#include <kcomp_button_select.h>', bid);
    pushLine(c.setup, 'initButtonSelect();', bid);
    pushLine(c.setup, `attachButtonSelectClick(${selectFn});`, bid);
    pushLine(c.service, 'updateButtonSelect();', bid);

    if (c.helpers.length) pushLine(c.helpers, '', bid);
    pushHint(c.helpers, hints, '// [Button Callback: SELECT]', bid);
    pushLine(c.helpers, `void ${selectFn}() {`, bid);
    pushHint(c.helpers, hints, '  // TODO: Action when SELECT is clicked', bid);
    pushLine(c.helpers, '}', bid);
  }

  return c;
}

export function emitCppKcompOledGrid({ instance, config, ctx, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'kcomp_oled_grid');
  const cols = Number(config.cols || 3);
  const rows = Number(config.rows || 3);
  const cell = Number(config.cellSize || 20);
  const showCursor = Boolean(config.cursor);
  const offX = Math.max(0, Math.floor((128 - cols * cell) / 2));
  const offY = Math.max(0, Math.floor((64 - rows * cell) / 2));

  const memVar = scope.claimVar('gridMemory', 'gridMemory', 'camel');
  const drawCellFn = scope.claimFn('drawGridCell', 'drawGridCell', 'camel');
  const drawCursorFn = showCursor ? scope.claimFn('drawGridCursor', 'drawGridCursor', 'camel') : null;

  pushLine(c.includes, '#include <kcomp_oled_grid.h>', bid);
  pushHint(c.globals, hints, `// [OLED Grid Engine (${cols}x${rows})]`, bid);
  pushLine(c.globals, `uint8_t ${memVar}[GRID_MEM_SIZE(${cols}, ${rows})] = {0};`, bid);

  pushHint(c.helpers, hints, '// [OLED Grid Engine] Render each cell value (0 = empty, 1..n = state)', bid);
  pushLine(c.helpers, `void ${drawCellFn}(int16_t x, int16_t y, int16_t w, int16_t h, uint8_t cellState) {`, bid);
  pushLine(c.helpers, '  if (cellState == 1) {', bid);
  pushHint(c.helpers, hints, '    // TODO: Draw cell state 1 (e.g. drawLine / fillRect)', bid);
  pushLine(c.helpers, '  } else if (cellState == 2) {', bid);
  pushHint(c.helpers, hints, '    // TODO: Draw cell state 2 (e.g. drawCircle)', bid);
  pushLine(c.helpers, '  }', bid);
  pushLine(c.helpers, '}', bid);

  if (drawCursorFn) {
    pushLine(c.helpers, '', bid);
    pushLine(c.helpers, `void ${drawCursorFn}(int16_t x, int16_t y, int16_t w, int16_t h) {`, bid);
    pushLine(c.helpers, '  drawRect(x + 1, y + 1, w - 2, h - 2, OLED_COLOR_INVERT);', bid);
    pushLine(c.helpers, '}', bid);
  }

  pushLine(c.setup, `initGrid(${rows}, ${cols}, ${cell}, ${cell}, ${offX}, ${offY}, ${memVar});`, bid);
  pushLine(c.setup, `attachGridRender(${drawCellFn});`, bid);
  if (drawCursorFn) {
    pushLine(c.setup, `attachGridCursorRender(${drawCursorFn});`, bid);
    pushLine(c.setup, 'setGridCursorEnabled(true);', bid);
  }

  const oledPaged = ctx.onboardVariants?.onboard_oled === 'paged';
  pushHint(c.output, hints, `// [OLED Grid Engine (${oledPaged ? 'Paged' : 'Full'} mode)]`, bid);
  if (oledPaged) {
    pushLine(c.output, 'firstPage();', bid);
    pushLine(c.output, 'do {', bid);
    pushLine(c.output, '  renderGrid();', bid);
    pushHint(c.output, hints, '  // TODO: Draw HUD text here (no logic inside paging loop!)', bid);
    pushLine(c.output, '} while (nextPage());', bid);
  } else {
    pushLine(c.output, 'clearDisplay();', bid);
    pushLine(c.output, 'renderGrid();', bid);
    pushHint(c.output, hints, '  // TODO: Draw status text (setCursor / printText)', bid);
    pushLine(c.output, 'updateDisplay();', bid);
  }

  return c;
}

export function emitCppJoy4Way({ instance, config, scope, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'joy_4way');
  const thr = Number(config.threshold || 250);
  const dead = Math.round(thr * 0.6);
  const neutralVar = scope.claimVar('joyNeutral', 'joyNeutral', 'camel');

  pushHint(c.globals, hints, '// [4-Way Joystick Lock]', bid);
  pushLine(c.globals, `bool ${neutralVar} = true;`, bid);

  pushHint(c.input, hints, '// [4-Way Joystick (1 step per tilt)]', bid);
  pushLine(c.input, 'int joyX = getJoystickXValue();', bid);
  pushLine(c.input, 'int joyY = getJoystickYValue();', bid);
  pushLine(c.input, `if (${neutralVar}) {`, bid);
  pushLine(c.input, `  if (joyY < -${thr}) {`, bid);
  pushHint(c.input, hints, '    // TODO: UP action', bid);
  pushLine(c.input, `    ${neutralVar} = false;`, bid);
  pushLine(c.input, `  } else if (joyY > ${thr}) {`, bid);
  pushHint(c.input, hints, '    // TODO: DOWN action', bid);
  pushLine(c.input, `    ${neutralVar} = false;`, bid);
  pushLine(c.input, `  } else if (joyX < -${thr}) {`, bid);
  pushHint(c.input, hints, '    // TODO: LEFT action', bid);
  pushLine(c.input, `    ${neutralVar} = false;`, bid);
  pushLine(c.input, `  } else if (joyX > ${thr}) {`, bid);
  pushHint(c.input, hints, '    // TODO: RIGHT action', bid);
  pushLine(c.input, `    ${neutralVar} = false;`, bid);
  pushLine(c.input, '  }', bid);
  pushLine(c.input, `} else if (joyX > -${dead} && joyX < ${dead} && joyY > -${dead} && joyY < ${dead}) {`, bid);
  pushLine(c.input, `  ${neutralVar} = true;`, bid);
  pushLine(c.input, '}', bid);

  return c;
}

export function emitCppIrSwitch({ instance, hints }: PatternEmitArgs): PatternContribution {
  const bid = instance.blockId;
  const c = createEmptyContribution(bid, 'ir_switch');

  pushHint(c.input, hints, '// [IR Remote Switch (21-Button NEC)]', bid);
  pushLine(c.input, 'if (isIRAvailable()) {', bid);
  pushLine(c.input, '  uint32_t irCmd = getIRCommand();', bid);
  pushLine(c.input, '  switch (irCmd) {', bid);
  for (const btnMacro of ['IR_BTN_POWER', 'IR_BTN_PLAY', 'IR_BTN_VOL_UP', 'IR_BTN_VOL_DOWN']) {
    pushLine(c.input, `    case ${btnMacro}:`, bid);
    pushHint(c.input, hints, `      // TODO: Action for ${btnMacro}`, bid);
    pushLine(c.input, '      break;', bid);
  }
  pushLine(c.input, '  }', bid);
  pushLine(c.input, '}', bid);

  return c;
}
