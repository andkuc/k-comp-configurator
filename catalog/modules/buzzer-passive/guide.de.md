---
docQuality: reviewed
sourceHash: a68fe3c6
friendlyName: Passiver Buzzer
subtitle: PWM-Ton- & Melodie-Piezo-Schallwandler
maxReason: Bis zu 2 passive Buzzer (ATmega328P tone() nutzt Timer2 für eine Frequenz gleichzeitig).
howToConnect: Verbinde SIG (+) mit einem PWM-/Digital-Pin und GND (−) mit Masse.
summary: Passiver Piezo-Schallwandler für beliebige Frequenzen und Melodien per Rechtecksignal (tone / PWM).
ideas:
  - Alarmsirene
  - Einparkhilfe-Piepton
  - Retro-Spielmelodie
flowDir: out
flow:
  - MCU-Timer / PWM
  - Rechtecksignal (Hz)
  - Piezoscheibe
  - Akustischer Ton
flowNote: SIG an einen PWM-/Digital-Pin anschließen und mit tone(pin, freqHz, durationMs) bzw. PWM ansteuern.
hardwarePitfalls:
  - tip: Passive Buzzer benötigen ein Rechtecksignal (tone() / PWM) — reines DC HIGH erzeugt keinen Ton.
  - tip: Nicht mit einem aktiven Buzzer verwechseln (dieser hat einen eigenen Oszillator und spielt nur eine feste Tonhöhe).
  - tip: Am ATmega328P nutzt tone() Timer2 — daher kein gleichzeitiges Timer2-PWM an D3/D11.
---

Ein passiver Piezo-Summer enthält eine Piezokeramik-Scheibe, die sich bei wechselnder Spannung mechanisch verformt. Da er keinen eigenen Oszillator besitzt, bestimmt die Rechteckfrequenz des Mikrocontrollers (tone() / PWM) direkt die Tonhöhe.
