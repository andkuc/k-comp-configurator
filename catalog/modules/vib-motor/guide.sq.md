---
docQuality: reviewed
sourceHash: f8e6cdfe
friendlyName: Motor Dridhjeje
subtitle: Modul Haptik 9000 RPM (MOSFET)
maxReason: Deri në 2 motorë (p.sh. reagim majtas/djathtas) në pina PWM brenda rrymës së sigurt.
howToConnect: Lidhe VCC→5V, GND→GND dhe IN → cilido pin PWM (~D9, ~D3, ~D5, ~D6, ~D10 ose ~D11).
summary: Moduli i Dridhjes është një motor i vogël DC me një peshë të pabalancuar (ekscentrike) të ngjitur në bosht. Kur motori rrotullohet, pesha jo e barabartë bën që i gjithë moduli të dridhet fort. Është pikërisht i njëjti harduer që përdoret në kontrolluesit e lojërave dhe telefonat inteligjentë për reagim haptik.
ideas:
  - Kohëmatës / alarm i heshtur
  - Navigator haptik majtas/djathtas (përdor 2!)
  - Reagim dridhjeje për goditje në lojë
flowDir: out
flow:
  - MCU
  - Sinjali PWM (Pin Dixhital)
  - Pllaka Breakout (Transistor)
  - Furnizim 5V i Motorit
  - Motori i Dridhjes
flowNote: Ndizja dhe fikja e shpejtë e 5V me PWM kontrollon shpejtësinë e motorit ekscentrik përmes transistorit mbrojtës.
hardwarePitfalls:
  - warning: Vlerat PWM nën ~80–100 zakonisht vetëm gumëzhijnë sepse çifti rrotullues nuk kapërcen fërkimin e peshës ekscentrike.
  - critical: Kurrë mos lidhni një motor DC dridhjeje direkt në një pin MCU; përdorni gjithmonë pllakën breakout me transistor kundër mbirrymës dhe tensionit të kthimit.
---

- **Pllaka Breakout (Mbrojtja):** Kur motori rrotullohet, tërheq rrymë të konsiderueshme, dhe kur ndalet, gjeneron një impuls tensioni të kundërt. Nëse do ta lidhnit motorin direkt në mikrokontrollues, do ta digjte menjëherë. Në pllakën breakout ka një **transistor** që vepron si portë elektronike, duke i lejuar **MCU**-së të kontrollojë rrymën në mënyrë të sigurt.
- **PWM (Modulimi i Gjerësisë së Pulsit):** Për të kontrolluar intensitetin e dridhjes, nuk e ulim tensionin. Në vend të kësaj, e ndezim dhe e fikim furnizimin `5V` qindra herë në sekondë (`~490–980 Hz`). Duke ndryshuar gjerësinë e pulseve ON, kontrollojmë shpejtësinë e motorit.
