// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// C++ for a module without a driver library: pins, bus and a hint what comes next (`generic-scaffold`)
import type { ActiveComponentInstance, BoardProfile, ComponentPinSpec, UartAssignment } from '../../types';
import { EXTRA_PIN_NOTE, type PinUse, type SketchModule } from './module-pins';

export interface ModuleScaffold {
  includes: string[];
  defines: string[];
  globals: string[];
  setup: string[];
  loop: string[];
}

export const CPP_PIN_MODE: Readonly<Record<PinUse, string>> = {
  analog: 'INPUT',
  input: 'INPUT',
  interrupt: 'INPUT_PULLUP',
  output: 'OUTPUT',
  pwm: 'OUTPUT'
};

export function cppPinValue(board: BoardProfile, inst: ActiveComponentInstance, { id }: ComponentPinSpec): string {
  const boardPin = inst.pinMap[id];
  return (boardPin && (board.pins[boardPin]?.pinNum || boardPin)) || '/* unassigned */';
}

function addI2c(out: ModuleScaffold, { def, inst, constBase }: SketchModule): void {
  const addr = inst.i2cAddrOverride || def.i2cAddr || '0x00';
  const addrMacro = `${constBase}_ADDR`;
  out.includes.push('#include <Wire.h>');
  out.defines.push(`#define ${addrMacro} ${addr}`);
  out.setup.push(
    `Wire.beginTransmission(${addrMacro});`,
    'if (Wire.endTransmission() != 0) {',
    `  Serial.println("${def.name} (${addr}) not found on I2C bus!");`,
    '  while (1) { delay(10); }',
    '}'
  );
  out.loop.push(`// TODO: Read/control ${def.name} over I2C (${addrMacro})`);
}

function addUart(out: ModuleScaffold, board: BoardProfile, { def, inst, constBase }: SketchModule, uart: UartAssignment): void {
  const definePin = (role: string, macro: string): string => {
    const spec = def.pins.find((p) => p.role === role);
    if (!spec) return '-1';
    out.defines.push(`#define ${macro} ${cppPinValue(board, inst, spec)}`);
    return macro;
  };
  const rx = definePin('UART_RX', `${constBase}_RX_PIN`);
  const tx = definePin('UART_TX', `${constBase}_TX_PIN`);
  const { serialObj, baud, badgeLabel } = uart;
  let format = 'SERIAL_8N1';
  if (uart.kind === 'sw') {
    format = 'SWSERIAL_8N1';
    out.includes.push('#include <SoftwareSerial.h> // EspSoftwareSerial (fallback beyond HW-UART1/2)');
    out.globals.push(`EspSoftwareSerial::UART ${serialObj}; // SW-UART (${def.name})`);
  }
  out.setup.push(`${serialObj}.begin(${baud}, ${format}, ${rx}, ${tx}); // ${def.name} (${badgeLabel})`);
  out.loop.push(`// if (${serialObj}.available()) { uint8_t b = ${serialObj}.read(); } // ${def.name} (${badgeLabel})`);
}

function addSignals(out: ModuleScaffold, board: BoardProfile, { def, inst, signals }: SketchModule): void {
  for (const { spec, constName, use } of signals) {
    out.defines.push(`#define ${constName} ${cppPinValue(board, inst, spec)}`);
    let note = `${def.name} (${spec.id})`;
    if (use === 'analog') {
      note = '12-bit ADC (0..4095, max 3.3V!)';
      out.loop.push(`// int raw_${def.id.toLowerCase().replace(/[^a-z0-9]+/g, '_')} = analogRead(${constName});`);
    } else if (use === 'pwm') {
      note = `PWM / LEDC output (${def.name})`;
      out.loop.push(`// analogWrite(${constName}, 128); // or LEDC / servo driver (${def.name})`);
    } else if (use === 'interrupt') {
      note = 'Interrupt input (use IRAM_ATTR ISR)';
      out.loop.push(`// Handle interrupt event for ${def.name}`);
    }
    out.setup.push(`pinMode(${constName}, ${CPP_PIN_MODE[use]}); // ${note}`);
  }
  if (!out.loop.length) out.loop.push(`// TODO: Poll or drive ${def.name}`);
}

export function buildModuleScaffold(board: BoardProfile, module: SketchModule, uart: UartAssignment): ModuleScaffold {
  const out: ModuleScaffold = { includes: [], defines: [], globals: [], setup: [], loop: [] };
  const { def, inst, extras } = module;
  if (def.id === 'dc-motor') {
    out.globals.push('// Drive DC motor via external H-bridge / TB6612FNG driver (never directly from GPIO)');
    return out;
  }
  if (def.interface === 'I2C') addI2c(out, module);
  else if (def.interface === 'UART') addUart(out, board, module, uart);
  else addSignals(out, board, module);
  for (const { spec, constName, use } of extras) {
    out.defines.push(`#define ${constName} ${cppPinValue(board, inst, spec)}`);
    out.setup.push(`pinMode(${constName}, ${CPP_PIN_MODE[use]}); // Optional ${spec.id} ${EXTRA_PIN_NOTE[use]} (${def.name})`);
  }
  return out;
}
