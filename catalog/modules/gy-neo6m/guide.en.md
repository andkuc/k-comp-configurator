---
docQuality: reviewed
friendlyName: GPS Location Receiver
subtitle: u-blox 6M NMEA Satellite GPS
maxReason: Uses SoftwareSerial UART — ATmega328P can only listen to one SoftwareSerial port at a time.
howToConnect: "Connect VCC→5V and GND→GND. Cross the data wires: Module TX → K-Comp RX pin, and Module RX → K-Comp TX pin (e.g. D6/D7)."
summary: The NEO-6M GPS Module is a GPS receiver that picks up radio signals from satellites orbiting the Earth. It gives you the exact Location (Latitude/Longitude), Altitude, Speed, and Time.
ideas:
  - Bike speedometer & distance tracker
  - Treasure-hunt / geocaching compass
  - Exact atomic-time digital clock
flowDir: in
flow:
  - Satellites
  - Ceramic Antenna
  - GPS Chip (NEO-6M)
  - Serial Data (NMEA)
  - MCU
flowNote: Satellite timestamps are trilaterated by the NEO-6M and streamed continuously as NMEA sentences at 9600 baud.
hardwarePitfalls:
  - warning: Cold-start satellite acquisition takes 1 to 5 minutes and requires clear sky visibility (place the ceramic antenna near a window or outdoors).
  - warning: "Cross UART lines: GPS TX connects to MCU RX (e.g. D6) and GPS RX connects to MCU TX (e.g. D7)."
---

The module contains a tiny ceramic antenna and a high-sensitivity radio receiver.

- **Triangulation:** It listens for timestamps sent by satellites. By calculating how long the signal took to reach the antenna (time of flight) from at least 3 satellites, it calculates your position.
- **Communication:** It sends data to the microcontroller using **Serial Communication**. It "speaks" a language called **NMEA**, which the library translates into numbers.
