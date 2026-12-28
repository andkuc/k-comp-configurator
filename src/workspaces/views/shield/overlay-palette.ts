// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Overlay Color Palettes (CAD Dark / CAD Light / Board Preview) for the Shield 2D Copper & DRC Renderer
export interface ShieldOverlayPalette {
  copperTop: string;
  copperBottom: string;
  pourTopFill: string;
  pourTopStroke: string;
  pourBotFill: string;
  pourBotStroke: string;
  /** Name of the net on an area. */
  pourTopLabel: string;
  pourBotLabel: string;
  /** Outline of an area without copper. */
  emptyTopStroke: string;
  emptyBotStroke: string;
  viaCopper: string;
  drillHole: string;
  ratsnest: string;
  ratsnestActive: string;
  haloOk: string;
  haloErr: string;
  astarGhost: string;
  selection: string;
  ipcOk: string;
  ipcWarn: string;
  ipcCrit: string;
  drcErr: string;
  drcWarn: string;
}

export function getOverlayPalette(light: boolean, preview = false): ShieldOverlayPalette {
  if (preview) {
    return {
      copperTop: '#1f8a57',
      copperBottom: '#135c3a',
      pourTopFill: 'rgba(31, 138, 87, 0.34)',
      pourTopStroke: 'rgba(52, 211, 153, 0.45)',
      pourBotFill: 'rgba(19, 92, 58, 0.38)',
      pourBotStroke: 'rgba(34, 197, 94, 0.30)',
      pourTopLabel: 'transparent',
      pourBotLabel: 'transparent',
      emptyTopStroke: 'transparent',
      emptyBotStroke: 'transparent',
      viaCopper: '#eab308',
      drillHole: light ? '#cbd5e1' : '#090e1a',
      ratsnest: 'transparent',
      ratsnestActive: '#38bdf8',
      haloOk: 'rgba(34, 197, 94, 0.24)',
      haloErr: 'rgba(239, 68, 68, 0.36)',
      astarGhost: '#34d399',
      selection: '#38bdf8',
      ipcOk: '#22c55e',
      ipcWarn: '#f59e0b',
      ipcCrit: '#ef4444',
      drcErr: '#ef4444',
      drcWarn: '#f59e0b'
    };
  }
  if (light) {
    return {
      copperTop: '#dc2626',
      copperBottom: '#2563eb',
      pourTopFill: 'rgba(220, 38, 38, 0.16)',
      pourTopStroke: 'rgba(185, 28, 28, 0.55)',
      pourBotFill: 'rgba(37, 99, 235, 0.18)',
      pourBotStroke: 'rgba(29, 78, 216, 0.55)',
      pourTopLabel: '#991b1b',
      pourBotLabel: '#1e40af',
      emptyTopStroke: '#dc2626',
      emptyBotStroke: '#2563eb',
      viaCopper: '#ca8a04',
      drillHole: '#f8fafc',
      ratsnest: 'rgba(180, 83, 9, 0.72)',
      ratsnestActive: '#0284c7',
      haloOk: 'rgba(22, 163, 74, 0.22)',
      haloErr: 'rgba(220, 38, 38, 0.30)',
      astarGhost: '#059669',
      selection: '#0284c7',
      ipcOk: '#16a34a',
      ipcWarn: '#d97706',
      ipcCrit: '#dc2626',
      drcErr: '#dc2626',
      drcWarn: '#d97706'
    };
  }
  return {
    copperTop: '#ef4444',
    copperBottom: '#3b82f6',
    pourTopFill: 'rgba(239, 68, 68, 0.20)',
    pourTopStroke: 'rgba(248, 113, 113, 0.55)',
    pourBotFill: 'rgba(59, 130, 246, 0.22)',
    pourBotStroke: 'rgba(96, 165, 250, 0.55)',
    pourTopLabel: '#fca5a5',
    pourBotLabel: '#93c5fd',
    emptyTopStroke: '#f87171',
    emptyBotStroke: '#60a5fa',
    viaCopper: '#eab308',
    drillHole: '#0b1120',
    ratsnest: 'rgba(250, 204, 21, 0.65)',
    ratsnestActive: '#38bdf8',
    haloOk: 'rgba(34, 197, 94, 0.24)',
    haloErr: 'rgba(239, 68, 68, 0.36)',
    astarGhost: '#34d399',
    selection: '#38bdf8',
    ipcOk: '#22c55e',
    ipcWarn: '#f59e0b',
    ipcCrit: '#ef4444',
    drcErr: '#ef4444',
    drcWarn: '#f59e0b'
  };
}
