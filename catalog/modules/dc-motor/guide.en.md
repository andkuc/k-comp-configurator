---
docQuality: reviewed
friendlyName: DC Geared Motor / Wheel
subtitle: TT 1:48 Geared Motor (~200 RPM)
maxReason: Up to 4 motors (2 per TB6612FNG shield × max 2 shields = 4WD robot).
shortWarn: NEVER wire directly to K-Comp! Connect to TB6612FNG A1/A2 or B1/B2.
howToConnect: NEVER wire directly to the K-Comp! Connect the two motor leads ONLY to outputs A1/A2 or B1/B2 on a TB6612FNG Motor Driver Shield.
summary: A classic yellow geared DC motor with high torque for spinning robot wheels or conveyor belts.
ideas:
  - 2WD or 4WD robot car
  - Line-following racer
  - Motorized spinning prize wheel
flowDir: out
flow:
  - K-Comp V2
  - I²C → TB6612FNG
  - External Battery (VM)
  - H-Bridge Polarity/PWM
  - Wheel Rotation
flowNote: "Driver-only actuator: wires exclusively to TB6612FNG motor outputs (A1/A2 or B1/B2), powered by an external battery pack."
hardwarePitfalls:
  - critical: DANGER — DO NOT CONNECT DIRECTLY TO K-COMP PINS! Motor inductive kickback & more than 1 A when it is blocked will destroy the ATmega328P.
  - tip: Connect M+ and M- exclusively to TB6612FNG outputs A1/A2 or B1/B2.
  - tip: Direct connection to ATmega328P pins will permanently damage the microcontroller due to high current & voltage spikes!
  - warning: The TT motor is made for 3–6 V. With 4 AA cells on VM of the driver it gets the right voltage.
  - tip: Add a TB6612FNG Motor Driver Shield first.
  - tip: If a robot wheel spins backwards compared to your code, simply swap its two wires at the TB6612FNG screw terminal.
---

Inside a brushed DC gearmotor, current flowing through copper armature coils inside a permanent-magnet stator generates electromagnetic torque (Lorentz force) that spins the shaft, while plastic reduction gears trade high RPM for usable wheel torque. Reversing current polarity reverses spin direction. Because a blocked or starting TT motor draws about 1.1 A at 3 V and 1.5 A at 6 V, and inductive kickback voltages spike when stopping, a DC motor must never touch ATmega328P pins directly — it always connects through an H-bridge driver like the TB6612FNG.
