// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Frameless Inkscape-Safe Dynamic SVG Builders for All Standard Discrete Parts (5-Band Resistor, Parametric Headers/Terminals/DIP/Relays)
import { isSupplyNetId } from '../../core/board-nets';
import { computeResistorColorBands, resolvePartPins } from '../../core/circuit';
import { rotatePoint, type RoutingEdge } from '../../core/routing';
import { escapeHtml } from '../../core/html';
import type { CircuitPartInstance, DiscretePartDef } from '../../types';
import { renderPowerGraphicSvg, SOURCE_PIN_X, SOURCE_PIN_Y } from './power-part-svg';

export const CIRCUIT_PART_W = 104;
export const CIRCUIT_PART_H = 52;
export const CIRCUIT_PART_CX = CIRCUIT_PART_W / 2;
export const CIRCUIT_PART_CY = CIRCUIT_PART_H / 2;

const LED_HEX: Readonly<Record<string, { readonly body: string; readonly glow: string }>> = {
  green: { body: '#22c55e', glow: '#86efac' },
  red: { body: '#ef4444', glow: '#fca5a5' },
  yellow: { body: '#eab308', glow: '#fef08a' },
  blue: { body: '#3b82f6', glow: '#93c5fd' },
  white: { body: '#e2e8f0', glow: '#ffffff' }
};

export interface CircuitPartPinAnchor {
  readonly pinId: string;
  readonly pinName: string;
  readonly localX: number;
  readonly localY: number;
  readonly localExit: RoutingEdge;
}

export interface WorldCircuitPinAnchor {
  readonly pinId: string;
  readonly pinName: string;
  readonly x: number;
  readonly y: number;
  readonly exitDir: RoutingEdge;
}

function rotateEdge(edge: RoutingEdge, deg: number): RoutingEdge {
  const steps = ((Math.round(deg / 90) % 4) + 4) % 4;
  const order: ReadonlyArray<RoutingEdge> = ['right', 'bottom', 'left', 'top'];
  const idx = order.indexOf(edge);
  return order[(idx + steps) % 4];
}

export function getCircuitPartLocalPins(
  def: DiscretePartDef,
  params: Readonly<Record<string, number | string | boolean>> = def.defaultParams
): ReadonlyArray<CircuitPartPinAnchor> {
  const kind = def.graphicKind;
  const pins = resolvePartPins(def, params);

  // Dual-inline DIP ICs (bottom row left->right = 1..N/2, top row right->left = N/2+1..N)
  if (kind === 'opamp-quad' || kind === 'generic-ic') {
    const half = Math.max(1, Math.floor(pins.length / 2));
    const span = 76;
    const x0 = 14;
    return pins.map((p, idx) => {
      if (idx < half) {
        const lx = half > 1 ? x0 + (idx / (half - 1)) * span : CIRCUIT_PART_CX;
        return { pinId: p.id, pinName: p.name, localX: Math.round(lx), localY: 46, localExit: 'bottom' as const };
      }
      const topIdx = half - 1 - (idx - half);
      const lx = half > 1 ? x0 + (topIdx / (half - 1)) * span : CIRCUIT_PART_CX;
      return { pinId: p.id, pinName: p.name, localX: Math.round(lx), localY: 6, localExit: 'top' as const };
    });
  }

  // Batteries and adapters: both wires on the right
  if (kind === 'battery' || kind === 'dc-adapter') {
    return pins.map((p, i) => ({ pinId: p.id, pinName: p.name, localX: SOURCE_PIN_X, localY: SOURCE_PIN_Y[i], localExit: 'right' as const }));
  }

  // Relays: coil pins on left, switch contacts on right
  if (kind === 'relay') {
    const coilPins = pins.slice(0, 2);
    const contactPins = pins.slice(2);
    const out: CircuitPartPinAnchor[] = [];
    coilPins.forEach((p, i) => {
      out.push({ pinId: p.id, pinName: p.name, localX: 8, localY: i === 0 ? 15 : 37, localExit: 'left' });
    });
    contactPins.forEach((p, i) => {
      const ly = contactPins.length > 1 ? 8 + (i / (contactPins.length - 1)) * 36 : 26;
      out.push({ pinId: p.id, pinName: p.name, localX: 96, localY: Math.round(ly), localExit: 'right' });
    });
    return out;
  }

  // 3-pin vertical bottom-exit parts (TO-92, TO-220, switches, pot)
  if (kind === 'nmos' || kind === 'regulator' || kind === 'bjt-npn' || kind === 'bjt-pnp' || kind === 'potentiometer' || kind === 'switch') {
    const xs = [36, 52, 68];
    return pins.map((p, i) => ({
      pinId: p.id,
      pinName: p.name,
      localX: xs[i] ?? CIRCUIT_PART_CX,
      localY: 46,
      localExit: 'bottom' as const
    }));
  }

  // 4-pin RGB LED
  if (kind === 'rgb-led') {
    const xs = [28, 44, 60, 76];
    return pins.map((p, i) => ({
      pinId: p.id,
      pinName: p.name,
      localX: xs[i] ?? CIRCUIT_PART_CX,
      localY: 46,
      localExit: 'bottom' as const
    }));
  }

  // Parametric Pin Header / Socket / Screw Terminal (bottom row evenly spaced)
  if (kind === 'pin-header' || kind === 'terminal' || kind === 'jst-xh') {
    const n = pins.length;
    const span = Math.min(84, Math.max(24, (n - 1) * (kind === 'terminal' ? 16 : 11)));
    const x0 = CIRCUIT_PART_CX - span / 2;
    return pins.map((p, idx) => ({
      pinId: p.id,
      pinName: p.name,
      localX: Math.round(n > 1 ? x0 + (idx / (n - 1)) * span : CIRCUIT_PART_CX),
      localY: 44,
      localExit: 'bottom' as const
    }));
  }

  // 1-pin test point
  if (pins.length === 1) {
    return [{ pinId: pins[0].id, pinName: pins[0].name, localX: CIRCUIT_PART_CX, localY: 42, localExit: 'bottom' }];
  }

  // 2-pin axial/radial components
  if (pins.length === 2) {
    const leftX = kind === 'resistor-axial' || kind === 'diode' || kind === 'inductor' ? 6 : 10;
    const rightX = CIRCUIT_PART_W - leftX;
    return [
      { pinId: pins[0].id, pinName: pins[0].name, localX: leftX, localY: CIRCUIT_PART_CY, localExit: 'left' },
      { pinId: pins[1].id, pinName: pins[1].name, localX: rightX, localY: CIRCUIT_PART_CY, localExit: 'right' }
    ];
  }

  const span = 72;
  return pins.map((p, idx) => ({
    pinId: p.id,
    pinName: p.name,
    localX: Math.round(16 + (pins.length > 1 ? (idx / (pins.length - 1)) * span : span / 2)),
    localY: 45,
    localExit: 'bottom' as const
  }));
}

export function getWorldCircuitPartPins(
  def: DiscretePartDef,
  pos: { readonly x: number; readonly y: number },
  rotationDeg = 0,
  params: Readonly<Record<string, number | string | boolean>> = def.defaultParams
): ReadonlyArray<WorldCircuitPinAnchor> {
  const rot = ((rotationDeg % 360) + 360) % 360;
  return getCircuitPartLocalPins(def, params).map((a) => {
    const rp = rotatePoint(a.localX, a.localY, CIRCUIT_PART_CX, CIRCUIT_PART_CY, rot);
    return {
      pinId: a.pinId,
      pinName: a.pinName,
      x: Math.round((pos.x + rp.x) * 10) / 10,
      y: Math.round((pos.y + rp.y) * 10) / 10,
      exitDir: rotateEdge(a.localExit, rot)
    };
  });
}

export function renderPartGraphicInnerSvg(
  def: DiscretePartDef,
  params: Readonly<Record<string, number | string | boolean>>
): string {
  const kind = def.graphicKind;

  if (kind === 'resistor-axial') {
    const ohms = Number(params.resistanceOhm ?? def.defaultParams.resistanceOhm ?? 330);
    const tol = Number(params.tolerancePct ?? def.defaultParams.tolerancePct ?? 1) || 1;
    const code = computeResistorColorBands(ohms, tol);
    const [b1, b2, b3, b4, b5] = code.bands;
    const stroke = tol >= 5 ? '#92400e' : '#1d4ed8';
    return `
      <line x1="6" y1="26" x2="22" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="82" y1="26" x2="98" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <rect x="20" y="15" width="64" height="22" rx="8" fill="${code.bodyHex}" stroke="${stroke}" stroke-width="1.3"/>
      <rect x="27" y="15.6" width="4.4" height="20.8" fill="${b1.hex}"/>
      <rect x="35" y="15.6" width="4.4" height="20.8" fill="${b2.hex}"/>
      <rect x="43" y="15.6" width="4.4" height="20.8" fill="${b3.hex}"/>
      <rect x="53" y="15.6" width="4.4" height="20.8" fill="${b4.hex}"/>
      <rect x="70" y="15.6" width="4.4" height="20.8" fill="${b5.hex}"/>`;
  }

  if (kind === 'inductor') {
    return `
      <line x1="6" y1="26" x2="24" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="80" y1="26" x2="98" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <rect x="23" y="16" width="58" height="20" rx="6" fill="#15803d" stroke="#052e16" stroke-width="1.3"/>
      <path d="M29 26 Q34 15 39 26 Q44 15 49 26 Q54 15 59 26 Q64 15 69 26 Q73 17 75 26" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/>`;
  }

  if (kind === 'led') {
    const colorKey = String(params.color || 'green').toLowerCase();
    const col = LED_HEX[colorKey] || LED_HEX.green;
    return `
      <line x1="10" y1="26" x2="36" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="68" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="52" cy="26" r="14" fill="${col.body}" stroke="#0f172a" stroke-width="1.3"/>
      <circle cx="48" cy="22" r="5" fill="${col.glow}" opacity="0.72"/>
      <line x1="63" y1="16" x2="63" y2="36" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/>
      <text x="20" y="17" font-size="9.5" font-weight="800" fill="#ef4444">+</text>
      <text x="78" y="17" font-size="9.5" font-weight="800" fill="#64748b">−</text>`;
  }

  if (kind === 'rgb-led') {
    return `
      <line x1="28" y1="30" x2="28" y2="46" stroke="#ef4444" stroke-width="2.3" stroke-linecap="round"/>
      <line x1="44" y1="30" x2="44" y2="46" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="30" x2="60" y2="46" stroke="#22c55e" stroke-width="2.3" stroke-linecap="round"/>
      <line x1="76" y1="30" x2="76" y2="46" stroke="#3b82f6" stroke-width="2.3" stroke-linecap="round"/>
      <circle cx="52" cy="19" r="14" fill="#f8fafc" stroke="#334155" stroke-width="1.3"/>
      <circle cx="46" cy="17" r="4" fill="#ef4444" opacity="0.82"/>
      <circle cx="54" cy="14" r="4" fill="#22c55e" opacity="0.82"/>
      <circle cx="56" cy="22" r="4" fill="#3b82f6" opacity="0.82"/>`;
  }

  if (kind === 'capacitor-ceramic' || kind === 'capacitor-elec') {
    if (kind === 'capacitor-elec') {
      return `
        <line x1="10" y1="26" x2="36" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="68" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
        <circle cx="52" cy="26" r="14" fill="#1d4ed8" stroke="#0f172a" stroke-width="1.3"/>
        <path d="M58 13 A14 14 0 0 1 58 39 L58 13 Z" fill="#cbd5e1"/>
        <text x="43" y="29" font-size="10" font-weight="800" fill="#ffffff">+</text>
        <text x="59.5" y="29" font-size="10" font-weight="800" fill="#0f172a">−</text>`;
    }
    return `
      <line x1="10" y1="26" x2="38" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="66" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <ellipse cx="52" cy="26" rx="14" ry="11" fill="#d97706" stroke="#78350f" stroke-width="1.4"/>
      <text x="52" y="29" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fef3c7">104</text>`;
  }

  if (kind === 'button') {
    return `
      <line x1="10" y1="26" x2="34" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="70" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <rect x="34" y="11" width="36" height="30" rx="4" fill="#334155" stroke="#94a3b8" stroke-width="1.3"/>
      <circle cx="52" cy="26" r="9" fill="#0f172a" stroke="#64748b" stroke-width="1.4"/>
      <circle cx="39" cy="16" r="2" fill="#cbd5e1"/><circle cx="65" cy="16" r="2" fill="#cbd5e1"/>
      <circle cx="39" cy="36" r="2" fill="#cbd5e1"/><circle cx="65" cy="36" r="2" fill="#cbd5e1"/>`;
  }

  if (kind === 'switch') {
    const isToggle = String(params.switchType || 'slide') === 'toggle';
    return `
      <line x1="36" y1="33" x2="36" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="52" y1="33" x2="52" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="68" y1="33" x2="68" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <rect x="26" y="14" width="52" height="20" rx="4" fill="${isToggle ? '#1d4ed8' : '#334155'}" stroke="#94a3b8" stroke-width="1.3"/>
      ${
        isToggle
          ? '<circle cx="52" cy="22" r="5" fill="#94a3b8"/><line x1="52" y1="22" x2="64" y2="6" stroke="#e2e8f0" stroke-width="3.6" stroke-linecap="round"/>'
          : '<rect x="32" y="18" width="40" height="12" rx="3" fill="#0f172a"/><rect x="35" y="19.5" width="16" height="9" rx="2" fill="#e2e8f0"/>'
      }`;
  }

  if (kind === 'buzzer') {
    return `
      <line x1="10" y1="26" x2="36" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="68" y1="26" x2="94" y2="26" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="52" cy="26" r="16" fill="#1e293b" stroke="#64748b" stroke-width="1.4"/>
      <circle cx="52" cy="26" r="5" fill="#0f172a" stroke="#94a3b8" stroke-width="1.2"/>
      <text x="38" y="21" font-size="8.5" font-weight="800" fill="#f8fafc">+</text>`;
  }

  if (kind === 'relay') {
    const rm = String(params.relayModel || 'srd05v');
    const fill = rm === 'hk4100f' ? '#ca8a04' : (rm === 'finder4052' ? '#ea580c' : '#2563eb');
    const lbl = rm === 'hk4100f' ? 'HK4100' : (rm === 'finder4052' ? '40.52' : 'SRD-05V');
    const pins = getCircuitPartLocalPins(def, params);
    const leads = pins
      .map((p) =>
        p.localExit === 'left'
          ? `<line x1="8" y1="${p.localY}" x2="22" y2="${p.localY}" stroke="#cbd5e1" stroke-width="2.2"/>`
          : `<line x1="82" y1="${p.localY}" x2="96" y2="${p.localY}" stroke="#cbd5e1" stroke-width="2.2"/>`
      )
      .join('');
    return `
      ${leads}
      <rect x="20" y="6" width="64" height="40" rx="4" fill="${fill}" stroke="#0f172a" stroke-width="1.3"/>
      <rect x="27" y="17" width="14" height="18" rx="1.5" fill="none" stroke="#ffffff" stroke-width="1.3" opacity="0.85"/>
      <line x1="27" y1="35" x2="41" y2="17" stroke="#ffffff" stroke-width="1.2" opacity="0.85"/>
      <text x="61" y="29" text-anchor="middle" font-size="8.2" font-weight="800" fill="#ffffff">${lbl}</text>`;
  }

  if (kind === 'diode') {
    return `
      <line x1="6" y1="26" x2="28" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="76" y1="26" x2="98" y2="26" stroke="#94a3b8" stroke-width="2.8" stroke-linecap="round"/>
      <rect x="28" y="16" width="48" height="20" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
      <rect x="62" y="16.6" width="6.5" height="18.8" fill="#e2e8f0"/>`;
  }

  if (kind === 'bjt-npn' || kind === 'bjt-pnp') {
    const tag = kind === 'bjt-pnp' ? 'PNP' : 'NPN';
    return `
      <path d="M32 30 L32 18 A20 14 0 0 1 72 18 L72 30 Z" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
      <line x1="36" y1="30" x2="36" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="30" x2="52" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="68" y1="30" x2="68" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      <text x="52" y="17" text-anchor="middle" font-size="7.5" font-weight="800" fill="#38bdf8">${tag}</text>
      <text x="52" y="27" text-anchor="middle" font-size="7.5" font-weight="700" fill="#e2e8f0">C  B  E</text>`;
  }

  if (kind === 'nmos' || kind === 'regulator') {
    const pinLbl =
      kind === 'nmos'
        ? 'G  D  S'
        : def.id === 'lm317'
          ? 'ADJ OUT IN'
          : 'IN GND OUT';
    const topTag = kind === 'regulator' ? String(params.regModel || def.defaultValueLabel) : '';
    return `
      <rect x="30" y="4" width="44" height="9" rx="2" fill="#94a3b8" stroke="#475569" stroke-width="1"/>
      <circle cx="52" cy="8.5" r="2.5" fill="#1e293b"/>
      <rect x="30" y="13" width="44" height="20" rx="2" fill="#1e293b" stroke="#64748b" stroke-width="1.2"/>
      <line x1="36" y1="33" x2="36" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="33" x2="52" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="68" y1="33" x2="68" y2="46" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>
      ${topTag ? `<text x="52" y="21.5" text-anchor="middle" font-size="7" font-weight="800" fill="#38bdf8">${escapeHtml(topTag)}</text>` : ''}
      <text x="52" y="${topTag ? '30' : '26'}" text-anchor="middle" font-size="6.8" font-weight="700" fill="#e2e8f0">${pinLbl}</text>`;
  }

  if (kind === 'potentiometer') {
    return `
      <rect x="33" y="6" width="38" height="28" rx="4" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.3"/>
      <circle cx="52" cy="20" r="9.5" fill="#e2e8f0" stroke="#475569" stroke-width="1.2"/>
      <line x1="47" y1="20" x2="57" y2="20" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
      <line x1="52" y1="15" x2="52" y2="25" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
      <line x1="36" y1="34" x2="36" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="52" y1="34" x2="52" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
      <line x1="68" y1="34" x2="68" y2="46" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>`;
  }

  if (kind === 'pin-header') {
    const pins = getCircuitPartLocalPins(def, params);
    const isFemale = String(params.gender || 'male') === 'female';
    const isAngled = String(params.orientation || 'vertical') === 'horizontal';
    const minX = Math.min(...pins.map((p) => p.localX)) - 6;
    const maxX = Math.max(...pins.map((p) => p.localX)) + 6;
    const w = Math.max(24, maxX - minX);
    const items = pins
      .map((p) =>
        isFemale
          ? `<line x1="${p.localX}" y1="32" x2="${p.localX}" y2="44" stroke="#94a3b8" stroke-width="2.2"/><rect x="${p.localX - 2.4}" y="19" width="4.8" height="4.8" rx="1" fill="#0f172a" stroke="#64748b" stroke-width="0.9"/>`
          : `<line x1="${p.localX}" y1="${isAngled ? 12 : 10}" x2="${p.localX}" y2="44" stroke="#eab308" stroke-width="2.4" stroke-linecap="round"/>`
      )
      .join('');
    return `
      ${items}
      <rect x="${minX}" y="${isFemale ? 14 : 21}" width="${w}" height="${isFemale ? 18 : 11}" rx="2.5" fill="#1e293b" stroke="#64748b" stroke-width="1.2"/>
      ${isAngled ? `<text x="${CIRCUIT_PART_CX}" y="12" text-anchor="middle" font-size="7" font-weight="800" fill="#38bdf8">90°</text>` : ''}`;
  }

  if (kind === 'terminal') {
    const pins = getCircuitPartLocalPins(def, params);
    const minX = Math.min(...pins.map((p) => p.localX)) - 9;
    const maxX = Math.max(...pins.map((p) => p.localX)) + 9;
    const w = Math.max(36, maxX - minX);
    const screws = pins
      .map(
        (p) => `
        <line x1="${p.localX}" y1="34" x2="${p.localX}" y2="44" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="${p.localX}" cy="22" r="5.5" fill="#cbd5e1" stroke="#475569" stroke-width="1.1"/>
        <line x1="${p.localX - 3.5}" y1="18.5" x2="${p.localX + 3.5}" y2="25.5" stroke="#334155" stroke-width="1.7"/>`
      )
      .join('');
    return `
      <rect x="${minX}" y="9" width="${w}" height="26" rx="4" fill="#15803d" stroke="#052e16" stroke-width="1.3"/>
      ${screws}`;
  }

  if (kind === 'testpoint') {
    return `
      <line x1="${CIRCUIT_PART_CX}" y1="28" x2="${CIRCUIT_PART_CX}" y2="42" stroke="#eab308" stroke-width="2.8" stroke-linecap="round"/>
      <circle cx="${CIRCUIT_PART_CX}" cy="20" r="10" fill="none" stroke="#eab308" stroke-width="3.2"/>
      <circle cx="${CIRCUIT_PART_CX}" cy="20" r="4" fill="#fef08a"/>`;
  }

  // DIP IC (`opamp-quad`, `generic-ic`)
  const pins = getCircuitPartLocalPins(def, params);
  const leads = pins
    .map((p) =>
      p.localExit === 'top'
        ? `<line x1="${p.localX}" y1="6" x2="${p.localX}" y2="14" stroke="#cbd5e1" stroke-width="2"/>`
        : `<line x1="${p.localX}" y1="38" x2="${p.localX}" y2="46" stroke="#cbd5e1" stroke-width="2"/>`
    )
    .join('');
  const icLabel = kind === 'opamp-quad' ? 'LM324' : `DIP-${pins.length}`;
  return `
    ${leads}
    <rect x="10" y="13" width="84" height="26" rx="3" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/>
    <path d="M10 22 A4 4 0 0 1 10 30" fill="#475569"/>
    <circle cx="17" cy="34" r="2" fill="#94a3b8"/>
    <text x="${CIRCUIT_PART_CX}" y="29" text-anchor="middle" font-size="9" font-weight="800" fill="#e2e8f0">${escapeHtml(icLabel)}</text>`;
}

function renderGraphicSvg(def: DiscretePartDef, params: CircuitPartInstance['params']): string {
  return renderPowerGraphicSvg(def.graphicKind, params, getCircuitPartLocalPins(def, params)) ?? renderPartGraphicInnerSvg(def, params);
}

export function renderPartThumbSvg(
  def: DiscretePartDef,
  params: Readonly<Record<string, number | string | boolean>> = def.defaultParams
): string {
  return `<svg class="circuit-part-thumb" viewBox="0 0 ${CIRCUIT_PART_W} ${CIRCUIT_PART_H}" width="60" height="30" aria-hidden="true">${renderGraphicSvg(def, params)}</svg>`;
}

export function renderFramelessCircuitPartSvg(
  part: CircuitPartInstance,
  def: DiscretePartDef,
  opts: {
    readonly selected: boolean;
    readonly lightTheme: boolean;
    readonly pendingPinKey: string | null;
  }
): string {
  const rot = ((part.rotation || 0) % 360 + 360) % 360;
  const localPins = getCircuitPartLocalPins(def, part.params);
  const labelCol = opts.lightTheme ? '#0f172a' : '#f1f5f9';
  const valCol = opts.lightTheme ? '#0369a1' : '#38bdf8';
  const haloBg = opts.lightTheme ? 'rgba(255,255,255,0.82)' : 'rgba(11,17,32,0.78)';
  const labelY = rot === 90 || rot === 270 ? -22 : -8;

  const selRing = opts.selected
    ? `<rect x="2" y="2" width="${CIRCUIT_PART_W - 4}" height="${CIRCUIT_PART_H - 4}" rx="8" fill="rgba(56,189,248,0.08)" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="4,3"/>`
    : '';

  const pinDots = localPins
    .map((p) => {
      const netId = part.pinNets[p.pinId] || '';
      const key = `${part.id}::${p.pinId}`;
      const isPending = opts.pendingPinKey === key;
      const dotFill = isPending
        ? '#f59e0b'
        : netId === 'NET_GND'
          ? '#64748b'
          : isSupplyNetId(netId)
            ? '#ef4444'
            : netId
              ? '#22c55e'
              : '#38bdf8';
      const netAttr = netId ? ` data-net-id="${escapeHtml(netId)}"` : '';
      const cls = netId ? 'circuit-pin-hit wire-net-group' : 'circuit-pin-hit';
      return `
        <g class="${cls}${isPending ? ' is-pending' : ''}" data-circuit-pin="${escapeHtml(part.id)}" data-pin-id="${escapeHtml(p.pinId)}" data-pin-name="${escapeHtml(p.pinName)}"${netAttr} style="cursor:grab">
          <circle class="hit-area" cx="${p.localX}" cy="${p.localY}" r="9.5" fill="transparent"/>
          <circle class="circuit-pin-ring" cx="${p.localX}" cy="${p.localY}" r="7.5" fill="none" stroke="${dotFill}" stroke-width="1.6" pointer-events="none"/>
          <circle class="circuit-pin-dot drag-dot" cx="${p.localX}" cy="${p.localY}" r="${isPending ? 5.8 : 4.1}" fill="${dotFill}" stroke="${opts.lightTheme ? '#ffffff' : '#0b1120'}" stroke-width="1.4"/>
        </g>`;
    })
    .join('');

  const valTxt = part.valueLabel ? ` · ${part.valueLabel}` : '';
  const pillW = Math.max(48, Math.min(134, (part.refDes.length + valTxt.length) * 5.8 + 14));

  return `
    <g transform="rotate(${rot}, ${CIRCUIT_PART_CX}, ${CIRCUIT_PART_CY})">
      <rect class="hit-area" x="6" y="4" width="${CIRCUIT_PART_W - 12}" height="${CIRCUIT_PART_H - 8}" fill="transparent"/>
      ${selRing}
      ${renderGraphicSvg(def, part.params)}
      ${pinDots}
    </g>
    <g pointer-events="none" transform="translate(${CIRCUIT_PART_CX}, ${labelY})">
      <rect x="${-pillW / 2}" y="-11" width="${pillW}" height="14" rx="4" fill="${haloBg}"/>
      <text x="0" y="-1" text-anchor="middle" font-size="9.5" font-weight="700" font-family="ui-monospace,Consolas,monospace">
        <tspan fill="${labelCol}">${escapeHtml(part.refDes)}</tspan><tspan fill="${valCol}">${escapeHtml(valTxt)}</tspan>
      </text>
    </g>`;
}
