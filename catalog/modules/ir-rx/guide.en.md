---
docQuality: reviewed
friendlyName: Infrared Remote Receiver
subtitle: 38kHz Infrared Demodulator (NEC)
maxReason: Uses a hardware interrupt (D2 or ~D3) with a single background ISR decoder.
howToConnect: Connect VCC→5V, GND→GND, and OUT strictly to hardware interrupt pin D2 (INT0) or ~D3 (INT1).
summary: The 21-button remote is a classic wireless controller that sends commands via invisible infrared (IR) light. The IR receiver module acts as the "eye" for the MCU, detecting these rapid flashes of light and translating them into actionable digital commands.
ideas:
  - Remote-controlled robot or servo
  - Wireless menu navigation on OLED
  - Classroom quiz buzzer remote
flowDir: in
flow:
  - IR Light (38 kHz)
  - IR Receiver
  - Hardware Interrupt (D2/D3)
  - MCU
flowNote: Demodulated 38 kHz NEC pulses trigger falling-edge hardware interrupts so commands are decoded in the background.
hardwarePitfalls:
  - critical: External hardware interrupts on ATmega328P exist ONLY on Digital Pins D2 (INT0) and D3 (INT1); other pins will not trigger decoding.
  - warning: On K-Comp V2, D3 is shared with the onboard Start button when DIP S1-4 is ON — use D2 or switch DIP S1-4 OFF.
---

The system uses the standard **NEC Protocol** to communicate.

- **Carrier Wave (`38 kHz`):** To prevent the receiver from being confused by sunlight or room lamps, the remote flashes its IR LED extremely fast (`38,000` times per second). The receiver is specifically tuned to only "see" this frequency.
- **Pulse Distance Encoding:** The remote transmits data by waiting. A short gap between flashes (`~1.1 ms`) represents `0`. A long gap (`~2.2 ms`) represents `1`.
- **Background Interrupts:** The receiver sends these pulses to a specific hardware pin on the microcontroller that can trigger an "interrupt", pausing briefly to record the data without freezing the main loop (and without claiming any hardware timer).
