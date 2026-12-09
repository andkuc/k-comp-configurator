---
docQuality: reviewed
sourceHash: 04c8f51b
friendlyName: LED Tregues
subtitle: LED 5 mm me Rezistor 220 Ω në Seri
maxReason: Deri në 4 LED të jashtme (respektoni kufijtë e rrymës për pin dhe totale të MCU).
howToConnect: Lidhe SIG+ në çdo pin dixhital ose PWM dhe GND në masë.
summary: LED tregues 5 mm me rezistor kufizues për ndezje/fikje ose rregullim të ndriçimit me PWM.
ideas:
  - Semafor
  - Tregues gjendjeje
  - Dritë frymëmarrjeje me PWM
flowDir: out
flow:
  - Pini GPIO / PWM
  - Rezistori 220 Ω
  - LED 5 mm
  - GND
flowNote: Përdorni digitalWrite() për ndezje/fikje ose PWM për rregullim ndriçimi.
hardwarePitfalls:
  - critical: Përdorni gjithmonë një rezistor 220 Ω–330 Ω në seri për të kufizuar rrymën në ~10–15 mA dhe për të mbrojtur pinin GPIO.
  - tip: Këmba e gjatë = Anoda (+), buza e sheshtë / këmba e shkurtër = Katoda (− në GND).
  - tip: Asnjëherë mos lidhni një LED direkt në pinin GPIO pa rezistor kufizues.
---

Dioda LED përcjell rrymë në një drejtim mbi tensionin e pragut (~2 V). Rezistori në seri (220 Ω–330 Ω) kufizon rrymën në ~10–15 mA për të mbrojtur LED-in dhe pinin GPIO.
