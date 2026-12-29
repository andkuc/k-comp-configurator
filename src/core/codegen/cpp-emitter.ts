// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Flat-C / C++ CodeEmitter for K-Comp V2 (AVR) and Generic/Portable ESP32-S3 profiles
import { APP_VERSION } from '../constants';
import { commentText } from './comment-text';
import { emitHardwareInit } from './hardware-emitter';
import { emitCppShieldSignals } from './shield-emitter';
import { emitCppPatterns } from './patterns/cpp';
import { highlightCppCode } from './cpp-highlighter';
import {
  attachHostConsoleHwId,
  createSketchBuffers,
  makeLine,
  trimTrailingEmpty,
  type CodeEmitter,
  type SketchContext,
  type SketchLine,
  type SketchModel
} from './types';

function buildCppSketchModel(ctx: SketchContext): SketchModel {
  const { board, activeProfile, hints, dipStates, blocks, projTitle, patternCtx } = ctx;
  const buf = createSketchBuffers(hints);

  // 1 & 2. Onboard + external hardware + discrete Shield PCB logical signals
  emitHardwareInit(buf, ctx);
  emitCppShieldSignals(buf, board, ctx.hardware.shieldSignals || []);

  // 3. Declarative structure patterns (100% pure, orthogonal PatternContribution slots)
  const pat = emitCppPatterns(blocks, patternCtx, hints);
  const hasBlocks = pat.activePatternIds.length > 0;

  for (const ln of pat.includes) buf.pushInclude(ln.text, ln.blockId, ln.hwId);
  for (const ln of pat.defines) buf.pushDefine(ln.text, ln.blockId, ln.hwId);
  for (const ln of pat.globals) buf.pushGlobal(ln.text, ln.blockId, ln.hwId);
  for (const ln of pat.helpers) buf.helpers.push(ln);
  for (const ln of pat.setup) {
    if (
      (ln.text === 'initButtonStart();' || ln.text === 'initButtonSelect();') &&
      buf.setupLines.some((existing) => existing.text.includes(ln.text))
    ) {
      continue;
    }
    buf.pushSetup(ln.text, ln.blockId, ln.hwId);
  }
  for (const ln of pat.service) buf.pushService(ln.text, ln.blockId, ln.hwId);
  trimTrailingEmpty(buf.helpers);

  // 4. Assemble final sketch lines in strict C declaration order:
  // includes -> defines -> types (struct) -> globals -> isr -> helpers -> EVA -> setup -> loop
  const out: SketchLine[] = [];
  const dipSummary = dipStates.map((d) => `S1-${d.id}:${d.on ? 'ON' : 'OFF'}`).join(' ');

  out.push(makeLine('/*'));
  if (projTitle) out.push(makeLine(` * Project: ${commentText(projTitle)}`));
  out.push(
    makeLine(
      hasBlocks
        ? ` * ${board.shortName} Hardware Initialization + Program Structure`
        : ` * ${board.shortName} Hardware Initialization`
    )
  );
  if (board.capabilities.hasDipSwitches && dipStates.length) {
    out.push(makeLine(` * DIP S1: ${dipSummary}`));
  } else {
    out.push(makeLine(` * Target: ${board.name} (${board.electrical.logicVoltage}V Logic) | Profile: ${activeProfile}`));
  }
  if (hasBlocks) {
    out.push(makeLine(` * Structure Patterns: ${pat.activePatternIds.map((id) => id.toUpperCase()).join(' | ')}`));
  }
  out.push(makeLine(' * Program halts (while (1);) if any module fails to initialize.'));
  out.push(makeLine(` * Generated with K-Comp Configurator ${APP_VERSION}`));
  out.push(makeLine(' */'));
  out.push(makeLine(''));

  if (buf.includes.length) out.push(...buf.includes, makeLine(''));
  if (buf.defines.length) out.push(...buf.defines, makeLine(''));
  if (pat.types.length) out.push(...pat.types, makeLine(''));
  if (buf.globals.length) out.push(...buf.globals, makeLine(''));
  if (pat.isr.length) out.push(...pat.isr, makeLine(''));
  if (buf.helpers.length) out.push(...buf.helpers, makeLine(''));

  // Optional EVA helper functions when [EVA Functions] pattern is active
  if (pat.evaBlk) {
    const ebid = pat.evaBlk.blockId;
    out.push(makeLine('void readInputs() {', ebid));
    if (pat.input.length) {
      pat.input.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Read sensors & buttons here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine('', ebid));

    out.push(makeLine('void updateLogic() {', ebid));
    if (pat.logic.length) {
      pat.logic.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Process data, rules & timers here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine('', ebid));

    out.push(makeLine('void renderOutputs() {', ebid));
    if (pat.output.length) {
      pat.output.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Update display, LED, buzzer & actuators here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine(''));
  }

  // setup()
  const hasHostSerial = board.capabilities.hardwareUartCount > 0;
  out.push(makeLine('void setup() {'));
  if (hasHostSerial) {
    out.push(makeLine('  Serial.begin(115200);'));
  }
  buf.setupLines.forEach((l) => out.push(makeLine('  ' + l.text, l.blockId, l.hwId)));
  if (hasHostSerial) {
    out.push(
      makeLine(
        board.mcu.family === 'avr'
          ? `  Serial.println(F("All ${board.shortName} modules initialized."));`
          : `  Serial.println("All ${board.shortName} modules initialized.");`
      )
    );
  }
  out.push(makeLine('}'));
  out.push(makeLine(''));

  // loop()
  out.push(makeLine('void loop() {'));
  if (pat.evaBlk) {
    const ebid = pat.evaBlk.blockId;
    if (buf.serviceLoop.length) {
      buf.serviceLoop.forEach((l) => out.push(makeLine('  ' + l.text, l.blockId, l.hwId)));
      out.push(makeLine(''));
    }
    out.push(makeLine('  readInputs();', ebid));
    out.push(makeLine('  updateLogic();', ebid));
    out.push(makeLine('  renderOutputs();', ebid));
  } else if (hasBlocks) {
    let emittedAny = false;
    if (buf.serviceLoop.length) {
      buf.serviceLoop.forEach((l) => out.push(makeLine('  ' + l.text, l.blockId, l.hwId)));
      emittedAny = true;
    }
    if (pat.input.length) {
      if (emittedAny) out.push(makeLine(''));
      pat.input.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
      emittedAny = true;
    }
    if (pat.logic.length) {
      if (emittedAny) out.push(makeLine(''));
      pat.logic.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
      emittedAny = true;
    }
    if (pat.output.length) {
      if (emittedAny) out.push(makeLine(''));
      pat.output.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
      emittedAny = true;
    }
    if (!emittedAny) {
      out.push(makeLine('  // Add your logic here'));
    }
  } else {
    const combined = [...buf.serviceLoop, ...buf.hwCommentLoop];
    if (combined.length) {
      combined.forEach((l) => out.push(makeLine('  ' + l.text, l.blockId, l.hwId)));
    } else {
      out.push(makeLine('  // Add your logic here'));
    }
  }
  out.push(makeLine('}'));

  attachHostConsoleHwId(out, 'cpp', board);
  const plainText = out.map((l) => l.text).join('\n');
  return { lines: out, plainText };
}

export const cppEmitter: CodeEmitter = {
  id: 'cpp-sketch',
  language: 'cpp',
  fileExt: '.ino',
  importsJumpLabel: '#include',
  matchesProfile: (profileId) =>
    profileId === 'board-driver-cpp' ||
    profileId === 'generic-scaffold' ||
    profileId === 'kcomp-portable' ||
    profileId === 'oss-standard' ||
    profileId === 'bare-metal',
  buildModel: buildCppSketchModel,
  highlightLine: highlightCppCode,
  detectJumpAnchor: (trimmedLine, seenImports) => {
    if (!seenImports && trimmedLine.startsWith('#include')) return 'includes';
    if (trimmedLine.startsWith('void setup()')) return 'setup';
    if (trimmedLine.startsWith('void loop()')) return 'loop';
    return null;
  }
};
