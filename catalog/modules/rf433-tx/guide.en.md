---
docQuality: reviewed
friendlyName: 433 MHz Radio Transmitter (in progress)
subtitle: FS1000A ASK RF Transmitter, not supported yet
maxReason: "In progress: one transmitter per design."
shortWarn: "In progress: there is no library for this module yet, so the sketch cannot send anything. The wiring and the Shield are already right."
protoNote: Seat in the red Prototyping Area for clean pin access and upright antenna placement.
howToConnect: Connect VCC→5V, GND→GND, and DATA → any free digital pin (e.g. D12 or D8).
summary: Broadcasts simple wireless radio packets at 433 MHz to a 433 MHz Receiver on another board — works through walls without line-of-sight!
ideas:
  - Wireless doorbell button
  - Remote weather-sensor sender
  - Simple RC car transmitter
flowDir: out
flow:
  - MCU (library in progress)
  - Digital DATA Pin
  - 433 MHz SAW Oscillator
  - 17.3 cm Wire Antenna
  - 433 MHz Radio Waves
flowNote: "Digital output (one-way): wire DATA to any free digital pin; attach a 17.3 cm straight wire antenna for good range."
hardwarePitfalls:
  - critical: "In progress: there is no library for this module yet. The sketch only sets up the DATA pin and sends nothing."
  - tip: Attach a 17.3 cm straight wire to the ANT pad — without an antenna, range is under 1 meter!
  - tip: "One-way only: pair with a 433 MHz Receiver on another K-Comp."
---

This compact FS1000A module is a 433.92 MHz ASK/OOK (Amplitude Shift Keying / On-Off Keying) radio transmitter built around a SAW resonator oscillator. Whenever K-Comp drives the DATA pin HIGH, the transmitter broadcasts a 433 MHz radio carrier through its antenna; when DATA is LOW, the carrier turns off. A library has to encode the bytes with balanced bit timing and a checksum so that a 433 MHz receiver can recover short packets reliably. This library does not exist in the configurator yet.
