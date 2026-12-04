// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Non-K-Comp Fallback API Reference Data (K-Comp v2 libraries are served from DriverPack SSOT under src/catalog/packs/)
import type { LibraryApiEntry } from '../types';

export const LIBRARY_API: Record<string, LibraryApiEntry> = {
  "hc12": {
    "header": "SoftwareSerial.h",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "SoftwareSerial(uint8_t receivePin, uint8_t transmitPin)",
        "call": "SoftwareSerial hc12(HC12_RX_PIN, HC12_TX_PIN);",
        "phase": "setup",
        "desc": {
          "en": "Setup: Constructor to create a virtual serial port object. • receivePin: The digital pin receiving data (RX). • transmitPin: The digital pin sending data (TX).",
          "de": "Setup: Erzeugt einen virtuellen seriellen Port. • receivePin: Empfangspin (RX). • transmitPin: Sendepin (TX).",
          "sq": "Setup: Krijon portën virtuale seriale. • receivePin: Pini marrës (RX). • transmitPin: Pini dërgues (TX)."
        }
      },
      {
        "sig": "void begin(long speed)",
        "call": "hc12.begin(9600);",
        "phase": "setup",
        "desc": {
          "en": "Setup: Starts the serial connection. • speed: The baud rate (must be 9600 for HC-12).",
          "de": "Setup: Startet die serielle Funkverbindung. • speed: Baudrate (muss 9600 für HC-12 sein).",
          "sq": "Setup: Nis lidhjen seriale. • speed: Shpejtësia baud (duhet 9600 për HC-12)."
        }
      },
      {
        "sig": "int available()",
        "call": "if (hc12.available()) { /* data ready */ }",
        "phase": "input",
        "desc": {
          "en": "Check: Returns the number of bytes (characters) currently waiting in the receive buffer.",
          "de": "Prüfen: Liefert die Anzahl der Bytes (Zeichen), die im Empfangspuffer warten.",
          "sq": "Kontroll: Kthen numrin e bajtëve (karaktereve) që presin në buferin marrës."
        }
      },
      {
        "sig": "int read()",
        "call": "char c = hc12.read();",
        "phase": "input",
        "desc": {
          "en": "Action: Plucks exactly one character out of the incoming data stream. Returns -1 if no data is available.",
          "de": "Aktion: Liest exakt ein Zeichen aus dem Empfangsstrom (oder -1 wenn nichts vorliegt).",
          "sq": "Veprim: Merr saktësisht një karakter nga rrjedha hyrëse (ose -1 nëse nuk ka të dhëna)."
        }
      },
      {
        "sig": "size_t print(const char* text)",
        "call": "hc12.print(\"S\");",
        "phase": "output",
        "desc": {
          "en": "Action: Sends text wirelessly via 433 MHz radio. Returns the number of bytes written.",
          "de": "Aktion: Sendet Text drahtlos über 433-MHz-Funk. Liefert die Anzahl gesendeter Bytes.",
          "sq": "Veprim: Dërgon tekst pa tela përmes radios 433 MHz. Kthen numrin e bajtëve të dërguar."
        }
      },
      {
        "sig": "int strcmp(const char* str1, const char* str2)",
        "call": "if (strcmp(buf, \"ON\") == 0) { /* match */ }",
        "phase": "input",
        "desc": {
          "en": "Math: Compares two C-strings. Returns 0 if they match.",
          "de": "Vergleich: Vergleicht zwei C-Strings. Liefert 0 bei exakter Übereinstimmung.",
          "sq": "Krahasim: Krahason dy C-stringje. Kthen 0 nëse përputhen."
        }
      }
    ]
  },
  "hc05": {
    "header": "SoftwareSerial.h",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "SoftwareSerial(uint8_t receivePin, uint8_t transmitPin)",
        "call": "SoftwareSerial btSerial(BT_RX_PIN, BT_TX_PIN);",
        "phase": "setup",
        "desc": {
          "en": "Setup: Constructor to create a virtual serial port object. • receivePin: The digital pin receiving data (RX). • transmitPin: The digital pin sending data (TX).",
          "de": "Setup: Erzeugt einen virtuellen seriellen Port. • receivePin: Empfangspin (RX). • transmitPin: Sendepin (TX).",
          "sq": "Setup: Krijon portën virtuale seriale. • receivePin: Pini marrës (RX). • transmitPin: Pini dërgues (TX)."
        }
      },
      {
        "sig": "void begin(long speed)",
        "call": "btSerial.begin(9600);",
        "phase": "setup",
        "desc": {
          "en": "Setup: Starts the serial connection. • speed: The baud rate (must be 9600 for HC-05).",
          "de": "Setup: Startet die Bluetooth-Verbindung. • speed: Baudrate (muss 9600 für HC-05 sein).",
          "sq": "Setup: Nis lidhjen Bluetooth. • speed: Shpejtësia baud (duhet 9600 për HC-05)."
        }
      },
      {
        "sig": "int available()",
        "call": "if (btSerial.available()) { /* data ready */ }",
        "phase": "input",
        "desc": {
          "en": "Check: Returns the number of bytes (characters) currently waiting in the receive buffer.",
          "de": "Prüfen: Liefert die Anzahl der Bytes (Zeichen), die im Empfangspuffer warten.",
          "sq": "Kontroll: Kthen numrin e bajtëve (karaktereve) që presin në buferin marrës."
        }
      },
      {
        "sig": "int read()",
        "call": "char c = btSerial.read();",
        "phase": "input",
        "desc": {
          "en": "Action: Plucks exactly one character out of the incoming data stream. Returns -1 if no data is available.",
          "de": "Aktion: Liest exakt ein Zeichen aus dem Empfangsstrom (oder -1 wenn nichts vorliegt).",
          "sq": "Veprim: Merr saktësisht një karakter nga rrjedha hyrëse (ose -1 nëse nuk ka të dhëna)."
        }
      },
      {
        "sig": "size_t print(const char* text)",
        "call": "btSerial.print(\"Hello\");",
        "phase": "output",
        "desc": {
          "en": "Action: Sends text wirelessly to the smartphone screen. Returns the number of bytes written.",
          "de": "Aktion: Sendet Text drahtlos an das Smartphone-Terminal. Liefert die Anzahl gesendeter Bytes.",
          "sq": "Veprim: Dërgon tekst pa tela në ekranin e smartfonit. Kthen numrin e bajtëve të shkruar."
        }
      },
      {
        "sig": "int strcmp(const char* str1, const char* str2)",
        "call": "if (strcmp(buf, \"ON\") == 0) { /* match */ }",
        "phase": "input",
        "desc": {
          "en": "Math: Compares two C-strings. Returns 0 if they match.",
          "de": "Vergleich: Vergleicht zwei C-Strings. Liefert 0 bei exakter Übereinstimmung.",
          "sq": "Krahasim: Krahason dy C-stringje. Kthen 0 nëse përputhen."
        }
      }
    ]
  },
  "cardkb": {
    "header": "Wire.h",
    "verified": true,
    "macros": [
      "CARDKB_ADDR"
    ],
    "functions": [
      {
        "sig": "Wire.requestFrom(CARDKB_ADDR, 1)",
        "call": "Wire.requestFrom(CARDKB_ADDR, 1);\nif (Wire.available()) {\n  char key = Wire.read();\n}",
        "phase": "input",
        "desc": {
          "en": "Read Key: Requests 1 ASCII byte from CardKB at 0x5F (returns 0 if no key was pressed).",
          "de": "Taste lesen: Fragt 1 ASCII-Zeichen vom CardKB (0x5F) ab (liefert 0, wenn keine Taste gedrückt).",
          "sq": "Lexo Tastin: Kërkon 1 bajt ASCII nga CardKB në 0x5F (kthen 0 nëse asnjë tast nuk është shtypur)."
        }
      }
    ]
  },
  "rf433-tx": {
    "header": "RH_ASK.h",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "bool rfTx.init()",
        "call": "if (!rfTx.init()) { while (1); }",
        "phase": "setup",
        "desc": {
          "en": "Setup: Initializes the 433 MHz ASK transmitter driver.",
          "de": "Setup: Initialisiert den 433-MHz-ASK-Funksender.",
          "sq": "Setup: Inicializon dhënësin radio 433 MHz ASK."
        }
      },
      {
        "sig": "bool rfTx.send(uint8_t* data, uint8_t len)",
        "call": "uint8_t code = 'A';\nrfTx.send(&code, 1);\nrfTx.waitPacketSent();",
        "phase": "output",
        "desc": {
          "en": "Transmit: Sends 1 byte (or packet) over 433 MHz and waits until transmission completes.",
          "de": "Senden: Überträgt 1 Byte (oder Paket) per 433-MHz-Funk und wartet auf Abschluss.",
          "sq": "Transmeto: Dërgon 1 bajt (ose paketë) përmes 433 MHz dhe pret përfundimin."
        }
      }
    ]
  },
  "rf433-rx": {
    "header": "RH_ASK.h",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "bool rfRx.init()",
        "call": "if (!rfRx.init()) { while (1); }",
        "phase": "setup",
        "desc": {
          "en": "Setup: Initializes the 433 MHz ASK receiver driver.",
          "de": "Setup: Initialisiert den 433-MHz-ASK-Funkempfänger.",
          "sq": "Setup: Inicializon marrësin radio 433 MHz ASK."
        }
      },
      {
        "sig": "bool rfRx.recv(uint8_t* buf, uint8_t* len)",
        "call": "uint8_t code = 0;\nuint8_t len = 1;\nif (rfRx.recv(&code, &len)) {\n  // handle code\n}",
        "phase": "input",
        "desc": {
          "en": "Receive: Non-blocking check for incoming 433 MHz packets.",
          "de": "Empfangen: Prüft nicht-blockierend auf eingehende 433-MHz-Pakete.",
          "sq": "Merr: Kontroll jo-bllokues për paketa hyrëse 433 MHz."
        }
      }
    ]
  },
  "ad8232": {
    "header": "Direct GPIO / ADC",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "int analogRead(ECG_OUT_PIN)",
        "call": "if (digitalRead(ECG_LO_PLUS) || digitalRead(ECG_LO_MINUS)) {\n  // leads off\n} else {\n  int ecg = analogRead(ECG_OUT_PIN);\n}",
        "phase": "input",
        "desc": {
          "en": "Read ECG: Checks lead-off pins LO+/LO- and reads the 10-bit ECG signal (0..1023).",
          "de": "EKG lesen: Prüft Elektrodenkontakt (LO+/LO−) und liest das 10-Bit-EKG-Signal (0–1023).",
          "sq": "Lexo EKG: Kontrollon elektrodat (LO+/LO−) dhe lexon sinjalin 10-bit EKG (0–1023)."
        }
      }
    ]
  },
  "dc-motor": {
    "header": "kcomp_motor_i2c.h (via TB6612FNG)",
    "verified": true,
    "macros": [],
    "functions": [
      {
        "sig": "void setMotorASpeed(int16_t speed, uint16_t timeMs = 0U)",
        "call": "setMotorASpeed(speed);",
        "phase": "output",
        "desc": {
          "en": "Motor A (Endless): Sets Motor A speed from -100 to +100; 0 applies Short Brake.",
          "de": "Motor A (Endlos): Setzt die Geschwindigkeit von Motor A (-100 bis +100; 0 = Kurzschlussbremse).",
          "sq": "Motori A (Pa kufi): Vendos shpejtësinë e Motorit A nga -100 në +100; 0 aplikon frenimin."
        }
      },
      {
        "sig": "void driveMotorForward(int16_t speed, uint16_t timeMs = 0U)",
        "call": "driveMotorForward(speed);",
        "phase": "output",
        "desc": {
          "en": "Motor Shield Required: Always drive DC motors through the TB6612FNG shield — never directly on K-Comp pins!",
          "de": "Motortreiber nötig: DC-Motoren immer über das TB6612FNG-Shield ansteuern — niemals direkt an K-Comp-Pins!",
          "sq": "Kërkohet Shield: Drejto motorët DC gjithmonë përmes TB6612FNG — kurrë direkt në pinat e K-Comp!"
        }
      },
      {
        "sig": "void stopMotors()",
        "call": "stopMotors();",
        "phase": "output",
        "desc": {
          "en": "Stop All: Stops all initialized motors (A to D) immediately using Short Brake.",
          "de": "Alle stoppen: Stoppt alle initialisierten Motoren (A bis D) sofort mit Kurzschlussbremse.",
          "sq": "Ndal Të Gjithë: Ndalon menjëherë të gjithë motorët (A deri D) me frenim."
        }
      },
      {
        "sig": "void updateMotors()",
        "call": "updateMotors();",
        "phase": "service",
        "desc": {
          "en": "Heartbeat: Must be called continuously inside loop(). Monitors non-blocking timers.",
          "de": "Herzschlag: Muss laufend in loop() aufgerufen werden. Überwacht alle nicht-blockierenden Timer.",
          "sq": "Ritmi: Duhet thirrur vazhdimisht në loop(). Monitoron timer-at jo-bllokues."
        }
      }
    ]
  },
  "tft-gc9a01": {
    "header": "Wire.h",
    "verified": true,
    "macros": [
      "TFT_I2C_ADDR"
    ],
    "functions": [
      {
        "sig": "Wire.beginTransmission(TFT_I2C_ADDR)",
        "call": "Wire.beginTransmission(TFT_I2C_ADDR);\n// Send I2C display commands\nWire.endTransmission();",
        "phase": "output",
        "desc": {
          "en": "I²C Display: Starts a Wire transaction to the 1.28\" Round TFT at address 0x3D.",
          "de": "I²C-Display: Startet eine I²C-Übertragung zum runden 1.28\"-TFT (Adresse 0x3D).",
          "sq": "Ekran I²C: Nis komunikimin I²C me ekranin e rrumbullakët 1.28\" TFT (adresa 0x3D)."
        }
      }
    ]
  },
  "ld2450": {
    "header": "SoftwareSerial.h",
    "verified": false,
    "macros": [],
    "functions": [
      {
        "sig": "void begin(long baud)",
        "call": "ld2450Serial.begin(256000);",
        "phase": "setup",
        "desc": {
          "en": "Starts UART communication with the HLK-LD2450 radar (use HardwareSerial on ESP32-S3 for 256000 baud).",
          "de": "Startet die UART-Kommunikation mit dem HLK-LD2450-Radar (für 256000 Baud auf ESP32-S3 HardwareSerial nutzen).",
          "sq": "Nis komunikimin UART me radarin HLK-LD2450 (përdor HardwareSerial në ESP32-S3 për 256000 baud)."
        }
      }
    ]
  },
  "oled-ssd1306": {
    "header": "Wire.h",
    "verified": true,
    "macros": ["OLED_EXT_ADDR"],
    "functions": [
      {
        "sig": "void Wire.begin()",
        "call": "Wire.begin();",
        "phase": "setup",
        "desc": {
          "en": "Initializes the I²C bus for the external 128×64 SSD1306 OLED (default address 0x3C).",
          "de": "Initialisiert den I²C-Bus für das externe 128×64-SSD1306-OLED (Standardadresse 0x3C).",
          "sq": "Inicializon busin I²C për ekranin e jashtëm SSD1306 OLED 128×64 (adresa 0x3C)."
        }
      },
      {
        "sig": "void display.clearDisplay() / display.display()",
        "call": "display.clearDisplay(); display.setCursor(0, 0); display.println(\"Hello\"); display.display();",
        "phase": "output",
        "desc": {
          "en": "Clears the framebuffer, draws text/graphics, and pushes the 1024-byte buffer over I²C.",
          "de": "Leert den Framebuffer, zeichnet Text/Grafik und überträgt den 1024-Byte-Puffer per I²C.",
          "sq": "Pastron buferin, vizaton tekst/grafikë dhe e dërgon në ekran përmes I²C."
        }
      }
    ]
  },
  "led-single": {
    "header": "Standard GPIO / PWM",
    "verified": true,
    "macros": ["EXT_LED_PIN"],
    "functions": [
      {
        "sig": "void digitalWrite(uint8_t pin, uint8_t val)",
        "call": "digitalWrite(EXT_LED_PIN, HIGH);",
        "phase": "output",
        "desc": {
          "en": "Switches the external LED ON (HIGH) or OFF (LOW).",
          "de": "Schaltet die externe LED EIN (HIGH) oder AUS (LOW).",
          "sq": "Ndez (HIGH) ose fik (LOW) LED-in e jashtëm."
        }
      },
      {
        "sig": "void analogWrite(uint8_t pin, int duty)",
        "call": "analogWrite(EXT_LED_PIN, 128);",
        "phase": "output",
        "desc": {
          "en": "Dims the LED smoothly via PWM duty cycle (0 = off, 255 = full brightness).",
          "de": "Dimmt die LED stufenlos per PWM-Tastgrad (0 = aus, 255 = volle Helligkeit).",
          "sq": "Rregullon ndriçimin e LED-it me PWM (0 = fikur, 255 = maksimum)."
        }
      }
    ]
  },
  "push-button": {
    "header": "Standard GPIO (INPUT_PULLUP)",
    "verified": true,
    "macros": ["EXT_BTN_PIN"],
    "functions": [
      {
        "sig": "void pinMode(uint8_t pin, INPUT_PULLUP)",
        "call": "pinMode(EXT_BTN_PIN, INPUT_PULLUP);",
        "phase": "setup",
        "desc": {
          "en": "Enables the internal pull-up resistor so the button reads LOW when pressed to GND.",
          "de": "Aktiviert den internen Pull-Up-Widerstand — gedrückter Taster liest LOW gegen GND.",
          "sq": "Aktivizon rezistorin e brendshëm pull-up — butoni i shtypur lexon LOW."
        }
      },
      {
        "sig": "int digitalRead(uint8_t pin)",
        "call": "bool pressed = (digitalRead(EXT_BTN_PIN) == LOW);",
        "phase": "input",
        "desc": {
          "en": "Reads the button logic level (LOW = pressed, HIGH = released; debounce 20 ms).",
          "de": "Liest den Tasterzustand (LOW = gedrückt, HIGH = losgelassen; 20 ms entprellen).",
          "sq": "Lexon gjendjen e butonit (LOW = shtypur, HIGH = lëshuar; filtroni 20 ms)."
        }
      }
    ]
  },
  "potentiometer": {
    "header": "Standard ADC (analogRead)",
    "verified": true,
    "macros": ["EXT_POT_PIN"],
    "functions": [
      {
        "sig": "int analogRead(uint8_t pin)",
        "call": "int raw = analogRead(EXT_POT_PIN);",
        "phase": "input",
        "desc": {
          "en": "Reads the wiper voltage as a raw ADC integer (0–1023 on 10-bit AVR, 0–4095 on 12-bit ESP32-S3).",
          "de": "Liest die Schleiferspannung als ADC-Rohwert (0–1023 bei 10-Bit-AVR, 0–4095 bei 12-Bit-ESP32-S3).",
          "sq": "Lexon tensionin e potenciometrit si vlerë ADC (0–1023 në AVR, 0–4095 në ESP32-S3)."
        }
      }
    ]
  },
  "buzzer-passive": {
    "header": "Standard Tone / PWM",
    "verified": true,
    "macros": ["EXT_BUZZER_PIN"],
    "functions": [
      {
        "sig": "void tone(uint8_t pin, unsigned int freqHz, unsigned long durationMs)",
        "call": "tone(EXT_BUZZER_PIN, 1000, 120);",
        "phase": "output",
        "desc": {
          "en": "Generates a square-wave audio tone at freqHz on the passive piezo transducer.",
          "de": "Erzeugt eine Rechteck-Tonfrequenz (freqHz) am passiven Piezo-Summer.",
          "sq": "Gjeneron ton audio me frekuencë freqHz në zilen pasive piezo."
        }
      },
      {
        "sig": "void noTone(uint8_t pin)",
        "call": "noTone(EXT_BUZZER_PIN);",
        "phase": "output",
        "desc": {
          "en": "Stops active tone playback immediately.",
          "de": "Stoppt die laufende Tonausgabe sofort.",
          "sq": "Ndërpret menjëherë tingullin aktiv."
        }
      }
    ]
  },
  "joystick-2axis": {
    "header": "Standard ADC + GPIO",
    "verified": true,
    "macros": ["JOY_VRX_PIN", "JOY_VRY_PIN"],
    "functions": [
      {
        "sig": "int analogRead(uint8_t pin)",
        "call": "int x = analogRead(JOY_VRX_PIN); int y = analogRead(JOY_VRY_PIN);",
        "phase": "input",
        "desc": {
          "en": "Reads horizontal (VRX) and vertical (VRY) thumbstick axis positions.",
          "de": "Liest die horizontale (VRX) und vertikale (VRY) Auslenkung des Joysticks.",
          "sq": "Lexon pozicionin horizontal (VRX) dhe vertikal (VRY) të joystick-ut."
        }
      }
    ]
  },
  "hc-sr04": {
    "header": "Standard GPIO (pulseIn)",
    "verified": true,
    "macros": ["HCSR04_TRIG_PIN", "HCSR04_ECHO_PIN"],
    "functions": [
      {
        "sig": "unsigned long pulseIn(uint8_t pin, uint8_t state, unsigned long timeoutUs)",
        "call": "digitalWrite(HCSR04_TRIG_PIN, HIGH); delayMicroseconds(10); digitalWrite(HCSR04_TRIG_PIN, LOW); unsigned long us = pulseIn(HCSR04_ECHO_PIN, HIGH, 30000);",
        "phase": "input",
        "desc": {
          "en": "Triggers a 10 µs ultrasonic burst and measures the ECHO pulse width in microseconds (cm = us * 0.0343 / 2).",
          "de": "Löst einen 10-µs-Ultraschallimpuls aus und misst die ECHO-Dauer in Mikrosekunden (cm = us * 0,0343 / 2).",
          "sq": "Dërgon një impuls 10 µs dhe mat gjerësinë e ECHO në mikrosekonda (cm = us * 0.0343 / 2)."
        }
      }
    ]
  }
};
