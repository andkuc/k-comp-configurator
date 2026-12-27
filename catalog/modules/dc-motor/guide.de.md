---
docQuality: reviewed
sourceHash: c19f8bce
friendlyName: DC-Getriebemotor / Rad
subtitle: TT 1:48 Getriebemotor (~200 U/min)
maxReason: Bis zu 4 Motoren (2 pro TB6612FNG-Shield × max. 2 Shields = 4WD-Roboter).
shortWarn: NIEMALS direkt an den K-Comp anschließen! Nur an TB6612FNG A1/A2 oder B1/B2.
howToConnect: NIEMALS direkt an K-Comp-Pins anschließen! Die zwei Motorleitungen AUSSCHLIESSLICH an die Klemmen A1/A2 oder B1/B2 eines TB6612FNG-Motortreiber-Shields anschließen.
summary: Ein klassischer gelber Gleichstrom-Getriebemotor mit hohem Drehmoment für Roboterräder oder Förderbänder.
ideas:
  - 2WD- oder 4WD-Roboterauto
  - Linienfolger-Rennwagen
  - Motorisiertes Glücksrad
flowDir: out
flow:
  - K-Comp V2
  - I²C → TB6612FNG
  - Externe Batterie (VM)
  - H-Brücke Polung/PWM
  - Rad-Drehung
flowNote: "Nur über Treiber: wird ausschließlich an die Motorausgänge (A1/A2 oder B1/B2) des TB6612FNG mit externer Batterie angeschlossen."
hardwarePitfalls:
  - critical: Direktanschluss an ATmega328P-Pins zerstört den Mikrocontroller durch hohe Ströme & Spannungsspitzen!
  - warning: Der TT-Motor ist für 3–6 V gebaut. Mit 4 AA-Zellen an VM des Treibers bekommt er die richtige Spannung.
  - tip: Zuerst das TB6612FNG-Motortreiber-Shield hinzufügen.
  - tip: Dreht ein Rad falsch herum, einfach die beiden Motorkabel an der Schraubklemme des TB6612FNG tauschen.
---

Im Gleichstrom-Getriebemotor erzeugt Strom durch Kupferspulen im Feld eines Permanentmagneten ein Drehmoment (Lorentzkraft), das über ein Untersetzungsgetriebe kräftig ein Rad antreibt. Umpolen kehrt die Drehrichtung um. Da ein blockierter oder anlaufender TT-Motor bei 3 V etwa 1,1 A und bei 6 V etwa 1,5 A zieht und beim Abschalten hohe Induktionsspannungen entstehen, darf ein DC-Motor niemals direkt an ATmega328P-Pins — er läuft zwingend über eine H-Brücke wie das TB6612FNG-Shield.
