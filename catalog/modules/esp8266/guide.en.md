---
docQuality: reviewed
friendlyName: Wi-Fi Module
subtitle: Onboard Slot 2.4GHz WiFi Module
maxReason: Plugs directly into the single onboard 2×4 Wireless Slot (cannot share with HC-05).
shortWarn: Uses onboard wireless slot (S1-7 & S1-8 ON → reserves D6/D7).
howToConnect: Plug straight into the 2×4 ESP8266 socket on the K-Comp PCB (3.3V regulated automatically). Keep DIP switches S1-7 and S1-8 ON.
summary: The ESP8266 (ESP-01) is a tiny, low-cost WiFi co-processor that connects your microcontroller to a 2.4 GHz wireless network and the Internet. Instead of writing low-level TCP/IP networking code yourself, your MCU talks to the ESP8266 over a simple serial link and asks it to fetch web pages, call APIs, or send sensor readings to the cloud.
ideas:
  - Wi-Fi classroom temperature web page
  - IoT notification button
  - Browser-controlled servo or LED
flowDir: bi
flow:
  - WiFi Router & Internet
  - 2.4 GHz Radio
  - ESP8266 (AT Firmware)
  - UART (9600 Baud)
  - MCU
flowNote: Text-based AT commands travel over UART to connect to 2.4 GHz WiFi and exchange TCP/HTTP/HTTPS data.
hardwarePitfalls:
  - critical: The ESP8266 is strictly a 3.3V chip (5V on VCC destroys it) and draws 250–300 mA bursts during WiFi transmission.
  - critical: Factory ESP-01 modules ship at 115200 baud, too fast for AVR SoftwareSerial RX; lower permanently to 9600 baud first.
  - warning: Supports 2.4 GHz WiFi only (no 5 GHz). On K-Comp V2, switch DIP S1-7 and S1-8 ON to route D7 (RX) and D6 (TX).
---

The ESP-01 module comes pre-flashed with **AT Command Firmware** (like a classic modem).

- **AT Commands:** Your **MCU** sends short text commands such as `AT+CWJAP` (join WiFi) or `AT+CIPSTART` (open TCP/SSL socket) over UART, and the ESP8266 handles all `2.4 GHz` radio, WiFi encryption, DNS lookup, and TLS/SSL handshakes internally.
- **Strict `3.3V` Power:** Unlike `5V` logic modules, the ESP8266 runs at `3.3V` and draws short `250–300 mA` current spikes whenever its radio transmits.
- **`9600` Baud for AVR:** Factory modules default to `115200` baud, which is too fast for software UART reception on an ATmega328P. Once reconfigured to `9600` baud, communication becomes rock-solid.
