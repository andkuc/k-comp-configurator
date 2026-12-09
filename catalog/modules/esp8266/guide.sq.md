---
docQuality: reviewed
sourceHash: 9b436774
friendlyName: Modul Wi-Fi
subtitle: Modul Wi-Fi 2.4GHz (Fole e Integruar)
maxReason: Futët drejtpërdrejt në folenë e vetme 2×4 Wireless (nuk ndahet me HC-05).
shortWarn: Përdor folenë e integruar wireless (S1-7 & S1-8 ON → rezervon D6/D7).
howToConnect: Fute drejtpërdrejt në folenë 2×4 ESP8266 në pllakën K-Comp (3.3V rregullohet automatikisht). Mbaji çelësat DIP S1-7 dhe S1-8 NDEZUR (ON).
summary: ESP8266 (ESP-01) është një kopërocesor i vogël WiFi me kosto të ulët që lidh mikrokontrolluesin tuaj me një rrjet pa tel 2.4 GHz dhe Internetin. Në vend që të shkruani vetë protokolle TCP/IP, MCU flet me ESP8266 përmes një linje të thjeshtë seriale për të marrë faqe web, API ose për të dërguar të dhëna në re.
ideas:
  - Faqe uebi Wi-Fi për temperaturën e klasës
  - Buton njoftimi IoT
  - Servo ose LED i kontrolluar nga shfletuesi
flowDir: bi
flow:
  - Ruteri WiFi & Interneti
  - Radio 2.4 GHz
  - ESP8266 (Firmware AT)
  - UART (9600 Baud)
  - MCU
flowNote: Komandat tekstuale AT kalojnë përmes UART për t'u lidhur me WiFi 2.4 GHz dhe për të shkëmbyer të dhëna TCP/HTTP/HTTPS.
hardwarePitfalls:
  - critical: ESP8266 është rreptësisht çip 3.3V (5V në VCC e djeg) dhe tërheq impulse 250–300 mA gjatë transmetimit WiFi.
  - critical: Modulet e reja ESP-01 vijnë në 115200 baud, shumë shpejt për AVR SoftwareSerial RX; uleni përgjithmonë në 9600 baud.
  - warning: Mbështet vetëm WiFi 2.4 GHz (jo 5 GHz). Në K-Comp V2, vendosni DIP S1-7 dhe S1-8 në ON (D7 = RX, D6 = TX).
---

Moduli ESP-01 vjen nga fabrika me **Firmware me Komanda AT** (si një modem klasik).

- **Komandat AT:** **MCU** dërgon komanda të shkurtra tekstuale si `AT+CWJAP` (lidhje WiFi) ose `AT+CIPSTART` (hapje socket TCP/SSL) përmes UART, ndërsa ESP8266 menaxhon brenda radion `2.4 GHz`, enkriptimin WiFi, DNS dhe TLS/SSL.
- **Furnizim Strikt `3.3V`:** Ndryshe nga modulet `5V`, ESP8266 punon në `3.3V` dhe tërheq kulme të shkurtra rryme `250–300 mA` sa herë që transmeton.
- **`9600` Baud për AVR:** Modulet e fabrikës nisin në `115200` baud, tepër shpejt për marrjen me UART softuerik në ATmega328P. Sapo të konfigurohet në `9600` baud, komunikimi bëhet plotësisht i qëndrueshëm.
