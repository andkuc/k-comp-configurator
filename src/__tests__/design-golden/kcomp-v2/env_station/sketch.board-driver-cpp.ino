/*
 * Project: Environmental Monitor
 * K-Comp V2 Hardware Initialization
 * DIP S1: S1-1:ON S1-2:OFF S1-3:OFF S1-4:ON S1-5:ON S1-6:OFF S1-7:OFF S1-8:OFF
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <kcomp_oled.h>
#include <kcomp_button_start.h>
#include <kcomp_button_select.h>
#include <kcomp_bmp280.h>
#include <kcomp_aht10.h>
#include <kcomp_mq_sensors.h>
#include <kcomp_ds18b20.h>

#define MQ135_PIN A3
#define DS18B20_PIN 8

void setup() {
  Serial.begin(115200);
  if (!initDisplay()) {
    Serial.println(F("CRITICAL ERROR: OLED init failed!"));
    while (1);
  }
  initButtonStart();
  initButtonSelect();
  if (!initBMP280()) {
    Serial.println(F("CRITICAL ERROR: BMP280 init failed! Check wiring."));
    while (1);
  }
  if (!initAHT10()) {
    Serial.println(F("CRITICAL ERROR: AHT10 init failed! Check wiring."));
    while (1);
  }
  initMQSensor(MQ135_PIN, MQ_SENSOR_MQ135);
  calibrateMQSensor(MQ135_PIN);
  if (!initDS18B20(DS18B20_PIN)) {
    Serial.println(F("CRITICAL ERROR: DS18B20 init failed! Check wiring."));
    while (1);
  }
  requestDS18B20();
  Serial.println(F("All K-Comp V2 modules initialized."));
}

void loop() {
  updateButtonStart();
  updateButtonSelect();
  // Timing: updateButtonStart() requires <= 20 ms loop cadence (avoid blocking delay())
  // Timing: updateButtonSelect() requires <= 20 ms loop cadence (avoid blocking delay())
  // float tempC = getBMP280Temperature(); float pa = getBMP280Pressure();
  // float tempC = getAHT10Temperature(); float hum = getAHT10Humidity();
  // uint8_t score = getMQSensorScore(MQ135_PIN); uint8_t status = getMQSensorStatus(MQ135_PIN);
  // DS18B20Data ds = getDS18B20Data(); if (ds.isValid) { /* ds.temperatureC */ requestDS18B20(); }
}