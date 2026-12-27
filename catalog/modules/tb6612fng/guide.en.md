---
docQuality: reviewed
friendlyName: Dual Motor Driver Shield
subtitle: I2C Dual DC Motor Driver Shield
maxReason: Supports up to 2 shields (0x30 + 0x2F via AD0 solder bridge) for 4WD robots.
shortWarn: "3.3V logic + RST→RESET. External 4.5–13.5V battery on VM. (2nd shield: bridge AD0 → 0x2F)"
howToConnect: Wire 3V3 → K-Comp 3.3V (NOT 5V!), RST → K-Comp RESET, and GND/D1(SCL)/D2(SDA) to an I²C header. Power the motors via a battery of their own (4.5–13.5V, for TT motors at most 6V) on the VM/GND screw terminals.
summary: The I²C Dual Motor Driver Shield (HW-648 V1.0.1) lets you control up to two DC motors (four motors by chaining two shields). You can set each motor's speed, spin direction, braking mode, and timed or angle-based movements with simple commands.
ideas:
  - 2WD or 4WD autonomous robot car
  - Remote-controlled rover
  - Motorized mini conveyor belt
flowDir: out
flow:
  - MCU
  - I2C Bus (0x30)
  - STM32 Translator
  - TB6612FNG H-Bridges
  - External Power (VM)
  - Motors A & B
flowNote: The onboard STM32 decodes I2C packets and drives the dual TB6612FNG H-bridges using external VM power.
hardwarePitfalls:
  - critical: Never power VM from the MCU 5V pin; motor startup spikes reset the board. Always use a battery of their own or a bench supply with 4.5–13.5 V and common GND. Above 15 V the driver breaks.
  - critical: Logic supply (+3V3) must be 3.3V only — never connect 5V or VM to the 3V3 pin.
  - warning: A blocked TT motor draws about 1.5 A at 6 V, but the driver carries only 1.2 A for long. Switch the motor off as soon as the robot is stuck.
  - warning: On the back of the shield, ensure the middle STBY pad is bridged to I2C and the RST solder jumper is bridged.
---

A microcontroller pin can only deliver small currents — far too little to spin a motor. This shield solves that problem with two chips working together:

- **The I²C Translator (STM32 Chip):** A small microcontroller sits on the shield. It listens to I²C commands from the **MCU** and generates direction and speed signals locally.
- **The Dual H-Bridge (TB6612FNG):** Inside this driver chip are two H-Bridges (**Channel A** and **Channel B**). The chip reverses polarity to spin forward (clockwise) or backward (counterclockwise) and pulses power rapidly (`PWM`) to control speed.
- **How it handles angle control:** Unlike a servo motor, a DC motor has no angle sensor. The library estimates turns from a calibration (`setMotorTurnCalibration()` or `setMotorRPM()`), runs the motor, and applies the brake automatically inside `updateMotors()` when the time expires.
