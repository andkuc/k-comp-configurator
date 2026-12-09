---
docQuality: reviewed
sourceHash: 2457543b
friendlyName: Sensor i Pulsit & Oksigjenit
subtitle: Oksimetër Optik i Pulsit & SpO2
maxReason: Adresë fikse I²C 0x57 (nuk mund të ndryshohet).
howToConnect: Lidhe VIN, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Lëre INT pa lidhur.
summary: MAX30102 është një sensor optik me ndjeshmëri të lartë që mat Shpeshtësinë e Rrahjeve (BPM) dhe Ngopjen e Oksigjenit në Gjak (SpO2). Ai përdoret në orë inteligjente dhe oksimetra spitalorë.
ideas:
  - Matës pulsi për fitnes në OLED
  - Lojë reagimi dhe stresi me pulsin
  - Demo e detektorit të gënjeshtrës
flowDir: in
flow:
  - LED Kuq & IR
  - Indi i Gishtit
  - Fotodioda & ADC
  - FIFO I2C
  - MCU
flowNote: Mostrat 18-bitëshe Kuq dhe IR rrjedhin me 100 Hz përmes FIFO-s harduerike 32-mostëshe drejt MCU.
hardwarePitfalls:
  - warning: Lëvizja e gishtit krijon zhurmë optike, ndërsa shtypja e fortë ndërpret qarkullimin kapilar dhe ndal matjen.
  - tip: MAX30102 përdor adresën fikse I2C 0x57 (Part ID 0x15), ndaj vetëm një modul mund të lidhet në linjën I2C pa multiplekser.
---

Sensori përdor dy LED dhe një detektor të ndjeshëm drite (fotodiodë) për të „parë“ përmes lëkurës:

- **LED i Kuq**: Përdoret kryesisht për të llogaritur **Ngopjen e Oksigjenit**.
- **LED Infrakuq (IR)**: Përdoret për **Rrahjet e Zemrës** dhe për të zbuluar nëse gishti është mbi sensor.

#### 📉 Si Funksionon Matematika

Biblioteka ekzekuton një „Motor Matematikor“ në sfond për të përpunuar të dhënat.

- **Rrahjet e Zemrës**: Sa herë që rreh zemra, një „valë“ gjaku vërshon në gisht. Ky gjak thith më shumë dritë Infrakuqe (IR), duke ulur dritën që reflektohet. Biblioteka mat kohën mes valëve (përmes ritmit `100 Hz` të sensorit) për të llogaritur rrahjet për minutë.
- **Ngopja e Oksigjenit (SpO2)**: Hemoglobina thith ndryshe dritën e Kuqe dhe atë Infrakuqe sipas nivelit të oksigjenit. Biblioteka llogarit raportin mes këtyre sinjaleve dhe jep një përqindje, zakonisht `95% – 100%` për përdorues të shëndetshëm.
