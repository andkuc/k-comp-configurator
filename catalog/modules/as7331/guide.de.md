---
docQuality: reviewed
sourceHash: 3b5dc67f
friendlyName: UV-Lichtsensor
subtitle: UV-A-, UV-B- & UV-C-Spektralsensor
maxReason: Standard-I²C-Adresse 0x74.
howToConnect: Verbinde VCC, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). REA bleibt frei.
summary: "Der AS7331 ist ein hochpräziser digitaler Sensor zur Messung von ultravioletter (UV-)Strahlung. Er teilt das einfallende Licht in die drei wichtigsten UV-Bänder auf: UV-A (Schwarzlicht/Hautalterung), UV-B (Sonnenbrand) und UV-C (Entkeimung/Sterilisation) und liefert Messwerte auf wissenschaftlichem Niveau."
ideas:
  - Sonnencreme- & Sonnenbrillen-UV-Tester
  - Outdoor-UV-Index-Warner
  - UV-Taschenlampen-Detektor
flowDir: in
flow:
  - UV-Licht
  - Optischer Filter
  - Fotodiode
  - ADC
  - I2C-Daten
  - MCU
flowNote: Drei spezielle optische UV-Filter trennen UV-A, UV-B und UV-C für kalibrierte digitale Bestrahlungsstärken.
hardwarePitfalls:
  - tip: Fensterglas wirkt für UV-Strahlung wie eine Mauer und blockiert in Innenräumen fast 100 % von UV-B und UV-C.
  - warning: Im direkten Sonnenlicht dringt intensives sichtbares Licht leicht durch den Glasfilter und erzeugt ~10 µW/cm² Spectral Leakage bei UV-C.
---

Im Inneren des Chips sitzen mikroskopisch kleine optische Filter aus Spezialglas. Diese Filter blockieren sichtbares Licht und lassen nur ganz bestimmte UV-Wellenlängen bis zur winzigen Fotodiode durch.

- **Bestrahlungsstärke:** Er misst die **absolute Intensität** der auftreffenden UV-Strahlung in Mikrowatt pro Quadratzentimeter (`µW/cm²`).
- **Digitale Präzision:** Ein hochauflösender ADC im Chip wandelt die winzigen elektrischen Ladungen der Fotodioden direkt intern in ein stabiles digitales Signal um.
