---
docQuality: reviewed
sourceHash: d1c8c94e
friendlyName: Përshtatës USB Tastierë & Maus
subtitle: Emulator UART-në-USB Tastierë & Maus
maxReason: Përdor SoftwareSerial UART dhe vepron si një pajisje e vetme USB HID.
howToConnect: "Lidhe 5V→5V, GND→GND dhe KRYQËZO pinat e të dhënave: TX i modulit → RX i K-Comp, RX i modulit → TX i K-Comp. Lidhe anën USB në PC."
summary: Moduli CH9329 është një konvertues serial-në-HID (Human Interface Device). Kur e lidhni në një kompjuter përmes USB-së, kompjuteri mendon se keni lidhur një maus dhe tastierë standarde.
ideas:
  - Kontrollues lojërash PC me anim (me GY-BMI160)
  - Tastierë makro për shkurtore
  - Maus me Joystick për aksesueshmëri
flowDir: out
flow:
  - MCU
  - Të dhëna Seriale (UART)
  - Çipi CH9329
  - Kabllo USB
  - Kompjuteri i Synuar
flowNote: Kornizat UART nga MCU përkthehen nga CH9329 në raporte standarde USB HID të mausit dhe tastierës.
hardwarePitfalls:
  - warning: CH9329 duhet të jetë në Modalitetin 0 (Maus & Tastierë, pa jumper në pinat MODE/CFG) në 9600 baud; nëse ndryshohet në 115200 baud ose modalitet tjetër, i injoron komandat.
  - warning: Lidhni linjat UART kryq midis MCU dhe modulit (MCU RX me CH9329 TX, MCU TX me CH9329 RX) me 5V/GND të përbashkët.
---

- **Simulimi:** Moduli nuk ka taste fizike apo sensor lazer. Në vend të kësaj, ai dëgjon komandat seriale nga **MCU** dhe i përkthen ato në paketa standarde USB HID.
- **Modaliteti „Unbrick“:** Çipi CH9329 ka disa modalitete. Ai duhet të jetë në **Modalitetin 0** (Maus & Tastierë Standarde) për të punuar me këtë bibliotekë.
- **Baud-Rate:** CH9329 duhet të konfigurohet në `9600` baud. Nëse moduli juaj është ndryshuar në `115200` baud, nuk do t'i kuptojë komandat e kësaj biblioteke.
