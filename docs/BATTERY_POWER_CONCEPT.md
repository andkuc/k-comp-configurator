# Batteries, Holders & External Power: Concept

> **Status:** 2026-12-27 · `PS-0` (`#153`), `PS-1` (`#155`), `PS-2` (`#165`), `PS-3` (`#185`) and `PS-4` (`#194`) done, `PS-5` is decided later · findings from `k-comp-configurator@0b154b2`, board data from `K-CompV2.sch` in `k-comp-next@89deedf` · all decisions of §9 are made
> **Scope:** 9 V blocks and AA/AAA packs as parts: electrically (jack, `VIN`, 5 V), mechanically (parametric holders on the Shield or beside the board) and as a teaching topic. Plus what else belongs to this group.
> **Related:** [`ENCLOSURE_3D_PRINT_CONCEPT.md`](./ENCLOSURE_3D_PRINT_CONCEPT.md) (#80, `service-access` and `supply`) · [`BACKLOG.md`](./BACKLOG.md) #101 (measuring the K-Comp V2)

## 1. Answer in Short

- **A battery is a part, a holder is its footprint.** The app already separates the two (`kcomp-part/1` and `kcomp-footprint/1`). A new part category *Power* fits in without a new document type, and wiring, undo, saving and the Shield sync come with it.
- **The outline of a holder can be computed, its holes cannot.** One rule per cell size meets the width of all eight AA/AAA holders of a manufacturer's catalog within 0.4 mm. Hole positions follow no rule at all. So the app derives the outline, asks for the holes, and never invents a drill hole.
- **Packs of 4 and 5 AA do not suit the DC jack of the K-Comp V2.** It needs about 7.8 V for clean 5 V. 6 cells work for a while, 8 cells work well. A pack of 4 is right for servos and motors. This is the best lesson of the whole topic, so the app should show it instead of hiding the packs.
- **On the K-Comp V2 only the 9 V holder and a single AA holder fit flat on the Shield.** For all other packs "beside the board, with a cable" is the normal case and has to be the default.
- **Done:** `VIN` and the jack are real electrical connections (`PS-0`). Batteries and adapters are parts, and a card says whether they suit the board and for how long (`PS-1`). Holders have a geometry (`PS-2`). A lead gets its fuse and switch with one click, and a program warns when the battery is low (`PS-3`). Servos and motors get a battery of their own with one click (`PS-4`).

## 2. Findings before `PS-0`

### 2.1 The board

```text
DC jack J2 ──▶ D2 1N4004 ──┬──▶ IC4 LM7805 ──▶ S4 "EXT" ──┬──▶ +5V ──▶ IC3 LD1117V33 ──▶ +3V3
                           │                               │
EXT header, pin VIN ───────┤        USB ──▶ F1 0.5 A ──▶ S4 "USB"
POWER header, pin VIN ─────┘
```

| Finding (from the schematic) | Consequence |
| :--- | :--- |
| D2 sits between the jack and `VIN`. Both `VIN` pins come after it. | The jack is protected against reversed polarity, `VIN` is not. A battery on the Shield that feeds `VIN` needs its own diode. |
| Jack and `VIN` meet behind D2. | A 12 V adapter in the jack puts about 11 V on `VIN` and would charge a 9 V battery connected there. Charging alkaline cells is dangerous. The same diode prevents it. |
| F1 is only in the USB path. | A battery has no fuse. A fresh AA cell has 0.15 to 0.3 Ω inside, so a short circuit can reach several amperes. |
| S4 switches behind the regulator. | In position "USB" the battery still feeds the LM7805. Its own current is about 5 mA (calculated, not measured): a 9 V block would be empty after about 5 days, AA cells after about 24. The battery lead needs a switch. |

### 2.2 The app

| Finding | Where |
| :--- | :--- |
| `EXT_VIN` and `PWR_VIN` are one copper net on the board but two nets in the app (`NET_EXT_VIN`, `NET_PWR_VIN`), of the kind "signal". The Shield even gives them the logic voltage, 5 V. | The same `if` chain exists six times: `circuit-ops.ts`, `shield-sync.ts`, `netlist.ts`, `net-meta.ts`, `shield/model.ts`, `breadboard-bridge.ts` |
| The jack has a body, a keep-out and an enclosure hint, but no terminal that a wire can reach. | `src/boards/kcomp-v2/board.json` |
| `VIN` can be wired on the canvas but is missing in the pin list of the inspector. | `inspector-panel.ts` |
| The current budget is always the one of USB (500 mA). | `resources.ts`, `usb-power-budget` |
| A second supply for motors cannot be wired: the TB6612 module has no motor supply pins, the servo accepts only `5V`. The lab sheet lists a general "External Motor Power Supply" instead. Solved with `PS-4` (§6.4). | `catalog/modules/`, `labsheet.ts` |
| Circuit templates for a protected power input and for a voltage divider exist, but no module uses them and I found no button for them. | gone since `#231` |

### 2.3 The holders on the market

Eight AA/AAA holders from one Keystone catalog page, all cells side by side:

| Cells | AA: L × W × H (mm) | Holes | AAA: L × W × H (mm) | Holes |
| :---: | :--- | :--- | :--- | :--- |
| 1 | 57.0 × 16.9 × 13.9 | 2 × Ø2.5 | 50.0 × 13.0 × 12.7 | not given |
| 2 | 59.5 × 32.9 × 16.0 | 2 × Ø3.0 | 53.0 × 25.0 × 13.0 | 3 × Ø2.9 |
| 3 | 57.9 × 48.3 × 17.0 | 2 × Ø3.3 | 52.6 × 37.5 × 13.0 | 2 × Ø3.2 |
| 4 | 58.0 × 63.0 × 15.0 | 2 × Ø2.9 | 53.0 × 50.3 × 13.0 | 2 × Ø2.4 |

- **Width follows a rule:** AA = 15.4 mm × columns + 1.7 mm (largest error 0.4 mm), AAA = 12.4 mm × columns + 0.4 mm (0.3 mm). Length is the cell plus 5.5 to 9 mm.
- **Holders of other makers differ more.** Checked against the AA rule: 3 cells 48.3 mm (−0.4), 4 cells 61, 61.7 and 63 mm (+2.3, +1.6, +0.3), 6 cells in two layers 45 and 48 mm (+2.9, −0.1). One listed holder for 6 cells is 10 mm wider than the rule says. So the rule is good enough to plan and to find collisions, but a measured value must always win.
- **Holes follow no rule:** 30 mm apart (3 AA, RS PRO), about 15 mm (4 AA, shop data), three holes in a triangle of 28 × 22 mm (9 V, Rapid), four holes of Ø3.3 (9 V, Keystone 1294).

### 2.4 The DC jack

From the drawing of the part used on the board (footprint `DCJ0202`):

| What | Size (mm) |
| :--- | :--- |
| Body: length × width × height | 14.2 × 9.0 × 11.0, front collar 3.4 long |
| Opening, center pin | Ø6.3, Ø2.0 |
| Axis of the opening above the board | 6.5 |
| Terminals behind the front edge | 7.7 (middle), 10.9 (4.7 to the side), 13.9 (middle, at the back) |
| Slots in the board | 3 × 1.0 × 3.0; terminals 4.0 long |

- **Plus is the center pin** (confirmed by the maintainer 2026-12-25), minus the outer contact. In the schematic plus is pin 1, the terminal at the back.
- **The plug is 5.5 × 2.1 mm.** One with 2.5 mm also goes in, but it sits loosely on the pin of 2.0 mm and can lose contact.
- The footprint on the board fits: its terminals are 0.3 to 0.5 mm closer to the front edge. Body and keep-out in `board.json` are 0.1 mm larger than the drawing. Only the ring of the opening in the 3D view differs: Ø5.6 at 6.0 mm instead of Ø6.3 at 6.5 mm.

### 2.5 The space

Test: does the holder lie flat and completely on the Shield, clear of header solder joints, cutouts and tall parts? (K-Comp V2, 1 mm grid, no extra margin)

| Holder | *Full cutout* 135 × 100 | *Compact* 54 × 54.7 |
| :--- | :--- | :--- |
| 9 V block, 54 × 30 | yes, between the header rows | yes, with no margin at the sides |
| 1 AA, 57 × 17 | yes | no |
| 2, 3 or 4 AA side by side | no | no |
| 4 or 6 AA in two layers | no | no |

With spacers over the solder joints and cutouts, packs of 2 and 3 AA and both two-layer packs find a place on the large Shield. 4 AA side by side do not. Below the Shield there are only 11 mm, less than one cell. On the ESP32-S3 carrier (70 × 76 mm) the underside has only solder joints, so 3 AA fit there by area, on spacers.

## 3. Which Pack for What

The jack needs 5 V + 2 V (regulator) + 0.8 V (D2) = **7.8 V**. The 2 V are the data sheet value at 1 A. At small currents it is less, so this is the careful side.

| Pack (alkaline) | Nominal / fresh | K-Comp V2 through the jack | Good for |
| :--- | :--- | :--- | :--- |
| 3 AA | 4.5 / 4.8 V | no | ESP32-S3 at its 5 V pin for short demonstrations (§3.1), behind the diode clean for about a fifth of the capacity |
| 4 AA | 6.0 / 6.4 V | **no:** about 3.6 V arrive at best | servos and motors as a second supply. **Never on the 5 V pin:** 6.4 V is above the 6.0 V limit of the ATmega328P |
| 5 AA | 7.5 / 8.0 V | **no:** below 7.8 V almost at once | motors made for more than 6 V, behind a motor driver. For the usual TT motor (3 to 6 V) and for servos they are too strong; 5 AA NiMH (6.0 V) suit the TT motor |
| 6 AA | 9.0 / 9.6 V | yes, clean down to 1.30 V per cell, about a third of the run time at 100 mA | short demonstrations |
| 8 AA | 12.0 / 12.8 V | **yes**, clean down to 0.97 V per cell, nearly the whole capacity | projects that run for hours, up to about 100 mA |
| 9 V block | 9.0 / 9.6 V | yes, clean for about a fifth of its run time at 30 mA | small, light, small currents; no servos, no motors |

- **More cells mean more heat.** With 8 fresh cells and 200 mA the LM7805 turns 1.4 W into heat, 70 to 90 K above room temperature without a heat sink. At 100 mA it is half of that.
- **Rechargeable cells (NiMH)** have 1.2 V instead of 1.5 V: 6 cells give 7.2 V and are too few, 8 cells give 9.6 V and are right.
- **The 5 V pin of the K-Comp V2** suits practically no pack: 4 AA are too strong, 3 AA behind a diode are too weak. The app sends the battery to the jack instead.
- **What happens below 7.8 V?** The board does not stop at once. The 5 V rail sinks slowly, and with it the reference of `analogRead()`. Sensor values drift before anything fails visibly. That is why the app must show this limit.

### 3.1 ESP32-S3 DevKitC-1

The board has no jack. An external supply goes to the 5 V pin, never together with USB (user guide of the board: USB, 5 V pin and 3V3 pin exclude each other).

| What | Value | From |
| :--- | :--- | :--- |
| Regulator of the board | SGM2212-3.3, input up to 20 V, dropout 0.45 V at most, 117 K/W | schematic V1.1, data sheet |
| Lowest voltage at the 5 V pin | 3.3 V + 0.45 V = 3.75 V | calculated |
| Highest voltage, nothing else on the pin | 20 V, long before that the regulator gets too hot | data sheet |
| Highest voltage with modules on the 5 V pin | 5.5 V | the usual limit of 5 V modules |

- **4 AA NiMH** with a 1N5819 are the right pack. **3 AA alkaline** work too, but only for about a fifth of their capacity on the safe side (80 mA), so the app warns (`SUP-02`). 4 AA alkaline are too strong as soon as a 5 V module is connected.
- Copies of the board often have another regulator (AMS1117, dropout above 1 V). For those the numbers do not hold: 3 AA are too weak, 4 AA NiMH borderline (`#164`).

### 3.2 Tiny Arc Buddy

Its coin cell is connected to `VCC` only through the switch S4. There is no diode and no regulator, so an external battery at `VCC` and `GND` supplies the ATtiny85 and the OLED directly.

- **2.7 to 5.5 V:** range of the ATtiny85 at 8 MHz (data sheet).
- **S4 on `OFF`:** otherwise the external battery charges the coin cell.
- **3 AA alkaline** or **4 AA NiMH**, each with a 1N5819, are the right packs. 2 AA are too weak behind the diode, 4 AA alkaline too strong.

## 4. Teaching

### 4.1 Three questions

Every supply is judged by the same three questions, each with a visible calculation:

| Question | What the app shows |
| :--- | :--- |
| **Does the voltage suffice?** | The way of the voltage as a chain of stations, fresh and empty |
| **How long does it last?** | Capacity at this current ÷ current, as a range, with the point where 5 V is no longer clean |
| **Does it fit?** | The holder true to scale, with holes, height and weight |

```text
┌ Supply · 6 × AA alkaline → DC jack ─────────────────── S4: EXT ┐
│            fresh 9.6 V                          empty 4.8 V    │
│  Battery ── D2 ──── LM7805 needs 7.0 V ────── +5V              │
│   9.6 V   −0.8 V    8.8 V ✓  heat 0.4 W       5.0 V            │
│   7.8 V   −0.8 V    7.0 V ◀ limit             5.0 V            │
│   6.6 V   −0.8 V    5.8 V ✗                   3.8 V, drifting  │
│  Current 100 mA · clean 5 V for about 7 h of 25 h      why?    │
└────────────────────────────────────────────────────────────────┘
```

### 4.2 Typical difficulties

| Difficulty | What helps |
| :--- | :--- |
| "9 V is 9 V" | 9 V block and 6 AA next to each other: same voltage, about five times the capacity |
| "More cells last longer" | In series the voltages add up, the mAh do not |
| "The battery is still at 7 V, so it is fine" | The chain shows where the 5 V break down |
| "The servo resets my board" | A blocked servo draws up to 600 mA, USB gives 500 for everything. The card of the servo asks the question and adds a battery of its own (§6.4) |
| "Two supplies, nothing works" | The common GND wire is missing. `SUP-07` says so and connects it |
| Reading a drawing, using calipers | The measuring card (§5.3) and the paper test print |

### 4.3 Skill levels

| | Beginner | Intermediate | Professional |
| :--- | :--- | :--- | :--- |
| Choice | off | 9 V block, 6 AA, 8 AA, adapter, wired to the jack by itself; "more" opens all cell counts, `VIN`, second supply | + chemistry, internal resistance, own values |
| Supply card | off | traffic light and one sentence; opened: chain with voltages, run time | + heat, dropout, measured current |
| Holder | off | drawn from the rule, presets and measuring card | + free hole pattern, PCB pins |

A project that already contains a battery shows it in every level, as circuit parts do today.

**Predict, then look:** before the card opens, students may estimate how long the battery lasts. Afterwards they measure the real current with the INA219, which is already in the catalog, and enter it.

## 5. The Holder System

### 5.1 One description, three sources

A holder is described by few numbers. Each number has a source, and the better one wins:

```text
measured by the user   ──▶  wins always
preset (data sheet)    ──▶  fills what was not measured
rule (cell + layout)   ──▶  fills the rest, except holes
```

- Only the entered numbers are stored. If the rule improves later, old projects improve with it, and measured values stay.
- The editor marks each value as *computed*, *data sheet* or *measured*. A drawing never looks more exact than it is.

### 5.2 What describes a holder

| Group | Values | Without input |
| :--- | :--- | :--- |
| Cells | size (AA, AAA, 9 V), number, columns, layers, one or two cells in length | up to 4 cells side by side, more in 2 layers, as shops sell them |
| Outline | length, width, height with cells (data sheets give the empty tray, so cells that stand out of it are added) | rule |
| Holes | none · two on the center line, along or across · rectangle · free list of up to six points; diameter, countersink | **none** |
| Connection | wires · 9 V press studs · DC plug 5.5 × 2.1 · PCB pins (positions) | wires |
| Exit side | which end the wires leave | short side |
| Mounting | beside the board · screwed · tape or cable tie · soldered | beside the board |

- `cells` may be smaller than columns × layers × length, so 5 AA fit into a 3 + 2 holder.
- The free list is necessary: the 9 V holder of Rapid has three holes in a triangle.
- Two holes lie along the length (`row`) or across the width (`cross`), as on the holder of RS PRO.
- Without F the holes sit in the middle of the holder. That can only shift the holder on its holes; the distance D, which decides whether the screws fit, is always measured or from a data sheet.

### 5.3 The measuring card

A drawing of the holder with letters, and one field per letter. The drawing follows the values while typing.

```text
        ◀────────── A ──────────▶          A  length
      ┌───────────────────────────┐ ▲      B  width
      │ (+)══════════════════(−)  │ │      C  height with cells
      │      ◯ ◀─── D ───▶ ◯      │ B      D  hole to hole
      │ (−)══════════════════(+)  │ │      E  hole diameter
      └───────────────────────────┘ ▼      F  first hole to the edge
```

With four holes there is also G, hole to hole across. The end view below the drawing shows C and the layers. The card opens from the battery in the Hardware inspector, from the holder on the Shield and from the finding `HOL-01`.

- **Measure holes the easy way:** from inner edge to inner edge, plus one diameter. The field accepts both ways and does the sum.
- **Nothing is guessed:** without D the drawing shows "D ?" and no hole. A value from the rule or a data sheet stands behind the empty field, never in it.
- **Checks while typing:** shorter than the cell, narrower than the cells, a hole outside the holder, more than 15 % away from the rule ("really 85 mm?").
- **Prove it on paper:** the 1:1 paper template of the Shield already exists. With the holder on it, students lay the real one on top before anything is drilled.

### 5.4 Presets

One small JSON file per holder in `catalog/holders/`, with source and date. Adding the holder of your own classroom needs no code. To start: 9 V (Rapid 18-0590, Keystone 1294), AA × 1 to 4 (Keystone), 3 AA (RS PRO 1854646), and the ones you use in class after measuring them.

The Keystone drawings of the AA holders give the diameter of the holes, but not where they are. These four presets therefore have no positions, and a screwed one asks for the measuring card.

### 5.5 On the Shield

| Mounting | Footprint on the Shield |
| :--- | :--- |
| Beside the board, plug in the jack | none; it only appears in the parts list |
| Beside the board, wired to the Shield | the connector: JST XH, screw terminal or DC jack (§6.3) |
| Screwed | outline, screw holes without copper, two solder pads at the wire exit (none with a DC plug: its lead passes the Shield by) |
| Tape or cable tie | outline and solder pads (none with a DC plug) |
| Soldered | outline, pins at their positions |

- Moving, turning, top and bottom, collisions, drill files, 3D view and paper template work through the normal footprint. The 3D body consists of the tray and the visible cells, built from the boxes and cylinders the viewer already draws.
- The height counts including the cells, so a screw below the cells and a lid above them are checked correctly.
- The holes are holes everywhere: drill file, 3D board, section view and the drill marks of the paper template. The template also shows the exact outline of the holder, without the margin of the footprint.
- The DC jack is on no pin header, so solder pads on the Shield cannot feed it. The inspector says so and names the way out: a holder with a DC plug.

## 6. What Else Makes Sense

| When | Part | Why |
| :--- | :--- | :--- |
| **With the first step** | DC adapter as a source | Same jack, same calculation, no geometry |
| | Battery clip and DC plug as a connection | The normal way from a 9 V block or AA pack to the jack |
| | Slide switch, 1N5819, screw terminal | Already there, only suggested at the right moment |
| **With `PS-3`** | Resettable fuse (PPTC) | The most important protection part (§6.1) |
| | Battery measurement: voltage divider plus code block | Joins electronics, `analogRead()` and maths (§6.2) |
| | Connectors JST-XH and DC jack for the Shield | What real projects use (§6.3) |
| **With `PS-4`** | Motor supply pins on TB6612 and servos | Only then do 4 AA have a use (§6.4) |
| **Later** | Buck and boost converter modules | Comparison with the LM7805: heat or efficiency |
| | 18650 in a holder **with** protection circuit | Useful for ESP32 projects, needs its own safety rules |
| | USB power bank | Works at once, but many switch off at small currents |
| | CR2032 for the TinyArcBuddy | The holder is already on the board |
| **No** | Charging lithium cells on a student Shield, bare LiPo packs, cells in parallel, mains voltage | Risk is out of proportion to the gain |

### 6.1 Fuse and Switch

- **Three fuses are enough:** MF-R050, MF-R090 and MF-R110 of Bourns. A PPTC carries less when it is warm, so the app picks the smallest one that still holds the current at 40 °C (0.41, 0.73 and 0.91 A).
- **It costs voltage:** resistance × current, taken with the highest resistance of the data sheet after a trip (1.17 Ω for the MF-R050, so 0.06 V at 50 mA). The drop is one more station on the way to the board.
- **Order in the lead:** source, fuse, switch, diode, board. A part that is inserted later goes to its place in this order.
- **On the Shield or in the cable:** at the jack of the board the lead never touches the Shield, so parts inserted there hang in the cable. They are in the schematic and in the parts list, but not on the Shield. The place can be changed in the inspector.

### 6.2 Measuring the Battery

One button adds the divider and the code block *Battery Monitor*, in one step.

| Board | Pin | Limit | Lower resistor | Upper resistor |
| :--- | :--- | :--- | :--- | :--- |
| K-Comp V2 | A3, then A0 (free pins only) | 5.0 V, the reference of the converter | 10 kΩ | 8 AA: 20 kΩ, 9 V block: 12 kΩ |
| ESP32-S3 | an ADC1 pin | 2.9 V, end of the range the data sheet gives errors for | 10 kΩ | 3 AA: 9.1 kΩ |

- **Reserve:** the upper resistor is calculated for a fresh pack plus 10 % and rounded up in the E24 series, so the pin gets less and never more. A pack that is exchanged for a stronger one gives `SUP-09`, and a button adapts the resistor.
- **ESP32-S3:** never ADC2, because it does not work together with Wi-Fi, and no strapping pin.
- **Place of the divider:** behind fuse and switch, so it does not drain a battery that is switched off. At the jack of the K-Comp V2 no header pin carries that net, so it starts at `VIN` behind D2, and the program adds the 0.8 V again.
- **Warning level:** 5 % above the voltage at which +5 V begins to sink (at the jack: 7.8 V, so 8.2 V). The code block has a field for a value of your own.
- **The reference sinks with the battery.** `analogRead()` of the K-Comp V2 compares with +5 V. When +5 V sinks, the readings get too high, so the program measures +5 V against the 1.1 V reference of the chip first and uses it when it is below 4.2 V. That reference is only 10 % accurate, so above 4.2 V the program calculates with 5.0 V.
- **Output:** one measurement per second out of 16 readings. The warning takes the whole OLED ("BATTERY LOW 7.9 V") and ends 0.3 V above the limit. Without an OLED driver it goes to the serial monitor. Without a battery, for example on USB, it stays silent.
- **No measurement** on the Tiny Arc Buddy: it has no free analog pin.

### 6.3 Connectors on the Shield

A source without wires offers two ways: to the jack of the board, or through the Shield with JST XH, screw terminal or DC jack. The second one puts connector, fuse, switch and 1N5819 on the Shield and takes the input that keeps +5 V clean the longest: `VIN` on the K-Comp V2, the 5 V pin on the ESP32-S3. An adapter already has a plug, so it gets the DC jack, and a diode only.

- **The DC jack has round holes of Ø3.2 mm** instead of slots of 1.0 × 3.0 mm, because no export knows slots yet (`#190`). Its third contact stays free: it opens when a plug goes in.
- **A new connector goes to the edge of the Shield with its opening outwards** when there is room (`#192`). One that is on the Shield already stays; the coach says when something stands in front of it.
- **The traces of the lead are as wide as the board needs them** (`#261`): every net from the connector to the input of the board, and those of the minus wire, carry the current the card of the battery counts, with all lamps and motors behind them.
- **Not on the Tiny Arc Buddy:** its `VCC` is on no header of the Shield.

### 6.4 A Second Supply for Servos and Motors

The board stays on USB or its own battery, the servo gets a second one, and both share GND.

| Load | Works with | Too much | Current |
| :--- | :--- | :--- | :--- |
| Servo SG90 | 4.8 to 6 V | above 6.6 V when fresh | 180 mA moving, below 600 mA blocked |
| Motor driver TB6612FNG, pin `VM` | 2.5 to 13.5 V, full current from 4.5 V on (1.0 A per channel, 0.4 A below) | 15 V | none of its own, its motors decide |
| TT motor 1:48 behind the driver | 3 to 6 V | more than 6 V: warning, the program can still run it slower | 160 mA without load, 1.5 A blocked at 6 V |

- **One button in the module card** adds 4 AA, wires plus to the servo or to `VM`, and minus to GND of the board. Back works the same way. A second servo joins a battery that suits it. Wires can be drawn by hand as well, from both ends, with the mouse, by touch or with two clicks.
- **The card of the second battery** answers the same questions as that of the first: enough, too much, how long. 4 AA suit nearly everything. 3 AA are too weak for a servo, 5 AA too strong. From 3 servos on (540 mA) alkaline cells deliver too little, and the card names rechargeable ones.
- **Over the board** (`#269`): a servo or a driver at `VIN` gets its current from a battery at the jack, too, and D2 takes 0.8 V of it. It stands in the card of that battery with the voltage that arrives, and so does one at 5 V behind the regulator, where its current heats IC4. The board and a servo never fit on one battery at the jack: the board needs 7.8 V there, and the servo takes 6 V. A driver fits.
- **No news for old projects.** "Does the board restart as soon as something moves?" stands in the card of the servo as a hint, not among the warnings, and a driver without a motor supply is reported nowhere.
- **No fuse for motors.** A motor that starts or is blocked draws many times its running current, so a fuse either trips for nothing or protects nothing. The card has a fixed note instead: take the battery off before you change the wiring. A fuse that somebody inserts is calculated like any other.
- **On the Shield** plus of the second supply is a net of its own (`VMOT`), never 5V, and carries its voltage and the current of blocked motors. So the traces get wide enough, the multimeter shows 6 V, and beside the plug of the servo the Shield prints `VMOT` instead of `5V`. A connector brings a switch along, but no fuse and no diode: this supply never meets USB.
- **The lab sheet** names the real battery and what it is for, and lists both of its wires. The general line for the motor supply is left only while a driver has none.
- **Sketches do not change:** the program does not know where a servo gets its power from.

## 7. Architecture

### 7.1 Where things live

```text
src/types/power.ts                     contracts: cell, source, board input, supply report
src/core/power/                        small, always loaded, DOM-free, no imports from circuit or shield
  cells.ts                             table of cells: size, weight, voltages, capacity at current, source
  source.ts                            parameters of a part → source
  supply-path.ts                       lead of a source: through diode, switch, fuse, 78xx to an input of the board
  supply-report.ts                     source + lead + board input + load → stations, limits, heat, run time
src/core/circuit/power-parts.ts        parts "battery", "dc-adapter", "fuse", "jst-xh" and "dc-jack" (kcomp-part/1)
src/core/circuit/supply-ops.ts         wiring to the jack or to a connector on the Shield, inserting the parts of the lead
src/core/hardware/supply-text.ts       names, numbers and findings as text
src/core/hardware/rules/supply.ts      warnings from the supply report
src/ui/circuit/supply-card.ts          the card
src/ui/modals/labsheet-supply.ts       lines of the parts list
── with PS-2 ──
src/core/shield/battery-holder.ts      entered values, data sheet and rule → holder; checks while typing
src/core/shield/holder-footprint.ts    holder ⇄ footprint ID, footprint, 3D body
catalog/holders/<id>.json              presets, described by docs/schemas/holder-v1.schema.json
src/catalog/holder-catalog.ts          loads them, holder-validator.ts checks them
src/core/shield/holder-text.ts         letters, names of the measures, what is missing, in three languages
src/core/shield/drc/holder-checks.ts   HOL-01 to HOL-03
src/ui/circuit/holder-section.ts       mounting, holder, arrangement and size in the inspector
src/ui/circuit/holder-editor.ts        measuring card, holder-drawing.ts its drawing
src/ui/circuit/holder-bom.ts           holder, clip, screws and plug in the parts list
src/workspaces/views/shield/holder-inspector.ts   the way from the Shield to the card
── with PS-3 ──
src/core/power/fuse.ts                 the three fuses, and which one suits a current
src/core/power/connectors.ts           connectors for the lead of a source, and the one a source ends in
src/core/power/battery-monitor.ts      finds the divider of a battery, limit of the analog pin, warning level
src/core/circuit/monitor-ops.ts        inserts the divider and adapts it to another battery
src/core/hardware/battery-pin.ts       a free analog pin for it
src/core/codegen/patterns/{cpp,python}/battery-monitor.ts   the code block
src/core/shield/footprints-power.ts    footprints of fuses, JST XH and DC jack
src/ui/circuit/supply-actions.ts       what the buttons of the card do, one undo step each
── with PS-4 ──
catalog/modules/<id>/module.json       "supply" at a pin and "motor" at a module: limits and currents from the data sheet
src/core/power/module-loads.ts         module pins on nets of the circuit → loads of a source; motors behind a driver
src/core/power/own-supply.ts           which source suits a module, and where it joins; module pins follow the circuit
src/core/power/own-supply-nets.ts      voltage and current of the net, for Shield and schematic
src/core/circuit/module-supply-ops.ts  adds and wires the battery, common GND, connector on the Shield
src/core/hardware/supply-nets.ts       connects a module pin to a net and back, one place for all ways to do it
src/ui/inspector/module-supply.ts      the line in the module card
src/ui/circuit/module-supply-card.ts   what the supply card says about servos and motors
src/ui/circuit/module-wires.ts         wires between a battery and a module, module-links.ts joins both canvases
src/ui/modals/labsheet-wires.ts        wiring list of the lab sheet
```

- **Board data instead of board code.** `board.json` describes its inputs, and the calculation walks along the stations. A new board needs data only:

```json
"powerInputs": [
  { "id": "DC_JACK", "plusPin": "DCJ_PLUS", "minusPin": "DCJ_MINUS", "connector": "barrel-jack",
    "plug": { "outerMm": 5.5, "innerMm": 2.1, "plus": "center" },
    "stages": [
      { "kind": "diode", "ref": "D2", "dropV": 0.8 },
      { "kind": "linear-regulator", "ref": "IC4", "outV": 5, "dropoutV": 2, "quiescentMa": 5, "rthKPerW": 65 },
      { "kind": "selector", "ref": "S4", "position": "EXT" } ],
    "feeds": "5V" }
]
```

  The `EXT` header is a second input without the diode, the 5 V pin a third one without any stage. An input without a regulator names its limits: `minV`, `maxV`, `moduleMaxV` (when modules hang on the same pin) and the part they come from (`limitedBy`).
- **The jack has capabilities of its own,** `DC_IN` and `DC_IN_GND`. Modules look for pins by capability, so none is ever offered the jack.

- **The limit of the analog pins is board data too:** `mcu.adcMaxV` where it is below the reference (ESP32-S3: 2.9 V).
- **A module names the net, the circuit does not know the module.** A pin that hangs on a net of the circuit stands in `supplyNets` of the module (`{ "5V": "NET_K1" }`), beside `pinMap`, which keeps board pins only. Module IDs are given out anew every time a project is opened, so a circuit must not refer to them. After every change of the circuit the module pins follow: to the new name of a net, or back to the board when the battery is gone.
- **One function for the report.** Card, warnings, lab sheet, enclosure (`supply` in #80) and tests all read `computeSupplyReport()`. No text and no limit is calculated twice.
- **The footprint ID carries the holder,** as it does for standoffs, custom holes and terminals today. `getFootprintDef(id)` can rebuild it from a saved project or a share link, and nothing has to be registered beforehand. The part stores the entered values as plain `params`, which already pass through saving, undo and sync.
- **0 KB for others:** geometry and editor stay in the lazy modules. Only the cell table and the report load always.

### 7.2 Tidy up first

Three small, behavior-preserving steps, all done. Without them the battery would become one more special case in long `if` chains.

| Step | Today | Afterwards |
| :--- | :--- | :--- |
| `R1` ✓ | Pin → net is written six times | One `resolveBoardNet()` in `src/core/board-nets.ts`; `VIN` → `NET_VIN` in one place |
| `R2` ✓ | `parts-registry.ts` asks for every part ID in three functions | One entry per part with its own `pins`, `package` and `normalize` in `part-traits.ts` |
| `R3` ✓ | `getFootprintDef()` tries all patterns in a row | A list of footprint builders; the holder is one more entry |

`R1` itself changes nothing. `NET_VIN` is the first visible change. Projects with `NET_PWR_VIN` were translated when they were opened, until `#222` took the translation out.

### 7.3 Rejected

| Option | Why not |
| :--- | :--- |
| Catalog modules `battery-4aa`, `battery-6aa`, … | A folder with artwork and guides in three languages per variant, and modules are loads with a driver, not sources |
| A document type of its own (`power` in the project) | Wiring, undo, sync and drawing would be built a second time |
| Free drawing of holders in the Shield editor | Violates "the Shield never creates electrical parts", and the connection to the voltage would be lost |
| Presets only | The next holder is always a different one (§2.3) |
| A stand-in for the servo in the circuit | The servo would exist twice, and the two would have to be kept equal |

## 8. Checks

| ID | Level | When | Way out offered |
| :--- | :--- | :--- | :--- |
| `SUP-01` ✓ | error | Nominal voltage below what the input, the servo or the driver needs (4 or 5 AA at the jack, 3 AA at a servo). A driver below 4.5 V: warning, it works with less current | the smallest AA pack that works here |
| `SUP-02` ✓ | warning | Clean 5 V for less than half of the capacity (6 AA, 9 V block) | the same |
| `SUP-03` ✓ | error | Fresh pack at or above the limit of a pin (4 AA alkaline on `5V`, 5 AA at a servo). Only the motors behind a driver get too much: warning | for servos and motors a pack that fits |
| `SUP-04` ✓ | error | Battery with a way to `VIN` or `5V` that has no diode, in any position of the switches. The text names the parts on it | insert 1N5819 on that way (button) |
| `SUP-05` ✓ | warning | Load too high for the pack (9 V block with servo or motor) | AA pack, second supply (button, also for the USB warning) |
| `SUP-06` ✓ | warning | Regulator more than 60 K above room temperature | fewer cells, less current, heat sink |
| `SUP-07` ✓ | error | Minus of a source that feeds the board does not lead to GND, or a second supply has no common GND: minus of the source or the ground pin of a module is missing | connect GND (button for a second supply) |
| `SUP-08` ✓ | hint | No switch or no fuse in the battery lead; for servos and motors only the switch | insert what is missing (button) |
| `SUP-09` ✓ | error | The divider of the battery measurement lets more through than the analog pin can measure | adapt the upper resistor (button) |
| `SUP-10` ✓ | error | Plus and minus of a source are joined without a load between them: by a wire, a fuse, a diode or a regulator all the time, or as soon as a switch, a button, a transistor or a relay closes the way. The text names the parts on it | – |
| `SUP-11` ✓ | error | Plus and minus of a source are swapped, also behind switch, fuse, diode and regulator | change the wires over |
| `SUP-12` ✓ | error | More voltage arrives at 5 V or 3.3 V of the board than the rail takes, on whatever way. The text names rail, limit, voltage, source and the parts in between | – |
| `SUP-13` ✓ | error | Battery with a way without a diode to a rail of the board that is no input (3.3 V of the K-Comp V2 and the ESP32-S3): as soon as the board runs on USB or an adapter, its regulator charges the battery | the input for a battery: DC jack or 5 V pin |
| `HOL-01` ✓ | warning | Screwed, but hole positions were not measured or taken from a data sheet | measuring card |
| `HOL-02` ✓ | warning | Pack heavier than 100 g on a Shield without standoffs (6 AA: 138 g cells alone) | standoffs, or beside the board |
| `HOL-03` ✓ | hint | Cells cannot be taken out: a board or a part is in the way, or half of them lie below the holder (two layers) | – |

- `SUP-01` compares the nominal voltage, because a fresh pack loses its extra tenths within minutes: 5 AA have 8.0 V when fresh and would pass.
- With `SUP-01` or `SUP-03` the pack has to be replaced anyway, so run time and heat are not reported as well.
- `SUP-04` and `SUP-13` ask one question (`#271`): can a current from the board get into the plus of the battery? It flows the other way round, so the app turns every diode of the circuit round and looks what the battery reaches then. A relay, a button, a fuse, a shunt or a second diode the wrong way round beside the diode lets it through, and so does a way from the jack to `VIN` past the D2 of the board. The voltage the board gets has nothing to do with this: that follows the surest way.
- `SUP-08` stands only in the card. It changes no light and is not among the warnings, because such a lead works. A relay, a transistor or a button in the lead takes the battery off as well, so then no switch is missing.
- **What lies in the lead of a source** (`#268`): fuse, slide switch, diode, regulator, relay, transistor and button, in the plus and in the minus wire, to the board as to a servo or a connector. When one of the last three switches the board, the card says so. Behind an LM317, a coil or a resistor nobody calculates the voltage: the card names the part (`unknownBehind`) and says nothing about what hangs there.
- `SUP-10` (`#259`) is no finding of the report, because a source without a report can be shorted, too: it stands beside it (`short`). While it is always closed, the card says nothing else. Two buttons, transistors or relays that have to close at once are no short circuit: every half of a motor bridge could do that, and the program takes care. They are one when something can run only while they are closed, as behind a relay in the plus and one in the minus wire (`#268`). A coil counts as a load.
- A rail of the board can be shorted without any source in the drawing, because the board runs on USB (`#264`). No source has this finding, so it is a warning of its own (`rail-short`): 5 V, 3.3 V, `VIN` or the jack joined with GND. It counts the ways like `SUP-10` and is silent when `SUP-10` names the same parts.
- `SUP-11` (`#265`) looks at the two wires only: plus leads to GND, and minus leads to a supply net of the board or to a load. A source in this state has no report either. Card and warnings say the same sentence, for this one as for `SUP-10` and a missing minus wire (`wiringFaultTexts()`).
- `SUP-12` (`#266`) stands beside the report as well (`raises`), because a battery at 3.3 V has none. The limit is that of the input at the rail, or 0.3 V above a rail that has none (3.6 V at 3.3 V). The voltage is the one without load, in the worst position of all switches. Whether it arrives at all is decided with a load of 10 mA at the rail, so a pull-up or a divider does not count, but 9 V over 220 Ω do. Where the lead of the source ends, `SUP-03` says the same already, so only one of the two appears. What comes from a regulator without a source or from the other rail (5 V joined with 3.3 V) has no card and is a warning of its own (`rail-voltage`).
- `SUP-13` (`#267`) is `SUP-04` at a place where the board has no input, so there is no report either: it stands beside it (`rail`). Two AA cells at 3.3 V have a voltage the rail takes, but nothing keeps the current of the regulator away from them. With a diode the card names the rail and the voltage that arrives, without a run time: 3.3 V is no input in `board.json`, and no source of the app holds 3.3 V there. Two alkaline cells behind a 1N5819 bring 2.9 V when they are new and less after that, three bring too much (`SUP-12`).
- `HOL-02` offers standoffs only if the outline of the Shield covers mounting holes of the board. A carrier lies on the table and needs none.
- If a source feeds the board, `usb-power-budget` no longer applies. The current gauge then shows the source and its limit.

## 9. Stages and Decisions

Working names; they become ticket numbers when the maintainer accepts them. Every step is useful on its own.

| Step | Content | Size | Done when |
| :--- | :--- | :--- | :--- |
| `PS-0` ✓ (`#153`) | `R1`, `NET_VIN`, jack terminals and `powerInputs` of the K-Comp V2 | S | Both `VIN` pins are one net; jack can be wired; old projects open unchanged otherwise |
| `PS-1` ✓ (`#155`) | `R2`; `powerInputs` of the ESP32-S3 (5 V pin, values from the data sheet); those of the TinyArcBuddy (`VCC` pin, in its own repository, here by sync); cells, supply report, parts "battery" and "adapter", supply card, `SUP-01` to `SUP-06`, exact line in the parts list | M | 4, 6, 8 AA and 9 V at the jack give the results of §3, in EN/DE/SQ |
| `PS-2` ✓ (`#165`) | `R3`; holder rule, presets, measuring card, Hardware and Shield drawing, 3D, paper template, `HOL-01` to `HOL-03` | L | The rule meets the widths of §2.3 within 3 mm (except the outlier), entered values are met exactly; the drill file has the entered holes |
| `PS-3` ✓ (`#185`) | Fuse, battery measurement with code block, connectors, `SUP-08`, `SUP-09` | M | A project warns on the OLED when its battery is low |
| `PS-4` ✓ (`#194`) | Second supply for motors and servos, `SUP-07` | M | Servo on 4 AA with common GND |
| `PS-5` | 18650 with protection, converters, battery compartment for #80 | – | decided later |

`PS-1` answers "which battery?" without any geometry. `PS-2` answers "does it fit?". Without a mounting a battery is in the wiring, the schematic and the parts list, but not on the Shield, as in all projects from before `PS-2`.

| ID | Decision | Recommendation |
| :--- | :--- | :--- |
| `PS-D1` | Battery as a part, a module or a document of its own? | **Decided 2026-12-25:** part with the new category *Power* (§7.3). |
| `PS-D2` | From which level? Circuit parts are for *Professional* only today. | **Decided 2026-12-25: from *Intermediate* on,** for everything of this group: supply, batteries, holders. A switch of its own, off in *Beginner*; without `discreteCircuits` the list shows only *Power*. |
| `PS-D3` | Offer 4 and 5 AA although the jack does not suit them? | **Decided 2026-12-25:** yes, with a clear message. Hiding them hides the lesson. |
| `PS-D4` | Suggest hole positions if nothing was measured? | **Decided 2026-12-25:** no. A wrong hole ruins the board, a missing one is noticed. |
| `PS-D5` | Default mounting | **Decided 2026-12-25:** beside the board (§2.5). |
| `PS-D6` | Lithium cells in the first version? | **Decided 2026-12-25:** no. Later, and only with a protection circuit. |
| `PS-D7` | Order | **Decided 2026-12-25:** power before geometry, `PS-0` → `PS-1` → `PS-2`. |
| `PS-D8` | How does a servo get to a battery? | **Decided 2026-12-27:** the module names the net (`supplyNets`), nothing stands in for it in the circuit (§7.1). |
| `PS-D9` | Fuse for the second supply? | **Decided 2026-12-27:** no, only a note about short circuits (§6.4). |

**Risks:**
- *Run times look more exact than they are.* Always show a range and name the current it is based on.
- *Too many fields.* The list starts with four choices, the measuring card opens on demand.
- *Presets age.* Every preset carries its source and date.

## 10. What Is Exact and What Is Not

| Quality | Data |
| :--- | :--- |
| From the schematic | way of the current, position of D2, F1 and S4 |
| From data sheets | fuses: size, pitch, resistance, current at 40 °C; JST XH: size, pins, holes, height with the plug; range of the analog pins of the ESP32-S3; the DC jack of §2.4; cells: size, 23 g and 45.6 g, internal resistance of AA, capacity curves; the holders of §2.3 |
| Typical values | LM7805: dropout 2 V at 1 A, own current 5 mA (8 mA at most), 50 to 65 K/W without heat sink (the app uses 65); D2 0.8 V; fresh cell 1.6 V, NiMH 1.2 V; inside a 9 V block 1.7 Ω (one copy of the data sheet says 3.05 Ω); the highest useful current of each cell |
| Calculated, not measured | drop of the fuse, divider, warning level, current of the divider; run time of a servo battery; current of the board together with a blocked servo (45 + 600 mA on the K-Comp V2); width of the traces for blocked motors |
| Data sheets and measurements of others | SG90, TB6612FNG and TT motor (§6.4). The data sheets of the SG90 do not agree: 4.8 to 6 V, up to 6.6 V for a short time |
| Read from curves | run times and the shares in §3; the app shows run times as a range of ±15 % |
| Shop data | 6 AA holders, 4 AA holders with 61 to 63 mm |

**Measures that no source gives:**
- MF-R: how far the leads stand apart across the thickness of the disc. The footprint puts both on the center line.
- JST XH: room for the wires above the plug. The 3D view ends at the plug (9.8 mm).
- TT motor: its current while it drives a robot. Run times with motors therefore hold without load, and the card says so. With a multimeter the real value can be entered (*Professional*).
- Motor driver HW-648: no schematic was found. The app assumes that the GND of the motor terminal and that of the pin header are one ([`MANUAL_TESTS.md`](./MANUAL_TESTS.md) D8).
- DC jack: on which side the third contact is. It was taken from the package `DCJ0202` in the board file of the K-Comp V2.

**To be checked on the real board:**
1. Current from the battery with S4 in position "USB" (expected about 5 mA).
2. Voltage at the jack at which +5 V starts to sink, at 50 and 200 mA.
3. The holders used in class: length, width, height, holes.
4. Which regulator the ESP32-S3 boards used in class have (§3.1, ticket `#164`).
5. Battery measurement: shown voltage against a multimeter, and the warning on the OLED ([`MANUAL_TESTS.md`](./MANUAL_TESTS.md) D4 to D6). The MicroPython version has not run on a board yet.

## 11. Sources

- Holders: [Keystone catalog page AA/AAA](https://learning.media.mit.edu/projects/gogo/parts_pdf/AApack%20-%201007.pdf), [RS PRO 3 AA](https://docs.rs-online.com/20de/A700000006711048.pdf), [Rapid 9 V](https://static.rapidonline.com/pdf/18-0590_v1.pdf), [Keystone 1294 9 V](https://www.farnell.com/datasheets/1703900.pdf). Shop data: 4 AA [1](https://make.net.za/product/6me0201/), [2](https://make.net.za/product/4-cell-aa-battery-holder-type-1/), [3](https://handsontec.com/index.php/product/aa-battery-holder-4x-cells/); 6 AA [RS](https://uk.rs-online.com/web/p/battery-holders/1854635), [Conrad](https://www.conrad.com/en/p/tru-components-tc-13220544-battery-tray-6x-aa-stud-and-socket-l-x-w-x-h-61-x-48-x-29-mm-3305136.html), [SBH361A, the outlier](https://www.datasheets.com/memory-protection-devices/sbh361a).
- Cells: [Energizer E91 (AA)](https://www.farnell.com/datasheets/1571853.pdf) ([second copy](https://courses.egr.uh.edu/ECE/ECE2100/Archive/Spring%202024%20Honors/E91.pdf)), [EN92 (AAA)](https://data.energizer.com/pdfs/EN92EU0126.pdf), [522 (9 V)](https://www-users.cs.york.ac.uk/~mjf/zergling/Datasheet/E522.pdf), [NH15 (AA NiMH)](https://data.energizer.com/pdfs/nh15-2300gl1220.pdf), [NH12 (AAA NiMH)](https://data.energizer.com/pdfs/nh12-800.pdf).
- ATtiny85: [data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf); way of the current from `hardware/TinyArcBuddy.sch` in its repository.
- ESP32-S3: [schematic DevKitC-1 V1.1](https://dl.espressif.com/dl/schematics/SCH_ESP32-S3-DevKitC-1_V1.1_20221130.pdf), [SGM2212](https://www.endrich.com/Datenbl%C3%A4tter/Aktive%20Komponenten/1690103353.pdf).
- LM7805: [TI LM340 / LM7805](https://www.ti.com/lit/gpn/LM340) (dropout), [Fairchild LM78XX](https://www.eg.bucknell.edu/~dkelley/eceg350/lab/Datasheet_LM78xx.pdf) (65 K/W, input from 7 V). Which make is on the board is not in the schematic.
- Fuses: [Bourns MF-R](https://www.bourns.com/docs/Product-Datasheets/mfr.pdf). Connector: [JST XH](https://pcb.mit.edu/labs/lab_01_KiCAD/eXH.pdf). Analog pins: [ESP32-S3 data sheet](https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf). All three read on 2026-12-27.
- Motors and servos, read on 2026-12-27: [TB6612FNG](https://kyohritsu.com/eclib/OTHER/DATASHEET/TOSHIBA/tb6612.pdf) (Toshiba 2014-10-01, page 3). SG90: [Luxorparts](https://www.kjell.com/globalassets/mediaassets/701916_87897_datasheet_en.pdf) (2017-11-30), [Altronics TA0132](https://www.auselectronicsdirect.com.au/assets/brochures/TA0132.pdf), [Tower Pro](https://www.towerpro.com.tw/product/sg90-7/) (4.8 V, no current given). TT motor 1:48: [Adafruit 3777](https://www.adafruit.com/product/3777), measured by the shop.
