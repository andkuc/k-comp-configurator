---
docQuality: reviewed
friendlyName: Vibration Motor
subtitle: 9000 RPM Coin Haptic Module (MOSFET)
maxReason: Up to 2 motors (e.g. left/right feedback) on PWM pins within safe current draw.
howToConnect: Connect VCC→5V, GND→GND, and IN → any PWM pin (~D9, ~D3, ~D5, ~D6, ~D10, or ~D11).
summary: The Vibration Module is a tiny DC motor with an unbalanced weight attached to its shaft. When the motor spins, the uneven weight causes the entire module to violently shake. It is exactly the same hardware used inside video game controllers and smartphones for haptic feedback.
ideas:
  - Silent wearable timer / alarm
  - Left/right turn haptic navigator (use 2!)
  - Game hit / collision feedback
flowDir: out
flow:
  - MCU
  - PWM Control Signal (Digital Pin)
  - Breakout Board (Transistor)
  - 5V Motor Power
  - Vibration Motor
flowNote: Switching 5V ON/OFF via PWM controls the eccentric motor's speed through the onboard transistor floodgate.
hardwarePitfalls:
  - warning: PWM values below ~80–100 may only hum because torque is too low to overcome the unbalanced weight's static friction.
  - critical: Never wire a bare DC vibration motor directly to an MCU pin; always use the transistor breakout board to block overcurrent and reverse-voltage spikes.
---

- **The Breakout Board (The Shield):** When the motor spins, it draws large amounts of current, and when it stops, it shoots a spike of reverse voltage. If you plugged a motor directly into the microcontroller, it would instantly fry it. There is a **transistor** on the breakout board that acts as an electronic floodgate, allowing the **MCU** to safely control the current for the motor.
- **PWM (Pulse Width Modulation):** To control the intensity of the vibration, we do not lower the voltage. Instead, we turn the `5V` power ON and OFF hundreds of times per second (`~490–980 Hz`). By changing how wide those ON pulses are, we control the speed of the motor.
