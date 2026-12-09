---
docQuality: reviewed
sourceHash: 5b4de847
friendlyName: Sensor i Pulsit të Gishtit
subtitle: Puls Optik IR në Gisht
maxReason: Sensor optik pulsi për një përdorues + një instancë biblioteke.
howToConnect: Lidhe 5V→5V, GND→GND dhe SIG → A3 (ose A0 me S1-3 OFF).
summary: "KY-039 është një sensor optik shumë i thjeshtë për matjen e rrahjeve të zemrës. Ai përdor një teknikë të quajtur Fotopletizmografi (PPG): ndriçon lëkurën dhe mat sa dritë kthehet prapa ose kalon përmes saj."
ideas:
  - Valë e pulsit live në Serial Plotter
  - Sinjalizues pulsi me LED të kuq
  - Lojë biofeedback për frymëmarrje të qetë
flowDir: in
flow:
  - LED IR & Gishti
  - Fototranzistori
  - Tensioni Analog
  - ADC
  - MCU
flowNote: Mesatarizimi me blloqe 20 ms (kundër dridhjes 50 Hz) dhe filtri lëvizës 5-hapësh kryhen me softuer në MCU.
hardwarePitfalls:
  - warning: Shtypja e fortë e gishtit shtrydh gjakun nga kapilarët e majës së gishtit dhe e zhduk sinjalin e pulsit.
  - warning: Fototranzistori i ekspozuar kap dritën e dhomës dhe dridhjen 50 Hz të llambave; mbrojeni sensorin nga drita direkte e tavanit.
---

Hardueri përbëhet nga saktësisht dy komponentë:

- **LED Infrakuq**: Ndriçon me dritë të fortë e të padukshme brenda gishtit.
- **Fototranzistor**: Një marrës i ndjeshëm ndaj dritës.

Sa herë që rreh zemra, gjaku vërshon në kapilarët e gishtit. Meqë gjaku është i patejdukshëm, ai bllokon përkohësisht një pjesë të dritës infrakuqe. Fototranzistori zbulon këtë rënie mikroskopike të dritës duke ndryshuar tensionin analog në dalje.
