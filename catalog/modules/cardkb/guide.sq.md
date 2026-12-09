---
docQuality: reviewed
sourceHash: f55bbd40
friendlyName: Mini Tastierë QWERTY
subtitle: Mini Tastierë I²C M5Stack
maxReason: Adresë fikse I²C 0x5F.
howToConnect: "Lidhe 4 telat Grove në cilindo header I²C (H1–H3): E kuqe=5V, E zezë=GND, E verdhë=SDA, E bardhë=SCL."
summary: Një tastierë e plotë QWERTY sa gishti që dërgon çdo shtypje tasti në K-Comp përmes I²C — shkruaj mesazhe, fjalëkalime ose komanda direkt në pllakë!
ideas:
  - Mini chat me radio (me HC-12)
  - Kasafortë me fjalëkalim ose lojë kuizi
  - Editor teksti / kalkulator në OLED
flowDir: in
flow:
  - Shtypja e tastit
  - Matrica 50-taste
  - MCU e tastierës (ASCII)
  - I²C (SDA/SCL)
  - K-Comp V2
flowNote: "Busi I²C: lidhet te H1–H3 me kabllo Grove 4-pin dhe jep karaktere të gatshme ASCII (adresa 0x5F)."
hardwarePitfalls:
  - tip: Mbështet tastet Shift dhe Sym/Fn për numra dhe shenja pikësimi.
  - tip: Shumë e lehtë në RAM (~60 B).
  - tip: Kur nuk shtypet asnjë tast kthen 0 — kontrolloni në loop() që vlera të jetë e ndryshme nga 0 para përpunimit.
---

Lidhja direkte e 50 butonave te mikrokontrolluesi do të kërkonte dhjetëra pina. CardKB e zgjidh këtë me një kontrollues të dedikuar ATmega8A në pllakë që skanon vazhdimisht matricën e rreshtave dhe kolonave të tasteve. Kur shtypni një tast (përfshirë Shift ose Sym/Fn), çipi filtron dridhjet e kontaktit, e kthen në kodin e saktë ASCII dhe e mban gati për lexim nga K-Comp përmes busit I²C.
