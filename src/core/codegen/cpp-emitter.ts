// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Flat-C / C++ CodeEmitter for K-Comp V2 (AVR) and Generic/Portable ESP32-S3 profiles
import { APP_VERSION } from '../constants';
import { emitHardwareInit } from './hardware-emitter';
import { emitProgramStructureBlocks } from './block-emitter';
import { highlightCppCode } from './cpp-highlighter';
import {
  createSketchBuffers,
  makeLine,
  type CodeEmitter,
  type SketchContext,
  type SketchLine,
  type SketchModel
} from './types';

function buildCppSketchModel(ctx: SketchContext): SketchModel {
  const { board, activeProfile, hints, dipStates, blocks, projTitle } = ctx;
  const hasBlocks = blocks.length > 0;
  const buf = createSketchBuffers(hints);

  // 1 & 2. Onboard + external hardware initialization
  emitHardwareInit(buf, ctx);

  // 3. Program structure blocks (100% Flat-C)
  const { evaBlk, inputSection, logicSection, outputSection } = emitProgramStructureBlocks(buf, blocks, ctx);

  // 4. Assemble final sketch lines
  const out: SketchLine[] = [];
  const dipSummary = dipStates.map((d) => `S1-${d.id}:${d.on ? 'ON' : 'OFF'}`).join(' ');

  out.push(makeLine('/*'));
  if (projTitle) out.push(makeLine(` * Project: ${projTitle}`));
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
    out.push(makeLine(` * Structure Blocks: ${blocks.map((b) => b.type.toUpperCase()).join(' | ')}`));
  }
  out.push(makeLine(' * Program halts (while (1);) if any module fails to initialize.'));
  out.push(makeLine(` * Generated with K-Comp Configurator ${APP_VERSION}`));
  out.push(makeLine(' */'));
  out.push(makeLine(''));

  if (buf.includes.length) out.push(...buf.includes, makeLine(''));
  if (buf.defines.length) out.push(...buf.defines, makeLine(''));
  if (buf.globals.length) out.push(...buf.globals, makeLine(''));
  if (buf.helpers.length) out.push(...buf.helpers, makeLine(''));

  // Optional EVA helper functions when [EVA Functions] block is active
  if (evaBlk) {
    const ebid = evaBlk.blockId;
    out.push(makeLine('void readInputs() {', ebid));
    if (inputSection.length) {
      inputSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Read sensors & buttons here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine('', ebid));

    out.push(makeLine('void updateLogic() {', ebid));
    if (logicSection.length) {
      logicSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Process data, rules & timers here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine('', ebid));

    out.push(makeLine('void renderOutputs() {', ebid));
    if (outputSection.length) {
      outputSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId || ebid)));
    } else {
      buf.pushHint(out, '  // TODO: Update display, LED, buzzer & actuators here', ebid);
    }
    out.push(makeLine('}', ebid));
    out.push(makeLine(''));
  }

  // setup()
  out.push(makeLine('void setup() {'));
  out.push(makeLine('  Serial.begin(115200);'));
  buf.setupLines.forEach((l) => out.push(makeLine('  ' + l.text, l.blockId, l.hwId)));
  out.push(
    makeLine(
      board.mcu === 'atmega328p'
        ? '  Serial.println(F("All K-Comp V2 modules initialized."));'
        : `  Serial.println("All ${board.shortName} modules initialized.");`
    )
  );
  out.push(makeLine('}'));
  out.push(makeLine(''));

  // loop()
  out.push(makeLine('void loop() {'));
  if (evaBlk) {
    const ebid = evaBlk.blockId;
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
    if (inputSection.length) {
      if (emittedAny) out.push(makeLine(''));
      inputSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
      emittedAny = true;
    }
    if (logicSection.length) {
      if (emittedAny) out.push(makeLine(''));
      logicSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
      emittedAny = true;
    }
    if (outputSection.length) {
      if (emittedAny) out.push(makeLine(''));
      outputSection.forEach((l) => out.push(makeLine(l.text ? '  ' + l.text : '', l.blockId)));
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

  const plainText = out.map((l) => l.text).join('\n');
  return { lines: out, plainText };
}

export const cppEmitter: CodeEmitter = {
  id: 'cpp-sketch',
  language: 'cpp',
  fileExt: '.ino',
  importsJumpLabel: '#include',
  matchesProfile: (profileId) =>
    profileId === 'kcomp-avr' ||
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
