---
docQuality: reviewed
sourceHash: ea75172b
friendlyName: Sensor Ultrazanor Distancës (HC-SR04)
subtitle: Matje Distancë me Jehonë 40 kHz (2–400 cm)
maxReason: Deri në 2 sensorë HC-SR04 (aktivizoni njërin pas tjetrit me ≥ 60 ms pauzë për të shmangur ndërhyrjet akustike).
howToConnect: Lidhe VCC (5 V), GND, TRIG dhe ECHO (përdorni ndarës tensioni në ECHO kur lidhet me MCU 3.3 V).
summary: Dërgon një impuls ultrazanor 40 kHz dhe mat kohën e kthimit të jehonës për të llogaritur distancën (2–400 cm).
ideas:
  - Ndihmë parkimi
  - Matës niveli uji
  - Robot shmangës pengesash
flowDir: in
flow:
  - TRIG 10 µs
  - Valë 40 kHz → Objekt
  - Jehonë → Impuls ECHO
  - Matja në MCU
flowNote: "Sensor 5 V: në pllaka 3.3 V (ESP32-S3) mbroni ECHO me ndarës tensioni 1 kΩ / 2 kΩ."
hardwarePitfalls:
  - critical: HC-SR04 klasik jep 5 V në ECHO — në pllaka 3.3 V (ESP32-S3) përdorni ndarës tensioni 1 kΩ / 2 kΩ në ECHO (ose variantin 3.3 V HC-SR04P).
  - tip: Prisni të paktën 60 ms ndërmjet matjeve që jehonat e dhomës të shuhen.
  - tip: Përdorni gjithmonë timeout (~30000 µs) te pulseIn() që programi të mos bllokohet.
---

Pas një impulsi 10 µs në TRIG, HC-SR04 dërgon valë ultrazanore 40 kHz dhe mban ECHO HIGH derisa të kthehet jehona: distanca_cm = echo_us × 0.0343 / 2.
