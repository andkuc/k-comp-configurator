---
docQuality: reviewed
friendlyName: 433 MHz Radio Transmitter
subtitle: FS1000A ASK RF Transmitter
maxReason: RadioHead RH_ASK uses Timer1 with one transmitter instance per board.
shortWarn: Add 17.3 cm wire to ANT pad for range > 1 m.
protoNote: Seat in the red Prototyping Area for clean pin access and upright antenna placement.
howToConnect: Connect VCC→5V, GND→GND, and DATA → any free digital pin (e.g. D12 or D8).
summary: Broadcasts simple wireless radio packets at 433 MHz to a 433 MHz Receiver on another board — works through walls without line-of-sight!
ideas:
  - Wireless doorbell button
  - Remote weather-sensor sender
  - Simple RC car transmitter
flowDir: out
flow:
  - K-Comp V2 (RH_ASK)
  - Digital DATA Pin
  - 433 MHz SAW Oscillator
  - 17.3 cm Wire Antenna
  - 433 MHz Radio Waves
flowNote: "Digital output (one-way): wire DATA to any free digital pin; attach a 17.3 cm straight wire antenna for good range."
hardwarePitfalls:
  - tip: Solder a 17.3 cm straight wire to the ANT pad for reliable range beyond 1 m.
  - tip: Attach a 17.3 cm straight wire to the ANT pad — without an antenna, range is under 1 meter!
  - tip: "One-way only: pair with a 433 MHz Receiver on another K-Comp."
  - tip: Keep packets short (e.g., 1–16 bytes) and note that RH_ASK uses Timer1 internally (avoid pairing with SG90 servos on the same board).
---

This compact FS1000A module is a 433.92 MHz ASK/OOK (Amplitude Shift Keying / On-Off Keying) radio transmitter built around a SAW resonator oscillator. Whenever K-Comp drives the DATA pin HIGH, the transmitter broadcasts a 433 MHz radio carrier through its antenna; when DATA is LOW, the carrier turns off. The RadioHead (RH_ASK) library encodes your bytes with balanced bit timing and a checksum so a companion 433 MHz receiver can recover short packets reliably.
