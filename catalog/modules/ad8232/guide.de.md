---
docQuality: reviewed
sourceHash: b56cd477
friendlyName: EKG-Herzsignalsensor
subtitle: 1-Kanal-Elektrokardiogramm (EKG)
maxReason: Einzelnes EKG-Frontend mit 1 Analog- + 2 Digital-Pins und strikter 3,3V-Versorgung.
shortWarn: NUR 3,3V (5V zerstört den Chip)! Laptop beim Tragen der Elektroden im Akkubetrieb nutzen.
protoNote: Ins rote Prototyping-Steckfeld stecken, damit 3,3V-Verkabelung und Elektrodenbuchse stabil bleiben.
howToConnect: STRENG 3.3V → K-Comp 3.3V (NIEMALS 5V!), GND→GND, OUTPUT→A3 sowie LO+/LO− an zwei Digital-Pins (z. B. D7/D6) zur Elektrodenerkennung.
summary: Misst die winzigen elektrischen Signale deines Herzens (EKG) über Klebeelektroden — genau wie ein Herzmonitor im Krankenhaus!
ideas:
  - Live-EKG-Kurve im Seriellen Plotter
  - Echtzeit-Herzmonitor am OLED
  - Elektroden-Ablöse-Warnalarm
flowDir: in
flow:
  - Herz-Biosignal (~1 mV)
  - 3 Klebeelektroden
  - AD8232 Verstärker
  - Analog OUT + LO+/LO−
  - K-Comp ADC + Digital
flowNote: "Analog + 2 Digitaleingänge: streng 3,3V! OUTPUT → Analog-Pin; LO+ / LO− → Digital-Pins zur Elektroden-Erkennung."
hardwarePitfalls:
  - critical: "GEFAHR: 5V zerstören den AD8232 sofort — 3,3V doppelt prüfen!"
  - tip: "SICHERHEIT: Laptop beim Tragen von EKG-Elektroden IMMER vom Netzteil trennen (reiner Akkubetrieb)!"
  - tip: Während der Messung ruhig sitzen — Muskelanspannung in Armen oder Brust erzeugt starke Störsignale, die die EKG-Kurve überdecken.
---

Jeder Herzschlag erzeugt winzige bioelektrische Spannungswellen (~1 mV) auf der Haut — viel zu schwach und verrauscht für einen direkten Mikrocontroller-Eingang. Der AD8232 ist ein spezialisierter Instrumentenverstärker (streng 3,3V!): Über drei Klebeelektroden (RA, LA, RL) verstärkt er die winzige Differenzspannung, filtert 50-Hz-Netzbrummen heraus und liefert an OUTPUT eine saubere 0–3,3V-EKG-Kurve. Zwei Digitalpins (LO+ / LO−) melden sofort abgelöste Elektroden.
