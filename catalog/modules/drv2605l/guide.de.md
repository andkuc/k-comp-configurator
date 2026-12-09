---
docQuality: reviewed
sourceHash: cc91e822
friendlyName: Haptik-Treiber (Vibration)
subtitle: I²C Haptik-Effekttreiber + ERM-Motor
maxReason: Feste I²C-Adresse 0x5A.
howToConnect: Verbinde VIN, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). Die beiden Drähte des Vibrationsmotors kommen an die +/−-Pads des Treibers.
summary: Das DRV2605L-Modul ist ein Hardware-Koprozessor. Seine Aufgabe ist es, die Motorphysik zu steuern. Er enthält einen internen Festwertspeicher (ROM) voller vorprogrammierter Profile — etwa genau die Spannungskurve, die einen mechanischen „Klick“, einen „Doppel-Stoß“ oder einen ausklingenden „Herzschlag“ nachbildet.
ideas:
  - Gamecontroller mit Rumble-Feedback
  - Lautloser Vibrations-Timer / Morse-Geber
  - Taktiler Navigator für Barrierefreiheit
flowDir: out
flow:
  - MCU
  - I2C-Bus (0x5A)
  - DRV2605L Controller & ROM
  - Verstärker
  - Motor (OUT)
  - Physische Vibration
flowNote: Aktives Overdrive und Gegenpol-Bremsen verwandeln ROM-Profile oder analoges Audio (IN-Pin) in präzise Haptik.
hardwarePitfalls:
  - critical: Im Audio-to-Vibe-Modus braucht die Audioquelle ein gemeinsames GND mit der MCU, sonst bleibt der Motor stumm.
  - warning: Der DRV2605L hat die feste I2C-Adresse 0x5A; ohne Multiplexer ist nur ein Modul pro I2C-Bus möglich.
---

### ⚡ Elektrische Erklärung: PWM vs. Aktive Ansteuerung

- **Reines PWM (der alte Weg):** Mit einem einfachen Transistor schaltet die **MCU** die Versorgung manuell ein und aus (`PWM`). Beim Abschalten läuft das Gewicht des Motors langsam aus, was eine „schwammige“ Vibration ergibt.
- **Aktive Ansteuerung:** Der **DRV2605L** ersetzt den Transistor durch eine aktive Verstärkerschaltung. Für einen knackigen „Klick“ legt er erst einen kurzen Spannungsimpuls (Overdrive) an, um den Motor sofort anzureißen, und polt unmittelbar danach die Spannung um, um ihn abrupt abzubremsen.

### 🧠 Kernkonzept: ROM-Speicher & Betriebsarten

Für den Betrieb konfigurierst du den Chip in einen von drei Modi:

- **ROM-Modus:** Der Chip spielt vorprogrammierte Profile aus dem Speicher ab (ERM-Bibliothek 1). Du kannst mehrere Effekte (wie `VIBE_RAMP_UP_SHORT`) in bis zu 8 Sequenz-Slots (`0`–`7`) hintereinander ketten.
- **Audio-Modus:** Ein interner Filteralgorithmus übersetzt ein AC-gekoppeltes analoges Audiosignal am `IN`-Pin direkt in fühlbare Vibration.
- **Echtzeit-Modus (RTP):** Umgeht den ROM-Speicher, sodass du rohe Leistungsstufen für benutzerdefinierte Vibrationsdauern sendest.
