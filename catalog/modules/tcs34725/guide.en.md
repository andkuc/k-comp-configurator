---
docQuality: reviewed
friendlyName: RGB Color Sensor
subtitle: RGB + Clear Light Colorimeter
maxReason: Fixed I²C address 0x29 (cannot be changed).
howToConnect: Connect VIN, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). Leave LED, INT, and 3V3 unconnected.
summary: The TCS34725 Module is an optical sensor that measures the composition of light. Unlike a simple light sensor (which only measures dark vs. bright), this chip contains a grid of microscopic photodiodes covered in physical red, green, and blue glass filters.
ideas:
  - M&M / Skittles color sorter
  - Color-matching quiz game
  - Line-following / colored-zone robot
flowDir: in
flow:
  - Object
  - Bounced Light
  - RGB Filters
  - ADC
  - I2C Bus
  - MCU
flowNote: RGBC photodiodes with an IR-blocking filter measure reflected light from the onboard white LED.
hardwarePitfalls:
  - warning: If color readings look random or near zero, the object is too far away; hold objects 5 to 15 mm above the black sensor lens.
  - warning: The TCS34725 uses fixed I2C address 0x29; watch for address conflicts with ToF laser sensors on the same bus.
---

- **The "Camera Shutter" (Integration Time):** The sensor works like a digital camera. To measure color, it opens an internal electronic "shutter," collects light for a specific amount of time (e.g., `100 milliseconds`), and then closes the shutter.
- **Active Sensing (The White LED):** To read the color of a solid object (like a Lego brick), the sensor blasts the object with pure white light and measures what colors bounce back into the lens.
