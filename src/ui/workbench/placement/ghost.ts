// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Ghost Layer (#70): suggested-slot outline, translucent ghost card with a dashed state outline
// and dashed preview wires in #placementLayer (opacity and dashes only, no <filter>; stripped on SVG export).
// Self-rotating ghosts (discrete parts, #71) draw their own rotation so labels stay upright; only the outline turns.
import { SVG_NS } from '../../../core/constants';
import { rotatePoint } from '../../../core/routing';
import type { GhostPlacement } from './geometry';
import type { PreparedPlacement } from './types';

export const GHOST_STATE_COLORS = {
  free: '#38bdf8',
  slot: '#22c55e',
  overlap: '#f59e0b',
  blocked: '#ef4444'
} as const;

export type GhostVisualState = keyof typeof GHOST_STATE_COLORS;

interface MountedGhost {
  layer: Element;
  prepared: PreparedPlacement;
  slotEl: SVGRectElement | null;
  wiresG: SVGGElement;
  wrapper: SVGGElement;
  outline: SVGRectElement;
  card: SVGGElement;
  /** Rotation the card graphic was drawn with (self-rotating ghosts only). */
  cardRotation: number;
}

const GHOST_OPACITY = '0.62';

let mounted: MountedGhost | null = null;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function getGhostVisualState(placement: GhostPlacement): GhostVisualState {
  if (placement.blocked) return 'blocked';
  if (placement.snapped) return 'slot';
  return placement.overlaps ? 'overlap' : 'free';
}

/** Builds the ghost for `prepared` (hidden until the first update). */
export function mountPlacementGhost(prepared: PreparedPlacement): void {
  clearPlacementGhost();
  const layer = document.getElementById('placementLayer');
  if (!layer) return;
  const slotEl = prepared.slot
    ? svgEl('rect', {
        class: 'placement-slot',
        x: prepared.slot.x, y: prepared.slot.y, width: prepared.slot.w, height: prepared.slot.h, rx: 10,
        fill: 'none', stroke: GHOST_STATE_COLORS.free, 'stroke-width': 1.4, 'stroke-dasharray': '6,4', opacity: 0.75
      })
    : null;
  const wiresG = svgEl('g', { class: 'placement-wires' });
  const wrapper = svgEl('g', { class: 'placement-ghost', 'data-placement-kind': prepared.kind });
  const card = prepared.renderGhost(0);
  card.setAttribute('opacity', GHOST_OPACITY);
  wrapper.appendChild(card);
  const outline = svgEl('rect', {
    class: 'placement-ghost-outline',
    x: -4, y: -4, width: prepared.size.w + 8, height: prepared.size.h + 8, rx: 13,
    fill: 'none', stroke: GHOST_STATE_COLORS.free, 'stroke-width': 2, 'stroke-dasharray': '7,4'
  });
  wrapper.appendChild(outline);
  if (slotEl) layer.appendChild(slotEl);
  layer.appendChild(wiresG);
  layer.appendChild(wrapper);
  mounted = { layer, prepared, slotEl, wiresG, wrapper, outline, card, cardRotation: 0 };
  updatePlacementGhost(null, 0);
}

function renderPreviewWires(m: MountedGhost, placement: GhostPlacement, rotation: number, color: string | null): void {
  m.wiresG.innerHTML = '';
  const { box } = placement;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  for (const wire of m.prepared.wires) {
    const s = rotatePoint(box.x + wire.local.x, box.y + wire.local.y, cx, cy, rotation);
    if (!wire.to) {
      const ex = s.x + (s.x >= cx ? 18 : -18);
      m.wiresG.appendChild(svgEl('path', {
        class: 'placement-wire is-missing', d: `M ${s.x.toFixed(1)} ${s.y.toFixed(1)} L ${ex.toFixed(1)} ${s.y.toFixed(1)}`,
        fill: 'none', stroke: GHOST_STATE_COLORS.blocked, 'stroke-width': 2.2, 'stroke-dasharray': '3,2.5', 'stroke-linecap': 'round'
      }));
      m.wiresG.appendChild(svgEl('circle', { class: 'placement-wire-end is-missing', cx: ex.toFixed(1), cy: s.y.toFixed(1), r: 2.6, fill: GHOST_STATE_COLORS.blocked }));
      continue;
    }
    const dx = wire.to.x - s.x;
    const d = `M ${s.x.toFixed(1)} ${s.y.toFixed(1)} C ${(s.x + dx * 0.45).toFixed(1)} ${s.y.toFixed(1)}, ${(wire.to.x - dx * 0.45).toFixed(1)} ${wire.to.y.toFixed(1)}, ${wire.to.x.toFixed(1)} ${wire.to.y.toFixed(1)}`;
    m.wiresG.appendChild(svgEl('path', {
      class: 'placement-wire', d, fill: 'none', stroke: color || wire.color,
      'stroke-width': 1.8, 'stroke-dasharray': '5,4', 'stroke-linecap': 'round', opacity: 0.9
    }));
    m.wiresG.appendChild(svgEl('circle', { class: 'placement-wire-end', cx: wire.to.x.toFixed(1), cy: wire.to.y.toFixed(1), r: 2.4, fill: color || wire.color }));
  }
}

/** Moves the ghost to `placement` (or hides it with `null`, e.g. while the pointer is off the canvas). */
export function updatePlacementGhost(placement: GhostPlacement | null, rotation: number): void {
  const m = mounted;
  if (!m) return;
  const visibility = placement ? 'visible' : 'hidden';
  m.wrapper.setAttribute('visibility', visibility);
  m.wiresG.setAttribute('visibility', visibility);
  m.slotEl?.setAttribute('visibility', visibility);
  if (!placement) return;
  const { box } = placement;
  const visual = getGhostVisualState(placement);
  const turn = rotation ? ` rotate(${rotation}, ${(box.w / 2).toFixed(1)}, ${(box.h / 2).toFixed(1)})` : '';
  if (m.prepared.selfRotating) {
    m.wrapper.setAttribute('transform', `translate(${box.x}, ${box.y})`);
    if (turn) m.outline.setAttribute('transform', turn.trim());
    else m.outline.removeAttribute('transform');
    if (m.cardRotation !== rotation) {
      const card = m.prepared.renderGhost(rotation);
      card.setAttribute('opacity', GHOST_OPACITY);
      m.wrapper.replaceChild(card, m.card);
      m.card = card;
      m.cardRotation = rotation;
    }
  } else {
    m.wrapper.setAttribute('transform', `translate(${box.x}, ${box.y})${turn}`);
  }
  m.wrapper.setAttribute('data-state', visual);
  m.outline.setAttribute('stroke', GHOST_STATE_COLORS[visual]);
  if (m.slotEl) {
    m.slotEl.setAttribute('stroke', placement.snapped ? GHOST_STATE_COLORS.slot : GHOST_STATE_COLORS.free);
    m.slotEl.classList.toggle('is-snapped', placement.snapped);
  }
  renderPreviewWires(m, placement, rotation, visual === 'blocked' ? GHOST_STATE_COLORS.blocked : null);
}

export function clearPlacementGhost(): void {
  if (mounted) mounted.layer.innerHTML = '';
  mounted = null;
}
