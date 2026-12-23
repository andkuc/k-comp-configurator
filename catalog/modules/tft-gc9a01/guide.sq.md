---
docQuality: reviewed
sourceHash: 593a6738
friendlyName: Ekran i Rrumbullakët me Ngjyra (në punim)
subtitle: Ekran IPS RGB 1.28" 240×240, ende i papërdorshëm
maxReason: "Në punim: një ekran i rrumbullakët për projekt."
shortWarn: "Në punim, mos e lidh ende: pllaka reale përdor SPI, prandaj lidhja I²C e treguar këtu nuk funksionon."
howToConnect: Mos e lidh ende këtë modul. Pllaka reale GC9A01 përdor SPI me 7 pina (VCC, GND, SCL = ora, SDA = të dhënat, DC, CS, RST), dhe konfiguruesi nuk e mbështet ende këtë bus.
summary: Një ekran rrethor 240×240 IPS me ngjyra të plota — ideal për faqe ore inteligjente, shpejtësimatës, tregues dhe sy roboti të animuar!
ideas:
  - Faqe ore inteligjente / orë analoge
  - Shpejtësimatës makine ose matës pjerrësie
  - Sy roboti i animuar me shprehje
flowDir: out
flow:
  - MCU
  - Komanda SPI (në punim)
  - Kontrolluesi + VRAM
  - Matrica 240×240 RGB
  - Ekrani rrethor me ngjyra
flowNote: Ekrani komandohet përmes SPI (ora, të dhënat, DC, CS, RST). Mbështetja për këtë bus është në punim.
hardwarePitfalls:
  - critical: "Në punim: pllaka reale nuk përgjigjet në I²C. SCL dhe SDA në konektorin e saj janë ora dhe të dhënat e SPI."
  - warning: Çipi GC9A01 punon me logjikë 3.3V; një pllakë 5V si K-Comp V2 kërkon përshtatje niveli në linjat e sinjalit.
  - tip: Një imazh i plotë 240×240 zë 115 KB, prandaj një pllakë me 2 KB SRAM mund ta vizatojë vetëm në pjesë të vogla.
---

Ky ekran rrethor me ngjyra 1.28" përmban një matricë TFT-LCD 240×240 piksele, ndriçim të bardhë prapa dhe një kontrollues (GC9A01) me memorien e vet të imazhit. MCU dërgon komanda vizatimi dhe të dhëna pikselësh përmes busit të shpejtë SPI; kontrolluesi i ruan dhe i rifreskon vetë të gjithë nënpikselët RGB. I²C do të ishte tepër i ngadaltë për këtë sasi të dhënash.
