---
docQuality: reviewed
friendlyName: NFC / RFID Card Reader
subtitle: 13.56MHz RFID / NFC Reader & Writer
maxReason: Fixed I²C address 0x24 (~16 B RAM with the K-Comp v2 driver).
shortWarn: "Mode DIP on module: SW1=ON, SW2=OFF for I2C."
howToConnect: Set the tiny mode switch on the red PCB to I²C (SW1 = ON, SW2 = OFF), then connect VCC, GND, SDA, and SCL to any K-Comp I²C header (H1–H3).
summary: The PN532 Controller is an NFC (Near Field Communication) reader and writer. It allows you to store and retrieve data—like text, numbers, or unique Serial Numbers (UIDs)—on plastic tags or cards.
ideas:
  - Electronic locker / door access system
  - Classroom attendance scanner
  - NFC-triggered jukebox or game character
flowDir: bi
flow:
  - NFC Tag (Passive)
  - 13.56 MHz Magnetic Field
  - PN532 Antenna & Chip
  - I2C Bus (0x24)
  - MCU
flowNote: The PN532 energizes passive NFC tags via a 13.56 MHz field and exchanges 16-byte slots over I2C.
hardwarePitfalls:
  - critical: Onboard mode DIP switches MUST be set to I2C (Switch 1 = ON, Switch 2 = OFF); otherwise the MCU cannot detect the PN532.
  - critical: Never write to MIFARE Classic Slot 0 (UID) or sector trailers 3, 7, 11, 15, ... — overwriting keys can permanently lock the sector.
---

The module contains a processor and a built-in copper antenna.

- **Magnetic Field:** When powered, it emits a `13.56 MHz` magnetic field.
- **Passive Power:** The tags have no batteries. When a tag enters the field, it harvests energy from the magnetic field, powers up its internal microchip, and responds to the module.
