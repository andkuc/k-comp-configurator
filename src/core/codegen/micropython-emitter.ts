// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Headless ESP32-S3 MicroPython CodeEmitter (Zero Global State)
import { APP_VERSION } from '../constants';
import { isOptionalPin } from '../pin-tiers';
import { commentText } from './comment-text';
import type { ActiveComponentInstance, BoardProfile, ComponentDef, UartAssignment } from '../../types';
import { emitPythonPatterns } from './patterns/python';
import { emitMicroPythonShieldSignals } from './shield-emitter';
import { highlightPythonCode } from './python-highlighter';
import { attachHostConsoleHwId, makeLine, type CodeEmitter, type SketchContext, type SketchLine, type SketchModel } from './types';

function toConstPrefix(id: string): string {
  return id.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function toVarPrefix(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function getPinNumber(inst: ActiveComponentInstance, pinId: string, board: BoardProfile): string {
  const bpId = inst.pinMap?.[pinId];
  if (!bpId) return 'None  # unassigned';
  const raw = board.pins[bpId]?.pinNum || bpId;
  const numMatch = String(raw).match(/\d+/);
  return numMatch ? numMatch[0] : String(raw);
}

interface I2cExpectedDevice {
  name: string;
  addrConst: string;
  addrHex: string;
  hwId: string;
}

function buildMicroPythonModel(ctx: SketchContext): SketchModel {
  const { board, hardware, activeProfile, hints, blocks, projTitle, isOnboardActive, patternCtx } = ctx;
  const activeOnboards = hardware.onboardDefs;
  const getCompDef = (compId: string): ComponentDef | undefined => hardware.componentDefs.get(compId);
  const countActiveByCompId = (compId: string): number => hardware.activeCountsByCompId.get(compId) || 0;

  const machineImports = new Set<string>();
  const stdImports = new Set<string>(['time']);
  const constants: SketchLine[] = [];
  const hwObjects: SketchLine[] = [];
  const hwSetup: SketchLine[] = [];
  const hwLoopHints: SketchLine[] = [];
  const expectedI2c: I2cExpectedDevice[] = [];

  const pushHint = (arr: SketchLine[], text: string, hwId: string | null = null): void => {
    if (hints) arr.push(makeLine(text, null, hwId));
  };

  // 1. Onboard peripherals (ESP32-S3 RGB LED & Wi-Fi/BLE)
  for (const ob of activeOnboards) {
    if (!isOnboardActive(ob.id)) continue;
    if (ob.id === 'onboard_rgb_led') {
      machineImports.add('Pin');
      stdImports.add('neopixel');
      const rgbPin = ob.pins?.[0]?.pinId ? board.pins[ob.pins[0].pinId]?.pinNum || '48' : '48';
      constants.push(makeLine(`ONBOARD_RGB_PIN = ${rgbPin}`, null, ob.id));
      hwObjects.push(makeLine('rgb_led = neopixel.NeoPixel(Pin(ONBOARD_RGB_PIN), 1)', null, ob.id));
      pushHint(hwSetup, 'rgb_led[0] = (0, 16, 32)  # Built-in addressable RGB LED', ob.id);
      pushHint(hwSetup, 'rgb_led.write()', ob.id);
    } else if (ob.id === 'onboard_wifi') {
      stdImports.add('network');
      hwObjects.push(makeLine('wlan = network.WLAN(network.STA_IF)', null, ob.id));
      hwSetup.push(
        makeLine('wlan.active(True)  # Note: ADC2 pins cannot be used while Wi-Fi is active', null, ob.id)
      );
      pushHint(hwSetup, '# wlan.connect("SSID", "PASSWORD")', ob.id);
    }
  }

  // 2. Declarative structure patterns + shared I2C bus if any I2C module (or CardKB parser) is present
  const pat = emitPythonPatterns(blocks, patternCtx, hints);
  const hasBlocks = pat.activePatternIds.length > 0;
  pat.pythonMeta.machineImports.forEach((m) => machineImports.add(m));
  pat.pythonMeta.stdImports.forEach((m) => stdImports.add(m));

  const hasAnyI2c =
    pat.pythonMeta.needsI2c || hardware.active.some((inst) => getCompDef(inst.compId)?.interface === 'I2C');
  if (hasAnyI2c && board.defaultI2cPins) {
    const sdaPin = board.pins[board.defaultI2cPins.sda]?.pinNum || board.defaultI2cPins.sda;
    const sclPin = board.pins[board.defaultI2cPins.scl]?.pinNum || board.defaultI2cPins.scl;
    machineImports.add('Pin');
    machineImports.add('I2C');
    constants.push(makeLine(`I2C_SDA_PIN = ${sdaPin}`));
    constants.push(makeLine(`I2C_SCL_PIN = ${sclPin}`));
    constants.push(makeLine('I2C_FREQ_HZ = 400_000'));
    hwObjects.push(makeLine('i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=I2C_FREQ_HZ)'));
  }

  // 3. External modules
  const seenCounts: Record<string, number> = {};
  const uartAssigns = hardware.uartAssignments;

  const emitOptionalPins = (def: ComponentDef, inst: ActiveComponentInstance, constBase: string, varBase: string, hwId: string): void => {
    for (const p of def.pins) {
      if (p.tier !== 'optional' || !inst.pinMap?.[p.id]) continue;
      machineImports.add('Pin');
      const pConst = `${constBase}_${toConstPrefix(p.id)}_PIN`;
      const pVar = `${varBase}_${toVarPrefix(p.id)}`;
      constants.push(makeLine(`${pConst} = ${getPinNumber(inst, p.id, board)}  # Optional ${p.id}`, null, hwId));
      if (p.role === 'INT') {
        hwObjects.push(makeLine(`${pVar} = Pin(${pConst}, Pin.IN, Pin.PULL_UP)  # Optional ${p.id} interrupt`, null, hwId));
      } else if (p.id === 'LED' || p.id === 'SET' || p.id === 'SDN' || p.role === 'PWM') {
        hwObjects.push(makeLine(`${pVar} = Pin(${pConst}, Pin.OUT)  # Optional ${p.id} control`, null, hwId));
      } else {
        hwObjects.push(makeLine(`${pVar} = Pin(${pConst}, Pin.IN)  # Optional ${p.id} signal`, null, hwId));
      }
    }
  };

  for (const inst of hardware.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    seenCounts[inst.compId] = (seenCounts[inst.compId] || 0) + 1;
    const suffixStr = countActiveByCompId(inst.compId) > 1 ? `_${seenCounts[inst.compId]}` : '';
    const constBase = `${toConstPrefix(def.id)}${suffixStr}`;
    const varBase = `${toVarPrefix(def.id)}${suffixStr}`;
    const hwId = inst.instanceId;

    if (def.id === 'dc-motor') {
      hwObjects.push(
        makeLine('# Drive DC motor via external H-bridge / TB6612FNG driver (never directly from GPIO)', null, hwId)
      );
      continue;
    }

    if (def.interface === 'I2C') {
      const addr = inst.i2cAddrOverride || def.i2cAddr || '0x00';
      const addrConst = `${constBase}_ADDR`;
      constants.push(makeLine(`${addrConst} = ${addr}`, null, hwId));
      expectedI2c.push({ name: def.name, addrConst, addrHex: addr, hwId });
      emitOptionalPins(def, inst, constBase, varBase, hwId);
      hwLoopHints.push(makeLine(`# TODO: Read/control ${def.name} over I2C (${addrConst})`, null, hwId));
      continue;
    }

    if (def.interface === 'UART') {
      const uartAssign: UartAssignment | null = uartAssigns[inst.instanceId] || null;
      const rxSpec = def.pins.find((p) => p.role === 'UART_RX');
      const txSpec = def.pins.find((p) => p.role === 'UART_TX');
      const rxConst = `${constBase}_RX_PIN`;
      const txConst = `${constBase}_TX_PIN`;
      if (rxSpec) constants.push(makeLine(`${rxConst} = ${getPinNumber(inst, rxSpec.id, board)}`, null, hwId));
      if (txSpec) constants.push(makeLine(`${txConst} = ${getPinNumber(inst, txSpec.id, board)}`, null, hwId));

      const baud =
        uartAssign?.baud || (def.id === 'as608' ? 57600 : def.id === 'ld2410c' || def.id === 'ld2450' ? 256000 : 9600);
      if (uartAssign && uartAssign.kind === 'sw') {
        hwObjects.push(
          makeLine(
            `# NOTE: ${def.name} exceeds free HW-UART1/2 on ${board.shortName} (UART0 is REPL) — multiplex or reduce UART modules`,
            null,
            hwId
          )
        );
      } else {
        machineImports.add('Pin');
        machineImports.add('UART');
        const busNum = uartAssign?.serialObj === 'Serial2' ? 2 : 1;
        const args = [`${busNum}`, `baudrate=${baud}`];
        if (txSpec) args.push(`tx=Pin(${txConst})`);
        if (rxSpec) args.push(`rx=Pin(${rxConst})`);
        hwObjects.push(
          makeLine(`${varBase}_uart = UART(${args.join(', ')})  # ${def.name} (HW-UART${busNum})`, null, hwId)
        );
        hwLoopHints.push(
          makeLine(`# if ${varBase}_uart.any(): data = ${varBase}_uart.read()  # ${def.name}`, null, hwId)
        );
      }
      emitOptionalPins(def, inst, constBase, varBase, hwId);
      continue;
    }

    const signalPins = def.pins.filter(
      (p) =>
        !isOptionalPin(p) &&
        !['GND', 'POWER_5V', 'POWER_3V3', 'RESET', 'I2C_VCC', 'I2C_GND', 'I2C_SCL', 'I2C_SDA', 'SLOT'].includes(
          p.role || ''
        )
    );

    let addedLoopHint = false;
    for (const p of signalPins) {
      const pConst = `${constBase}_${toConstPrefix(p.id)}_PIN`;
      const pVar = signalPins.length === 1 ? varBase : `${varBase}_${toVarPrefix(p.id)}`;
      constants.push(makeLine(`${pConst} = ${getPinNumber(inst, p.id, board)}`, null, hwId));

      if (p.role === 'ANALOG') {
        machineImports.add('Pin');
        machineImports.add('ADC');
        hwObjects.push(
          makeLine(`${pVar} = ADC(Pin(${pConst}), atten=ADC.ATTN_11DB)  # 12-bit ADC (0..4095, max 3.3V!)`, null, hwId)
        );
        hwLoopHints.push(makeLine(`# raw_${varBase} = ${pVar}.read()  # 0..4095 (${def.name})`, null, hwId));
        addedLoopHint = true;
      } else if (p.role === 'PWM') {
        machineImports.add('Pin');
        machineImports.add('PWM');
        const isServo = def.id === 'sg90-180' || def.id === 'sg90-360' || def.id === 'hcsr04-sg90';
        const freq = isServo ? 50 : 1000;
        const note = isServo ? '50 Hz servo PWM (duty_u16: ~1638..8192)' : `PWM output (${def.name})`;
        hwObjects.push(makeLine(`${pVar} = PWM(Pin(${pConst}), freq=${freq})  # ${note}`, null, hwId));
        hwLoopHints.push(
          makeLine(
            isServo
              ? `# ${pVar}.duty_u16(4915)  # Center servo (~1.5 ms pulse)`
              : `# ${pVar}.duty_u16(32768)  # 50% duty cycle (${def.name})`,
            null,
            hwId
          )
        );
        addedLoopHint = true;
      } else if (p.role === 'INT') {
        machineImports.add('Pin');
        hwObjects.push(makeLine(`${pVar} = Pin(${pConst}, Pin.IN, Pin.PULL_UP)  # Interrupt input (${def.name})`, null, hwId));
        hwLoopHints.push(makeLine(`# Handle interrupt or poll ${pVar}.value() (${def.name})`, null, hwId));
        addedLoopHint = true;
      } else {
        machineImports.add('Pin');
        const isOut = p.id === 'TRIG' || p.id === 'SCK' || (p.id === 'DATA' && def.id === 'rf433-tx');
        const mode = isOut ? 'Pin.OUT' : 'Pin.IN';
        hwObjects.push(makeLine(`${pVar} = Pin(${pConst}, ${mode})  # ${def.name} (${p.id})`, null, hwId));
      }
    }
    emitOptionalPins(def, inst, constBase, varBase, hwId);
    if (!addedLoopHint) {
      hwLoopHints.push(makeLine(`# TODO: Poll or drive ${def.name}`, null, hwId));
    }
  }

  emitMicroPythonShieldSignals({ machineImports, constants, hwObjects, hwLoopHints }, board, hardware.shieldSignals || []);

  // I2C startup bus scan & device presence check
  if (expectedI2c.length > 0) {
    hwSetup.push(makeLine('found_i2c = i2c.scan()'));
    pushHint(hwSetup, 'print("I2C devices:", [hex(a) for a in found_i2c])');
    for (const dev of expectedI2c) {
      hwSetup.push(makeLine(`if ${dev.addrConst} not in found_i2c:`, null, dev.hwId));
      hwSetup.push(
        makeLine(`    print("WARNING: ${dev.name} (${dev.addrHex}) not found on I2C bus!")`, null, dev.hwId)
      );
    }
  }

  // 4. Assemble final MicroPython file
  const out: SketchLine[] = [];
  out.push(makeLine('# =========================================================================='));
  if (projTitle) out.push(makeLine(`# Project: ${commentText(projTitle)}`));
  out.push(
    makeLine(
      hasBlocks
        ? `# ${board.shortName} MicroPython Hardware Initialization + Program Structure`
        : `# ${board.shortName} MicroPython Hardware Initialization`
    )
  );
  out.push(makeLine(`# Target: ${board.name} (${board.electrical.logicVoltage}V Logic) | Profile: ${activeProfile}`));
  if (hasBlocks) {
    out.push(makeLine(`# Structure Patterns: ${pat.activePatternIds.map((id) => id.toUpperCase()).join(' | ')}`));
  }
  out.push(makeLine(`# Generated with K-Comp Configurator ${APP_VERSION}`));
  out.push(makeLine('# =========================================================================='));
  out.push(makeLine(''));

  // Imports (ordered cleanly)
  const orderedMachine = ['Pin', 'I2C', 'ADC', 'PWM', 'UART'].filter((cls) => machineImports.has(cls));
  if (orderedMachine.length) {
    out.push(makeLine(`from machine import ${orderedMachine.join(', ')}`));
  }
  for (const mod of ['time', 'neopixel', 'network']) {
    if (stdImports.has(mod)) out.push(makeLine(`import ${mod}`));
  }
  if (pat.includes.length) {
    out.push(...pat.includes);
  }
  out.push(makeLine(''));

  if (constants.length) {
    pushHint(out, '# --- Pin & Bus Constants ---');
    out.push(...constants, makeLine(''));
  }

  if (hwObjects.length) {
    pushHint(out, '# --- Hardware Interfaces ---');
    out.push(...hwObjects, makeLine(''));
  }

  if (pat.defines.length) {
    out.push(...pat.defines, makeLine(''));
  }

  if (pat.types.length) {
    out.push(...pat.types, makeLine(''));
  }

  if (pat.globals.length) {
    out.push(...pat.globals, makeLine(''));
  }

  if (pat.isr.length) {
    out.push(...pat.isr, makeLine(''));
  }

  if (pat.helpers.length) {
    out.push(...pat.helpers, makeLine(''));
  }

  // Optional EVA helper functions
  if (pat.evaBlk) {
    const ebid = pat.evaBlk.blockId;
    const emitEvaFn = (name: string, section: SketchLine[], globalsList: string[], emptyTodo: string): void => {
      out.push(makeLine(`def ${name}():`, ebid));
      if (globalsList.length) {
        out.push(makeLine(`    global ${globalsList.join(', ')}`, ebid));
      }
      if (section.length) {
        section.forEach((l) => out.push(makeLine(l.text ? `    ${l.text}` : '', l.blockId || ebid, l.hwId)));
      } else {
        pushHint(out, `    ${emptyTodo}`);
        out.push(makeLine('    pass', ebid));
      }
      out.push(makeLine('', ebid));
    };

    emitEvaFn('read_inputs', pat.input, pat.pythonMeta.inputGlobals, '# TODO: Read sensors & buttons here');
    emitEvaFn('update_logic', pat.logic, pat.pythonMeta.logicGlobals, '# TODO: Process data, rules & timers here');
    emitEvaFn(
      'render_outputs',
      pat.output,
      pat.pythonMeta.outputGlobals,
      '# TODO: Update display, LEDs & actuators here'
    );
  }

  // setup()
  out.push(makeLine('def setup():'));
  if (pat.pythonMeta.setupGlobals.length) {
    out.push(makeLine(`    global ${pat.pythonMeta.setupGlobals.join(', ')}`));
  }
  hwSetup.forEach((l) => out.push(makeLine(l.text ? `    ${l.text}` : '', l.blockId, l.hwId)));
  pat.setup.forEach((l) => out.push(makeLine(l.text ? `    ${l.text}` : '', l.blockId, l.hwId)));
  out.push(makeLine(`    print("All ${board.shortName} modules initialized.")`));
  out.push(makeLine(''));

  // loop()
  out.push(makeLine('def loop():'));
  if (pat.evaBlk) {
    const ebid = pat.evaBlk.blockId;
    out.push(makeLine('    read_inputs()', ebid));
    out.push(makeLine('    update_logic()', ebid));
    out.push(makeLine('    render_outputs()', ebid));
  } else if (hasBlocks) {
    const loopGlobals = Array.from(
      new Set([
        ...pat.pythonMeta.inputGlobals,
        ...pat.pythonMeta.logicGlobals,
        ...pat.pythonMeta.outputGlobals
      ])
    );
    if (loopGlobals.length) {
      out.push(makeLine(`    global ${loopGlobals.join(', ')}`));
    }
    let emittedAny = false;
    const appendSection = (sec: SketchLine[]): void => {
      if (!sec.length) return;
      if (emittedAny) out.push(makeLine(''));
      sec.forEach((l) => out.push(makeLine(l.text ? `    ${l.text}` : '', l.blockId, l.hwId)));
      emittedAny = true;
    };
    appendSection(pat.input);
    appendSection(pat.logic);
    appendSection(pat.output);
    if (!emittedAny) {
      out.push(makeLine('    # TODO: Add your main logic here'));
    }
  } else if (hwLoopHints.length) {
    hwLoopHints.forEach((l) => out.push(makeLine(`    ${l.text}`, l.blockId, l.hwId)));
  } else {
    out.push(makeLine('    # TODO: Add your main logic here'));
  }
  out.push(makeLine('    time.sleep_ms(10)'));
  out.push(makeLine(''));

  // Standard MicroPython main guard
  out.push(makeLine('if __name__ == "__main__":'));
  out.push(makeLine('    setup()'));
  out.push(makeLine('    while True:'));
  out.push(makeLine('        loop()'));

  attachHostConsoleHwId(out, 'python', board);
  return { lines: out, plainText: out.map((l) => l.text).join('\n') };
}

export const micropythonEmitter: CodeEmitter = {
  id: 'micropython-esp32',
  language: 'python',
  fileExt: '.py',
  importsJumpLabel: 'import',
  matchesProfile: (profileId) => profileId === 'micropython-esp32',
  buildModel: buildMicroPythonModel,
  highlightLine: highlightPythonCode,
  detectJumpAnchor: (trimmedLine, seenImports) => {
    if (!seenImports && (trimmedLine.startsWith('from ') || trimmedLine.startsWith('import '))) {
      return 'includes';
    }
    if (trimmedLine.startsWith('def setup():')) return 'setup';
    if (trimmedLine.startsWith('def loop():')) return 'loop';
    return null;
  }
};
