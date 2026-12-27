---
docQuality: reviewed
friendlyName: 433 MHz Radio Receiver (in progress)
subtitle: MX-RM-5V ASK RF Receiver, not supported yet
maxReason: "In progress: one receiver per design."
shortWarn: "In progress: there is no library for this module yet, so the sketch cannot receive anything. The wiring and the Shield are already right."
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
  - MCU (library in progress)
flowNote: "Digital input (one-way): connect DATA to any free digital pin; both center DATA pins on the board are electrically identical."
hardwarePitfalls:
  - critical: "In progress: there is no library for this module yet. The sketch only sets up the DATA pin and receives nothing."
  - tip: Solder a 17.3 cm straight wire to the ANT pad for clean 433.92 MHz reception.
  - tip: Keep the receiver away from motors or OLED wiring if range drops — switching electronics can emit 433 MHz interference.
---

This 433.92 MHz ASK/OOK receiver listens continuously for amplitude-modulated radio bursts from a 433 MHz transmitter. Its tuned LC coil and amplifier detect the 433 MHz carrier wave picked up by the antenna and convert carrier presence into digital HIGH/LOW pulses on the DATA pin. Because ambient radio noise creates constant random toggles when no transmitter is sending, a library has to wait for a valid preamble and checksum before it delivers a message. This library does not exist in the configurator yet.
