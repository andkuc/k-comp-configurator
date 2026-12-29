/*
 * Project: Silent Pocket Tool
 * Tiny Arc Buddy Hardware Initialization
 * DIP S1: S1-1:OFF
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

#include <TinyArcBuddy.h>

void setup() {
  oledInit();
  oledTextCenter(3, "HELLO!");
  btnInit();
}

void loop() {
  btnUpdate();
  if (btnClicked(BTN_FIRE)) {
    // Action on FIRE click
  }
  // Timing: btnUpdate() requires <= 20 ms loop cadence (avoid blocking delay())
}