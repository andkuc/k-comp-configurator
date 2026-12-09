---
docQuality: reviewed
friendlyName: ECG Heart Signal Sensor
subtitle: Single-Lead Electrocardiogram AFE
maxReason: Single ECG front-end using 1 analog + 2 digital pins and strict 3.3V supply.
shortWarn: 3.3V ONLY (5V destroys IC)! Run laptop on battery when wearing electrodes.
protoNote: Seat in the red Prototyping Area to keep the 3.3V wiring and electrode jack stable.
howToConnect: STRICTLY connect 3.3V → K-Comp 3.3V (NEVER 5V!), GND→GND, OUTPUT→A3, and LO+/LO− to two digital pins (e.g. D7/D6) to detect if an electrode falls off.
summary: Measures the tiny electrical signals from your heart (electrocardiogram / ECG) through sticky gel electrodes, just like a hospital heart monitor!
ideas:
  - Live ECG graph on the Serial Plotter
  - Real-time heart monitor on OLED
  - Lead-off warning alarm
flowDir: in
flow:
  - Heart Bio-Signal (~1 mV)
  - 3 Gel Electrodes
  - AD8232 Amp + Filter
  - Analog OUT + LO+/LO−
  - K-Comp ADC + Digital
flowNote: "Analog + 2 Digital inputs: strictly 3.3V! OUTPUT → analog pin; LO+ / LO− → digital pins for lead-off detection."
hardwarePitfalls:
  - critical: "CRITICAL HARDWARE FIX: Power AD8232 strictly from 3.3V — connecting 5V permanently destroys the IC!"
  - critical: "SAFETY: When wearing ECG electrodes, run laptop on BATTERY ONLY (unplugged from AC mains) for electrical isolation."
  - critical: "DANGER: 5V instantly destroys the AD8232 chip — always double-check 3.3V!"
  - critical: "SAFETY: Always unplug your laptop from the wall charger (run on BATTERY ONLY) while wearing ECG electrodes!"
  - tip: Sit still during measurement — flexing arm or chest muscles generates strong EMG noise that masks the ECG heartbeat wave.
---

Every heartbeat triggers tiny bio-electrical waves (~1 mV) across your skin — far too weak and noisy for a microcontroller to measure directly. The AD8232 is a specialized instrumentation amplifier powered strictly at 3.3V. Using three adhesive gel electrodes (RA, LA, RL), it amplifies the tiny voltage difference between left and right sides while canceling 50 Hz room-hum interference and outputs a clean 0–3.3V analog ECG waveform on OUTPUT. Two digital pins (LO+ / LO−) flag loose electrodes.
