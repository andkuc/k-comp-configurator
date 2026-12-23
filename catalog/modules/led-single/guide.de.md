---
docQuality: reviewed
sourceHash: 34adf8b7
friendlyName: Status-LED
subtitle: 5-mm-Status-LED, Vorwiderstand nicht enthalten
maxReason: Bis zu 4 externe Status-LEDs (Gesamt- und Pin-Stromgrenzen des MCU beachten).
shortWarn: Die LED braucht einen eigenen Vorwiderstand (220 Ω–330 Ω); er ist nicht Teil dieses Bauteils.
howToConnect: Verbinde SIG+ (langes Bein) mit einem beliebigen Digital- oder PWM-Pin und GND (kurzes Bein) mit Masse. Schalte einen Widerstand mit 220 Ω–330 Ω in Reihe, egal in welches der beiden Beine.
summary: Einzelne 5-mm-Anzeige-LED zum digitalen Ein-/Ausschalten oder stufenlosen PWM-Dimmen.
ideas:
  - Ampelsteuerung
  - Statusanzeige
  - Sanftes PWM-Atemlicht
flowDir: out
flow:
  - GPIO- / PWM-Pin
  - 220-Ω-Vorwiderstand
  - 5-mm-LED
  - GND
flowNote: Mit digitalWrite() schalten oder per PWM (analogWrite / LEDC) stufenlos dimmen.
hardwarePitfalls:
  - critical: Immer einen 220-Ω–330-Ω-Vorwiderstand verwenden, um den LED-Strom auf ~10–15 mA zu begrenzen und den GPIO-Pin zu schützen.
  - tip: Langes Beinchen = Anode (+), abgeflachter Rand / kurzes Beinchen = Kathode (− an GND).
  - tip: Niemals eine nackte LED ohne Vorwiderstand direkt an einen GPIO-Pin anschließen.
---

Eine Leuchtdiode leitet ab ihrer Flussspannung (~1,8–2,1 V bei Rot) sehr niederohmig in Durchlassrichtung. Ein Vorwiderstand (220 Ω–330 Ω) begrenzt den Strom zuverlässig auf ~10–15 mA und schützt sowohl die LED als auch den Ausgangstreiber des Mikrocontrollers.
