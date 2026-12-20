// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Component Card Rendering (#70): the workbench card look (frame, header, module art, missing-pin hint),
// shared by placed cards and the placement ghost. Interactive chrome is attached by card-chrome.ts.
import { SVG_NS } from '../../core/constants';
import { getInstanceAddress, isRequiredPin } from '../../core/hardware';
import { shortInterfaceLabel } from '../inspector';
import { t } from '../../i18n/index';
import type { ComponentDef } from '../../types';
import type { PlacedComponentBox } from './layout';
import { attachCardHeaderChrome, attachCardPinChrome, type CardChromeActions, type RenderedComponentCard } from './card-chrome';

export interface ComponentCardOptions {
  light: boolean;
  /** Cached module SVG (`state.svgCache`); the module art is skipped when it is missing. */
  svgEl: SVGElement | null | undefined;
  /** Card opacity (dimmed while another card is focused). */
  opacity: number;
  /** Highlighted frame (the focused card). */
  focused: boolean;
  /** Prefix for cloned SVG ids, so two copies of one module never share ids. */
  idPrefix: string;
  /** Interactive chrome (buttons, handles, listeners); omitted for a static card such as the placement ghost. */
  chrome?: CardChromeActions;
}

export type { RenderedComponentCard } from './card-chrome';

function renderModuleArt(cardG: SVGGElement, svgEl: SVGElement, idPrefix: string, drawX: number, drawY: number, scale: number): void {
  const innerG = document.createElementNS(SVG_NS, 'g');
  innerG.setAttribute('class', 'comp-svg-inner');
  innerG.setAttribute('transform', `translate(${drawX.toFixed(1)}, ${drawY.toFixed(1)}) scale(${scale.toFixed(4)})`);
  const clone = document.importNode(svgEl, true);
  clone.querySelectorAll('[id]').forEach((el) => el.setAttribute('id', idPrefix + (el.getAttribute('id') || '')));
  clone.querySelectorAll('[fill^="url(#"]').forEach((el) => {
    const fill = el.getAttribute('fill');
    if (fill) el.setAttribute('fill', fill.replace('url(#', `url(#${idPrefix}`));
  });
  while (clone.firstChild) innerG.appendChild(clone.firstChild);
  cardG.appendChild(innerG);
}

function renderMissingPinHint(
  card: RenderedComponentCard,
  box: PlacedComponentBox,
  def: ComponentDef,
  light: boolean
): void {
  // Highlight unassigned pins requiring student action (freeing an onboard pin)
  const missingPins = def.pins.filter((p) => p.selectable && isRequiredPin(p) && !box.inst.pinMap[p.id]);
  if (!missingPins.length) return;
  const { cardG, frame, drawX, drawY, scale } = card;
  frame.setAttribute('stroke', '#f59e0b');
  frame.setAttribute('stroke-width', '2.4');
  const warnPill = document.createElementNS(SVG_NS, 'rect');
  warnPill.setAttribute('x', (box.x + 8).toFixed(1));
  warnPill.setAttribute('y', (box.y + box.h - 22).toFixed(1));
  warnPill.setAttribute('width', (box.w - 16).toFixed(1));
  warnPill.setAttribute('height', '17');
  warnPill.setAttribute('rx', '4');
  warnPill.setAttribute('fill', light ? '#fef3c7' : '#78350f');
  warnPill.setAttribute('stroke', '#f59e0b');
  warnPill.setAttribute('stroke-width', '1.2');
  cardG.appendChild(warnPill);

  const warnLbl = document.createElementNS(SVG_NS, 'text');
  warnLbl.setAttribute('x', (box.x + box.w / 2).toFixed(1));
  warnLbl.setAttribute('y', (box.y + box.h - 10.5).toFixed(1));
  warnLbl.setAttribute('fill', light ? '#92400e' : '#fef3c7');
  warnLbl.setAttribute('font-family', 'Consolas, monospace');
  warnLbl.setAttribute('font-size', '9.2');
  warnLbl.setAttribute('font-weight', '800');
  warnLbl.setAttribute('text-anchor', 'middle');
  warnLbl.textContent = t('card.freePinWarn', { caps: (missingPins[0].allowedTypes || ['IO']).join('/'), pins: missingPins.map((p) => p.id).join(',') });
  cardG.appendChild(warnLbl);

  for (const mp of missingPins) {
    const anc = def.pinAnchors?.[mp.id];
    if (!anc) continue;
    const [ax, ay] = Array.isArray(anc) ? anc : [anc.x, anc.y];
    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', (drawX + ax * scale).toFixed(1));
    ring.setAttribute('cy', (drawY + ay * scale).toFixed(1));
    ring.setAttribute('r', '8.5');
    ring.setAttribute('fill', 'rgba(245, 158, 11, 0.25)');
    ring.setAttribute('stroke', '#f59e0b');
    ring.setAttribute('class', 'pin-needs-free');
    cardG.appendChild(ring);
  }
}

/** Renders one external module card at `box` (rotated around its centre); with `opts.chrome` it becomes interactive. */
export function renderComponentCard(
  box: PlacedComponentBox,
  def: ComponentDef,
  opts: ComponentCardOptions
): RenderedComponentCard {
  const { light } = opts;
  const addr = getInstanceAddress(box.inst);
  const rot = box.inst.rotation || 0;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;

  const cardG = document.createElementNS(SVG_NS, 'g');
  cardG.setAttribute('class', 'comp-card-svg');
  cardG.setAttribute('data-inst-id', box.inst.instanceId);
  cardG.setAttribute('opacity', String(opts.opacity));
  if (rot) {
    cardG.setAttribute('transform', `rotate(${rot}, ${cx.toFixed(1)}, ${cy.toFixed(1)})`);
  }

  // Vector shadow (Inkscape-safe, no <filter>)
  const shadow = document.createElementNS(SVG_NS, 'rect');
  shadow.setAttribute('x', String(box.x + 3));
  shadow.setAttribute('y', String(box.y + 4));
  shadow.setAttribute('width', String(box.w));
  shadow.setAttribute('height', String(box.h));
  shadow.setAttribute('rx', '10');
  shadow.setAttribute('fill', light ? '#94a3b8' : '#020617');
  shadow.setAttribute('opacity', light ? '0.28' : '0.55');
  cardG.appendChild(shadow);

  const frame = document.createElementNS(SVG_NS, 'rect');
  frame.setAttribute('class', 'comp-card-frame');
  frame.setAttribute('x', String(box.x));
  frame.setAttribute('y', String(box.y));
  frame.setAttribute('width', String(box.w));
  frame.setAttribute('height', String(box.h));
  frame.setAttribute('rx', '10');
  frame.setAttribute('fill', light ? '#ffffff' : '#111827');
  frame.setAttribute('stroke', opts.focused ? (light ? '#0284c7' : '#38bdf8') : (light ? '#cbd5e1' : '#263244'));
  frame.setAttribute('stroke-width', opts.focused ? '2.2' : '1.3');
  cardG.appendChild(frame);

  const hdr = document.createElementNS(SVG_NS, 'rect');
  hdr.setAttribute('x', String(box.x));
  hdr.setAttribute('y', String(box.y));
  hdr.setAttribute('width', String(box.w));
  hdr.setAttribute('height', '23');
  hdr.setAttribute('rx', '9');
  hdr.setAttribute('fill', light ? '#f1f5f9' : '#1e293b');
  cardG.appendChild(hdr);

  // Header text & grip group (auto-flips 180° when card is rotated upside-down)
  const hdrContent = document.createElementNS(SVG_NS, 'g');
  hdrContent.setAttribute('class', 'card-hdr-content');

  // Subtle 6-dot drag grip icon on left of card header
  for (let gx = 0; gx < 2; gx++) {
    for (let gy = 0; gy < 3; gy++) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(box.x + 8 + gx * 3.5));
      dot.setAttribute('cy', String(box.y + 7.5 + gy * 4));
      dot.setAttribute('r', '1.1');
      dot.setAttribute('fill', '#64748b');
      hdrContent.appendChild(dot);
    }
  }

  const rawTitle = `${def.name}${addr ? ' (' + addr + ')' : ''}`;
  const badgeLabel = def.protoArea ? 'PROTO' : shortInterfaceLabel(def.interface);
  const maxTitleChars = Math.max(12, Math.floor((box.w - 122) / 6.2));
  const cleanTitle = rawTitle.length > maxTitleChars ? rawTitle.slice(0, maxTitleChars - 1) + '…' : rawTitle;

  const title = document.createElementNS(SVG_NS, 'text');
  title.setAttribute('x', String(box.x + 17));
  title.setAttribute('y', String(box.y + 15));
  title.setAttribute('fill', light ? '#0f172a' : '#f8fafc');
  title.setAttribute('font-family', 'system-ui, sans-serif');
  title.setAttribute('font-size', '10.2');
  title.setAttribute('font-weight', '700');
  title.textContent = cleanTitle;
  hdrContent.appendChild(title);

  const badgeTxt = document.createElementNS(SVG_NS, 'text');
  badgeTxt.setAttribute('x', String(box.x + box.w - 63));
  badgeTxt.setAttribute('y', String(box.y + 14.8));
  badgeTxt.setAttribute('fill', def.protoArea ? (light ? '#be123c' : '#fda4af') : (light ? '#0369a1' : '#38bdf8'));
  badgeTxt.setAttribute('font-family', 'Consolas, monospace');
  badgeTxt.setAttribute('font-size', '8.2');
  badgeTxt.setAttribute('font-weight', '700');
  badgeTxt.setAttribute('text-anchor', 'end');
  badgeTxt.textContent = badgeLabel;
  hdrContent.appendChild(badgeTxt);
  cardG.appendChild(hdrContent);

  // Upright (0°) standalone component SVG fit inside card
  const [vw, vh] = def.viewBox || [100, 100];
  const innerW = box.w - 20;
  const innerH = box.h - 32;
  const scale = Math.min(innerW / vw, innerH / vh, 1.05);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const drawX = box.x + (box.w - drawW) / 2;
  const drawY = box.y + 27 + (innerH - drawH) / 2;

  const card: RenderedComponentCard = { cardG, frame, hdrContent, drawX, drawY, scale };
  if (opts.chrome) attachCardHeaderChrome(card, box, def, light, opts.chrome);
  if (opts.svgEl) renderModuleArt(cardG, opts.svgEl, opts.idPrefix, drawX, drawY, scale);
  renderMissingPinHint(card, box, def, light);
  if (opts.chrome) attachCardPinChrome(card, box, def, light, opts.chrome);
  return card;
}
