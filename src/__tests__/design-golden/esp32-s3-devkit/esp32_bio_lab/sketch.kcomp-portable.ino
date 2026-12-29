/*
 * Project: Biometric & Dual-UART Lab
 * ESP32-S3 DevKit Hardware Initialization
 * Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: kcomp-portable
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <WiFi.h>
#include <Wire.h>
#include <kcomp_max30102.h>
#include <kcomp_neo6m_gps.h>
#include <kcomp_as608.h>

#define I2C_SDA_PIN 8
#define I2C_SCL_PIN 9
#define ECG_OUT_PIN 4
#define ECG_LO_PLUS 5
#define ECG_LO_MINUS 6
#define GPS_RX_PIN 18
#define GPS_TX_PIN 17
#define FP_RX_PIN 41
#define FP_TX_PIN 42

// BETA: MAX30102 K-Comp C-API header not yet verified on ESP32-S3 DevKit
// BETA: GY-NEO6M GPS K-Comp C-API header not yet verified on ESP32-S3 DevKit
// BETA: AS608 Fingerprint K-Comp C-API header not yet verified on ESP32-S3 DevKit

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA); // Note: ADC2 pins cannot be used while Wi-Fi is active
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  if (!initMAX30102()) {
    Serial.println(F("CRITICAL ERROR: MAX30102 init failed! Check wiring."));
    while (1);
  }
  pinMode(ECG_LO_PLUS, INPUT);
  pinMode(ECG_LO_MINUS, INPUT);
  if (!initGPS(GPS_RX_PIN, GPS_TX_PIN, 9600)) {
    Serial.println(F("CRITICAL ERROR: GY-NEO6M GPS init failed! Check wiring."));
    while (1);
  }
  if (!initAS608(FP_RX_PIN, FP_TX_PIN, 57600)) {
    Serial.println(F("CRITICAL ERROR: AS608 Fingerprint init failed! Check wiring."));
    while (1);
  }
  Serial.println("All ESP32-S3 DevKit modules initialized.");
}

void loop() {
  updateMAX30102();
  updateGPS();
  // uint16_t bpm = getMAX30102HeartRate(); uint8_t spo2 = getMAX30102SpO2();
  // Timing: updateMAX30102() requires <= 50 ms loop cadence (avoid blocking delay())
  // if (digitalRead(ECG_LO_PLUS) || digitalRead(ECG_LO_MINUS)) { /* leads off */ } else { int ecg = analogRead(ECG_OUT_PIN); }
  // GPSData gps = getGPSData(); // if (gps.valid) gps.latitude, gps.longitude
  // Timing: updateGPS() requires <= 50 ms loop cadence (avoid blocking delay())
  // int16_t id = scanAS608Fingerprint();
}