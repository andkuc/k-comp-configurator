// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Headless Codegen Emitters (C++ & MicroPython) for Synthesized ShieldLogicalSignals
import type { BoardProfile, ShieldLogicalSignal } from '../../types';
import { boardPinToMcuExpr } from '../selftest';
import { makeLine, type SketchBuffers, type SketchLine } from './types';

function toConstName(label: string): string {
  const clean = label
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
  return clean || 'SIG';
}

function toPascalName(label: string): string {
  const parts = label
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Signal';
  return parts.map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase()).join('');
}

function toSnakeName(label: string): string {
  return toConstName(label).toLowerCase();
}

export function emitCppShieldSignals(
  buf: SketchBuffers,
  board: BoardProfile,
  signals: ReadonlyArray<ShieldLogicalSignal>
): void {
  if (!signals.length) return;
  const maxAdc = (1 << board.mcu.adcBits) - 1;
  const adcRef = board.mcu.adcRefV.toFixed(2);
  const usedNames = new Set<string>();

  for (const sig of signals) {
    if (sig.kind === 'i2c-bus-tap' || sig.kind === 'power-input') continue;
    const expr = boardPinToMcuExpr(sig.boardPinId, board);
    if (!expr) continue;

    let baseConst = toConstName(sig.label);
    let basePascal = toPascalName(sig.label);
    let suffix = 2;
    while (usedNames.has(baseConst)) {
      baseConst = `${toConstName(sig.label)}_${suffix}`;
      basePascal = `${toPascalName(sig.label)}${suffix}`;
      suffix++;
    }
    usedNames.add(baseConst);

    const pinMacro = `PIN_SHIELD_${baseConst}`;
    const hwId = `shield:${sig.id}`;
    buf.pushDefine(`#define ${pinMacro} ${expr}  // Shield ${sig.kind} (${sig.boardPinId})`, null, hwId);

    if (sig.kind === 'digital-input') {
      const pinModeStr = sig.pullMode === 'internal-pullup' ? 'INPUT_PULLUP' : 'INPUT';
      buf.pushSetup(`pinMode(${pinMacro}, ${pinModeStr});`, null, hwId);
      const cmp = sig.activeLow ? '== LOW' : '== HIGH';
      buf.helpers.push(
        makeLine(`bool isShield${basePascal}Pressed() { return digitalRead(${pinMacro}) ${cmp}; }`, null, hwId)
      );
    } else if (sig.kind === 'digital-output') {
      buf.pushSetup(`pinMode(${pinMacro}, OUTPUT);`, null, hwId);
      buf.helpers.push(
        makeLine(`void setShield${basePascal}(bool on) { digitalWrite(${pinMacro}, on ? HIGH : LOW); }`, null, hwId)
      );
    } else if (sig.kind === 'pwm-output' || sig.kind === 'pwm-power-stage') {
      buf.pushSetup(`pinMode(${pinMacro}, OUTPUT);`, null, hwId);
      buf.pushSetup(`analogWrite(${pinMacro}, 0);`, null, hwId);
      buf.helpers.push(
        makeLine(`void setShield${basePascal}Pwm(uint8_t duty) { analogWrite(${pinMacro}, duty); }`, null, hwId)
      );
    } else if (sig.kind === 'scaled-analog-input' || sig.kind === 'analog-input') {
      const ratio = sig.dividerRatio ?? 1;
      buf.helpers.push(
        makeLine(
          `float readShield${basePascal}V() { return (analogRead(${pinMacro}) * ${adcRef}f / ${maxAdc}.0f) * ${ratio.toFixed(3)}f; }`,
          null,
          hwId
        )
      );
    }
  }
}

export interface MicroPythonShieldEmitTargets {
  machineImports: Set<string>;
  constants: SketchLine[];
  hwObjects: SketchLine[];
  hwLoopHints: SketchLine[];
}

export function emitMicroPythonShieldSignals(
  targets: MicroPythonShieldEmitTargets,
  board: BoardProfile,
  signals: ReadonlyArray<ShieldLogicalSignal>
): void {
  if (!signals.length) return;
  const usedNames = new Set<string>();

  for (const sig of signals) {
    if (sig.kind === 'i2c-bus-tap' || sig.kind === 'power-input') continue;
    const expr = boardPinToMcuExpr(sig.boardPinId, board);
    if (!expr) continue;

    let baseConst = toConstName(sig.label);
    let baseSnake = toSnakeName(sig.label);
    let suffix = 2;
    while (usedNames.has(baseConst)) {
      baseConst = `${toConstName(sig.label)}_${suffix}`;
      baseSnake = `${toSnakeName(sig.label)}_${suffix}`;
      suffix++;
    }
    usedNames.add(baseConst);

    const pinConst = `SHIELD_${baseConst}_PIN`;
    const hwId = `shield:${sig.id}`;
    targets.machineImports.add('Pin');
    targets.constants.push(makeLine(`${pinConst} = ${expr}  # Shield ${sig.kind}`, null, hwId));

    if (sig.kind === 'digital-input') {
      const pull = sig.pullMode === 'internal-pullup' ? ', Pin.PULL_UP' : '';
      targets.hwObjects.push(makeLine(`shield_${baseSnake} = Pin(${pinConst}, Pin.IN${pull})`, null, hwId));
      targets.hwLoopHints.push(
        makeLine(`# pressed = (shield_${baseSnake}.value() == ${sig.activeLow ? 0 : 1})`, null, hwId)
      );
    } else if (sig.kind === 'digital-output') {
      targets.hwObjects.push(makeLine(`shield_${baseSnake} = Pin(${pinConst}, Pin.OUT, value=0)`, null, hwId));
      targets.hwLoopHints.push(makeLine(`# shield_${baseSnake}.value(1)`, null, hwId));
    } else if (sig.kind === 'pwm-output' || sig.kind === 'pwm-power-stage') {
      targets.machineImports.add('PWM');
      targets.hwObjects.push(makeLine(`shield_${baseSnake} = PWM(Pin(${pinConst}), freq=1000, duty_u16=0)`, null, hwId));
      targets.hwLoopHints.push(makeLine(`# shield_${baseSnake}.duty_u16(32768)  # 50% duty`, null, hwId));
    } else if (sig.kind === 'scaled-analog-input' || sig.kind === 'analog-input') {
      const ratio = sig.dividerRatio ?? 1;
      targets.machineImports.add('ADC');
      targets.constants.push(makeLine(`SHIELD_${baseConst}_RATIO = ${ratio.toFixed(4)}`, null, hwId));
      targets.hwObjects.push(
        makeLine(`shield_${baseSnake}_adc = ADC(Pin(${pinConst}), atten=ADC.ATTN_11DB)`, null, hwId)
      );
      targets.hwLoopHints.push(
        makeLine(
          `# ${baseSnake}_v = (shield_${baseSnake}_adc.read_uv() / 1_000_000.0) * SHIELD_${baseConst}_RATIO`,
          null,
          hwId
        )
      );
    }
  }
}
