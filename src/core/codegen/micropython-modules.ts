// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython for the modules of a design: constants, objects of `machine` and hints for the loop
import type { ActiveComponentInstance, BoardProfile, ComponentPinSpec, UartAssignment } from '../../types';
import { EXTRA_PIN_NOTE, listSketchModules, type SketchModule } from './module-pins';
import { makeLine, type HardwareSnapshot, type MicroPythonTargets } from './types';

/** A module whose address `setup()` looks for on the bus. */
export interface I2cExpectedDevice {
  name: string;
  addrConst: string;
  addrHex: string;
  hwId: string;
}

/** Adds the lines of one module, each marked with the module it belongs to. */
interface ModuleWriter {
  use: (...machineClasses: string[]) => void;
  constant: (text: string) => void;
  object: (text: string) => void;
  hint: (text: string) => void;
}

const SERVOS = new Set(['sg90-180', 'sg90-360', 'hcsr04-sg90']);

function writerFor(targets: MicroPythonTargets, hwId: string): ModuleWriter {
  return {
    use: (...machineClasses) => machineClasses.forEach((name) => targets.machineImports.add(name)),
    constant: (text) => targets.constants.push(makeLine(text, null, hwId)),
    object: (text) => targets.hwObjects.push(makeLine(text, null, hwId)),
    hint: (text) => targets.hwLoopHints.push(makeLine(text, null, hwId))
  };
}

function pinNumber(board: BoardProfile, inst: ActiveComponentInstance, { id }: ComponentPinSpec): string {
  const boardPin = inst.pinMap[id];
  if (!boardPin) return 'None  # unassigned';
  const raw = board.pins[boardPin]?.pinNum || boardPin;
  return raw.match(/\d+/)?.[0] ?? raw;
}

function writeUart(out: ModuleWriter, board: BoardProfile, { def, inst, constBase, varBase }: SketchModule, uart: UartAssignment): void {
  const args = [`${uart.channel}`, `baudrate=${uart.baud}`];
  const rx = def.pins.find((p) => p.role === 'UART_RX');
  const tx = def.pins.find((p) => p.role === 'UART_TX');
  if (rx) out.constant(`${constBase}_RX_PIN = ${pinNumber(board, inst, rx)}`);
  if (tx) {
    out.constant(`${constBase}_TX_PIN = ${pinNumber(board, inst, tx)}`);
    args.push(`tx=Pin(${constBase}_TX_PIN)`);
  }
  if (rx) args.push(`rx=Pin(${constBase}_RX_PIN)`);
  if (uart.kind === 'sw') {
    out.object(`# NOTE: ${def.name} exceeds free HW-UART1/2 on ${board.shortName} (UART0 is REPL) — multiplex or reduce UART modules`);
    return;
  }
  out.use('Pin', 'UART');
  out.object(`${varBase}_uart = UART(${args.join(', ')})  # ${def.name} (${uart.badgeLabel})`);
  out.hint(`# if ${varBase}_uart.any(): ${varBase}_data = ${varBase}_uart.read()  # ${def.name}`);
}

function writeSignals(out: ModuleWriter, board: BoardProfile, { def, inst, signals }: SketchModule): void {
  const isServo = SERVOS.has(def.id);
  for (const { spec, constName, varName, rawName, use } of signals) {
    out.use('Pin');
    out.constant(`${constName} = ${pinNumber(board, inst, spec)}`);
    if (use === 'analog') {
      out.use('ADC');
      out.object(`${varName} = ADC(Pin(${constName}), atten=ADC.ATTN_11DB)  # 12-bit ADC (0..4095, max 3.3V!)`);
      out.hint(`# ${rawName} = ${varName}.read()  # 0..4095 (${def.name})`);
    } else if (use === 'pwm') {
      out.use('PWM');
      const [freq, note] = isServo ? [50, '50 Hz servo PWM (duty_u16: ~1638..8192)'] : [1000, `PWM output (${def.name})`];
      out.object(`${varName} = PWM(Pin(${constName}), freq=${freq})  # ${note}`);
      out.hint(isServo ? `# ${varName}.duty_u16(4915)  # Center servo (~1.5 ms pulse)` : `# ${varName}.duty_u16(32768)  # 50% duty cycle (${def.name})`);
    } else if (use === 'interrupt') {
      out.object(`${varName} = Pin(${constName}, Pin.IN, Pin.PULL_UP)  # Interrupt input (${def.name})`);
      out.hint(`# Handle interrupt or poll ${varName}.value() (${def.name})`);
    } else {
      out.object(`${varName} = Pin(${constName}, ${use === 'output' ? 'Pin.OUT' : 'Pin.IN'})  # ${def.name} (${spec.id})`);
    }
  }
  if (signals.every(({ use }) => use === 'input' || use === 'output')) out.hint(`# TODO: Poll or drive ${def.name}`);
}

function writeExtras(out: ModuleWriter, board: BoardProfile, { inst, extras }: SketchModule): void {
  const args = { analog: 'Pin.IN', input: 'Pin.IN', interrupt: 'Pin.IN, Pin.PULL_UP', output: 'Pin.OUT', pwm: 'Pin.OUT' };
  for (const { spec, constName, varName, use } of extras) {
    out.use('Pin');
    out.constant(`${constName} = ${pinNumber(board, inst, spec)}  # Optional ${spec.id}`);
    out.object(`${varName} = Pin(${constName}, ${args[use]})  # Optional ${spec.id} ${EXTRA_PIN_NOTE[use]}`);
  }
}

/** Returns the I2C modules, so that `setup()` can look for each of them. */
export function emitMicroPythonModules(targets: MicroPythonTargets, board: BoardProfile, hardware: HardwareSnapshot): I2cExpectedDevice[] {
  const expected: I2cExpectedDevice[] = [];
  for (const module of listSketchModules(hardware)) {
    const { def, inst, constBase } = module;
    const hwId = inst.instanceId;
    const out = writerFor(targets, hwId);
    if (def.id === 'dc-motor') {
      out.object('# Drive DC motor via external H-bridge / TB6612FNG driver (never directly from GPIO)');
      continue;
    }
    if (def.interface === 'I2C') {
      const addrHex = inst.i2cAddrOverride || def.i2cAddr || '0x00';
      const addrConst = `${constBase}_ADDR`;
      out.constant(`${addrConst} = ${addrHex}`);
      out.hint(`# TODO: Read/control ${def.name} over I2C (${addrConst})`);
      expected.push({ name: def.name, addrConst, addrHex, hwId });
    } else if (def.interface === 'UART') {
      writeUart(out, board, module, hardware.uartAssignments[hwId]);
    } else {
      writeSignals(out, board, module);
    }
    writeExtras(out, board, module);
  }
  return expected;
}
