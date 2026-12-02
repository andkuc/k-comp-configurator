// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Workbench SVG Helpers, Pointer Utilities & Ephemeral Canvas State
import { SVG_NS } from '../../core/constants';
import { state } from '../../core/state';
import { $ } from '../dom-utils';
import type { ViewBoxRect } from '../../types';
import { getActiveBoard } from '../../boards';

export interface CarrierWireHoleRef {
  instId: string;
  compPinId: string;
  kind: string;
  bpId?: string;
  railId?: string;
  holeIdx: number;
}

let lastCarrierWireHoles: CarrierWireHoleRef[] = [];

export function getLastCarrierWireHoles(): CarrierWireHoleRef[] {
  return lastCarrierWireHoles;
}

export function setLastCarrierWireHoles(holes: CarrierWireHoleRef[]): void {
  lastCarrierWireHoles = holes;
}

export function getOnboardFlashRect(onboardId: string): { x: number; y: number; w: number; h: number } | null {
  const z = (getActiveBoard().onboardZones || []).find((item) => item.id === onboardId);
  if (!z) return null;
  return z.flashRect || { x: z.x, y: z.y, w: z.w, h: z.h };
}

export function createSvgEl(
  tag: string,
  attrs: Record<string, string | number> = {},
  text: string | null = null
): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

export function clientToSvgWithVb(
  clientX: number,
  clientY: number,
  vb: ViewBoxRect
): { x: number; y: number } {
  const svg = $('#masterSvg') as SVGSVGElement | null;
  if (!svg) return { x: 0, y: 0 };
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height || !vb.w || !vb.h) return { x: 0, y: 0 };
  const pxPerUnit = Math.min(rect.width / vb.w, rect.height / vb.h);
  const offX = (rect.width - vb.w * pxPerUnit) / 2;
  const offY = (rect.height - vb.h * pxPerUnit) / 2;
  return {
    x: vb.x + (clientX - rect.left - offX) / pxPerUnit,
    y: vb.y + (clientY - rect.top - offY) / pxPerUnit
  };
}

export function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
  return clientToSvgWithVb(clientX, clientY, state.vb);
}

export function capturePointerSafe(pointerId: number): void {
  const svg = $('#masterSvg') as SVGSVGElement | null;
  try {
    if (svg && svg.setPointerCapture) svg.setPointerCapture(pointerId);
  } catch (_) {}
}

export function releasePointerSafe(pointerId: number | undefined): void {
  const svg = $('#masterSvg') as SVGSVGElement | null;
  try {
    if (svg && pointerId !== undefined && svg.hasPointerCapture && svg.hasPointerCapture(pointerId)) {
      svg.releasePointerCapture(pointerId);
    }
  } catch (_) {}
}
