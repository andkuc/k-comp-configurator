# ==========================================================================
# Project: IoT Sensor Node
# ESP32-S3 DevKit MicroPython Hardware Initialization
# Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: micropython-esp32
# Generated with K-Comp Configurator
# ==========================================================================

from machine import Pin, I2C, UART
import time
import neopixel
import network

# --- Pin & Bus Constants ---
ONBOARD_RGB_PIN = 48
I2C_SDA_PIN = 8
I2C_SCL_PIN = 9
I2C_FREQ_HZ = 400_000
BMI160_ADDR = 0x69
AHT10_ADDR = 0x38
GY_NEO6M_RX_PIN = 18
GY_NEO6M_TX_PIN = 17

# --- Hardware Interfaces ---
wlan = network.WLAN(network.STA_IF)
rgb_led = neopixel.NeoPixel(Pin(ONBOARD_RGB_PIN), 1)
i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=I2C_FREQ_HZ)
gy_neo6m_uart = UART(1, baudrate=9600, tx=Pin(GY_NEO6M_TX_PIN), rx=Pin(GY_NEO6M_RX_PIN))  # GY-NEO6M GPS (HW-UART1)

def setup():
    wlan.active(True)  # Note: ADC2 pins cannot be used while Wi-Fi is active
    # wlan.connect("SSID", "PASSWORD")
    rgb_led[0] = (0, 16, 32)  # Built-in addressable RGB LED
    rgb_led.write()
    found_i2c = i2c.scan()
    print("I2C devices:", [hex(a) for a in found_i2c])
    if BMI160_ADDR not in found_i2c:
        print("WARNING: GY-BMI160 (0x69) not found on I2C bus!")
    if AHT10_ADDR not in found_i2c:
        print("WARNING: AHT10 (0x38) not found on I2C bus!")
    print("All ESP32-S3 DevKit modules initialized.")

def loop():
    # TODO: Read/control GY-BMI160 over I2C (BMI160_ADDR)
    # TODO: Read/control AHT10 over I2C (AHT10_ADDR)
    # if gy_neo6m_uart.any(): gy_neo6m_data = gy_neo6m_uart.read()  # GY-NEO6M GPS
    time.sleep_ms(10)

if __name__ == "__main__":
    setup()
    while True:
        loop()