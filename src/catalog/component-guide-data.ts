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
  },
  "oled-ssd1306": {
    "dir": "out",
    "electrical": {
      "en": "An OLED panel consists of 128×64 microscopic organic light-emitting diodes driven by the SSD1306 controller IC. Because each lit pixel emits its own light without a backlight, contrast is razor-sharp and power draw scales directly with the number of white pixels. The MCU prepares an in-RAM pixel buffer (1024 bytes) and transfers it over the 2-wire I²C bus.",
      "de": "Ein OLED-Panel besteht aus 128×64 winzigen organischen Leuchtdioden, gesteuert vom SSD1306-Controller. Da jedes aktive Pixel selbst leuchtet (keine Hintergrundbeleuchtung), ist der Kontrast gestochen scharf und der Stromverbrauch hängt direkt von der Anzahl heller Pixel ab. Der Mikrocontroller schreibt Bilddaten über den Zweidraht-I²C-Bus.",
      "sq": "Paneli OLED përbëhet nga 128×64 dioda organike të kontrolluara nga çipi SSD1306. Çdo piksel ndriçon vetë pa dritë prapavije, duke dhënë kontrast të lartë dhe komunikim të thjeshtë përmes busit I²C."
    },
    "flow": {
      "en": ["MCU Framebuffer", "I²C (SDA/SCL)", "SSD1306 Driver", "128×64 OLED Pixels"],
      "de": ["MCU-Framebuffer", "I²C (SDA/SCL)", "SSD1306-Treiber", "128×64 OLED-Pixel"],
      "sq": ["Buferi MCU", "I²C (SDA/SCL)", "Kontrolluesi SSD1306", "Pikselët OLED 128×64"]
    },
    "flowNote": {
      "en": "I²C bus (default 0x3C, optional 0x3D): works at 3.3 V or 5 V and shares SDA/SCL with other I²C modules.",
      "de": "I²C-Bus (Standard 0x3C, optional 0x3D): läuft an 3,3 V oder 5 V und teilt SDA/SCL mit anderen I²C-Modulen.",
      "sq": "Busi I²C (0x3C ose 0x3D): punon me 3.3 V ose 5 V dhe ndan SDA/SCL me module të tjera."
    },
    "extraTips": {
      "en": ["Verify the printed GND/VCC pin order on your module before connecting power — two common pinouts exist."],
      "de": ["Vor dem Einschalten die aufgedruckte GND/VCC-Reihenfolge am Modul prüfen — es gibt zwei verbreitete Pinbelegungen."],
      "sq": ["Kontrolloni renditjen GND/VCC në pllakë para ushqimit — ekzistojnë dy variante të zakonshme."]
    }
  },
  "led-single": {
    "dir": "out",
    "electrical": {
      "en": "A Light-Emitting Diode conducts current in one direction once the forward voltage (~1.8–2.1 V for red) is exceeded. Because its internal resistance drops sharply above threshold, a series resistor (220 Ω–330 Ω) is mandatory to limit current to ~10–15 mA and protect both the LED and the MCU output driver.",
      "de": "Eine Leuchtdiode leitet ab ihrer Flussspannung (~1,8–2,1 V bei Rot) sehr niederohmig in Durchlassrichtung. Ein Vorwiderstand (220 Ω–330 Ω) begrenzt den Strom zuverlässig auf ~10–15 mA und schützt sowohl die LED als auch den Ausgangstreiber des Mikrocontrollers.",
      "sq": "Dioda LED përcjell rrymë në një drejtim mbi tensionin e pragut (~2 V). Rezistori në seri (220 Ω–330 Ω) kufizon rrymën në ~10–15 mA për të mbrojtur LED-in dhe pinin GPIO."
    },
    "flow": {
      "en": ["GPIO / PWM Pin", "220 Ω Resistor", "5 mm LED", "GND"],
      "de": ["GPIO- / PWM-Pin", "220-Ω-Vorwiderstand", "5-mm-LED", "GND"],
      "sq": ["Pini GPIO / PWM", "Rezistori 220 Ω", "LED 5 mm", "GND"]
    },
    "flowNote": {
      "en": "Use digitalWrite() for ON/OFF or PWM (analogWrite / LEDC) for smooth brightness control.",
      "de": "Mit digitalWrite() schalten oder per PWM (analogWrite / LEDC) stufenlos dimmen.",
      "sq": "Përdorni digitalWrite() për ndezje/fikje ose PWM për rregullim ndriçimi."
    },
    "extraTips": {
      "en": ["Never wire a bare LED directly to a GPIO pin without a series resistor."],
      "de": ["Niemals eine nackte LED ohne Vorwiderstand direkt an einen GPIO-Pin anschließen."],
      "sq": ["Asnjëherë mos lidhni një LED direkt në pinin GPIO pa rezistor kufizues."]
    }
  },
  "push-button": {
    "dir": "in",
    "electrical": {
      "en": "A tactile switch bridges two metal contacts when pressed. Wiring the switch between a GPIO pin and GND while enabling the MCU's internal pull-up resistor (INPUT_PULLUP) avoids floating inputs: the pin reads HIGH at rest and cleanly drops to LOW while pressed.",
      "de": "Ein Taster verbindet beim Drücken zwei Metallkontakte. Schließt man ihn zwischen GPIO-Pin und GND an und aktiviert den internen Pull-Up-Widerstand (INPUT_PULLUP), verhindert man offene Eingänge: ungedrückt liegt HIGH an, gedrückt sauber LOW.",
      "sq": "Butoni taktil mbyll kontaktin drejt GND kur shtypet. Me INPUT_PULLUP të aktivizuar, pini lexon HIGH në qetësi dhe bie pastër në LOW gjatë shtypjes."
    },
    "flow": {
      "en": ["Finger Press", "Contact to GND", "Internal Pull-Up", "GPIO Input"],
      "de": ["Tastendruck", "Kontakt gegen GND", "Interner Pull-Up", "GPIO-Eingang"],
      "sq": ["Shtypja", "Kontakti në GND", "Pull-Up i brendshëm", "Hyrja GPIO"]
    },
    "flowNote": {
      "en": "Active-LOW logic with INPUT_PULLUP: pressed == LOW. Always debounce mechanical contacts (~20 ms).",
      "de": "Active-LOW mit INPUT_PULLUP: gedrückt == LOW. Mechanische Kontakte stets ca. 20 ms entprellen.",
      "sq": "Logjikë Active-LOW me INPUT_PULLUP: shtypur == LOW. Filtroni dridhjet rreth 20 ms."
    },
    "extraTips": {
      "en": ["Use the non-blocking Debounce structure pattern so button checks never freeze your loop()."],
      "de": ["Nutze das nicht-blockierende Entprell-Strukturmuster, damit die Tasterabfrage loop() nie blockiert."],
      "sq": ["Përdorni modelin Debounce pa bllokim që loop() të mbetet i shpejtë."]
    }
  },
  "potentiometer": {
    "dir": "in",
    "electrical": {
      "en": "A rotary potentiometer is a variable voltage divider: a sliding wiper travels along a 10 kΩ resistive track connected between VCC and GND, producing a continuous analog voltage from 0 V to VCC that the MCU's ADC digitizes into a numeric value.",
      "de": "Ein Drehpotentiometer ist ein verstellbarer Spannungsteiler: Ein Schleifer fährt entlang einer 10-kΩ-Widerstandsbahn zwischen VCC und GND und liefert eine stufenlose Analogspannung von 0 V bis VCC für den ADC des Mikrocontrollers.",
      "sq": "Potenciometri rrotullues është një ndarës i ndryshueshëm tensioni 10 kΩ ndërmjet VCC dhe GND që jep tension analog 0 V deri në VCC për hyrjen ADC."
    },
    "flow": {
      "en": ["Knob Angle", "10 kΩ Voltage Divider", "0..VCC Analog", "MCU ADC"],
      "de": ["Drehwinkel", "10-kΩ-Spannungsteiler", "0..VCC Analog", "MCU-ADC"],
      "sq": ["Këndi i rrotullimit", "Ndarësi 10 kΩ", "Tension analog", "ADC e MCU"]
    },
    "flowNote": {
      "en": "Always power VCC from the board's logic voltage (3.3 V on ESP32-S3, 5 V on ATmega328P).",
      "de": "VCC immer mit der Logikspannung des Boards versorgen (3,3 V am ESP32-S3, 5 V am ATmega328P).",
      "sq": "Ushqeni VCC gjithmonë me tensionin logjik të pllakës (3.3 V në ESP32-S3, 5 V në AVR)."
    },
    "extraTips": {
      "en": ["Apply a moving average or EMA filter if ADC readings jitter by ±2–4 counts."],
      "de": ["Bei leichtem ADC-Rauschen (±2–4 Schritte) einen gleitenden Mittelwert oder EMA-Filter einsetzen."],
      "sq": ["Përdorni një filtër mesatarizues nëse vlerat ADC luhaten lehtë."]
    }
  },
  "buzzer-passive": {
    "dir": "out",
    "electrical": {
      "en": "A passive piezo buzzer contains a piezoelectric ceramic disc that flexes mechanically whenever an alternating voltage is applied. Unlike an active buzzer, it has no internal oscillator — the MCU controls pitch directly by varying the PWM/tone() square-wave frequency.",
      "de": "Ein passiver Piezo-Summer enthält eine Piezokeramik-Scheibe, die sich bei wechselnder Spannung mechanisch verformt. Da er keinen eigenen Oszillator besitzt, bestimmt die Rechteckfrequenz des Mikrocontrollers (tone() / PWM) direkt die Tonhöhe.",
      "sq": "Zilja pasive piezo përmban një disk piezoelektrik pa oshilator të brendshëm — frekuenca PWM / tone() nga mikrokontrolluesi përcakton drejtpërdrejt lartësinë e tingullit."
    },
    "flow": {
      "en": ["MCU Timer / PWM", "Square Wave (Hz)", "Piezo Disc", "Acoustic Tone"],
      "de": ["MCU-Timer / PWM", "Rechtecksignal (Hz)", "Piezoscheibe", "Akustischer Ton"],
      "sq": ["Timer / PWM i MCU", "Valë katrore (Hz)", "Disku piezo", "Tingulli"]
    },
    "flowNote": {
      "en": "Connect SIG to a PWM/digital pin and drive with tone(pin, freqHz, durationMs) or MicroPython PWM.",
      "de": "SIG an einen PWM-/Digital-Pin anschließen und mit tone(pin, freqHz, durationMs) bzw. PWM ansteuern.",
      "sq": "Lidhni SIG në një pin PWM/digjital dhe kontrollojeni me tone() ose PWM."
    },
    "extraTips": {
      "en": ["On ATmega328P, tone() uses Timer2 — avoid simultaneous Timer2 PWM on D3/D11."],
      "de": ["Am ATmega328P nutzt tone() Timer2 — daher kein gleichzeitiges Timer2-PWM an D3/D11."],
      "sq": ["Në ATmega328P, tone() përdor Timer2 — shmangni PWM njëkohësisht në D3/D11."]
    }
  },
  "joystick-2axis": {
    "dir": "in",
    "electrical": {
      "en": "A 2-axis thumbstick couples two orthogonal 10 kΩ potentiometers (VRX and VRY) to a spring-centered gimbal plus an optional push switch (SW). Deflecting the stick shifts both wiper voltages away from mid-rail (~VCC/2).",
      "de": "Ein 2-Achsen-Joystick koppelt zwei rechtwinklig angeordnete 10-kΩ-Potentiometer (VRX und VRY) mit einer federzentrierten Mechanik sowie einem optionalen Drucktaster (SW). Auslenken verschiebt die Schleiferspannungen von VCC/2 weg.",
      "sq": "Joystick-u me 2 boshte kombinon dy potenciometra 10 kΩ (VRX dhe VRY) me rikthim me sustë dhe një buton shtypjeje (SW)."
    },
    "flow": {
      "en": ["Stick Tilt X/Y", "Dual 10 kΩ Pots", "2× Analog ADC", "MCU"],
      "de": ["Auslenkung X/Y", "2× 10-kΩ-Poti", "2× Analog-ADC", "MCU"],
      "sq": ["Lëvizja X/Y", "2× Potenciometra", "2× ADC analog", "MCU"]
    },
    "flowNote": {
      "en": "Uses 2 ADC channels (VRX, VRY) + optional digital SW pin; match VCC to board logic voltage.",
      "de": "Belegt 2 ADC-Kanäle (VRX, VRY) + optionalen Digital-Pin SW; VCC an Board-Spannung anpassen.",
      "sq": "Përdor 2 kanale ADC (VRX, VRY) + pin opsional SW; përshtatni VCC me tensionin e pllakës."
    },
    "extraTips": {
      "en": ["Implement a ±5% center deadzone so tiny spring tolerances do not cause unintended drift."],
      "de": ["Eine kleine Totzone (±5 %) um die Mittelstellung verhindert ungewolltes Driften."],
      "sq": ["Shtoni një zonë të vdekur ±5% në qendër për të shmangur lëvizjen e padëshiruar."]
    }
  },
  "hc-sr04": {
    "dir": "in",
    "electrical": {
      "en": "Upon receiving a 10 µs pulse on TRIG, the HC-SR04 emits an 8-cycle 40 kHz ultrasonic burst from transmitter T and pulls ECHO HIGH until the reflected sound wave hits receiver R. Distance follows directly from the speed of sound (~343 m/s): distance_cm = echo_us × 0.0343 / 2.",
      "de": "Nach einem 10-µs-Impuls an TRIG sendet der HC-SR04 einen 40-kHz-Ultraschallburst über Sender T und hält ECHO so lange HIGH, bis das Echo am Empfänger R eintrifft. Aus der Schallgeschwindigkeit (~343 m/s) folgt: distanz_cm = echo_us × 0,0343 / 2.",
      "sq": "Pas një impulsi 10 µs në TRIG, HC-SR04 dërgon valë ultrazanore 40 kHz dhe mban ECHO HIGH derisa të kthehet jehona: distanca_cm = echo_us × 0.0343 / 2."
    },
    "flow": {
      "en": ["10 µs TRIG", "40 kHz Burst → Object", "Echo → ECHO Pulse", "MCU Time-of-Flight"],
      "de": ["10-µs-TRIG", "40-kHz-Burst → Objekt", "Echo → ECHO-Puls", "MCU-Laufzeitmessung"],
      "sq": ["TRIG 10 µs", "Valë 40 kHz → Objekt", "Jehonë → Impuls ECHO", "Matja në MCU"]
    },
    "flowNote": {
      "en": "5 V sensor: on 3.3 V boards (ESP32-S3) protect the ECHO input with a 1 kΩ / 2 kΩ resistor voltage divider (or use HC-SR04P).",
      "de": "5-V-Sensor: an 3,3-V-Boards (ESP32-S3) ECHO per 1-kΩ-/2-kΩ-Spannungsteiler schützen (oder 3,3-V-Variante HC-SR04P nutzen).",
      "sq": "Sensor 5 V: në pllaka 3.3 V (ESP32-S3) mbroni ECHO me ndarës tensioni 1 kΩ / 2 kΩ."
    },
    "extraTips": {
      "en": ["Always pass a timeout (~30000 µs) to pulseIn() so missing echoes never stall your program for a full second."],
      "de": ["Bei pulseIn() immer ein Timeout (~30000 µs) angeben, damit fehlende Echos das Programm nie eine Sekunde lang blockieren."],
      "sq": ["Përdorni gjithmonë timeout (~30000 µs) te pulseIn() që programi të mos bllokohet."]
    }
  }
};
