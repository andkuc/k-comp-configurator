// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Standalone MicroPython Layer-0 Hardware Self-Test (@KTEST) Generator
import { KTEST_PREFIX, type SelfTestSpec } from '../services/selftest-runner';

/**
 * Generates a 100% standalone, zero-external-driver MicroPython Layer-0 hardware diagnostic script.
 * Outputs structured `@KTEST {...}` JSON lines compatible with `parseKTestLine()` and
 * `evaluateSelfTestReport()`, and listens non-blockingly for `SCAN` / `ACT` commands on stdin.
 */
export function generateMicroPythonSelfTest(spec: SelfTestSpec): string {
  const lines: string[] = [];
  const hasAnalog = spec.inputPins.some((p) => p.mode === 'analog');
  const hasPwmAct = spec.actuators.some((a) => a.kind === 'pwm' || a.kind === 'buzzer');
  const machineCls = ['Pin', 'I2C'];
  if (hasAnalog) machineCls.push('ADC');
  if (hasPwmAct) machineCls.push('PWM');

  lines.push(`# K-Comp Layer-0 Hardware Self-Test (${spec.boardName} — MicroPython)`);
  lines.push('# Standalone diagnostic script: zero external driver libraries required.');
  lines.push(`# Protocol: ${KTEST_PREFIX} JSON @ ${spec.baudRate} baud | Commands: SCAN, ACT`);
  lines.push(`from machine import ${machineCls.join(', ')}`);
  lines.push('import sys');
  lines.push('import time');
  lines.push('try:');
  lines.push('    import ujson as json');
  lines.push('except ImportError:');
  lines.push('    import json');
  lines.push('try:');
  lines.push('    import uselect as select');
  lines.push('except ImportError:');
  lines.push('    import select');
  lines.push('');

  lines.push(`I2C_SDA_PIN = ${spec.i2cPins.sdaExpr}`);
  lines.push(`I2C_SCL_PIN = ${spec.i2cPins.sclExpr}`);
  lines.push('KTEST_ACT_COOLDOWN_MS = 1500');
  lines.push('_last_act_ms = None');
  lines.push('');

  lines.push('_i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=100_000)');

  // Input pin objects
  if (spec.inputPins.length > 0) {
    lines.push('_inputs = [');
    for (const pin of spec.inputPins) {
      if (pin.mode === 'analog') {
        lines.push(`    ("${pin.boardPinId}", "a", ADC(Pin(${pin.mcuPinExpr}), atten=ADC.ATTN_11DB)),`);
      } else if (pin.mode === 'digital-pullup') {
        lines.push(`    ("${pin.boardPinId}", "d", Pin(${pin.mcuPinExpr}, Pin.IN, Pin.PULL_UP)),`);
      } else {
        lines.push(`    ("${pin.boardPinId}", "d", Pin(${pin.mcuPinExpr}, Pin.IN)),`);
      }
    }
    lines.push(']');
  } else {
    lines.push('_inputs = []');
  }

  // Actuator pin objects (all OFF at startup)
  if (spec.actuators.length > 0) {
    lines.push('_actuators = [');
    for (const act of spec.actuators) {
      if (act.kind === 'led') {
        lines.push(`    ("led", Pin(${act.mcuPinExpr}, Pin.OUT, value=0)),`);
      } else if (act.kind === 'buzzer') {
        lines.push(`    ("buzzer", PWM(Pin(${act.mcuPinExpr}), freq=880, duty_u16=0)),`);
      } else {
        lines.push(`    ("pwm", PWM(Pin(${act.mcuPinExpr}), freq=1000, duty_u16=0)),`);
      }
    }
    lines.push(']');
  } else {
    lines.push('_actuators = []');
  }
  lines.push('');

  // Emit @KTEST JSON line
  lines.push('def emit_ktest_report(act_triggered=False):');
  lines.push('    try:');
  lines.push('        found = [a for a in _i2c.scan() if 0x03 <= a <= 0x77]');
  lines.push('    except Exception:');
  lines.push('        found = []');
  lines.push('    pins = {}');
  lines.push('    for pid, kind, obj in _inputs:');
  lines.push('        try:');
  lines.push('            pins[pid] = obj.read() if kind == "a" else obj.value()');
  lines.push('        except Exception:');
  lines.push('            pins[pid] = -1');
  lines.push('    payload = {');
  lines.push('        "v": 1,');
  lines.push(`        "board": "${spec.boardId}",`);
  lines.push('        "i2c": found,');
  lines.push('        "pins": pins,');
  lines.push('        "act": 1 if act_triggered else 0,');
  lines.push('    }');
  lines.push(`    print("${KTEST_PREFIX} " + json.dumps(payload))`);
  lines.push('');

  // Safe actuator pulse helper (off at boot, capped with hard cooldown)
  lines.push('def run_safe_actuator_pulse():');
  lines.push('    global _last_act_ms');
  lines.push('    now = time.ticks_ms()');
  lines.push('    if _last_act_ms is not None and time.ticks_diff(now, _last_act_ms) < KTEST_ACT_COOLDOWN_MS:');
  lines.push('        emit_ktest_report(False)');
  lines.push('        return');
  lines.push('    _last_act_ms = now');
  lines.push('    if not _actuators:');
  lines.push('        emit_ktest_report(False)');
  lines.push('        return');
  lines.push('    for kind, obj in _actuators:');
  lines.push('        if kind == "led":');
  lines.push('            obj.value(1)');
  lines.push('            time.sleep_ms(180)');
  lines.push('            obj.value(0)');
  lines.push('        elif kind == "buzzer":');
  lines.push('            obj.duty_u16(16384)');
  lines.push('            time.sleep_ms(120)');
  lines.push('            obj.duty_u16(0)');
  lines.push('        else:');
  lines.push('            obj.duty_u16(16384)');
  lines.push('            time.sleep_ms(150)');
  lines.push('            obj.duty_u16(0)');
  lines.push('    emit_ktest_report(True)');
  lines.push('');

  // Interactive non-blocking runner
  lines.push('def run():');
  lines.push('    time.sleep_ms(450)');
  lines.push('    emit_ktest_report(False)');
  lines.push('    poller = select.poll()');
  lines.push('    poller.register(sys.stdin, select.POLLIN)');
  lines.push('    cmd_buf = ""');
  lines.push('    try:');
  lines.push('        while True:');
  lines.push('            if poller.poll(50):');
  lines.push('                ch = sys.stdin.read(1)');
  lines.push('                if ch in ("\\r", "\\n"):');
  lines.push('                    cmd = cmd_buf.strip().upper()');
  lines.push('                    cmd_buf = ""');
  lines.push('                    if cmd == "SCAN":');
  lines.push('                        emit_ktest_report(False)');
  lines.push('                    elif cmd == "ACT":');
  lines.push('                        run_safe_actuator_pulse()');
  lines.push('                elif len(cmd_buf) < 16:');
  lines.push('                    cmd_buf += ch');
  lines.push('    except KeyboardInterrupt:');
  lines.push('        pass');
  lines.push('');
  lines.push('run()');
  lines.push('');

  return lines.join('\n');
}
