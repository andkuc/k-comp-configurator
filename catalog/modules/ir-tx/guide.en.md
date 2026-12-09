---
docQuality: reviewed
friendlyName: Infrared Remote Transmitter
subtitle: 38kHz Infrared Emitter LED
maxReason: Uses hardware Timer2 carrier generation with a single transmitter instance.
howToConnect: Connect VCC→5V, GND→GND, and DAT → a PWM pin (~D3 recommended).
summary: The Infrared Transmitter is a specialized IR LED (940 nm wavelength) that turns your microcontroller into a programmable universal remote control. Instead of shining visible light, it sends rapid invisible pulses to control TVs, projectors, or another MCU equipped with an IR receiver.
ideas:
  - Universal classroom projector remote
  - Infrared laser-tag blaster (with IR Receiver)
  - Two-board IR secret message sender
flowDir: out
flow:
  - MCU
  - Bit-Banged 38/40 kHz Signal
  - IR LED (940 nm)
  - Target Device (TV / Receiver)
flowNote: Bit-banged micros()/delayMicroseconds() pulses modulate a 38 kHz or 40 kHz carrier with zero hardware timer conflicts.
hardwarePitfalls:
  - tip: 940 nm infrared light is invisible to human eyes; check with a smartphone camera to see the IR LED flash pale purple.
  - warning: Always wire a series resistor (e.g. 100 Ω) or use a transistor-buffered IR transmitter module; direct GPIO drive limits range to ~1–2 m.
---

To prevent sunlight and room lamps from triggering your TV, every remote protocol hides its binary data inside a high-frequency carrier wave:

- **Modulated Carrier (`38 kHz` / `40 kHz`):** During a "mark" burst, the **MCU** toggles the IR LED on and off `38,000` times per second (for NEC, Samsung, and Acer) or `40,000` times per second (for Sony SIRC). During a "space", the LED stays off.
- **Timer-Free Bit-Banging:** Unlike classic IR libraries that hijack `Timer2` and break PWM or buzzers, this driver generates the carrier purely with `micros()` and `delayMicroseconds()`. You can wire the IR LED to **any digital output pin**.
- **Protocol Differences:** NEC/Acer use a `9 ms` start pulse, Samsung uses `4.5 ms`, and Sony sends `12-bit` frames `3` times in a row at `40 kHz`.
