/*
 * Project: Starter Lab
 * K-Comp V2 Hardware Initialization
 * DIP S1: S1-1:ON S1-2:ON S1-3:ON S1-4:ON S1-5:ON S1-6:OFF S1-7:OFF S1-8:OFF
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <kcomp_oled.h>
#include <kcomp_led.h>
#include <kcomp_potentiometer.h>
#include <kcomp_button_start.h>
#include <kcomp_button_select.h>
#include <kcomp_bmi160.h>
#include <kcomp_servo_sg90.h>
#include <kcomp_ch9329_hid.h>

#define SERVO180_PIN 9
#define HID_RX_PIN 6
#define HID_TX_PIN 7

void setup() {
  Serial.begin(115200);
  if (!initDisplay()) {
    Serial.println(F("CRITICAL ERROR: OLED init failed!"));
    while (1);
  }
  initLed();
  initPotentiometer();
  initButtonStart();
  initButtonSelect();
  if (!initBMI160()) {
    Serial.println(F("CRITICAL ERROR: GY-BMI160 init failed! Check wiring."));
    while (1);
  }
  initServo(0, SERVO180_PIN, SERVO_TYPE_180);
  initCH9329(HID_RX_PIN, HID_TX_PIN);
  Serial.println(F("All K-Comp V2 modules initialized."));
}

void loop() {
  updateButtonStart();
  updateButtonSelect();
  // uint8_t val = getPotentiometerValue(); // 0..100%
  // Timing: updateButtonStart() requires <= 20 ms loop cadence (avoid blocking delay())
  // Timing: updateButtonSelect() requires <= 20 ms loop cadence (avoid blocking delay())
  // BMI160Data imu = getBMI160Data(); // imu.angleX (Pitch), imu.angleY (Roll), imu.angleZ (Yaw)
  // setServoAngle(0, 90);
  // moveCH9329Mouse(dx, dy); // or typeCH9329Text("Hi");
}