// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared Live Board-SVG Crop Helper for Onboard Peripherals (Zero Duplicate DOM IDs, 100% SSOT via board.onboardZones)

import { SVG_NS } from '../core/constants';
import type { BoardProfile } from '../types';
import { getBoardPicture } from './workbench/shared';

export interface OnboardCropOptions {
  className?: string;
  minAspectHeightRatio?: number;
  minPad?: number;
}

export function buildOnboardBoardCropSvg(
  board: BoardProfile,
  obId: string,
  ariaLabel: string,
  opts: OnboardCropOptions = {}
): SVGSVGElement | null {
  const zone = board.onboardZones?.find((z) => z.id === obId);
  const boardPicture = getBoardPicture();
  if (!zone || !boardPicture) return null;

  const minPad = opts.minPad ?? 14;
  const pad = Math.max(minPad, Math.round(Math.min(zone.w, zone.h) * 0.22));
  let vx = zone.x - pad;
  let vy = zone.y - pad;
  let vw = zone.w + pad * 2;
  let vh = zone.h + pad * 2;

  const aspectRatio = opts.minAspectHeightRatio ?? 0.58;
  const minHeight = Math.round(vw * aspectRatio);
  if (vh < minHeight) {
    const extraH = minHeight - vh;
    vy -= extraH / 2;
    vh = minHeight;
  }

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('class', opts.className || 'info-svg-preview info-onboard-crop-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', ariaLabel);

  const boardClone = boardPicture.cloneNode(true) as SVGGElement;
  boardClone.querySelectorAll(
    '#kcomp-pin-highlights, #kcomp-pin-hits, #kcomp-onboard-hit-layer, #kcomp-board-anchors-layer, #kcomp-breadboard-base, #kcomp-breadboard-rails, .kcomp-pin-hit, .hw-flash-group, .pin-drop-target, .pin-drop-snap'
  ).forEach((el) => el.remove());

  const targetHlId = `ob-hl-${obId}`;
  boardClone.querySelectorAll<SVGElement>('.ob-hl, [id^="ob-hl-"]').forEach((el) => {
    const isTarget = el.id === targetHlId;
    el.classList.toggle('active', isTarget);
    if (el.classList.contains('ob-hl')) {
      el.style.opacity = isTarget ? '1' : '0';
    } else {
      el.querySelectorAll<SVGElement>('.wifi-on, .rgb-glow').forEach((glow) => {
        glow.style.opacity = isTarget ? '1' : '0.16';
      });
    }
  });

  // Strip all DOM IDs and interactive attributes so clones never collide with live workbench selectors
  boardClone.removeAttribute('id');
  boardClone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  boardClone.querySelectorAll('[data-dip], [data-pin], [data-ob-hit]').forEach((el) => {
    el.removeAttribute('data-dip');
    el.removeAttribute('data-pin');
    el.removeAttribute('data-ob-hit');
  });

  svg.appendChild(boardClone);
  return svg;
}
