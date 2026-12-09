---
docQuality: reviewed
friendlyName: Long-Range Radio Transceiver
subtitle: Long-Range 433MHz UART Transceiver
maxReason: Uses SoftwareSerial UART; one radio per K-Comp board.
howToConnect: Connect VCC→5V, GND→GND, and cross TXD → K-Comp RX and RXD → K-Comp TX. Leave SET unconnected for normal messaging.
summary: Like a wireless walkie-talkie for text data — lets two K-Comp boards send messages to each other across the classroom or schoolyard (up to hundreds of meters)!
ideas:
  - Two-board wireless chat (with CardKB)
  - Remote weather station + indoor display
  - Wireless multiplayer Tic-Tac-Toe
flowDir: bi
flow:
  - K-Comp A
  - UART (9600 Crossed)
  - HC-12 + 433 MHz Antenna
  - Radio Waves
  - HC-12 → K-Comp B
flowNote: "UART serial (bidirectional): requires 2 K-Comp boards to test; cross TXD → K-Comp RX and RXD → K-Comp TX."
hardwarePitfalls:
  - tip: Solder the spring antenna before transmitting. Pull SET→GND only when sending AT commands.
  - tip: Make sure the copper spring antenna is attached before transmitting.
  - tip: If multiple student groups test in the same room, switch channels using AT commands so signals don’t mix!
  - tip: When testing with a terminal, enable CR+LF (newline \n) so line-based receive functions know when a message ends.
---

Think of two HC-12 modules as walkie-talkies for digital text. When K-Comp sends characters as electrical 1s and 0s over the TX wire at 9600 baud, the HC-12’s radio chip modulates them onto a 433 MHz electromagnetic carrier wave and broadcasts it through the copper spring antenna. Across the room or schoolyard, a second HC-12 catches those faint ripples, demodulates them back into clean serial pulses, and feeds them into the receiving K-Comp’s RX pin.
