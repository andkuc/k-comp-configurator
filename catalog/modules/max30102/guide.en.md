---
docQuality: reviewed
friendlyName: Heart Rate & Oxygen Sensor
subtitle: Optical Heart Rate & SpO2 Oximeter
maxReason: Fixed I²C address 0x57 (cannot be changed).
howToConnect: Connect VIN, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). Leave INT unconnected.
summary: The MAX30102 is a high-sensitivity optical sensor that measures Heart Rate (BPM) and Blood Oxygen Saturation (SpO2). It is found in smartwatches and hospital pulse oximeters.
ideas:
  - Fitness pulse meter on OLED
  - Stress / reaction-heartrate game
  - Lie-detector demo
flowDir: in
flow:
  - Red & IR LEDs
  - Finger Tissue
  - Photodiode & ADC
  - I2C FIFO
  - MCU
flowNote: 18-bit Red and IR samples stream at 100 Hz through the 32-sample hardware FIFO to the MCU.
hardwarePitfalls:
  - warning: Shaking your finger creates optical noise, and pressing too hard cuts off capillary blood flow and stops the reading.
  - tip: The MAX30102 uses fixed I2C address 0x57 (Part ID 0x15), so only one MAX30102 can sit on the I2C bus without a multiplexer.
---

The sensor uses two LEDs and a sensitive light detector (photodiode) to "look" through skin:

- **Red LED**: Used primarily to calculate **Oxygen Saturation**.
- **Infrared (IR) LED**: Used for the **Heart Rate** and identifying if a finger is present.

#### 📉 How the Math Works

The library runs a "Math Engine" in the background to process the data.

- **Heart Rate**: Every time your heart beats, a "wave" of blood rushes into your finger. This blood absorbs more Infrared (IR) light, causing a drop in the light bouncing back. The library measures the time between waves (using the sensor's `100 Hz` sample clock) to calculate beats per minute.
- **Oxygen Saturation (SpO2)**: Hemoglobin absorbs Red and Infrared light differently based on its oxygen level. The library calculates the ratio between these signals and uses a formula to provide a percentage, usually `95% – 100%` for healthy users.
