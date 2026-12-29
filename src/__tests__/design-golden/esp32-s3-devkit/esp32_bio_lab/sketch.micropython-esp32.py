# ==========================================================================
# Project: Biometric & Dual-UART Lab
# ESP32-S3 DevKit MicroPython Hardware Initialization
# Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: micropython-esp32
# Generated with K-Comp Configurator
# ==========================================================================

from machine import Pin, I2C, ADC, UART
import time
import network

# --- Pin & Bus Constants ---
I2C_SDA_PIN = 8
I2C_SCL_PIN = 9
I2C_FREQ_HZ = 400_000
MAX30102_ADDR = 0x57
AD8232_OUTPUT_PIN = 4
AD8232_LO_PLUS_PIN = 5
AD8232_LO_MINUS_PIN = 6
GY_NEO6M_RX_PIN = 18
GY_NEO6M_TX_PIN = 17
AS608_RX_PIN = 41
AS608_TX_PIN = 42

# --- Hardware Interfaces ---
wlan = network.WLAN(network.STA_IF)
i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=I2C_FREQ_HZ)
ad8232_output = ADC(Pin(AD8232_OUTPUT_PIN), atten=ADC.ATTN_11DB)  # 12-bit ADC (0..4095, max 3.3V!)
ad8232_lo_plus = Pin(AD8232_LO_PLUS_PIN, Pin.IN)  # AD8232 ECG Monitor (LO+)
ad8232_lo_minus = Pin(AD8232_LO_MINUS_PIN, Pin.IN)  # AD8232 ECG Monitor (LO-)
gy_neo6m_uart = UART(2, baudrate=9600, tx=Pin(GY_NEO6M_TX_PIN), rx=Pin(GY_NEO6M_RX_PIN))  # GY-NEO6M GPS (HW-UART2)
as608_uart = UART(1, baudrate=57600, tx=Pin(AS608_TX_PIN), rx=Pin(AS608_RX_PIN))  # AS608 Fingerprint (HW-UART1)

def setup():
    wlan.active(True)  # Note: ADC2 pins cannot be used while Wi-Fi is active
    # wlan.connect("SSID", "PASSWORD")
    found_i2c = i2c.scan()
    print("I2C devices:", [hex(a) for a in found_i2c])
    if MAX30102_ADDR not in found_i2c:
        print("WARNING: MAX30102 (0x57) not found on I2C bus!")
    print("All ESP32-S3 DevKit modules initialized.")

def loop():
    # TODO: Read/control MAX30102 over I2C (MAX30102_ADDR)
    # raw_ad8232 = ad8232_output.read()  # 0..4095 (AD8232 ECG Monitor)
    # if gy_neo6m_uart.any(): gy_neo6m_data = gy_neo6m_uart.read()  # GY-NEO6M GPS
    # if as608_uart.any(): as608_data = as608_uart.read()  # AS608 Fingerprint
    time.sleep_ms(10)

if __name__ == "__main__":
    setup()
    while True:
        loop()