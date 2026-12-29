/*
 * Project: Arcade Console
 * Tiny Arc Buddy Hardware Initialization
 * DIP S1: S1-1:ON
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <TinyArcBuddy.h>

int16_t highScore = 0;

void setup() {
  oledInit();
  oledTextCenter(3, "HELLO!");
  btnInit();
  soundInit();
  soundTone(NOTE_C5, 100);
  highScore = storageLoadScore(APP_ID_CUSTOM);
}

void loop() {
  btnUpdate();
  if (btnClicked(BTN_FIRE)) {
    // Action on FIRE click
  }
  // Timing: btnUpdate() requires <= 20 ms loop cadence (avoid blocking delay())
}