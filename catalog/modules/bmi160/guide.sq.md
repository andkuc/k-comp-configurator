---
docQuality: reviewed
sourceHash: 3a5f057d
friendlyName: Sensor i Lëvizjes & Pjerrësisë (IMU)
subtitle: Xhiroskop & Akselerometër me 6 Boshte
maxReason: Adresë standarde I²C 0x69 (ndan 0x69 me SPS-30 nëse SAO nuk lidhet me GND).
shortWarn: Anashkalo pinin 3V3 mes VIN & GND! Lidhe 5V strikt në VIN.
protoNote: Vendoset drejtpërdrejt në fushën e kuqe Prototyping Area për matje të qëndrueshme (anashkalo pinin 3V3!).
howToConnect: "Vendoset bukur në fushën e kuqe Prototyping Area! Lidhe VIN→5V, GND→GND, SCL→SCL, SDA→SDA në H1–H3. E RËNDËSISHME: anashkalo pinin 3V3 menjëherë pranë VIN!"
summary: "BMI160 është një njësi matëse inerciale (IMU) me „6 boshte“. Ai përmban dy sensorë në një paketim të vogël: një Akselerometër me 3 boshte (graviteti dhe pjerrësia) dhe një Xhiroskop me 3 boshte (shpejtësia e rrotullimit). Kjo ju lejon të zbuloni nëse pajisja anohet, tundet ose rrotullohet dhe të merrni këndet X, Y dhe Z."
ideas:
  - Labirint me sferë i kontrolluar me anim në OLED
  - Nivel dixhital (libelë)
  - Numërues hapash / zar që hidhet me tundje
flowDir: in
flow:
  - Lëvizja
  - Çipi BMI160
  - Tension Analog / ADC
  - Të dhëna I2C
  - MCU
flowNote: Graviteti ankoron Pitch & Roll në mënyrë dixhitale; Yaw integrohet numerikisht nga gyroZ.
hardwarePitfalls:
  - warning: Adresa parazgjedhur I2C është 0x69 (SDO i lirë/HIGH); modulet me SDO në LOW përdorin 0x68.
  - warning: Graviteti nuk mat rrotullimin e sheshtë, ndaj Yaw (angleZ) zhvendoset ngadalë dhe kërkon lexim të shpejtë (<= 50 ms).
---

- **Akselerometri:** Mat forcën e gravitetit (`9.81 m/s²`). Duke parë drejtimin ku tërheq graviteti, çipi llogarit **Pitch** dhe **Roll**.
- **Xhiroskopi:** Mat sa shpejt rrotullohet pajisja në gradë për sekondë. Ndryshe nga akselerometri, nuk varet nga graviteti; ndjen vetëm lëvizjen rrotulluese.
- **Komunikimi:** Përdor **protokollin I²C** dhe ndan telat `SDA` dhe `SCL` me ekranin.
