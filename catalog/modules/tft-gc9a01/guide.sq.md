---
docQuality: reviewed
sourceHash: d3b5c0c7
friendlyName: Ekran i Rrumbullakët me Ngjyra (1.28")
subtitle: Ekran IPS RGB 240×240 (I²C)
maxReason: Adresë e vetme I²C (0x3D) dhe ~220 B SRAM.
shortWarn: Lidhe përmes I²C (H1–H3). Përdor OLED Paged nëse kombinon të dy ekranet.
howToConnect: Lidhe 4 pinat aktivë I²C (VCC, GND, SCL, SDA) me cilindo header I²C të K-Comp (H1–H3). Lëri pa lidhur pinat e hirtë DC, CS dhe RST.
summary: Një ekran rrethor 240×240 IPS me ngjyra të plota — ideal për faqe ore inteligjente, shpejtësimatës, tregues dhe sy roboti të animuar!
ideas:
  - Faqe ore inteligjente / orë analoge
  - Shpejtësimatës makine ose matës pjerrësie
  - Sy roboti i animuar me shprehje
flowDir: out
flow:
  - K-Comp V2
  - Komanda I²C (0x3D)
  - Kontrolluesi + VRAM
  - Matrica 240×240 RGB
  - Ekrani rrethor me ngjyra
flowNote: "Busi I²C (0x3D): lidhni VCC, GND, SCL dhe SDA te H1–H3; pinat e hijezuar mbeten të palidhur."
hardwarePitfalls:
  - tip: Nëse përdor TË DY ekranet (OLED + TFT rrethor), kaloje OLED në modalitetin Paged për të kursyer 894 B SRAM.
  - warning: Adresa I²C është 0x3D (nuk përplaset me OLED në 0x3C).
  - tip: Rivizatoni vetëm zonat që ndryshojnë në vend që të fshini të gjithë ekranin çdo cikël për animacion të pastër pa dridhje.
---

Ky ekran rrethor me ngjyra 1.28" ka matricë 240×240 pikselë TFT-LCD me ndriçim prapa dhe memorie grafike të vetën. Në vend që pikselët të zënë 2 KB SRAM të K-Comp, K-Comp dërgon komanda kompakte vizatimi përmes busit I²C (SDA/SCL, adresa 0x3D), ndërsa kontrolluesi i ekranit përditëson vazhdimisht të gjithë pikselët RGB.
