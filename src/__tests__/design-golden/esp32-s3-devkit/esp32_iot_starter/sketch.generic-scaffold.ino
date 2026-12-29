/*
 * Project: IoT Sensor Node
 * ESP32-S3 DevKit Hardware Initialization
 * Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: generic-scaffold
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <WiFi.h>
#include <Wire.h>

#define ONBOARD_RGB_PIN 48
#define I2C_SDA_PIN 8
#define I2C_SCL_PIN 9
#define BMI160_ADDR 0x69
#define AHT10_ADDR 0x38
#define GY_NEO6M_RX_PIN 18
#define GY_NEO6M_TX_PIN 17

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA); // Note: ADC2 pins cannot be used while Wi-Fi is active
  // rgbLedWrite(ONBOARD_RGB_PIN, 0, 16, 32); // Built-in addressable RGB LED
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  Wire.beginTransmission(BMI160_ADDR);
  if (Wire.endTransmission() != 0) {
    Serial.println("GY-BMI160 (0x69) not found on I2C bus!");
    while (1) { delay(10); }
  }
  Wire.beginTransmission(AHT10_ADDR);
  if (Wire.endTransmission() != 0) {
    Serial.println("AHT10 (0x38) not found on I2C bus!");
    while (1) { delay(10); }
  }
  Serial1.begin(9600, SERIAL_8N1, GY_NEO6M_RX_PIN, GY_NEO6M_TX_PIN); // GY-NEO6M GPS (HW-UART1)
  Serial.println("All ESP32-S3 DevKit modules initialized.");
}

void loop() {
  // TODO: Read/control GY-BMI160 over I2C (BMI160_ADDR)
  // TODO: Read/control AHT10 over I2C (AHT10_ADDR)
  // if (Serial1.available()) { uint8_t b = Serial1.read(); } // GY-NEO6M GPS (HW-UART1)
}