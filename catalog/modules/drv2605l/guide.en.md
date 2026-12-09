---
docQuality: reviewed
friendlyName: Haptic Feedback Driver
subtitle: I2C Haptic Effect Driver + ERM Motor
maxReason: Fixed I²C address 0x5A.
howToConnect: Connect VIN, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). The tiny vibration motor wires connect to the driver’s +/− pads.
summary: The DRV2605L Module is a Hardware Coprocessor. Its job is to manage motor physics. It contains an internal memory (ROM) filled with pre-programmed profiles—such as the exact voltage curve required to simulate a mechanical "click," a "double-bump," or a decaying "heartbeat."
ideas:
  - Game controller with rumble feedback
  - Silent tactile timer / Morse code buzzer
  - Braille / accessibility navigator
flowDir: out
flow:
  - MCU
  - I2C Bus (0x5A)
  - DRV2605L Controller & ROM
  - Amplifier
  - Motor (OUT)
  - Physical Vibration
flowNote: Active overdrive and reverse-polarity braking turn ROM profiles or analog audio (IN pin) into crisp tactile effects.
hardwarePitfalls:
  - critical: In Audio-to-Vibe mode, the analog audio source must share a common GND with the MCU or the motor stays silent.
  - warning: The DRV2605L has a fixed I2C address of 0x5A, so only one module can share an I2C bus without a multiplexer.
---

### ⚡ Electrical Explanation: PWM vs. Active Driving

- **Raw PWM (The Old Way):** Using a basic transistor, the **MCU** manually pulses power (`PWM`). When turned off, the motor's weight slowly coasts to a halt, creating a "mushy" vibration.
- **Active Driving:** The **DRV2605L** replaces the transistor with an active amplifier circuit. To create a crisp "Click", it applies a voltage spike to instantly jerk the motor into motion, followed immediately by reversing the electrical polarity to brake and stop it cleanly.

### 🧠 Core Concept: Read-Only Memory (ROM) Constraints

To use this chip, you configure it into one of three operating modes:

- **ROM-Mode:** The chip plays pre-programmed profiles from memory (ERM Library 1). You can chain multiple effects (like `VIBE_RAMP_UP_SHORT`) back-to-back in up to 8 sequence slots (`0`–`7`).
- **Audio-Mode:** The chip uses an internal filter algorithm to translate an AC-coupled analog audio signal from the `IN` pin into tactile vibration.
- **Realtime-Mode (RTP):** Bypasses the internal memory, allowing you to send raw power levels to manually control custom-length vibrations.
