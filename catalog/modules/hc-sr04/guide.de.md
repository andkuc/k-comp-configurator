---
docQuality: reviewed
sourceHash: ea75172b
friendlyName: Ultraschall-Abstandssensor (HC-SR04)
subtitle: 40-kHz-Echo-Laufzeitmessung (2–400 cm)
maxReason: Bis zu 2 eigenständige HC-SR04-Sensoren (nacheinander mit ≥ 60 ms Abstand triggern, um Übersprechen zu vermeiden).
howToConnect: Verbinde VCC (5 V), GND, TRIG und ECHO (an 3,3-V-MCUs unbedingt einen Spannungsteiler an ECHO nutzen).
summary: Sendet einen 40-kHz-Ultraschallimpuls und berechnet aus der Echo-Laufzeit den Abstand (2–400 cm).
ideas:
  - Einparkhilfe
  - Wassertank-Füllstand
  - Hindernis-Roboter
flowDir: in
flow:
  - 10-µs-TRIG
  - 40-kHz-Burst → Objekt
  - Echo → ECHO-Puls
  - MCU-Laufzeitmessung
flowNote: "5-V-Sensor: an 3,3-V-Boards (ESP32-S3) ECHO per 1-kΩ-/2-kΩ-Spannungsteiler schützen (oder 3,3-V-Variante HC-SR04P nutzen)."
hardwarePitfalls:
  - critical: Der klassische HC-SR04 liefert 5 V an ECHO — an 3,3-V-Boards (ESP32-S3) ECHO mit einem 1-kΩ-/2-kΩ-Spannungsteiler schützen (oder die 3,3-V-Variante HC-SR04P nutzen).
  - tip: Mindestens 60 ms zwischen zwei Messungen warten, damit Raum-Echos abklingen.
  - tip: Bei pulseIn() immer ein Timeout (~30000 µs) angeben, damit fehlende Echos das Programm nie eine Sekunde lang blockieren.
---

Nach einem 10-µs-Impuls an TRIG sendet der HC-SR04 einen 40-kHz-Ultraschallburst über Sender T und hält ECHO so lange HIGH, bis das Echo am Empfänger R eintrifft. Aus der Schallgeschwindigkeit (~343 m/s) folgt: distanz_cm = echo_us × 0,0343 / 2.
