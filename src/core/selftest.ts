// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless L0 Hardware Self-Test Spec Derivation & Standalone @KTEST Sketch Generator (Zero kcomp_*.h Dependencies)
import type {
  ActiveComponentInstance,
  BoardProfile,
  CatalogData,
  ComponentDef,
  DipSwitchState,
  ElectricalNetlist
} from '../types';
import {
  KTEST_PREFIX,
  formatHexAddr,
  parseHexAddr,
  type SelfTestActuatorCheck,
  type SelfTestDeadmanPin,
  type SelfTestDipRequirement,
  type SelfTestExpectedI2cDevice,
  type SelfTestPinCheck,
  type SelfTestSpec,
  type SelfTestUnconnectedPin
} from '../services/selftest-runner';
import { commentText } from './codegen/comment-text';

export { generateMicroPythonSelfTest } from './selftest-micropython';
export interface BuildSelfTestSpecInput {
  board: BoardProfile;
  catalog: CatalogData;
  active: ReadonlyArray<ActiveComponentInstance>;
  onboard: Readonly<Record<string, boolean>>;
  dipStates: ReadonlyArray<DipSwitchState>;
  netlist: ElectricalNetlist;
}

const ACTUATOR_COMP_IDS = new Set(['sg90-180', 'sg90-360', 'hcsr04-sg90', 'vib-motor', 'ir-tx']);

/**
 * Translates a canonical board pin ID (e.g. "D5", "A0", "GPIO8") into a valid C/C++ pin expression.
 * Returns null for power/system pins that cannot be addressed as MCU GPIOs.
 */
export function boardPinToMcuExpr(boardPinId: string, board: BoardProfile): string | null {
  const pinMeta = board.pins[boardPinId];
  if (!pinMeta) return null;
  if (pinMeta.mcuExpr) return pinMeta.mcuExpr;
  if (board.mcu.family === 'avr') {
    if (/^A[0-7]$/.test(boardPinId)) return boardPinId;
    const dm = boardPinId.match(/^D(\d+)$/);
    if (dm) return dm[1];
    const pbm = boardPinId.match(/^PB(\d+)$/i);
    if (pbm) return pbm[1];
    if (pinMeta.pinNum && /^\d+$/.test(pinMeta.pinNum)) return pinMeta.pinNum;
    return null;
  }
  const m = boardPinId.match(/^GPIO(\d+)$/i);
  if (m) return m[1];
  if (pinMeta.pinNum && /^\d+$/.test(pinMeta.pinNum)) return pinMeta.pinNum;
  return null;
}

function resolveInstanceI2cAddr(
  inst: ActiveComponentInstance,
  def: ComponentDef,
  active: ReadonlyArray<ActiveComponentInstance>
): number | null {
  if (!def.i2cAddr) return null;
  if (inst.i2cAddrOverride) {
    return parseHexAddr(inst.i2cAddrOverride);
  }
  if (inst.compId === 'tb6612fng') {
    const shields = active.filter((a) => a.compId === 'tb6612fng');
    const isSecond = shields.findIndex((a) => a.instanceId === inst.instanceId) === 1;
    return parseHexAddr(isSecond ? (def.secondI2cAddr || '0x2F') : def.i2cAddr);
  }
  return parseHexAddr(def.i2cAddr);
}

function collectAlternateAddresses(def: ComponentDef, primaryAddr: number): number[] {
  const alts = new Set<number>();
  if (def.i2cAddr) {
    const a = parseHexAddr(def.i2cAddr);
    if (a !== null && a !== primaryAddr) alts.add(a);
  }
  if (def.secondI2cAddr) {
    const a = parseHexAddr(def.secondI2cAddr);
    if (a !== null && a !== primaryAddr) alts.add(a);
  }
  for (const opt of def.i2cAddrOptions || []) {
    const a = parseHexAddr(opt.addr);
    if (a !== null && a !== primaryAddr) alts.add(a);
  }
  return Array.from(alts).sort((a, b) => a - b);
}

/**
 * Pure, DOM-free derivation of the expected Layer-0 hardware self-test specification
 * directly from the active BoardProfile, placed components, onboard toggles, DIP states & ElectricalNetlist.
 */
export function buildSelfTestSpec(input: BuildSelfTestSpecInput): SelfTestSpec {
  const { board, catalog, active, onboard, dipStates, netlist } = input;
  const compById = new Map<string, ComponentDef>(catalog.components.map((c) => [c.id, c]));

  const sdaPin = board.defaultI2cPins?.sda || 'A4';
  const sclPin = board.defaultI2cPins?.scl || 'A5';
  const sdaExpr = boardPinToMcuExpr(sdaPin, board) || sdaPin;
  const sclExpr = boardPinToMcuExpr(sclPin, board) || sclPin;

  const expectedI2c: SelfTestExpectedI2cDevice[] = [];
  const inputPins: SelfTestPinCheck[] = [];
  const actuators: SelfTestActuatorCheck[] = [];
  const seenInputPins = new Set<string>();
  const seenActuatorPins = new Set<string>();

  const pushInputPin = (pin: SelfTestPinCheck): void => {
    if (seenInputPins.has(pin.boardPinId)) return;
    seenInputPins.add(pin.boardPinId);
    inputPins.push(pin);
  };

  const pushActuator = (act: SelfTestActuatorCheck): void => {
    if (seenActuatorPins.has(act.boardPinId)) return;
    seenActuatorPins.add(act.boardPinId);
    actuators.push(act);
  };

  // 1. Onboard peripherals (declarative selftestRole + I2C address; skip pins whose DIP was forced OFF by external/Shield)
  const forcedOffDipIds = new Set(dipStates.filter((d) => d.forcedOff).map((d) => d.id));
  for (const ob of board.onboardPeripherals) {
    if (!onboard[ob.id]) continue;
    if (ob.dip != null && forcedOffDipIds.has(ob.dip)) continue;
    const obAddr = parseHexAddr(ob.i2cAddr);
    if (obAddr !== null) {
      expectedI2c.push({
        id: ob.id,
        label: ob.shortName || ob.name,
        address: obAddr,
        addressHex: formatHexAddr(obAddr),
        alternateAddresses: [],
        source: 'onboard'
      });
      continue;
    }

    const role = ob.selftestRole;
    if (!role || role === 'none' || role === 'i2c') continue;
    const obPins = ob.pins || [];
    for (const p of obPins) {
      const expr = boardPinToMcuExpr(p.pinId, board);
      if (!expr) continue;
      const lbl = obPins.length > 1 ? (p.roleLabel || `${ob.shortName || ob.name} ${p.roleSuffix || p.pinId}`.trim()) : (ob.shortName || ob.name);
      if (role === 'led' || role === 'buzzer') {
        pushActuator({ boardPinId: p.pinId, mcuPinExpr: expr, label: lbl, kind: role, source: 'onboard' });
      } else if (role === 'analog' || role === 'digital-pullup') {
        pushInputPin({ boardPinId: p.pinId, mcuPinExpr: expr, label: lbl, mode: role, source: 'onboard' });
      }
    }
  }

  // 2. External components (I2C, wired analog/digital inputs, wired PWM actuators)
  for (const inst of active) {
    const def = compById.get(inst.compId);
    if (!def) continue;

    if (def.interface === 'I2C' && def.i2cAddr) {
      const addr = resolveInstanceI2cAddr(inst, def, active);
      if (addr !== null) {
        expectedI2c.push({
          id: inst.instanceId,
          label: def.friendlyName || def.name,
          address: addr,
          addressHex: formatHexAddr(addr),
          alternateAddresses: collectAlternateAddresses(def, addr),
          source: 'external',
          compId: def.id
        });
      }
      continue;
    }

    for (const pinSpec of def.pins) {
      const bpId = inst.pinMap[pinSpec.id];
      if (!bpId) continue;
      const role = pinSpec.role || '';
      if (role === 'GND' || role === 'POWER_5V' || role === 'POWER_3V3' || role === 'RESET' || role === 'SLOT') {
        continue;
      }
      if (role === 'UART_RX' || role === 'UART_TX') {
        continue;
      }
      const expr = boardPinToMcuExpr(bpId, board);
      if (!expr) continue;

      if (role === 'PWM' && ACTUATOR_COMP_IDS.has(def.id)) {
        pushActuator({
          boardPinId: bpId,
          mcuPinExpr: expr,
          label: `${def.friendlyName || def.name} (${pinSpec.id})`,
          kind: 'pwm',
          source: 'external'
        });
      } else if (role === 'ANALOG') {
        pushInputPin({
          boardPinId: bpId,
          mcuPinExpr: expr,
          label: `${def.friendlyName || def.name} (${pinSpec.id})`,
          mode: 'analog',
          source: 'external'
        });
      } else if (role === 'DIGITAL' || role === 'INT') {
        pushInputPin({
          boardPinId: bpId,
          mcuPinExpr: expr,
          label: `${def.friendlyName || def.name} (${pinSpec.id})`,
          mode: 'digital-in',
          source: 'external'
        });
      }
    }
  }

  // 2b. Discrete Plug-In Shield logical signals (buttons, LEDs, MOSFET power stages & scaled ADCs)
  for (const sig of netlist.shieldSignals || []) {
    if (sig.kind === 'i2c-bus-tap' || sig.kind === 'power-input') continue;
    const expr = boardPinToMcuExpr(sig.boardPinId, board);
    if (!expr) continue;
    if (sig.kind === 'digital-output') {
      pushActuator({ boardPinId: sig.boardPinId, mcuPinExpr: expr, label: `Shield ${sig.label}`, kind: 'led', source: 'external' });
    } else if (sig.kind === 'pwm-output' || sig.kind === 'pwm-power-stage') {
      pushActuator({ boardPinId: sig.boardPinId, mcuPinExpr: expr, label: `Shield ${sig.label}`, kind: 'pwm', source: 'external' });
    } else if (sig.kind === 'scaled-analog-input' || sig.kind === 'analog-input') {
      const scaleTag = sig.dividerRatio ? ` (×${sig.dividerRatio.toFixed(2)})` : '';
      pushInputPin({ boardPinId: sig.boardPinId, mcuPinExpr: expr, label: `Shield ${sig.label}${scaleTag}`, mode: 'analog', source: 'external' });
    } else if (sig.kind === 'digital-input') {
      pushInputPin({
        boardPinId: sig.boardPinId,
        mcuPinExpr: expr,
        label: `Shield ${sig.label}`,
        mode: sig.pullMode === 'internal-pullup' ? 'digital-pullup' : 'digital-in',
        source: 'external'
      });
    }
  }

  // 3. Hardware deadman switch (declarative board.selftest.deadmanPin unless claimed by an external module)
  let deadmanPin: SelfTestDeadmanPin | undefined;
  const dmSpec = board.selftest?.deadmanPin;
  if (dmSpec) {
    const dmDip = dmSpec.dipId !== undefined ? dipStates.find((d) => d.id === dmSpec.dipId) : undefined;
    const dmBlockedExternally =
      Boolean(dmDip?.forcedOff) ||
      seenActuatorPins.has(dmSpec.boardPinId) ||
      inputPins.some((p) => p.boardPinId === dmSpec.boardPinId && p.source === 'external');
    const expr = dmSpec.mcuPinExpr || boardPinToMcuExpr(dmSpec.boardPinId, board);
    if (!dmBlockedExternally && expr) {
      deadmanPin = {
        boardPinId: dmSpec.boardPinId,
        mcuPinExpr: expr,
        label: dmSpec.label,
        activeLow: dmSpec.activeLow !== false
      };
    }
  }

  // 4. DIP switch requirements (e.g. S1-1 Auto-Reset ON, plus active onboard DIPs)
  const dipChecks: SelfTestDipRequirement[] = [];
  for (const dip of dipStates) {
    if (dip.lockedOn && !dip.on) {
      dipChecks.push({
        dipId: dip.id,
        name: dip.name,
        pin: dip.pin,
        expectedOn: true,
        actualOn: dip.on
      });
    } else if (dip.forcedOff && dip.on) {
      dipChecks.push({
        dipId: dip.id,
        name: dip.name,
        pin: dip.pin,
        expectedOn: false,
        actualOn: dip.on
      });
    }
  }

  // 5. Unconnected required pins from ElectricalNetlist
  const unconnectedPins: SelfTestUnconnectedPin[] = netlist.unconnectedPins.map((u) => {
    const def = compById.get(u.compId);
    return {
      compName: def?.friendlyName || def?.name || u.compId,
      compPinId: u.compPinId
    };
  });

  return {
    boardId: board.id,
    boardName: board.name,
    boardShortName: board.shortName,
    mcu: board.mcu.id,
    mcuFamily: board.mcu.family,
    hasPinMux: board.capabilities.hasPinMux,
    baudRate: board.targetMeta?.defaultBaud || 115200,
    i2cPins: { sda: sdaPin, scl: sclPin, sdaExpr, sclExpr },
    ...(deadmanPin ? { deadmanPin } : {}),
    expectedI2c,
    inputPins,
    actuators,
    dipChecks,
    unconnectedPins
  };
}

/**
 * Generates a 100% standalone, zero-library-dependency Layer-0 hardware diagnostic sketch
 * (uses only `<Wire.h>` and standard GPIO/ADC calls — no `kcomp_*.h` headers required).
 * Outputs structured `@KTEST {...}` JSON lines on boot and on `SCAN` / `ACT` serial commands.
 */
export function generateSelfTestSketch(spec: SelfTestSpec): string {
  const lines: string[] = [];
  const useExplicitI2cPins = spec.hasPinMux ?? (spec.mcuFamily === 'esp32' || spec.mcu.startsWith('esp32'));
  const wireBeginStmt = useExplicitI2cPins
    ? `Wire.begin(${spec.i2cPins.sdaExpr}, ${spec.i2cPins.sclExpr});`
    : 'Wire.begin();';

  lines.push(`// K-Comp Layer-0 Hardware Self-Test (${spec.boardName})`);
  lines.push('// Standalone diagnostic sketch: zero external kcomp_*.h dependencies.');
  lines.push(`// Protocol: ${KTEST_PREFIX} JSON @ ${spec.baudRate} baud | Commands: SCAN, ACT`);
  lines.push('#include <Wire.h>');
  lines.push('');

  if (spec.deadmanPin) {
    lines.push(`static const int KTEST_DEADMAN_PIN = ${spec.deadmanPin.mcuPinExpr}; // ${commentText(spec.deadmanPin.label)}`);
  }
  lines.push('static unsigned long ktestLastActMs = 0;');
  lines.push('static const unsigned long KTEST_ACT_COOLDOWN_MS = 1500;');
  lines.push('');

  // Emit emitKTestReport(bool actTriggered)
  lines.push('void emitKTestReport(bool actTriggered) {');
  lines.push(`  Serial.print(F("${KTEST_PREFIX} {\\"v\\":1,\\"board\\":\\"${spec.boardId}\\",\\"i2c\\":["));`);
  lines.push('  bool firstAddr = true;');
  lines.push('  for (uint8_t addr = 0x03; addr <= 0x77; addr++) {');
  lines.push('    Wire.beginTransmission(addr);');
  lines.push('    if (Wire.endTransmission() == 0) {');
  lines.push("      if (!firstAddr) Serial.print(',');");
  lines.push('      Serial.print(addr);');
  lines.push('      firstAddr = false;');
  lines.push('    }');
  lines.push('  }');
  lines.push('  Serial.print(F("],\\"pins\\":{"));');

  spec.inputPins.forEach((pin, idx) => {
    const comma = idx > 0 ? ',' : '';
    const readExpr = pin.mode === 'analog' ? `analogRead(${pin.mcuPinExpr})` : `digitalRead(${pin.mcuPinExpr})`;
    lines.push(`  Serial.print(F("${comma}\\"${pin.boardPinId}\\":"));`);
    lines.push(`  Serial.print(${readExpr});`);
  });

  lines.push('  Serial.print(F("},\\"act\\":"));');
  lines.push('  Serial.print(actTriggered ? 1 : 0);');
  lines.push('  Serial.println(F("}"));');
  lines.push('}');
  lines.push('');

  // Safe actuator pulse helper (off at boot, capped with hard cooldown)
  lines.push('void runSafeActuatorPulse() {');
  lines.push('  unsigned long now = millis();');
  lines.push('  if (ktestLastActMs != 0 && (now - ktestLastActMs) < KTEST_ACT_COOLDOWN_MS) {');
  lines.push('    emitKTestReport(false);');
  lines.push('    return;');
  lines.push('  }');
  lines.push('  ktestLastActMs = now;');
  if (spec.actuators.length === 0) {
    lines.push('  emitKTestReport(false);');
  } else {
    for (const act of spec.actuators) {
      if (act.kind === 'buzzer') {
        lines.push(`  tone(${act.mcuPinExpr}, 880, 120); // ${commentText(act.label)}`);
        lines.push('  delay(140);');
        lines.push(`  noTone(${act.mcuPinExpr});`);
      } else if (act.kind === 'led') {
        lines.push(`  digitalWrite(${act.mcuPinExpr}, HIGH); // ${commentText(act.label)}`);
        lines.push('  delay(180);');
        lines.push(`  digitalWrite(${act.mcuPinExpr}, LOW);`);
      } else {
        lines.push(`  analogWrite(${act.mcuPinExpr}, 64); // ${commentText(act.label)}`);
        lines.push('  delay(150);');
        lines.push(`  analogWrite(${act.mcuPinExpr}, 0);`);
      }
    }
    lines.push('  emitKTestReport(true);');
  }
  lines.push('}');
  lines.push('');

  // setup()
  lines.push('void setup() {');
  lines.push(`  Serial.begin(${spec.baudRate});`);
  if (spec.mcuFamily === 'esp32' || spec.mcu.startsWith('esp32')) {
    lines.push('  delay(250);');
  }
  lines.push(`  ${wireBeginStmt}`);
  if (spec.deadmanPin) {
    lines.push(`  pinMode(KTEST_DEADMAN_PIN, ${spec.deadmanPin.activeLow ? 'INPUT_PULLUP' : 'INPUT'});`);
  }
  for (const pin of spec.inputPins) {
    if (pin.mode === 'digital-pullup') {
      lines.push(`  pinMode(${pin.mcuPinExpr}, INPUT_PULLUP); // ${commentText(pin.label)}`);
    } else if (pin.mode === 'digital-in') {
      lines.push(`  pinMode(${pin.mcuPinExpr}, INPUT); // ${commentText(pin.label)}`);
    }
  }
  for (const act of spec.actuators) {
    lines.push(`  pinMode(${act.mcuPinExpr}, OUTPUT); // ${commentText(act.label)}`);
    lines.push(`  digitalWrite(${act.mcuPinExpr}, LOW);`);
  }
  lines.push('  delay(80);');
  lines.push('  emitKTestReport(false);');
  lines.push('}');
  lines.push('');

  // loop()
  lines.push('void loop() {');
  lines.push('  static char cmdBuf[16];');
  lines.push('  static uint8_t cmdLen = 0;');
  lines.push('  while (Serial.available() > 0) {');
  lines.push('    char c = (char)Serial.read();');
  lines.push("    if (c == '\\n' || c == '\\r') {");
  lines.push('      cmdBuf[cmdLen] = 0;');
  lines.push('      if (cmdLen > 0) {');
  lines.push('        if (strcmp(cmdBuf, "SCAN") == 0 || strcmp(cmdBuf, "scan") == 0) {');
  lines.push('          emitKTestReport(false);');
  lines.push('        } else if (strcmp(cmdBuf, "ACT") == 0 || strcmp(cmdBuf, "act") == 0) {');
  lines.push('          runSafeActuatorPulse();');
  lines.push('        }');
  lines.push('      }');
  lines.push('      cmdLen = 0;');
  lines.push('    } else if (cmdLen < sizeof(cmdBuf) - 1) {');
  lines.push('      cmdBuf[cmdLen++] = c;');
  lines.push('    }');
  lines.push('  }');
  if (spec.deadmanPin && spec.actuators.length > 0) {
    const activeExpr = spec.deadmanPin.activeLow
      ? 'digitalRead(KTEST_DEADMAN_PIN) == LOW'
      : 'digitalRead(KTEST_DEADMAN_PIN) == HIGH';
    lines.push(`  if (${activeExpr}) {`);
    lines.push('    runSafeActuatorPulse();');
    lines.push('  }');
  }
  lines.push('}');
  lines.push('');

  return lines.join('\n');
}
