// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Reusable Inkscape-Safe SVG Conceptual Diagram Primitives (Strictly Zero <filter>, Dark & Light Mode)
export interface DiagramPalette {
  bg: string;
  card: string;
  card2: string;
  border: string;
  ink: string;
  muted: string;
  hiBg: string;
  okBg: string;
  okInk: string;
  warnBg: string;
  warnInk: string;
  errBg: string;
  errInk: string;
  acc: string;
}

export type PatternDiagramRenderer = (p: DiagramPalette) => string;

export function createDiagramPalette(accent: string, light: boolean): DiagramPalette {
  return {
    bg: light ? '#f8fafc' : '#0b1120',
    card: light ? '#ffffff' : '#131d33',
    card2: light ? '#f1f5f9' : '#1b2944',
    border: light ? '#cbd5e1' : '#334155',
    ink: light ? '#0f172a' : '#f1f5f9',
    muted: light ? '#475569' : '#94a3b8',
    hiBg: light ? '#e0f2fe' : '#0c2c4a',
    okBg: light ? '#dcfce7' : '#064e3b',
    okInk: light ? '#15803d' : '#6ee7b7',
    warnBg: light ? '#fef3c7' : '#451a03',
    warnInk: light ? '#b45309' : '#fde68a',
    errBg: light ? '#fee2e2' : '#450a0a',
    errInk: light ? '#b91c1c' : '#fca5a5',
    acc: light && accent === '#38bdf8' ? '#0284c7' : accent
  };
}

export function wrapDiagramSvg(p: DiagramPalette, inner: string): string {
  return `<svg class="bguide-svg" viewBox="0 0 460 116" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">
    <rect x="0.75" y="0.75" width="458.5" height="114.5" rx="8" fill="${p.bg}" stroke="${p.border}" stroke-width="1.2"/>
    ${inner}
  </svg>`;
}

export function svgArrow(x1: number, y1: number, x2: number, y2: number, color: string): string {
  return (
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2" stroke-linecap="round"/>` +
    `<polygon points="${x2},${y2} ${x2 - 6},${y2 - 3.5} ${x2 - 6},${y2 + 3.5}" fill="${color}"/>`
  );
}

export function svgBox(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  title: string,
  titleColor: string,
  sub?: string,
  subColor?: string,
  rx = 7
): string {
  const cx = x + w / 2;
  const titleY = sub ? y + h * 0.42 : y + h * 0.56;
  const subEl = sub
    ? `<text x="${cx}" y="${y + h * 0.74}" fill="${subColor || titleColor}" font-size="8.8" text-anchor="middle" font-family="Consolas,monospace">${sub}</text>`
    : '';
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>` +
    `<text x="${cx}" y="${titleY}" fill="${titleColor}" font-size="10" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">${title}</text>` +
    subEl
  );
}

export function svgFooterNote(p: DiagramPalette, text: string): string {
  return `<text x="230" y="102" fill="${p.muted}" font-size="8.8" font-weight="700" text-anchor="middle" font-family="Consolas,monospace">${text}</text>`;
}
