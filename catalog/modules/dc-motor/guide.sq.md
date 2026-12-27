---
docQuality: reviewed
sourceHash: c19f8bce
friendlyName: Motor DC me Ingranazh / Rrotë
subtitle: Motor me Ingranazh TT 1:48 (~200 RPM)
maxReason: Deri në 4 motorë (2 për shield TB6612FNG × max 2 shield-e = robot 4WD).
shortWarn: KURRË mos e lidh direkt me K-Comp! Lidhe te TB6612FNG A1/A2 ose B1/B2.
howToConnect: KURRË mos e lidh direkt me K-Comp! Lidhe dy telat e motorit VETËM në daljet A1/A2 ose B1/B2 të shield-it TB6612FNG.
summary: Një motor klasik i verdhë DC me ingranazhe dhe çift rrotullues të lartë për rrota robotësh ose shirita transportues.
ideas:
  - Makinë robotike 2WD ose 4WD
  - Garues ndjekës i vijës
  - Rrotë fati me motor
flowDir: out
flow:
  - K-Comp V2
  - I²C → TB6612FNG
  - Bateri e jashtme (VM)
  - Ura-H Polaritet/PWM
  - Rrotullimi i rrotës
flowNote: "Vetëm me draiver: lidhet ekskluzivisht te daljet e motorit (A1/A2 ose B1/B2) të TB6612FNG me bateri të jashtme."
hardwarePitfalls:
  - tip: Lidhja e drejtpërdrejtë në pinat e ATmega328P e dëmton përgjithmonë mikrokontrolluesin nga rryma e lartë dhe goditjet e tensionit!
  - warning: Motori TT është ndërtuar për 3–6 V. Me 4 bateri AA në VM të draiverit ai merr tensionin e duhur.
  - tip: Shto fillimisht shield-in TB6612FNG.
  - tip: Nëse një rrotë rrotullohet mbrapsht, thjesht ndërroni dy telat e saj te terminali i TB6612FNG.
---

Brenda motorit DC me ingranazhe, rryma në bobinat e bakrit brenda fushës së magnetit krijon moment rrotullues (forca e Lorencit), ndërsa ndërrimi i polaritetit kthen drejtimin. Për shkak se një motor TT i bllokuar ose në nisje tërheq rreth 1,1 A në 3 V dhe 1,5 A në 6 V, dhe për shkak të tensionit induktiv, motori DC nuk lidhet kurrë direkt te pinat e ATmega328P, por gjithmonë përmes një ure-H si TB6612FNG.
