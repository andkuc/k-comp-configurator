---
docQuality: reviewed
friendlyName: Digital Scale / Weight Sensor
subtitle: 24-Bit Load Cell Weight ADC
maxReason: Uses 2 digital pins and a single calibration instance in kcomp_hx711.h.
protoNote: Use the red Prototyping Area to connect the 4 half-bridge load cells cleanly into a Wheatstone bridge.
howToConnect: Connect VCC→5V, GND→GND, DT (Data) → D2, and SCK (Clock) → D8 (or any two free digital pins). Wire the load cells to E+/E−/A+/A−.
summary: The Digital Weight Sensor combines an aluminum load cell bar with the HX711 24-bit amplifier module. It measures physical force and translates it into an accurate weight reading in grams (g).
ideas:
  - Digital gram scale on OLED
  - Smart snack / water-bottle weight tracker
  - Postage / backpack weight meter
flowDir: in
flow:
  - Object Weight
  - Aluminum Beam Flexes
  - Strain Gauges
  - HX711 24-Bit ADC
  - MCU
flowNote: Wheatstone bridge micro-voltages are amplified (Gain 128) and shifted out as 24-bit digital data.
hardwarePitfalls:
  - critical: Mount the aluminum beam with spacers in a Z-shape (arrow pointing down) so the center necks flex freely without rubbing.
  - warning: A 1 kg load cell bends further per gram than a 5 kg load cell; always match the scale factor or calibrate with a known weight.
---

A microcontroller cannot measure weight directly, so the sensor converts mechanical bending into an electrical signal using three main parts:

- **The Bending Beam:** The aluminum bar has a cutout in the center. When weight pushes down on the free end, the thin aluminum necks flex microscopically like a stiff spring.
- **The Strain Gauges:** Four gauges are glued to the necks under the white seal. They are wired together into a *Wheatstone bridge* that produces a tiny voltage when the metal stretches.
- **The 24-Bit Amplifier (HX711):** Because the bridge signal is too small for the controller to read directly, the HX711 chip amplifies it (Gain `128`) and converts it into a 24-bit digital number.

**How it calculates weight:** First, the K-Comp reads the empty scale to save the zero point (*Tare Offset*). When you place an object on the platform, the library subtracts the Tare Offset and divides the net change by a scale factor: `Weight (g) = (Raw Reading − Tare Offset) / Scale Factor`.
