/*
 * Project: Biometric & Dual-UART Lab
 * ESP32-S3 DevKit Hardware Initialization
 * Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: generic-scaffold
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <WiFi.h>
#include <Wire.h>

#define I2C_SDA_PIN 8
#define I2C_SCL_PIN 9
#define MAX30102_ADDR 0x57
#define AD8232_OUTPUT_PIN 4
#define AD8232_LO_PLUS_PIN 5
#define AD8232_LO_MINUS_PIN 6
#define GY_NEO6M_RX_PIN 18
#define GY_NEO6M_TX_PIN 17
#define AS608_RX_PIN 41
#define AS608_TX_PIN 42

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA); // Note: ADC2 pins cannot be used while Wi-Fi is active
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  Wire.beginTransmission(MAX30102_ADDR);
  if (Wire.endTransmission() != 0) {
    Serial.println("MAX30102 (0x57) not found on I2C bus!");
    while (1) { delay(10); }
  }
  pinMode(AD8232_OUTPUT_PIN, INPUT); // 12-bit ADC (0..4095, max 3.3V!)
  pinMode(AD8232_LO_PLUS_PIN, INPUT); // AD8232 ECG Monitor (LO+)
  pinMode(AD8232_LO_MINUS_PIN, INPUT); // AD8232 ECG Monitor (LO-)
  Serial2.begin(9600, SERIAL_8N1, GY_NEO6M_RX_PIN, GY_NEO6M_TX_PIN); // GY-NEO6M GPS (HW-UART2)
  Serial1.begin(57600, SERIAL_8N1, AS608_RX_PIN, AS608_TX_PIN); // AS608 Fingerprint (HW-UART1)
  Serial.println("All ESP32-S3 DevKit modules initialized.");
}

void loop() {
  // TODO: Read/control MAX30102 over I2C (MAX30102_ADDR)
  // int raw_ad8232 = analogRead(AD8232_OUTPUT_PIN);
  // if (Serial2.available()) { uint8_t b = Serial2.read(); } // GY-NEO6M GPS (HW-UART2)
  // if (Serial1.available()) { uint8_t b = Serial1.read(); } // AS608 Fingerprint (HW-UART1)
}