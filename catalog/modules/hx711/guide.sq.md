---
docQuality: reviewed
sourceHash: 9ffd7035
friendlyName: Peshore Dixhitale / Sensor Peshe
subtitle: ADC 24-Bit për Qeliza Peshe (50 kg)
maxReason: Përdor 2 pina dixhitalë dhe një instancë kalibrimi në kcomp_hx711.h.
protoNote: Përdor fushën e kuqe Prototyping Area për të lidhur pastër 4 gjysmë-urat e peshës në një urë Wheatstone.
howToConnect: Lidhe VCC→5V, GND→GND, DT (Të dhëna) → D2 dhe SCK (Ora) → D8 (ose dy pina dixhitalë të lirë). Lidhe qelizat e peshës në E+/E−/A+/A−.
summary: Sensori Dixhital i Peshës kombinon një shufër qelize peshe prej alumini me modulin përforcues 24-bitësh HX711. Ai mat forcën fizike dhe e kthen në një lexim të saktë peshe në gramë (g).
ideas:
  - Peshore dixhitale me gramë në OLED
  - Gjurmues i peshës së shishes së ujit
  - Matës i peshës së çantës / pakos
flowDir: in
flow:
  - Pesha e Objektit
  - Trari i Aluminit Përkulet
  - Matësit e Shtrirjes
  - HX711 ADC 24-Bit
  - MCU
flowNote: Mikrotensionet e urës Wheatstone përforcohen (Gain 128) dhe dërgohen si të dhëna dixhitale 24-bitëshe.
hardwarePitfalls:
  - critical: Montoni shufrën e aluminit me distancues në formë Z (shigjeta poshtë) që qafat e holla të përkulen lirshëm.
  - warning: Një qelizë 1 kg përkulet më shumë për gram sesa një 5 kg; përshtatni gjithmonë faktorin e shkallëzimit ose kalibroni me peshë të njohur.
---

Një mikrokontrollues nuk mund ta matë peshën drejtpërdrejt, ndaj sensori shndërron përkuljen mekanike në sinjal elektrik përmes tre pjesëve kryesore:

- **Trari Përkulës:** Shufra e aluminit ka një prerje në qendër. Kur pesha shtyp skajin e lirë, qafat e holla të aluminit përkulen mikroskopikisht si një sustë e fortë.
- **Matësit e Shtrirjes (Strain Gauges):** Katër matës janë ngjitur në qafa nën shtresën e bardhë mbrojtëse. Ata lidhen në një *urë Wheatstone* që prodhon një tension shumë të vogël kur metali shtrihet.
- **Përforcuesi 24-Bitësh (HX711):** Meqë sinjali i urës është tepër i vogël për MCU-në, çipi HX711 e përforcon (Gain `128`) dhe e konverton në një numër dixhital 24-bitësh.

**Si llogaritet pesha:** Së pari K-Comp lexon peshoren boshe për të ruajtur pikën zero (*Ofseti i Tarës*). Kur vendosni një objekt mbi platformë, biblioteka zbret ofsetin e tarës dhe e pjesëton diferencën me faktorin e shkallëzimit: `Pesha (g) = (Leximi i Papërpunuar − Ofseti i Tarës) / Faktori i Shkallëzimit`.
