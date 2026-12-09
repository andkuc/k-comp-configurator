---
docQuality: reviewed
friendlyName: Angle Servo Motor (0–180°)
subtitle: Positional Micro Servo (0°–180°)
maxReason: Up to 3 servos fit comfortably within K-Comp PWM pins and USB 5V power limits.
howToConnect: Orange wire → any PWM pin (~D9, ~D3, ~D5, ~D6, ~D10, or ~D11), Red → 5V, Brown → GND. If you use ~D9, DIP switch S1-6 (Buzzer) switches OFF.
summary: The SG90 Micro Servo is a small, lightweight motor used to create precise movements. Unlike a standard DC motor that spins freely, a servo can be told exactly where to point or how fast to spin. They are used for everything from robotic arms to driving wheels.
ideas:
  - Robotic arm / pan-tilt head (2–3 servos)
  - Automatic barrier gate or candy dispenser
  - Analog gauge needle pointer
flowDir: out
flow:
  - MCU
  - Orange Signal Wire
  - Internal Servo Controller
  - DC Motor & Gearbox
  - Physical Rotation
flowNote: Pulse duration (544–2400 µs every 20 ms) tells the servo what angle to hold or speed to rotate at.
hardwarePitfalls:
  - critical: Stalled or multiple SG90 servos draw 500–700 mA peaks and can reset the MCU on USB power; use an external 5V supply with shared GND.
  - warning: Forcing the arm past its 0°/180° mechanical stops damages the plastic gears.
---

### ⚡ Electrical Explanation

Servos are controlled by sending a specific electrical pulse to them every `20ms` (`50 Hz`), similar in idea to a **PWM signal**.

- **Wires:** The servo usually has three wires: **Brown (GND/0V)**, **Red (Power/5V)**, and **Orange (Control Signal)**.
- **Signal:** The **MCU** sends pulses through the orange wire (`544–2400 µs`). The duration (width) of this pulse tells the servo what angle to hold or what speed to rotate at.

### 🔄 Two Types of Servos

The library supports two distinct behaviors:

1. **Standard Positional (`180°`):** Moves to a specific angle between `0°` and `180°` and holds that position. Used for joints, latches, or steering.
2. **Continuous Rotation (`360°`):** Spins continuously like a wheel. You control the **speed** and **direction**, not the position.
