// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Language-Adaptive Pattern & Anti-Pattern Code Snippets — Core (structure, timing, input, data)
export interface PatternGuideSnippet {
  readonly cpp: string;
  readonly python: string;
  readonly antiPattern: {
    readonly cppBad: string;
    readonly cppGood: string;
    readonly pyBad: string;
    readonly pyGood: string;
  };
  readonly hasPythonMemoryNote?: boolean;
}

export const CORE_GUIDE_SNIPPETS = {
  eva: {
    cpp: `void loop() {\n  readInputs();\n  updateLogic();\n  renderOutputs();\n}`,
    python: `def loop():\n    read_inputs()\n    update_logic()\n    render_outputs()`,
    antiPattern: {
      cppBad: `void loop() {\n  // 200 lines mixing sensors, math & OLED\n}`,
      cppGood: `void loop() {\n  readInputs(); updateLogic(); renderOutputs();\n}`,
      pyBad: `def loop():\n    # 200 lines mixing ADC, logic & print`,
      pyGood: `def loop():\n    read_inputs(); update_logic(); render_outputs()`
    }
  },
  toggle: {
    cpp: `bool isActive = false;\n\nif (isActive) {\n  // active logic\n} else {\n  // standby logic\n}`,
    python: `is_active = False\n\nif is_active:\n    # active logic\nelse:\n    # standby logic`,
    antiPattern: {
      cppBad: `while (!btnPressed) { /* blocks loop() */ }`,
      cppGood: `if (isActive) { /* non-blocking branch */ }`,
      pyBad: `while not btn.value():\n    time.sleep_ms(10)  # freezes loop`,
      pyGood: `if is_active:\n    # runs freely in loop()`
    }
  },
  fsm: {
    cpp: `#define STATE_IDLE 0\n#define STATE_ACTIVE 1\n#define STATE_ERROR 2\nuint8_t systemState = STATE_IDLE;\n\nswitch (systemState) {\n  case STATE_IDLE:   break;\n  case STATE_ACTIVE: break;\n  case STATE_ERROR:  break;\n}`,
    python: `STATE_IDLE, STATE_ACTIVE, STATE_ERROR = 0, 1, 2\nsystem_state = STATE_IDLE\n\nif system_state == STATE_IDLE:\n    pass\nelif system_state == STATE_ACTIVE:\n    pass`,
    antiPattern: {
      cppBad: `if (a && !b && c) ... // tangled bool flags`,
      cppGood: `switch (systemState) { case STATE_ACTIVE: ... }`,
      pyBad: `if running and not err and started: ...`,
      pyGood: `if system_state == STATE_ACTIVE: ...`
    }
  },
  step_seq: {
    cpp: `uint8_t seqStep = 0;\nbool seqStepDone = false;\nif (seqStepDone) {\n  seqStepDone = false;\n  seqStep = (seqStep + 1) % 4;\n}\nswitch (seqStep) { case 0: ... break; }`,
    python: `seq_step = 0\nseq_step_done = False\nif seq_step_done:\n    seq_step_done = False\n    seq_step = (seq_step + 1) % 4`,
    antiPattern: {
      cppBad: `step0(); delay(1000); step1(); delay(1000);`,
      cppGood: `if (seqStepDone) { seqStep = (seqStep + 1) % 4; }`,
      pyBad: `step_0(); time.sleep(1); step_1()`,
      pyGood: `if seq_step_done:\n    seq_step = (seq_step + 1) % 4`
    }
  },
  timer: {
    cpp: `const uint16_t TICK_INTERVAL_MS = 250;\nunsigned long lastTickTime = 0;\n\nif (millis() - lastTickTime >= TICK_INTERVAL_MS) {\n  lastTickTime = millis();\n  // periodic action\n}`,
    python: `TICK_INTERVAL_MS = 250\nlast_tick_ms = time.ticks_ms()\n\nnow = time.ticks_ms()\nif time.ticks_diff(now, last_tick_ms) >= TICK_INTERVAL_MS:\n    last_tick_ms = now`,
    antiPattern: {
      cppBad: `delay(250); // freezes buttons & sensors!`,
      cppGood: `if (millis() - lastTickTime >= 250) { ... }`,
      pyBad: `time.sleep_ms(250)  # freezes loop & IRQ flags`,
      pyGood: `if time.ticks_diff(now, last_tick_ms) >= 250:`
    }
  },
  oneshot: {
    cpp: `const uint16_t TIMEOUT_DURATION_MS = 2500;\nunsigned long timeoutStartTime = 0;\nbool timeoutActive = true;\n\nif (timeoutActive && millis() - timeoutStartTime >= TIMEOUT_DURATION_MS) {\n  timeoutActive = false;\n}`,
    python: `TIMEOUT_DURATION_MS = 2500\ntimeout_start_ms = time.ticks_ms()\ntimeout_active = True\n\nif timeout_active and time.ticks_diff(now, timeout_start_ms) >= TIMEOUT_DURATION_MS:\n    timeout_active = False`,
    antiPattern: {
      cppBad: `delay(2500); // blocks entire boot or alarm`,
      cppGood: `if (timeoutActive && millis() - start >= 2500) { ... }`,
      pyBad: `time.sleep_ms(2500)  # blocks all inputs`,
      pyGood: `if timeout_active and time.ticks_diff(now, start) >= 2500:`
    }
  },
  pin_interrupt: {
    cpp: `volatile bool irqFlag = false;\nvoid onIrq() { irqFlag = true; }\n\n// In setup():\nattachInterrupt(digitalPinToInterrupt(2), onIrq, FALLING);\n// In loop():\nif (irqFlag) { irqFlag = false; /* handle */ }`,
    python: `irq_flag = False\ndef on_irq(_pin):\n    global irq_flag\n    irq_flag = True\n\nirq_pin.irq(trigger=Pin.IRQ_FALLING, handler=on_irq)`,
    antiPattern: {
      cppBad: `void onIrq() { Serial.println("Hit"); } // hangs!`,
      cppGood: `void onIrq() { irqFlag = true; } // fast & safe`,
      pyBad: `def on_irq(_p): print("Hit")  # heap alloc in IRQ!`,
      pyGood: `def on_irq(_p):\n    global irq_flag; irq_flag = True`
    }
  },
  char_parser: {
    cpp: `if (Serial.available()) {\n  char cmd = Serial.read();\n  switch (cmd) {\n    case 'S': /* start */ break;\n    case 'X': /* stop  */ break;\n  }\n}`,
    python: `if cmd == 'S':\n    pass  # start\nelif cmd == 'X':\n    pass  # stop`,
    antiPattern: {
      cppBad: `String s = Serial.readString(); // blocks 1s + heap`,
      cppGood: `if (Serial.available()) { char cmd = Serial.read(); }`,
      pyBad: `line = input()  # blocks REPL forever`,
      pyGood: `if cmd == 'S': ...  # non-blocking 1-char dispatch`
    }
  },
  line_parser: {
    cpp: `#define RX_LINE_BUF_SIZE 32\nchar rxLineBuf[RX_LINE_BUF_SIZE];\nuint8_t rxLineIdx = 0;\n// Append chars until '\\n', guard < SIZE-1, then '\\0'`,
    python: `RX_LINE_BUF_SIZE = 32\nrx_line_buf = bytearray(RX_LINE_BUF_SIZE)\nrx_line_idx = 0\n# Fill fixed bytearray up to RX_LINE_BUF_SIZE`,
    antiPattern: {
      cppBad: `String msg; msg += c; // fragments AVR SRAM!`,
      cppGood: `if (rxIdx < RX_SIZE - 1) rxBuf[rxIdx++] = c;`,
      pyBad: `buf += chunk  # unbounded growth on noisy UART`,
      pyGood: `if rx_idx < RX_LINE_BUF_SIZE: rx_buf[rx_idx] = b`
    }
  },
  data_struct: {
    cpp: `struct SensorData {\n  unsigned long timestampMs;\n  int16_t rawValue;\n  bool valid;\n};\nvoid process(const SensorData* d);`,
    python: `class SensorData:\n    __slots__ = ("timestamp_ms", "raw_value", "valid")\n    def __init__(self, timestamp_ms=0, raw_value=0, valid=False):\n        self.timestamp_ms = timestamp_ms`,
    antiPattern: {
      cppBad: `unsigned long ts1, ts2; int16_t v1, v2; bool ok1, ok2;`,
      cppGood: `struct SensorData { unsigned long ts; int16_t val; bool ok; };`,
      pyBad: `rec = {"ts": 0, "val": 0}  # dynamic dict per sample`,
      pyGood: `class SensorData:\n    __slots__ = ("timestamp_ms", "raw_value", "valid")`
    },
    hasPythonMemoryNote: true
  },
  ring_buffer: {
    cpp: `#define RX_RING_CAP 8\nint16_t buf[RX_RING_CAP];\nuint8_t head = 0, tail = 0, count = 0;\n// head = (head + 1) % RX_RING_CAP;`,
    python: `RX_RING_CAP = 8\nbuf = [0] * RX_RING_CAP\nhead = tail = count = 0\n# head = (head + 1) % RX_RING_CAP`,
    antiPattern: {
      cppBad: `for (i = 0; i < n-1; i++) buf[i] = buf[i+1]; // O(N) shift`,
      cppGood: `tail = (tail + 1) % CAP; // O(1) wrap-around`,
      pyBad: `queue.pop(0)  # shifts whole list + allocates`,
      pyGood: `tail = (tail + 1) % CAP  # O(1) fixed list`
    },
    hasPythonMemoryNote: true
  },
  lookup_table: {
    cpp: `const uint8_t CURVE_LUT[] = { 0, 16, 64, 144, 255 };\nuint8_t getLut(uint8_t idx) {\n  if (idx >= 5) idx = 4;\n  return CURVE_LUT[idx];\n}`,
    python: `CURVE_LUT = (0, 16, 64, 144, 255)\ndef get_lut(index):\n    return CURVE_LUT[max(0, min(len(CURVE_LUT) - 1, index))]`,
    antiPattern: {
      cppBad: `uint8_t y = pow(x / 4.0, 2.2) * 255; // slow float`,
      cppGood: `uint8_t y = CURVE_LUT[idx]; // O(1) table read`,
      pyBad: `y = int((x / 4.0) ** 2.2 * 255)  # repeated float math`,
      pyGood: `y = CURVE_LUT[idx]  # immutable tuple O(1)`
    },
    hasPythonMemoryNote: true
  }
} as const satisfies Record<string, PatternGuideSnippet>;
