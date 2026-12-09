---
docQuality: reviewed
sourceHash: 04c8f51b
friendlyName: Status-LED
subtitle: 5-mm-Status-LED mit 220-Ω-Vorwiderstand
maxReason: Bis zu 4 externe Status-LEDs (Gesamt- und Pin-Stromgrenzen des MCU beachten).
howToConnect: Verbinde SIG+ mit einem beliebigen Digital- oder PWM-Pin und GND mit Masse.
summary: Einzelne 5-mm-Anzeige-LED mit Vorwiderstand zum digitalen Ein-/Ausschalten oder stufenlosen PWM-Dimmen.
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
