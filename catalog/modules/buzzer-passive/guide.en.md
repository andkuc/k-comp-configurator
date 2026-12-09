---
docQuality: reviewed
friendlyName: Passive Buzzer
subtitle: PWM Tone & Melody Piezo Transducer
maxReason: Up to 2 passive buzzers (note ATmega328P tone() uses Timer2 for one frequency at a time).
howToConnect: Connect SIG (+) to a PWM/digital pin and GND (−) to ground.
summary: Passive piezo transducer that plays arbitrary frequencies and melodies driven by a square wave (tone / PWM).
ideas:
  - Alarm siren
  - Parking distance beep
  - Retro game melody
flowDir: out
flow:
  - MCU Timer / PWM
  - Square Wave (Hz)
  - Piezo Disc
  - Acoustic Tone
flowNote: Connect SIG to a PWM/digital pin and drive with tone(pin, freqHz, durationMs) or MicroPython PWM.
hardwarePitfalls:
  - tip: Passive buzzers require a square-wave frequency (tone() / PWM) to produce sound; DC HIGH alone will not beep.
  - tip: Do not confuse with an active buzzer (which has a built-in oscillator and plays only one fixed pitch).
  - tip: On ATmega328P, tone() uses Timer2 — avoid simultaneous Timer2 PWM on D3/D11.
---

A passive piezo buzzer contains a piezoelectric ceramic disc that flexes mechanically whenever an alternating voltage is applied. Unlike an active buzzer, it has no internal oscillator — the MCU controls pitch directly by varying the PWM/tone() square-wave frequency.
