---
docQuality: reviewed
friendlyName: Bluetooth Module
subtitle: Onboard Slot Bluetooth 2.0 Serial
maxReason: Plugs directly into the single onboard Wireless Slot (cannot share with ESP-8266).
shortWarn: Uses onboard wireless slot (S1-7 & S1-8 ON → reserves D6/D7).
howToConnect: Plug directly into the dedicated HC-05 onboard header on the K-Comp PCB — no jumper wires needed! Make sure DIP switches S1-7 and S1-8 are ON.
summary: Adds classic Bluetooth serial communication so you can send commands from an Android smartphone app to your K-Comp or stream sensor readings to your phone.
ideas:
  - Smartphone-controlled robot car
  - Wireless sensor dashboard on your phone
  - Bluetooth mood-lamp / buzzer controller
flowDir: bi
flow:
  - K-Comp V2
  - Slot D6/D7 (S1-7,8)
  - HC-05 Bluetooth Chip
  - 2.4 GHz Radio
  - Smartphone / PC
flowNote: "Onboard Wireless Slot (bidirectional): no jumper wires required — simply flip DIP S1-7 and S1-8 ON."
hardwarePitfalls:
  - warning: Plug directly into the onboard HC-05 BT header! DIP S1-7 & S1-8 must be ON (reserves D6 & D7). Cannot be used simultaneously with ESP-8266.
  - warning: Uses D6 and D7 internally via S1-7 & S1-8.
  - tip: Cannot be plugged in at the same time as the ESP-8266 Wi-Fi module.
  - tip: Default Bluetooth PIN is usually 1234 or 0000.
  - tip: If typed messages from a phone app are ignored, enable "CR+LF" (newline) in the Bluetooth terminal app settings.
---

The HC-05 is a classic 2.4 GHz Bluetooth Serial Port Profile (SPP) wireless bridge. Internally, its radio transceiver converts standard 9600-baud UART text bytes from K-Comp into frequency-hopping Bluetooth packets paired with a smartphone or laptop, and reverses the process for incoming commands. Plugging it straight into the dedicated K-Comp onboard Bluetooth slot connects power and routes TX/RX cleanly to pins D6 and D7 via DIP switches S1-7 and S1-8.
