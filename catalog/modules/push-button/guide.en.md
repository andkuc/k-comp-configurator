---
docQuality: reviewed
friendlyName: Push-Button
subtitle: Momentary Tactile Switch (INPUT_PULLUP)
maxReason: Up to 4 external tactile buttons using internal pull-up resistors.
howToConnect: Connect SIG to any digital GPIO pin (configured with INPUT_PULLUP) and GND to ground. Use two legs on the same side of the button, because legs that face each other are always connected inside.
summary: Momentary tactile switch that closes to GND when pressed; uses the MCU internal pull-up resistor.
ideas:
  - Mode selector
  - Reaction game
  - Emergency stop
flowDir: in
flow:
  - Finger Press
  - Contact to GND
  - Internal Pull-Up
  - GPIO Input
flowNote: "Active-LOW logic with INPUT_PULLUP: pressed == LOW. Always debounce mechanical contacts (~20 ms)."
hardwarePitfalls:
  - warning: "Wired to GND with INPUT_PULLUP: button reads LOW when pressed and HIGH when released — debounce 20 ms in code."
  - tip: Mechanical contacts bounce for 5–20 ms — combine with the Debounce structure pattern for clean edge detection.
  - tip: Use the non-blocking Debounce structure pattern so button checks never freeze your loop().
---

A tactile switch bridges two metal contacts when pressed. Wiring the switch between a GPIO pin and GND while enabling the MCU's internal pull-up resistor (INPUT_PULLUP) avoids floating inputs: the pin reads HIGH at rest and cleanly drops to LOW while pressed.
