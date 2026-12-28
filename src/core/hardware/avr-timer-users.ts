// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Modules whose libraries take Timer1 of the ATmega328P, and those that need analogWrite(). The choice of a pin and the warning
// rule read the same lists, so no module gets a pin the rule complains about.
export const AVR_TIMER1_SERVO_IDS: ReadonlySet<string> = new Set(['sg90-180', 'sg90-360', 'hcsr04-sg90']);
export const AVR_TIMER1_RF433_IDS: ReadonlySet<string> = new Set(['rf433-tx', 'rf433-rx']);

export function isAnalogWritePwmConsumer(compId: string): boolean {
  return !AVR_TIMER1_SERVO_IDS.has(compId) && compId !== 'ir-tx';
}
