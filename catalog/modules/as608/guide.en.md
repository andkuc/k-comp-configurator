---
docQuality: reviewed
friendlyName: Fingerprint Scanner
subtitle: Optical Biometric Fingerprint Scanner
maxReason: Uses SoftwareSerial UART (only one active listener supported cleanly on AVR).
howToConnect: Connect V+→3.3V (never 5V) and GND→GND, then cross TX → K-Comp RX and RX → K-Comp TX. The sensor RX pin also tolerates only 3.3V, so on a 5V board such as K-Comp V2 put a voltage divider (e.g. 1.5kΩ / 3kΩ) into that line or use the 3.3V wireless slot.
summary: The AS608 is a biometric optical scanner. It has an internal Digital Signal Processor (DSP) that analyzes a fingerprint, converts that geometry into a 512-byte mathematical model, and stores it in its own onboard flash memory.
ideas:
  - Biometric treasure box or locker
  - Secret login unlock for PC (with CH9329)
  - Multi-user access alarm
flowDir: in
flow:
  - LED Flash
  - Image Capture
  - DSP Math
  - UART Packets
  - MCU
flowNote: The onboard DSP converts the fingerprint into a 512-byte template stored in sensor flash.
hardwarePitfalls:
  - critical: The AS608 silicon operates strictly at 3.3V; plugging VCC or UART pins into 5V will instantly destroy the sensor.
  - critical: "Serial communication is crossed: connect MCU RX to sensor TX and MCU TX to sensor RX on the 3.3V Expansion Slot."
  - warning: During LED illumination and DSP matching, the module draws up to ~120 mA peak.
---

The module operates using Serial communication. When instructed, a bright LED illuminates the glass prism. The internal processor captures the image, mathematically maps the minutiae (ridge endings and bifurcations), and compares it against its internal database.

- **The Power Supply:** The raw silicon chip operates strictly at **3.3V**, meaning if you plug `VCC` into a `5V` source, the chip will instantly fry.
- **Current Draw:** When the LED flashes and the onboard processor crunches the math, the sensor pulls up to `~120 mA`.
