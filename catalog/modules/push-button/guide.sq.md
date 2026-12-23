---
docQuality: reviewed
sourceHash: 64ac9b7b
friendlyName: Buton Shtypjeje
subtitle: Çelës Taktil Momentan (INPUT_PULLUP)
maxReason: Deri në 4 butona të jashtëm me rezistorë të brendshëm pull-up.
howToConnect: Lidhe SIG në çdo pin dixhital (të konfiguruar me INPUT_PULLUP) dhe GND në masë. Përdor dy këmbëza në të njëjtën anë, sepse këmbëzat përballë njëra-tjetrës janë gjithmonë të lidhura brenda butonit.
summary: Buton taktil që mbyll qarkun drejt GND kur shtypet dhe përdor rezistorin e brendshëm pull-up të MCU.
ideas:
  - Përzgjedhës modaliteti
  - Lojë reagimi
  - Ndalesë emergjence
flowDir: in
flow:
  - Shtypja
  - Kontakti në GND
  - Pull-Up i brendshëm
  - Hyrja GPIO
flowNote: "Logjikë Active-LOW me INPUT_PULLUP: shtypur == LOW. Filtroni dridhjet rreth 20 ms."
hardwarePitfalls:
  - warning: "Lidhur në GND me INPUT_PULLUP: butoni lexon LOW kur shtypet dhe HIGH kur lëshohet — filtroni 20 ms në kod."
  - tip: Kontaktet mekanike dridhen 5–20 ms — kombinoni me modelin Debounce për lexim të pastër.
  - tip: Përdorni modelin Debounce pa bllokim që loop() të mbetet i shpejtë.
---

Butoni taktil mbyll kontaktin drejt GND kur shtypet. Me INPUT_PULLUP të aktivizuar, pini lexon HIGH në qetësi dhe bie pastër në LOW gjatë shtypjes.
