---
docQuality: reviewed
friendlyName: 433 MHz Radio Receiver
subtitle: MX-RM-5V ASK RF Receiver
maxReason: RadioHead RH_ASK uses Timer1 with one receiver instance per board.
shortWarn: Add 17.3 cm wire to ANT pad for clean reception.
protoNote: Seat in the red Prototyping Area for clean pin access and antenna stability.
howToConnect: Connect VCC→5V, GND→GND, and DATA → any free digital pin (e.g. D2 or D8).
summary: Listens for 433 MHz wireless packets sent by a 433 MHz Transmitter on another K-Comp or simple RF keyfob.
ideas:
  - Wireless alarm receiver with OLED + buzzer
  - Remote garage/gate servo opener
  - Indoor display for outdoor sensor
flowDir: in
flow:
  - 433 MHz Radio Waves
  - 17.3 cm Antenna
  - RF Receiver + Amp
  - Digital DATA Pin
  - K-Comp V2 (RH_ASK)
flowNote: "Digital input (one-way): connect DATA to any free digital pin; both center DATA pins on the board are electrically identical."
hardwarePitfalls:
  - tip: Solder a 17.3 cm straight wire to the ANT pad for clean 433.92 MHz reception.
  - tip: Solder a 17.3 cm straight wire to the ANT pad for clean reception.
  - warning: Uses Timer1 (avoid combining with Servo on the same board if timing jitters).
  - tip: Keep the receiver away from motors or OLED wiring if range drops — switching electronics can emit 433 MHz interference.
---

This 433.92 MHz ASK/OOK receiver listens continuously for amplitude-modulated radio bursts from a 433 MHz transmitter. Its tuned LC coil and amplifier detect the 433 MHz carrier wave picked up by the antenna and convert carrier presence into digital HIGH/LOW pulses on the DATA pin. Because ambient radio noise creates constant random toggles when no transmitter is sending, the RH_ASK library watches continuously for a valid preamble and checksum before delivering a verified message.
