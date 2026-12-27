---
docQuality: reviewed
friendlyName: Rotating Ultrasonic Radar
subtitle: Panning Ultrasonic Distance Scanner
maxReason: Uses 2 digital pins + 1 PWM pin for a single scanning turret.
howToConnect: Wire HC-SR04 VCC/GND + TRIG/ECHO to digital pins, and the SG90 servo to a PWM pin (~D9) + 5V/GND.
summary: The SG90 Micro Servo is a small, lightweight motor used to create precise movements. Unlike a standard DC motor that spins freely, a servo can be told exactly where to point or how fast to spin. They are used for everything from robotic arms to driving wheels.
ideas:
  - 180° sonar sweep radar on OLED
  - Automatic obstacle-avoiding robot turret
  - Intruder angle tracker
flowDir: out
flow:
  - MCU
  - Orange Signal Wire
  - Internal Servo Controller
  - DC Motor & Gearbox
  - Physical Rotation
flowNote: Pulse duration (544–2400 µs every 20 ms) tells the servo what angle to hold or speed to rotate at.
hardwarePitfalls:
  - critical: A blocked SG90 draws up to 600 mA and can reset the MCU on USB power. A battery of its own helps — 4 AA cells (4.8–6 V) with common GND. From Intermediate on, a button in the module card adds it.
  - critical: Never use more than 4 AA cells (6 V) for the SG90, and never connect their plus to 5V of the board.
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
