---
docQuality: reviewed
friendlyName: LED Indicator
subtitle: 5mm Status LED, series resistor not included
maxReason: Up to 4 external status LEDs (stay well within per-pin and total GPIO current limits).
shortWarn: The LED needs a series resistor of its own (220Ω–330Ω); it is not part of this component.
howToConnect: Connect SIG+ (long leg) to any digital or PWM GPIO pin and GND (short leg) to ground. Put a 220Ω–330Ω resistor in series, in either of the two legs.
summary: Single 5 mm indicator LED for binary ON/OFF or PWM dimming.
ideas:
  - Traffic light
  - Status indicator
  - PWM breathing light
flowDir: out
flow:
  - GPIO / PWM Pin
  - 220 Ω Resistor
  - 5 mm LED
  - GND
flowNote: Use digitalWrite() for ON/OFF or PWM (analogWrite / LEDC) for smooth brightness control.
hardwarePitfalls:
  - warning: Always use a 220Ω–330Ω series resistor to limit LED current to ~10–15 mA and protect the GPIO pin.
  - tip: Long leg = Anode (+), flat rim / short leg = Cathode (− to GND).
  - tip: Never wire a bare LED directly to a GPIO pin without a series resistor.
---

A Light-Emitting Diode conducts current in one direction once the forward voltage (~1.8–2.1 V for red) is exceeded. Because its internal resistance drops sharply above threshold, a series resistor (220 Ω–330 Ω) is mandatory to limit current to ~10–15 mA and protect both the LED and the MCU output driver.
