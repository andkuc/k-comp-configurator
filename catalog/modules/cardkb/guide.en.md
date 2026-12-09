---
docQuality: reviewed
friendlyName: Mini QWERTY Keyboard
subtitle: M5Stack Mini I2C Keyboard
maxReason: Fixed I²C address 0x5F.
howToConnect: "Connect the 4 Grove wires to any I²C header (H1–H3): Red=5V, Black=GND, Yellow=SDA, White=SCL."
summary: A thumb-sized full QWERTY keyboard that sends every keypress to your K-Comp over I²C — type messages, passwords, or commands right on the board!
ideas:
  - Mini pocket chat / HC-12 messenger
  - Password vault or quiz game
  - OLED text editor / calculator
flowDir: in
flow:
  - Key Press
  - 50-Key Matrix
  - Onboard MCU (ASCII)
  - I²C (SDA/SCL)
  - K-Comp V2
flowNote: "I²C bus: plugs into H1–H3 via a 4-pin Grove cable; delivers ready-to-use ASCII characters (address 0x5F)."
hardwarePitfalls:
  - warning: "Grove cable colors: Red=5V, Black=GND, Yellow=SDA, White=SCL."
  - tip: Supports Shift and Sym/Fn keys for numbers and punctuation.
  - tip: Very lightweight on RAM (~60 B).
  - tip: Each key press returns 0 when idle — check for a non-zero character in loop() before appending to your text buffer.
---

Wiring 50 individual pushbuttons directly to a microcontroller would require dozens of pins. The CardKB solves this with a dedicated onboard ATmega8A keyboard controller scanning a compact row-and-column switch matrix. Whenever you press a key (including Shift or Sym/Fn combinations), the onboard chip debounces the contact, translates the key into its exact ASCII byte, and holds it ready until K-Comp reads it cleanly over the 2-wire I²C bus.
