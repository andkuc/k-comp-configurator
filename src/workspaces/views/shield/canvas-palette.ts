// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Theme Palettes (Dark/Light CAD & Realistic Board Preview) & Human-Readable Keep-Out Labels
export interface ShieldCanvasPalette {
  readonly bg: string;
  readonly gridDot: string;
  readonly baseOutlineStroke: string;
  readonly baseOutlineFill: string;
  readonly shieldFill: string;
  readonly shieldStroke: string;
  readonly cutoutFill: string;
  readonly cutoutStroke: string;
  readonly keepoutCopper: string;
  readonly keepoutHeight: string;
  readonly keepoutAccess: string;
  readonly copperTop: string;
  readonly copperBottom: string;
  readonly padGold: string;
  readonly padRing: string;
  readonly drillHole: string;
  readonly silkTop: string;
  readonly silkBottom: string;
  readonly courtyard: string;
  readonly selection: string;
  readonly netHighlight: string;
  readonly collision: string;
  readonly label: string;
  readonly pinLabel: string;
}

const HUMAN_KEEPOUT_LABELS: Readonly<Record<string, string>> = {
  OLED_DISPLAY: 'OLED Display',
  JOYSTICK: 'Joystick (KY-023)',
  JOYSTICK_AREA: 'Joystick',
  REGULATORS_TO220: 'Regulators TO-220',
  DC_JACK: '9V DC Jack',
  POWER_SWITCH: 'Power Switch',
  USB_B: 'USB-B Port',
  USB_B_PORT: 'USB-B Port',
  BREADBOARD: 'Mini Breadboard',
  WIRELESS_SLOT: 'Wireless Slot',
  POTENTIOMETER: 'Potentiometer',
  DIP_S1: 'DIP Switch S1',
  BUTTONS_START_SELECT: 'START / SELECT Buttons',
  BUTTONS_AREA: 'Buttons',
  BUZZER_ULTRASONIC: 'Buzzer & Ultrasonic',
  H1_I2C_HEADER: 'I²C Header H1',
  ICSP_HEADER: 'ICSP Header',
  ANTENNA_KEEPOUT: '2.4 GHz Antenna (No Copper)',
  ESP32_MODULE: 'ESP32 Module',
  USB_C_PORTS: 'USB-C Ports',
  RST_BOOT_BUTTONS: 'RST / BOOT Buttons'
};

export function formatKeepOutLabel(id: string): string {
  return HUMAN_KEEPOUT_LABELS[id] || id.replaceAll('_', ' ');
}

export function getShieldCanvasPalette(light: boolean, preview: boolean): ShieldCanvasPalette {
  if (preview) {
    return {
      bg: light ? '#e2e8f0' : '#090e1a',
      gridDot: 'transparent',
      baseOutlineStroke: light ? 'rgba(71, 85, 105, 0.35)' : 'rgba(148, 163, 184, 0.25)',
      baseOutlineFill: light ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.06)',
      shieldFill: '#0f5132',
      shieldStroke: '#22c55e',
      cutoutFill: light ? '#e2e8f0' : '#090e1a',
      cutoutStroke: '#86efac',
      keepoutCopper: 'transparent',
      keepoutHeight: 'transparent',
      keepoutAccess: 'transparent',
      copperTop: '#eab308',
      copperBottom: '#ca8a04',
      padGold: '#eab308',
      padRing: '#fef08a',
      drillHole: light ? '#cbd5e1' : '#090e1a',
      silkTop: '#f8fafc',
      silkBottom: 'rgba(248, 250, 252, 0.32)',
      courtyard: 'transparent',
      selection: '#38bdf8',
      netHighlight: '#38bdf8',
      collision: '#ef4444',
      label: '#f8fafc',
      pinLabel: '#e2e8f0'
    };
  }
  if (light) {
    return {
      bg: '#f1f5f9',
      gridDot: 'rgba(15, 23, 42, 0.16)',
      baseOutlineStroke: 'rgba(100, 116, 139, 0.55)',
      baseOutlineFill: 'rgba(148, 163, 184, 0.14)',
      shieldFill: 'rgba(22, 101, 52, 0.14)',
      shieldStroke: '#15803d',
      cutoutFill: 'rgba(241, 245, 249, 0.94)',
      cutoutStroke: '#b45309',
      keepoutCopper: 'rgba(220, 38, 38, 0.16)',
      keepoutHeight: 'rgba(217, 119, 6, 0.15)',
      keepoutAccess: 'rgba(2, 132, 199, 0.12)',
      copperTop: '#dc2626',
      copperBottom: '#2563eb',
      padGold: '#ca8a04',
      padRing: '#854d0e',
      drillHole: '#f8fafc',
      silkTop: '#0f172a',
      silkBottom: '#4338ca',
      courtyard: 'rgba(15, 23, 42, 0.22)',
      selection: '#0284c7',
      netHighlight: '#0284c7',
      collision: '#dc2626',
      label: '#0f172a',
      pinLabel: '#334155'
    };
  }
  return {
    bg: '#0b1120',
    gridDot: 'rgba(148, 163, 184, 0.20)',
    baseOutlineStroke: 'rgba(148, 163, 184, 0.42)',
    baseOutlineFill: 'rgba(99, 102, 241, 0.08)',
    shieldFill: 'rgba(16, 120, 78, 0.20)',
    shieldStroke: '#34d399',
    cutoutFill: 'rgba(11, 17, 32, 0.92)',
    cutoutStroke: '#f59e0b',
    keepoutCopper: 'rgba(239, 68, 68, 0.18)',
    keepoutHeight: 'rgba(245, 158, 11, 0.16)',
    keepoutAccess: 'rgba(56, 189, 248, 0.12)',
    copperTop: '#f87171',
    copperBottom: '#60a5fa',
    padGold: '#eab308',
    padRing: '#fde047',
    drillHole: '#0b1120',
    silkTop: '#e2e8f0',
    silkBottom: '#a78bfa',
    courtyard: 'rgba(226, 232, 240, 0.20)',
    selection: '#38bdf8',
    netHighlight: '#38bdf8',
    collision: '#ef4444',
    label: '#f1f5f9',
    pinLabel: '#cbd5e1'
  };
}
