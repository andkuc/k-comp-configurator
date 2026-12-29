/*
 * Project: IoT Sensor Node
 * ESP32-S3 DevKit Hardware Initialization
 * Target: ESP32-S3 DevKitC-1 (N16R8) (3.3V Logic) | Profile: kcomp-portable
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <WiFi.h>
#include <Wire.h>
#include <kcomp_bmi160.h>
#include <kcomp_aht10.h>
#include <kcomp_neo6m_gps.h>

#define ONBOARD_RGB_PIN 48
#define I2C_SDA_PIN 8
#define I2C_SCL_PIN 9
#define GPS_RX_PIN 18
#define GPS_TX_PIN 17

// BETA: GY-BMI160 K-Comp C-API header not yet verified on ESP32-S3 DevKit
// BETA: AHT10 K-Comp C-API header not yet verified on ESP32-S3 DevKit
// BETA: GY-NEO6M GPS K-Comp C-API header not yet verified on ESP32-S3 DevKit

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA); // Note: ADC2 pins cannot be used while Wi-Fi is active
  // rgbLedWrite(ONBOARD_RGB_PIN, 0, 16, 32); // Built-in addressable RGB LED
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);
  if (!initBMI160()) {
    Serial.println(F("CRITICAL ERROR: GY-BMI160 init failed! Check wiring."));
    while (1);
  }
  if (!initAHT10()) {
    Serial.println(F("CRITICAL ERROR: AHT10 init failed! Check wiring."));
    while (1);
  }
  if (!initGPS(GPS_RX_PIN, GPS_TX_PIN, 9600)) {
    Serial.println(F("CRITICAL ERROR: GY-NEO6M GPS init failed! Check wiring."));
    while (1);
  }
  Serial.println("All ESP32-S3 DevKit modules initialized.");
}

void loop() {
  updateGPS();
  // BMI160Data imu = getBMI160Data(); // imu.angleX (Pitch), imu.angleY (Roll), imu.angleZ (Yaw)
  // float tempC = getAHT10Temperature(); float hum = getAHT10Humidity();
  // GPSData gps = getGPSData(); // if (gps.valid) gps.latitude, gps.longitude
  // Timing: updateGPS() requires <= 50 ms loop cadence (avoid blocking delay())
}