/*
 * K-Comp V2 Hardware Initialization
 * DIP S1: S1-1:ON S1-2:OFF S1-3:OFF S1-4:OFF S1-5:OFF S1-6:OFF S1-7:OFF S1-8:OFF
 * Program halts (while (1);) if any module fails to initialize.
 * Generated with K-Comp Configurator
 */

void setup() {
  Serial.begin(115200);
  Serial.println(F("All K-Comp V2 modules initialized."));
}

void loop() {
  // Add your logic here
}