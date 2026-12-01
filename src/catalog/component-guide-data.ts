// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Non-K-Comp Fallback Component Guides (K-Comp v2 Layer-1 physics guides are served from DriverPack SSOT under src/catalog/packs/)
import type { ComponentGuideEntry } from '../types';

export const COMPONENT_GUIDES: Record<string, ComponentGuideEntry> = {
  "cardkb": {
    "dir": "in",
    "electrical": {
      "en": "Wiring 50 individual pushbuttons directly to a microcontroller would require dozens of pins. The CardKB solves this with a dedicated onboard ATmega8A keyboard controller scanning a compact row-and-column switch matrix. Whenever you press a key (including Shift or Sym/Fn combinations), the onboard chip debounces the contact, translates the key into its exact ASCII byte, and holds it ready until K-Comp reads it cleanly over the 2-wire I²C bus.",
      "de": "50 einzelne Tasten direkt am Mikrocontroller würden Dutzende Pins verbrauchen. Das CardKB löst das mit einem eigenen Tastatur-Controller auf der Platine, der eine Zeilen-Spalten-Matrix abtastet. Bei jedem Tastendruck (inkl. Shift- und Sym/Fn-Kombinationen) entprellt der Chip den Kontakt, wandelt die Taste direkt in das passende ASCII-Zeichen um und hält dieses Byte bereit, bis das K-Comp es über den Zweidraht-I²C-Bus abholt.",
      "sq": "Lidhja direkte e 50 butonave te mikrokontrolluesi do të kërkonte dhjetëra pina. CardKB e zgjidh këtë me një kontrollues të dedikuar ATmega8A në pllakë që skanon vazhdimisht matricën e rreshtave dhe kolonave të tasteve. Kur shtypni një tast (përfshirë Shift ose Sym/Fn), çipi filtron dridhjet e kontaktit, e kthen në kodin e saktë ASCII dhe e mban gati për lexim nga K-Comp përmes busit I²C."
    },
    "flow": {
      "en": [
        "Key Press",
        "50-Key Matrix",
        "Onboard MCU (ASCII)",
        "I²C (SDA/SCL)",
        "K-Comp V2"
      ],
      "de": [
        "Tastendruck",
        "50-Tasten-Matrix",
        "Tastatur-MCU (ASCII)",
        "I²C (SDA/SCL)",
        "K-Comp V2"
      ],
      "sq": [
        "Shtypja e tastit",
        "Matrica 50-taste",
        "MCU e tastierës (ASCII)",
        "I²C (SDA/SCL)",
        "K-Comp V2"
      ]
    },
    "flowNote": {
      "en": "I²C bus: plugs into H1–H3 via a 4-pin Grove cable; delivers ready-to-use ASCII characters (address 0x5F).",
      "de": "I²C-Bus: wird per 4-Pin-Grove-Kabel an H1–H3 gesteckt und liefert fertige ASCII-Zeichen (Adresse 0x5F).",
      "sq": "Busi I²C: lidhet te H1–H3 me kabllo Grove 4-pin dhe jep karaktere të gatshme ASCII (adresa 0x5F)."
    },
    "extraTips": {
      "en": [
        "Each key press returns 0 when idle — check for a non-zero character in loop() before appending to your text buffer."
      ],
      "de": [
        "Im Ruhezustand liefert das Keyboard den Wert 0 — in loop() daher nur Zeichen ungleich 0 verarbeiten."
      ],
      "sq": [
        "Kur nuk shtypet asnjë tast kthen 0 — kontrolloni në loop() që vlera të jetë e ndryshme nga 0 para përpunimit."
      ]
    }
  },
  "ld2450": {
    "dir": "in",
    "electrical": {
      "en": "The HLK-LD2450 is a 24 GHz multi-target millimeter-wave radar with multiple receiving antenna elements. By comparing both echo flight time (distance) and tiny phase differences between its antennas (angle of arrival), its onboard radar processor tracks the live 2D X/Y coordinates and speed of up to three moving people simultaneously within a 6-meter fan. It packages these live target coordinates into binary frames transmitted continuously over serial UART.",
      "de": "Der HLK-LD2450 ist ein 24-GHz-Mehrpersonen-Radar mit mehreren Empfangsantennen. Durch Auswerten von Signallaufzeit (Entfernung) und feinsten Phasenunterschieden zwischen den Antennen (Einfallswinkel) berechnet sein interner Prozessor gleichzeitig die 2D-X/Y-Koordinaten und Geschwindigkeit von bis zu drei sich bewegenden Personen im 6-Meter-Bereich. Die fertigen Zielkoordinaten werden laufend als kompakte Datenpakete über serielles UART gesendet.",
      "sq": "HLK-LD2450 është një radar 24 GHz për shumë objektiva me disa antena marrëse në pllakë. Duke krahasuar kohën e kthimit të jehonës (distancën) dhe diferencat e vogla të fazës midis antenave (këndin e mbërritjes), procesori i brendshëm i radarit gjurmon koordinatat 2D X/Y dhe shpejtësinë deri në tre persona në lëvizje brenda 6 metrave, duke i dërguar kornizat vazhdimisht përmes lidhjes serike UART."
    },
    "flow": {
      "en": [
        "Up to 3 Targets",
        "24 GHz Multi-Antenna",
        "X/Y Radar DSP",
        "UART (Crossed)",
        "K-Comp V2"
      ],
      "de": [
        "Bis zu 3 Personen",
        "24-GHz-Antennenarray",
        "X/Y-Radar-DSP",
        "UART (gekreuzt)",
        "K-Comp V2"
      ],
      "sq": [
        "Deri 3 persona",
        "Antena 24 GHz",
        "DSP X/Y i radarit",
        "UART (kryq)",
        "K-Comp V2"
      ]
    },
    "flowNote": {
      "en": "UART serial: cross TX ↔ RX; lower baud rate to ≤19200 for reliable reception on the ATmega328P.",
      "de": "UART seriell: TX ↔ RX über Kreuz verbinden; Baudrate für stabilen ATmega328P-Empfang auf ≤19200 senken.",
      "sq": "UART serik: lidhni kryq TX ↔ RX; ulni baud rate në ≤19200 për lexim të qëndrueshëm në ATmega328P."
    },
    "extraTips": {
      "en": [
        "Mount the radar upright facing the room with no metal plates directly in front of the golden patch antennas."
      ],
      "de": [
        "Modul aufrecht in Richtung Raum montieren und keine Metallteile direkt vor den goldenen Patch-Antennen platzieren."
      ],
      "sq": [
        "Montojeni radarin drejt dhomës pa objekte metalike direkt përpara antenave të arta."
      ]
    }
  },
  "hc12": {
    "dir": "bi",
    "electrical": {
      "en": "Think of two HC-12 modules as walkie-talkies for digital text. When K-Comp sends characters as electrical 1s and 0s over the TX wire at 9600 baud, the HC-12’s radio chip modulates them onto a 433 MHz electromagnetic carrier wave and broadcasts it through the copper spring antenna. Across the room or schoolyard, a second HC-12 catches those faint ripples, demodulates them back into clean serial pulses, and feeds them into the receiving K-Comp’s RX pin.",
      "de": "Zwei HC-12-Module funktionieren wie Walkie-Talkies für digitalen Text. Sendet das K-Comp Zeichen als elektrische 1/0-Pulse mit 9600 Baud über TX, moduliert der Funkchip diese Daten auf eine 433-MHz-Funkwelle und strahlt sie über die Kupfer-Federantenne ab. Auf der Gegenseite fängt ein zweites HC-12-Modul die Wellen auf, demoduliert sie zurück in saubere serielle Impulse und reicht sie über den RX-Pin ans zweite K-Comp weiter.",
      "sq": "Dy module HC-12 funksionojnë si radiomarrës-dhënës (walkie-talkie) për tekst dixhital. Kur K-Comp dërgon 1 dhe 0 me 9600 baud te TX, çipi radio i modulon në valë 433 MHz përmes antenës spirale. Një HC-12 i dytë i kap këto valë, i kthen sërish në pulse serike dhe i dërgon në pinin RX të K-Comp tjetër."
    },
    "flow": {
      "en": [
        "K-Comp A",
        "UART (9600 Crossed)",
        "HC-12 + 433 MHz Antenna",
        "Radio Waves",
        "HC-12 → K-Comp B"
      ],
      "de": [
        "K-Comp A",
        "UART (9600 gekreuzt)",
        "HC-12 + 433-MHz-Antenne",
        "Funkwellen",
        "HC-12 → K-Comp B"
      ],
      "sq": [
        "K-Comp A",
        "UART (9600 kryq)",
        "HC-12 + Antena 433 MHz",
        "Valë radio",
        "HC-12 → K-Comp B"
      ]
    },
    "flowNote": {
      "en": "UART serial (bidirectional): requires 2 K-Comp boards to test; cross TXD → K-Comp RX and RXD → K-Comp TX.",
      "de": "UART seriell (bidirektional): zum Testen sind 2 K-Comp-Boards nötig; TXD → K-Comp RX und RXD → K-Comp TX kreuzen.",
      "sq": "UART serik (dydrejtimësh): kërkon 2 pllaka K-Comp për testim; lidhni kryq TXD → RX dhe RXD → TX."
    },
    "extraTips": {
      "en": [
        "When testing with a terminal, enable CR+LF (newline \\n) so line-based receive functions know when a message ends."
      ],
      "de": [
        "Im Serial Monitor Zeilenende (NL / CR+LF) aktivieren, damit zeilenbasierte Empfangsfunktionen das Nachrichtenende erkennen."
      ],
      "sq": [
        "Aktivizoni CR+LF (rresht i ri \\n) në terminal që funksionet e pranimit të dallojnë fundin e mesazhit."
      ]
    }
  },
  "hc05": {
    "dir": "bi",
    "electrical": {
      "en": "The HC-05 is a classic 2.4 GHz Bluetooth Serial Port Profile (SPP) wireless bridge. Internally, its radio transceiver converts standard 9600-baud UART text bytes from K-Comp into frequency-hopping Bluetooth packets paired with a smartphone or laptop, and reverses the process for incoming commands. Plugging it straight into the dedicated K-Comp onboard Bluetooth slot connects power and routes TX/RX cleanly to pins D6 and D7 via DIP switches S1-7 and S1-8.",
      "de": "Das HC-05-Modul ist eine klassische 2,4-GHz-Bluetooth-Seriellbrücke (SPP). Sein Funkchip wandelt normale 9600-Baud-UART-Zeichen vom K-Comp in verschlüsselte Bluetooth-Funkpakete für Smartphone oder PC um — und umgekehrt für empfangene Befehle. Durch direktes Einstecken in den K-Comp-Onboard-Steckplatz werden Stromversorgung sowie die gekreuzten TX/RX-Leitungen über die DIP-Schalter S1-7 und S1-8 sauber auf D6 und D7 geschaltet.",
      "sq": "HC-05 është një urë serike Bluetooth 2.4 GHz. Çipi i tij radio kthen bajtet serike UART 9600 baud nga K-Comp në paketa Bluetooth për telefonin ose kompjuterin dhe anasjelltas. Futja direkte në slotin e integruar të K-Comp lidh automatikisht ushqimin dhe linjat TX/RX te D6/D7 përmes çelësave DIP S1-7 dhe S1-8."
    },
    "flow": {
      "en": [
        "K-Comp V2",
        "Slot D6/D7 (S1-7,8)",
        "HC-05 Bluetooth Chip",
        "2.4 GHz Radio",
        "Smartphone / PC"
      ],
      "de": [
        "K-Comp V2",
        "Slot D6/D7 (S1-7,8)",
        "HC-05 Bluetooth-Chip",
        "2,4-GHz-Funk",
        "Smartphone / PC"
      ],
      "sq": [
        "K-Comp V2",
        "Sloti D6/D7 (S1-7,8)",
        "Çipi Bluetooth HC-05",
        "Radio 2.4 GHz",
        "Smartphone / PC"
      ]
    },
    "flowNote": {
      "en": "Onboard Wireless Slot (bidirectional): no jumper wires required — simply flip DIP S1-7 and S1-8 ON.",
      "de": "Onboard-Wireless-Slot (bidirektional): keine Jumper-Kabel nötig — einfach DIP S1-7 und S1-8 auf ON stellen.",
      "sq": "Sloti i integruar Wireless (dydrejtimësh): nuk duhen tela jumper — vetëm ndizni DIP S1-7 dhe S1-8."
    },
    "extraTips": {
      "en": [
        "If typed messages from a phone app are ignored, enable \"CR+LF\" (newline) in the Bluetooth terminal app settings."
      ],
      "de": [
        "Werden gesendete Texte aus der Smartphone-App ignoriert, in den App-Einstellungen Zeilenende „CR+LF“ aktivieren."
      ],
      "sq": [
        "Nëse teksti nga aplikacioni i telefonit injorohet, aktivizoni \"CR+LF\" në cilësimet e terminalit Bluetooth."
      ]
    }
  },
  "dc-motor": {
    "dir": "out",
    "electrical": {
      "en": "Inside a brushed DC gearmotor, current flowing through copper armature coils inside a permanent-magnet stator generates electromagnetic torque (Lorentz force) that spins the shaft, while plastic reduction gears trade high RPM for usable wheel torque. Reversing current polarity reverses spin direction. Because startup stall currents reach 300–800 mA and inductive kickback voltages spike when stopping, a DC motor must never touch ATmega328P pins directly — it always connects through an H-bridge driver like the TB6612FNG.",
      "de": "Im Gleichstrom-Getriebemotor erzeugt Strom durch Kupferspulen im Feld eines Permanentmagneten ein Drehmoment (Lorentzkraft), das über ein Untersetzungsgetriebe kräftig ein Rad antreibt. Umpolen kehrt die Drehrichtung um. Da Anlaufströme 300–800 mA erreichen und beim Abschalten hohe Induktionsspannungen entstehen, darf ein DC-Motor niemals direkt an ATmega328P-Pins — er läuft zwingend über eine H-Brücke wie das TB6612FNG-Shield.",
      "sq": "Brenda motorit DC me ingranazhe, rryma në bobinat e bakrit brenda fushës së magnetit krijon moment rrotullues (forca e Lorencit), ndërsa ndërrimi i polaritetit kthen drejtimin. Për shkak të rrymave të larta të nisjes (300–800 mA) dhe tensionit induktiv, motori DC nuk lidhet kurrë direkt te pinat e ATmega328P, por gjithmonë përmes një ure-H si TB6612FNG."
    },
    "flow": {
      "en": [
        "K-Comp V2",
        "I²C → TB6612FNG",
        "External Battery (VM)",
        "H-Bridge Polarity/PWM",
        "Wheel Rotation"
      ],
      "de": [
        "K-Comp V2",
        "I²C → TB6612FNG",
        "Externe Batterie (VM)",
        "H-Brücke Polung/PWM",
        "Rad-Drehung"
      ],
      "sq": [
        "K-Comp V2",
        "I²C → TB6612FNG",
        "Bateri e jashtme (VM)",
        "Ura-H Polaritet/PWM",
        "Rrotullimi i rrotës"
      ]
    },
    "flowNote": {
      "en": "Driver-only actuator: wires exclusively to TB6612FNG motor outputs (A1/A2 or B1/B2), powered by an external battery pack.",
      "de": "Nur über Treiber: wird ausschließlich an die Motorausgänge (A1/A2 oder B1/B2) des TB6612FNG mit externer Batterie angeschlossen.",
      "sq": "Vetëm me draiver: lidhet ekskluzivisht te daljet e motorit (A1/A2 ose B1/B2) të TB6612FNG me bateri të jashtme."
    },
    "extraTips": {
      "en": [
        "If a robot wheel spins backwards compared to your code, simply swap its two wires at the TB6612FNG screw terminal."
      ],
      "de": [
        "Dreht ein Rad falsch herum, einfach die beiden Motorkabel an der Schraubklemme des TB6612FNG tauschen."
      ],
      "sq": [
        "Nëse një rrotë rrotullohet mbrapsht, thjesht ndërroni dy telat e saj te terminali i TB6612FNG."
      ]
    }
  },
  "ad8232": {
    "dir": "in",
    "electrical": {
      "en": "Every heartbeat triggers tiny bio-electrical waves (~1 mV) across your skin — far too weak and noisy for a microcontroller to measure directly. The AD8232 is a specialized instrumentation amplifier powered strictly at 3.3V. Using three adhesive gel electrodes (RA, LA, RL), it amplifies the tiny voltage difference between left and right sides while canceling 50 Hz room-hum interference and outputs a clean 0–3.3V analog ECG waveform on OUTPUT. Two digital pins (LO+ / LO−) flag loose electrodes.",
      "de": "Jeder Herzschlag erzeugt winzige bioelektrische Spannungswellen (~1 mV) auf der Haut — viel zu schwach und verrauscht für einen direkten Mikrocontroller-Eingang. Der AD8232 ist ein spezialisierter Instrumentenverstärker (streng 3,3V!): Über drei Klebeelektroden (RA, LA, RL) verstärkt er die winzige Differenzspannung, filtert 50-Hz-Netzbrummen heraus und liefert an OUTPUT eine saubere 0–3,3V-EKG-Kurve. Zwei Digitalpins (LO+ / LO−) melden sofort abgelöste Elektroden.",
      "sq": "Çdo rrahje zemre krijon valë bio-elektrike shumë të dobëta (~1 mV) në lëkurë — tepër të vogla dhe me zhurmë për t’u matur direkt. AD8232 është një amplifikator i specializuar instrumentimi (rreptësisht 3.3V!) që përmes tre elektrodave me xhel (RA, LA, RL) zmadhon diferencën e tensionit, eliminon zhurmën 50 Hz të rrjetit dhe nxjerr valën e pastër EKG 0–3.3V në OUTPUT, ndërsa LO+ / LO− sinjalizojnë elektrodat e shkëputura."
    },
    "flow": {
      "en": [
        "Heart Bio-Signal (~1 mV)",
        "3 Gel Electrodes",
        "AD8232 Amp + Filter",
        "Analog OUT + LO+/LO−",
        "K-Comp ADC + Digital"
      ],
      "de": [
        "Herz-Biosignal (~1 mV)",
        "3 Klebeelektroden",
        "AD8232 Verstärker",
        "Analog OUT + LO+/LO−",
        "K-Comp ADC + Digital"
      ],
      "sq": [
        "Biosinjali (~1 mV)",
        "3 Elektroda me xhel",
        "Amplifikatori AD8232",
        "Analog OUT + LO+/LO−",
        "ADC + Dixhital K-Comp"
      ]
    },
    "flowNote": {
      "en": "Analog + 2 Digital inputs: strictly 3.3V! OUTPUT → analog pin; LO+ / LO− → digital pins for lead-off detection.",
      "de": "Analog + 2 Digitaleingänge: streng 3,3V! OUTPUT → Analog-Pin; LO+ / LO− → Digital-Pins zur Elektroden-Erkennung.",
      "sq": "Analog + 2 Hyrje Dixhitale: rreptësisht 3.3V! OUTPUT → pin analog; LO+ / LO− → pina dixhitalë për kontroll elektrodash."
    },
    "extraTips": {
      "en": [
        "Sit still during measurement — flexing arm or chest muscles generates strong EMG noise that masks the ECG heartbeat wave."
      ],
      "de": [
        "Während der Messung ruhig sitzen — Muskelanspannung in Armen oder Brust erzeugt starke Störsignale, die die EKG-Kurve überdecken."
      ],
      "sq": [
        "Qëndroni pa lëvizur gjatë matjes — tensionimi i muskujve krijon zhurmë që mbulon valën EKG."
      ]
    }
  },
  "rf433-tx": {
    "dir": "out",
    "electrical": {
      "en": "This compact FS1000A module is a 433.92 MHz ASK/OOK (Amplitude Shift Keying / On-Off Keying) radio transmitter built around a SAW resonator oscillator. Whenever K-Comp drives the DATA pin HIGH, the transmitter broadcasts a 433 MHz radio carrier through its antenna; when DATA is LOW, the carrier turns off. The RadioHead (RH_ASK) library encodes your bytes with balanced bit timing and a checksum so a companion 433 MHz receiver can recover short packets reliably.",
      "de": "Dieses kompakte FS1000A-Modul ist ein 433,92-MHz-ASK/OOK-Funksender (On-Off-Keying) mit einem präzisen SAW-Resonator. Schaltet das K-Comp den DATA-Pin auf HIGH, sendet der Oszillator ein 433-MHz-Funksignal über die Antenne; bei LOW verstummt der Träger. Die Bibliothek (RH_ASK) verpackt deine Daten mit synchronisierten Bit-Mustern und Prüfsumme, sodass ein 433-MHz-Empfänger kurze Nachrichten zuverlässig dekodiert.",
      "sq": "Ky modul kompakt FS1000A është një transmetues radio 433.92 MHz ASK/OOK (On-Off Keying) me rezonator preciz SAW. Kur K-Comp e çon pinin DATA në HIGH, oshilatori transmeton valën bartëse 433 MHz përmes antenës; kur DATA është LOW, bartësi fiket. Biblioteka RadioHead (RH_ASK) paketon bajtet tuaja me sinkronizim bitash dhe shumë kontrolli që marrësi 433 MHz t’i rikuperojë mesazhet me besueshmëri."
    },
    "flow": {
      "en": [
        "K-Comp V2 (RH_ASK)",
        "Digital DATA Pin",
        "433 MHz SAW Oscillator",
        "17.3 cm Wire Antenna",
        "433 MHz Radio Waves"
      ],
      "de": [
        "K-Comp V2 (RH_ASK)",
        "Digitaler DATA-Pin",
        "433-MHz-SAW-Oszillator",
        "17,3-cm-Drahtantenne",
        "433-MHz-Funkwellen"
      ],
      "sq": [
        "K-Comp V2 (RH_ASK)",
        "Pini dixhital DATA",
        "Oshilatori 433 MHz",
        "Antenë teli 17.3 cm",
        "Valë radio 433 MHz"
      ]
    },
    "flowNote": {
      "en": "Digital output (one-way): wire DATA to any free digital pin; attach a 17.3 cm straight wire antenna for good range.",
      "de": "Digitalausgang (Einweg): DATA an einen freien Digital-Pin; eine 17,3 cm lange Drahtantenne erhöht die Reichweite enorm.",
      "sq": "Dalje dixhitale (njëdrejtimëshe): lidhni DATA te çdo pin dixhital i lirë; shtoni tel 17.3 cm si antenë."
    },
    "extraTips": {
      "en": [
        "Keep packets short (e.g., 1–16 bytes) and note that RH_ASK uses Timer1 internally (avoid pairing with SG90 servos on the same board)."
      ],
      "de": [
        "Pakete kurz halten (z. B. 1–16 Byte); RH_ASK nutzt intern Timer1 (daher nicht zusammen mit SG90-Servos auf demselben Board kombinieren)."
      ],
      "sq": [
        "Mbani paketat e shkurtra (1–16 bajt); RH_ASK përdor Timer1, ndaj shmangni kombinimin me servo SG90 në të njëjtën pllakë."
      ]
    }
  },
  "rf433-rx": {
    "dir": "in",
    "electrical": {
      "en": "This 433.92 MHz ASK/OOK receiver listens continuously for amplitude-modulated radio bursts from a 433 MHz transmitter. Its tuned LC coil and amplifier detect the 433 MHz carrier wave picked up by the antenna and convert carrier presence into digital HIGH/LOW pulses on the DATA pin. Because ambient radio noise creates constant random toggles when no transmitter is sending, the RH_ASK library watches continuously for a valid preamble and checksum before delivering a verified message.",
      "de": "Dieser 433,92-MHz-ASK/OOK-Empfänger lauscht dauerhaft auf Funkpakete eines 433-MHz-Senders. Sein abgestimmter Schwingkreis und Verstärker erkennen den an der Antenne empfangenen 433-MHz-Träger und wandeln ihn in digitale HIGH/LOW-Pulse am DATA-Pin um. Da Funkrauschen im Ruhezustand ständig Zufallspulse erzeugt, wartet die RH_ASK-Bibliothek gezielt auf eine gültige Präambel samt Prüfsumme, bevor sie eine Nachricht ausgibt.",
      "sq": "Ky marrës radio 433.92 MHz ASK/OOK dëgjon vazhdimisht sinjalet me amplitudë të moduluar nga një transmetues 433 MHz. Qarku rezonues LC dhe amplifikatori i tij kapin valën bartëse përmes antenës dhe e kthejnë praninë e saj në impulse dixhitale HIGH/LOW në pinin DATA. Meqë zhurma e ambientit krijon impulse të rastësishme në gjendje qetësie, biblioteka RH_ASK filtron sinjalin dhe pranon vetëm paketa me preambulë dhe kontroll të saktë."
    },
    "flow": {
      "en": [
        "433 MHz Radio Waves",
        "17.3 cm Antenna",
        "RF Receiver + Amp",
        "Digital DATA Pin",
        "K-Comp V2 (RH_ASK)"
      ],
      "de": [
        "433-MHz-Funkwellen",
        "17,3-cm-Antenne",
        "RF-Empfänger + Amp",
        "Digitaler DATA-Pin",
        "K-Comp V2 (RH_ASK)"
      ],
      "sq": [
        "Valë radio 433 MHz",
        "Antenë 17.3 cm",
        "Marrësi RF + Amp",
        "Pini dixhital DATA",
        "K-Comp V2 (RH_ASK)"
      ]
    },
    "flowNote": {
      "en": "Digital input (one-way): connect DATA to any free digital pin; both center DATA pins on the board are electrically identical.",
      "de": "Digitaleingang (Einweg): DATA an einen freien Digital-Pin anschließen; die beiden mittleren DATA-Pins sind intern verbunden.",
      "sq": "Hyrje dixhitale (njëdrejtimëshe): lidhni DATA te çdo pin dixhital i lirë; dy pinat e mesit DATA janë identikë."
    },
    "extraTips": {
      "en": [
        "Keep the receiver away from motors or OLED wiring if range drops — switching electronics can emit 433 MHz interference."
      ],
      "de": [
        "Empfänger möglichst etwas entfernt von Motoren oder Displays platzieren, da Schaltstörungen die 433-MHz-Reichweite mindern können."
      ],
      "sq": [
        "Mbajeni marrësin larg motorëve nëse ulet rrezja — qarqet me zhurmë elektrike mund të pengojnë sinjalin 433 MHz."
      ]
    }
  },
  "tft-gc9a01": {
    "dir": "out",
    "electrical": {
      "en": "This 1.28-inch circular color display packs a 240×240 pixel TFT-LCD glass matrix illuminated by a white LED backlight and controlled by an onboard display driver with its own video frame buffer. Instead of storing 115 KB of color pixels inside K-Comp’s 2 KB SRAM, K-Comp sends compact drawing commands (lines, shapes, text, gauges) over the two-wire I²C bus (SDA/SCL at address 0x3D). The display controller updates its internal pixel memory and drives every RGB subpixel continuously.",
      "de": "Dieses runde 1,28-Zoll-Farbdisplay besitzt eine 240×240-Pixel-TFT-LCD-Matrix mit weißer Hintergrundbeleuchtung und eigenem Grafikspeicher im Display-Controller. Statt 115 KB Bilddaten im knappen 2-KB-SRAM des K-Comp zu halten, sendet das K-Comp kompakte Zeichenbefehle (Linien, Kreise, Text, Zeiger) über den Zweidraht-I²C-Bus (SDA/SCL, Adresse 0x3D). Der Display-Controller aktualisiert seinen internen Bildspeicher und steuert alle RGB-Pixel selbstständig an.",
      "sq": "Ky ekran rrethor me ngjyra 1.28\" ka matricë 240×240 pikselë TFT-LCD me ndriçim prapa dhe memorie grafike të vetën. Në vend që pikselët të zënë 2 KB SRAM të K-Comp, K-Comp dërgon komanda kompakte vizatimi përmes busit I²C (SDA/SCL, adresa 0x3D), ndërsa kontrolluesi i ekranit përditëson vazhdimisht të gjithë pikselët RGB."
    },
    "flow": {
      "en": [
        "K-Comp V2",
        "I²C Commands (0x3D)",
        "TFT Controller + VRAM",
        "240×240 RGB Matrix",
        "Round Color Screen"
      ],
      "de": [
        "K-Comp V2",
        "I²C-Befehle (0x3D)",
        "TFT-Controller + VRAM",
        "240×240-RGB-Matrix",
        "Rundes Farbdisplay"
      ],
      "sq": [
        "K-Comp V2",
        "Komanda I²C (0x3D)",
        "Kontrolluesi + VRAM",
        "Matrica 240×240 RGB",
        "Ekrani rrethor me ngjyra"
      ]
    },
    "flowNote": {
      "en": "I²C bus (0x3D): connect VCC, GND, SCL, and SDA to any I²C header (H1–H3); leave unused pins unconnected.",
      "de": "I²C-Bus (0x3D): VCC, GND, SCL und SDA an H1–H3 anschließen; die ausgegrauten Pins bleiben frei.",
      "sq": "Busi I²C (0x3D): lidhni VCC, GND, SCL dhe SDA te H1–H3; pinat e hijezuar mbeten të palidhur."
    },
    "extraTips": {
      "en": [
        "Only redraw areas that actually changed (instead of clearing the full screen every frame) for crisp, flicker-free animations over I²C."
      ],
      "de": [
        "Für flüssige, flackerfreie Anzeigen nur die geänderten Bereiche neu zeichnen statt bei jedem Durchlauf den gesamten Bildschirm zu löschen."
      ],
      "sq": [
        "Rivizatoni vetëm zonat që ndryshojnë në vend që të fshini të gjithë ekranin çdo cikël për animacion të pastër pa dridhje."
      ]
    }
  }
};
