---
docQuality: reviewed
sourceHash: 34adf8b7
friendlyName: LED Tregues
subtitle: LED 5 mm, rezistori në seri nuk përfshihet
maxReason: Deri në 4 LED të jashtme (respektoni kufijtë e rrymës për pin dhe totale të MCU).
shortWarn: LED-i kërkon një rezistor të vetin në seri (220 Ω–330 Ω); ai nuk është pjesë e këtij komponenti.
howToConnect: Lidhe SIG+ (këmba e gjatë) në çdo pin dixhital ose PWM dhe GND (këmba e shkurtër) në masë. Vendos një rezistor 220 Ω–330 Ω në seri, në cilëndo nga dy këmbët.
summary: LED tregues 5 mm për ndezje/fikje ose rregullim të ndriçimit me PWM.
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
