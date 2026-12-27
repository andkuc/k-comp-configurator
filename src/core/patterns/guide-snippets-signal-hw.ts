// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Language-Adaptive Pattern & Anti-Pattern Code Snippets — Signal, Output, Safety & Hardware Context
import type { PatternGuideSnippet } from './guide-snippets-core';

export const SIGNAL_HW_GUIDE_SNIPPETS = {
  map_clamp: {
    cpp: `int32_t scaleLinear(int32_t v, int32_t inMin, int32_t inMax,\n                    int32_t outMin, int32_t outMax) {\n  if (inMax == inMin) return outMin;\n  int32_t s = (v - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;\n  return clampInt(s, min(outMin, outMax), max(outMin, outMax));\n}`,
    python: `def scale_linear(val, in_min, in_max, out_min, out_max):\n    if in_max == in_min:\n        return out_min\n    s = (val - in_min) * (out_max - out_min) // (in_max - in_min) + out_min\n    return clamp_val(s, min(out_min, out_max), max(out_min, out_max))`,
    antiPattern: {
      cppBad: `int pct = raw * 100 / 1023; // 16-bit int overflow > 327!`,
      cppGood: `int32_t pct = scaleLinear(raw, 0, 1023, 0, 100);`,
      pyBad: `pct = raw * 100 // (hi - lo)  # crashes if hi == lo or out of bounds`,
      pyGood: `pct = scale_linear(raw, 0, 4095, 0, 100)`
    }
  },
  moving_average: {
    cpp: `int16_t updateSensorAvg(int16_t raw) {\n  sum -= buf[idx];\n  buf[idx] = raw;\n  sum += raw;\n  idx = (idx + 1) % WIN;\n  return (int16_t)(sum / count);\n}`,
    python: `def update_sensor_avg(raw):\n    global avg_sum, avg_idx, avg_count\n    avg_sum -= avg_buf[avg_idx]\n    avg_buf[avg_idx] = raw\n    avg_sum += raw\n    avg_idx = (avg_idx + 1) % WIN\n    return avg_sum // avg_count`,
    antiPattern: {
      cppBad: `if (analogRead(A0) > 600) alarm(); // 1 spike triggers`,
      cppGood: `if (updateSensorAvg(raw) > 600) alarm(); // smooth O(1)`,
      pyBad: `if adc.read() > 2400: trigger()  # single spike fires`,
      pyGood: `if update_sensor_avg(raw) > 2400: trigger()`
    }
  },
  hysteresis: {
    cpp: `#define ALARM_HIGH_TH 600\n#define ALARM_LOW_TH  550\nbool updateAlarmHyst(int16_t val) {\n  if (!active && val >= ALARM_HIGH_TH) active = true;\n  else if (active && val <= ALARM_LOW_TH) active = false;\n  return active;\n}`,
    python: `ALARM_HIGH_TH, ALARM_LOW_TH = 2400, 2200\ndef update_alarm_hyst(val):\n    global alarm_active\n    if not alarm_active and val >= ALARM_HIGH_TH:\n        alarm_active = True\n    elif alarm_active and val <= ALARM_LOW_TH:\n        alarm_active = False\n    return alarm_active`,
    antiPattern: {
      cppBad: `alarm = (val > 600); // chatters ON/OFF on noise!`,
      cppGood: `if (!a && val >= 600) a = true; else if (a && val <= 550) a = false;`,
      pyBad: `alarm = val > 2400  # chatters rapidly near 2400`,
      pyGood: `alarm = update_alarm_hyst(val)  # deadband 2200..2400`
    }
  },
  slew_ramp: {
    cpp: `if (millis() - lastRampTime >= RAMP_INTERVAL_MS) {\n  lastRampTime = millis();\n  if (cur < tgt) cur = (tgt - cur > STEP) ? cur + STEP : tgt;\n  else if (cur > tgt) cur = (cur - tgt > STEP) ? cur - STEP : tgt;\n}`,
    python: `if time.ticks_diff(now, last_ramp_ms) >= RAMP_INTERVAL_MS:\n    last_ramp_ms = now\n    if cur < tgt: cur = min(tgt, cur + MAX_STEP)\n    elif cur > tgt: cur = max(tgt, cur - MAX_STEP)`,
    antiPattern: {
      cppBad: `for (int v=0; v<=180; v++) { setPos(v); delay(15); }`,
      cppGood: `if (millis() - last >= 20) cur += step; // non-blocking`,
      pyBad: `for v in range(0, 180, 5): pwm.duty(v); time.sleep_ms(20)`,
      pyGood: `if time.ticks_diff(now, last) >= 20: cur = min(tgt, cur + 5)`
    }
  },
  telemetry: {
    cpp: `if (millis() - lastTelemetryTime >= TELEMETRY_INTERVAL_MS) {\n  lastTelemetryTime = millis();\n  Serial.print(F("val1:")); Serial.print(v1);\n  Serial.print(F(",val2:")); Serial.println(v2);\n}`,
    python: `if time.ticks_diff(now_tel, last_telemetry_ms) >= TELEMETRY_INTERVAL_MS:\n    last_telemetry_ms = now_tel\n    print(f"val1:{v1},val2:{v2}")`,
    antiPattern: {
      cppBad: `void loop() { Serial.println(val); } // floods USB buffer`,
      cppGood: `if (millis() - last >= 250) { Serial.print("val1:"); ... }`,
      pyBad: `def loop(): print(val)  # saturates USB-CDC REPL`,
      pyGood: `if time.ticks_diff(now, last) >= 250: print(f"val1:{v1}")`
    }
  },
  status_codes: {
    cpp: `#define ERR_OK 0\n#define ERR_TIMEOUT 1\n#define ERR_RANGE 2\nuint8_t lastError = ERR_OK;\nif (lastError != ERR_OK) { /* handle fault */ }`,
    python: `ERR_OK, ERR_TIMEOUT, ERR_RANGE = 0, 1, 2\nlast_error = ERR_OK\nif last_error != ERR_OK:\n    pass  # handle fault`,
    antiPattern: {
      cppBad: `if (res == -3) ... // cryptic magic numbers`,
      cppGood: `if (lastError == ERR_TIMEOUT) ... // self-documenting`,
      pyBad: `if status == 2: ...  # unclear magic integer`,
      pyGood: `if last_error == ERR_RANGE: ...  # named constant`
    }
  },
  safety_guard: {
    cpp: `bool outputArmed = false; // fail-safe default\nif (outputArmed && millis() - armTime >= TIMEOUT_MS) {\n  outputArmed = false;\n}\nif (outputArmed) { /* drive actuators safely */ }`,
    python: `output_armed = False  # fail-safe default\nif output_armed and time.ticks_diff(now, arm_ms) >= TIMEOUT_MS:\n    output_armed = False\nif output_armed:\n    pass  # drive actuators safely`,
    antiPattern: {
      cppBad: `void loop() { driveMotor(200); } // runs on power-up!`,
      cppGood: `bool outputArmed = false; if (outputArmed) driveMotor(200);`,
      pyBad: `def loop(): motor.duty_u16(40000)  # immediate spin on boot`,
      pyGood: `output_armed = False\nif output_armed: motor.duty_u16(40000)`
    }
  },
  kcomp_btn_callbacks: {
    cpp: `void onStartClicked() {\n  // runs once per debounced START press\n}\n// In setup(): attachButtonStartClick(onStartClicked);\n// In loop():  updateButtonStart();`,
    python: `# K-Comp V2 (AVR) hardware-context pattern.\n# On ESP32 MicroPython, use Pin Interrupt (ISR) with Pin.irq().`,
    antiPattern: {
      cppBad: `if (digitalRead(3) == LOW) count++; // triggers 500x/press`,
      cppGood: `attachButtonStartClick(onStartClicked); // 1x per click`,
      pyBad: `if btn.value() == 0: count += 1  # repeats every loop`,
      pyGood: `btn.irq(trigger=Pin.IRQ_FALLING, handler=on_irq)`
    }
  },
  kcomp_oled_grid: {
    cpp: `uint8_t gridMemory[GRID_MEM_SIZE(3, 3)] = {0};\n// In setup(): initGrid(3, 3, 20, 20, 34, 2, gridMemory);\n// Full mode:  clearDisplay(); renderGrid(); updateDisplay();\n// Paged mode: firstPage(); do { renderGrid(); } while (nextPage());`,
    python: `# K-Comp V2 (AVR) hardware-context pattern (kcomp_oled_grid.h).\n# Select K-Comp V2 (AVR) profile to generate grid code.`,
    antiPattern: {
      cppBad: `do { readSensors(); renderGrid(); } while (nextPage());`,
      cppGood: `firstPage(); do { renderGrid(); } while (nextPage());`,
      pyBad: `# Mixing sensor reads inside display draw loops`,
      pyGood: `# Separate update_logic() from render_outputs()`
    }
  },
  joy_4way: {
    cpp: `bool joyNeutral = true;\nif (joyNeutral) {\n  if (joyY < -250) { /* UP */ joyNeutral = false; }\n} else if (abs(joyX) < 150 && abs(joyY) < 150) {\n  joyNeutral = true;\n}`,
    python: `# K-Comp V2 (AVR) hardware-context pattern (kcomp_joystick.h).\n# Uses deadzone + neutral lock for 1 crisp step per tilt.`,
    antiPattern: {
      cppBad: `if (getJoystickYValue() < -250) cursor--; // flies off screen`,
      cppGood: `if (joyNeutral && joyY < -250) { cursor--; joyNeutral = false; }`,
      pyBad: `if joy_y < -800: pos -= 1  # repeats every loop`,
      pyGood: `if joy_neutral and joy_y < -800: pos -= 1; joy_neutral = False`
    }
  },
  ir_switch: {
    cpp: `if (isIRAvailable()) {\n  switch (getIRCommand()) {\n    case IR_BTN_POWER: break;\n    case IR_BTN_PLAY:  break;\n  }\n}`,
    python: `# K-Comp V2 (AVR) hardware-context pattern (kcomp_ir_receiver.h).\n# Dispatches decoded 21-button NEC remote commands.`,
    antiPattern: {
      cppBad: `if (getIRCommand() == 0xFFA25D) ... // raw hex magic`,
      cppGood: `if (isIRAvailable()) switch (getIRCommand()) { case IR_BTN_POWER: ... }`,
      pyBad: `if raw_code == 0xFFA25D: ...  # undocumented hex`,
      pyGood: `if code == IR_BTN_POWER: ...  # named constant`
    }
  },
  battery_monitor: {
    cpp: `#define BATTERY_RATIO 3.000f  // (R1 + R2) / R2\nfloat v = analogRead(A3) / 1024.0f * 5.0f * BATTERY_RATIO;\nif (v < BATTERY_WARN_V) batteryLow = true;`,
    python: `BATTERY_RATIO = 2.200  # (R1 + R2) / R2\nv = battery_adc.read_uv() / 1_000_000 * BATTERY_RATIO\nif v < BATTERY_WARN_V: battery_low = True`,
    antiPattern: {
      cppBad: `if (analogRead(A3) < 540) ... // which voltage is that?`,
      cppGood: `if (readBatteryVolts() < BATTERY_WARN_V) batteryLow = true;`,
      pyBad: `if battery_adc.read() < 1700: ...  # which voltage is that?`,
      pyGood: `if read_battery_volts() < BATTERY_WARN_V: battery_low = True`
    }
  }
} as const satisfies Record<string, PatternGuideSnippet>;
