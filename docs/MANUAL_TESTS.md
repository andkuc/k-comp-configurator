# To Do for the Maintainer: Tests on a Phone and on Real Boards

**Status:** on hold since 2026-12-26, no phone and no boards at hand. Nothing here blocks other work.

These are the checks that only a person with the devices can do. Everything else is covered by the automated gates and by desktop Chrome. Note a fault with its number (for example "A3: the page zooms, too") and a photo; each one becomes a ticket.

**Short on time?** B1 to B4 first, then A1 to A4: faults there disturb a lesson the most.

| Tested on | Version (commit) | Device and browser | Result |
| :--- | :--- | :--- | :--- |
| | | | |

## Before You Start

- Online version: `https://andkuc.github.io/k-comp-configurator/`. On the phone, open it in Chrome itself, not in the browser of a messenger.
- Compile server on the PC: `npm run compiler:up`. It must know the K-Comp V2 and the ESP32-S3; if not, build it with `npm run compiler:build`.

## A. Phone, Nothing Else Needed

- [ ] **A1 Grid:** Shield PCB → grid button. The sheet uses the full width, every button is easy to hit (`#168`).
- [ ] **A2 Cards:** tap a module, tap it again, hold it. First it is selected, then exactly one action menu opens, with no menu of the browser on top (`#95`).
- [ ] **A3 Zoom:** two fingers on the Hardware and on the Shield drawing. Only the drawing zooms, not the page.
- [ ] **A4 Edit a Shield:** move a part with the arrows, draw a trace, open *Check*. Everything works without a mouse (`#96`).
- [ ] **A5 Section:** *View & layers* → *Section*, drag the line with a finger. It follows smoothly, the measures are readable (`#163`).
- [ ] **A6 Battery:** level *Intermediate*, add a battery to the circuit. The card *Supply* and *Measures and holes* of the holder are readable and usable (`#155`, `#165`).
- [ ] **A7 Lead of a battery:** same battery. *Insert switch and fuse* and *Measure the battery* work with one tap each, the drawing stays readable, undo takes back one step at a time (`#185`).
- [ ] **A8 Keyboard:** project name, and the command field in Device. The field stays visible, and the bar at the bottom comes back afterwards (`#97`).
- [ ] **A9 Plotter:** Device → *Demo Stream*. Dragging sideways measures, up and down scrolls (`#94`).
- [ ] **A10 Project:** save, load, and open a shared link from a messenger (`#93`).
- [ ] **A11 Battery for a servo:** level *Intermediate*, add a servo, tap the button for a battery of its own in its card. Drawing and card stay readable, undo takes it back in one step. Then the same by hand: tap a pin of the battery, tap 5V of the servo (`#194`).
- [ ] **A12 Copper area:** Shield PCB → draw an area with the polygon tool, choose the select tool, tap the area. The bar below names net and layer, a second tap opens the menu, *Properties* opens the card. The net name on the area is readable. A quick double tap on the copper shows the whole board (`#204`, `#205`).

## B. Boards on the PC (`#01`, `#02`)

K-Comp V2: load the *Starter Lab*, add the BMP280 and remove what is not plugged in. Switch on OLED, START and LED.

- [ ] **B1** *Verify* ends without an error.
- [ ] **B2** *Build & Flash* puts the program on the board.
- [ ] **B3** The *Self-Test* finds the OLED, the BMP280 and the BMI160.
- [ ] **B4** The serial monitor keeps showing data, also after unplugging and connecting again.

ESP32-S3 DevKitC-1: one I²C module on SDA 8 and SCL 9.

- [ ] **B5** *Build & Flash* works through the socket "UART".
- [ ] **B6** It also works through the socket "USB", where the board signs on again after flashing.
- [ ] **B7** The *Self-Test* finds the module.

## C. Phone with a USB OTG Adapter

Needs Chrome 148 or later (`chrome://version`). The phone cannot reach the compile server on the PC, so copy a finished `.hex` file to it first.

- [ ] **C1** K-Comp V2: connect; monitor and plotter show data.
- [ ] **C2** K-Comp V2: *Flash .hex*, press RESET when asked. **If it works:** enter the date as `androidVerified` in `flashProfile` of `src/boards/kcomp-v2/board.json`; then the note "Experimental on Android" goes away.
- [ ] **C3** ESP32-S3: the board can be selected and connected.
- [ ] **C4** The screen stays on as long as the board is connected over USB.

## D. Measure When There Is a Chance

- [ ] **D1** Battery holders used in class: length, width, height with cells, distance of the holes.
- [ ] **D2** K-Comp V2: current from the battery with S4 on "USB"; about 5 mA are expected.
- [ ] **D3** K-Comp V2: voltage at the jack at which +5 V starts to sink, at 50 mA and at 200 mA.
- [ ] **D4** K-Comp V2 with a battery at the jack, *Measure the battery*, OLED on: multimeter at the battery and `batteryVolts` agree within about 0.3 V. With an adjustable supply instead of the battery, "BATTERY LOW" appears on the OLED below the voltage named in the card, and goes away 0.3 V above it (`#185`).
- [ ] **D5** The same with +5 V already sinking (supply at 6 V): the warning stays (`#185`).
- [ ] **D6** ESP32-S3 on 3 AA through the Shield or a breadboard, once in C++ with Wi-Fi switched on and once in MicroPython: `batteryVolts` agrees with the multimeter, the warning comes on the serial monitor (`#185`).
- [ ] **D7** Fuse, JST XH and DC jack: put the real parts into the paper template of the Shield. The DC jack sits in three round holes of 3.2 mm; check that it does not wobble, and on which side its third contact is (`#185`, `#190`).
- [ ] **D8** Motor driver HW-648, without any power: continuity between GND of the motor terminal and GND of the pin header. If there is none, `joinedWith` at `M_GND` in `catalog/modules/tb6612fng/module.json` has to go (`#194`).
- [ ] **D9** Servo on 4 AA with common GND, board on USB: it moves, and the board does not restart when you hold the arm. Without the GND wire it does not follow the program (`SUP-07`). With a multimeter: current of the servo while it moves (180 mA are assumed) (`#194`).
- [ ] **D10** Two TT motors on the driver and 4 AA: current from the battery while the robot drives. No source gives this value, the app calculates with 160 mA per motor without load (`#194`).
- [ ] **D11** DC jack, screw terminal and angled header at the edge of a Shield, 1 mm between courtyard and edge: the plug goes in all the way, and the wires do too. With a part in front: at which distance does it get in the way? The coach assumes 20 mm, and that parts lower than 1.5 mm never do (`#192`).

These wait for hardware as well and have tickets of their own: `#101` (caliper check of the K-Comp V2), `#119` (LD2450 on a milled Shield), `#164` (regulator of the ESP32-S3 boards).

## More Detail

[`MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md) §11 has the full list for phones and tablets, with iPhone and iPad, and [`BATTERY_POWER_CONCEPT.md`](./BATTERY_POWER_CONCEPT.md) §10 says what is exact and what is assumed.
