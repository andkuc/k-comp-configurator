---
docQuality: reviewed
sourceHash: c65b19e9
friendlyName: Shield Drejtues i Dyfishtë Motori
subtitle: Shield Drejtues I²C për 2 Motorë DC
maxReason: Mbështet deri në 2 shield-e (0x30 + 0x2F me urën AD0) për robotë 4WD.
shortWarn: "Logjikë 3.3V VETËM + RST→RESET. Bateri e jashtme 4,5–13,5V në VM. (Shield i 2-të: uro AD0 → 0x2F)"
howToConnect: Lidhe 3V3 → K-Comp 3.3V (JO 5V!), RST → K-Comp RESET dhe GND/D1(SCL)/D2(SDA) në një header I²C. Ushqe motorët me një bateri të veçantë (4,5–13,5V, për motorët TT më së shumti 6V) në terminalet VM/GND.
summary: Shield-i I²C me Dy Motorë DC (HW-648 V1.0.1) ju lejon të kontrolloni deri në dy motorë DC (ose katër motorë duke lidhur dy shield-e). Mund të vendosni shpejtësinë, drejtimin, mënyrën e frenimit dhe lëvizjet me kohë ose kënd me komanda të thjeshta.
ideas:
  - Makinë robotike autonome 2WD ose 4WD
  - Rover me telekomandë
  - Mini shirit transportues me motor
flowDir: out
flow:
  - MCU
  - Linja I2C (0x30)
  - Përkthyesi STM32
  - Urat H TB6612FNG
  - Furnizimi i Jashtëm (VM)
  - Motorët A & B
flowNote: Çipi STM32 në shield dekodon paketat I2C dhe drejton urat H TB6612FNG duke përdorur energjinë e jashtme VM.
hardwarePitfalls:
  - critical: Kurrë mos e furnizoni VM nga pini 5V i MCU; rryma e nisjes rinis pllakën. Përdorni gjithmonë një bateri të veçantë ose burim laboratori me 4,5–13,5 V dhe GND të përbashkët. Mbi 15 V draiveri prishet.
  - critical: Furnizimi logjik (+3V3) duhet të jetë vetëm 3.3V — mos lidhni kurrë 5V ose VM në pinin 3V3.
  - warning: Një motor TT i bllokuar tërheq rreth 1,5 A në 6 V, por draiveri mban gjatë vetëm 1,2 A. Fike motorin sapo roboti të ngecë.
  - warning: Në anën e pasme të shield-it, kontrolloni që pad-i i mesëm STBY të jetë i lidhur me I2C dhe ura RST të jetë e mbyllur.
---

Një pin mikrokontrolluesi jep vetëm rrymë shumë të vogël — tepër pak për të rrotulluar një motor. Ky shield e zgjidh problemin me dy çipa që punojnë bashkë:

- **Përkthyesi I²C (Çipi STM32):** Një mikrokontrollues i vogël ndodhet në shield. Ai dëgjon komandat I²C nga **MCU** dhe gjeneron sinjalet e drejtimit dhe shpejtësisë lokalisht.
- **Ura e Dyfishtë H (TB6612FNG):** Brenda këtij çipi ka dy ura H (**Kanali A** dhe **Kanali B**). Çipi mund të kthejë polaritetin për rrotullim përpara ose prapa dhe pulson energjinë me shpejtësi (`PWM`) për të vendosur shpejtësinë.
- **Si funksionon kontrolli i këndit:** Ndryshe nga një servo, motori DC nuk ka sensor këndi. Biblioteka vlerëson rrotullimin nga kalibrimi (`setMotorTurnCalibration()` ose `setMotorRPM()`), vë motorin në punë dhe frenon automatikisht brenda `updateMotors()` kur skadon koha.
