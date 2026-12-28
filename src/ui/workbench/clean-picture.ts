// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The picture of the Hardware canvas for lab sheet, charter and SVG export: the whole design as if nobody was working on it, so
// without selection, hover, buttons and the invisible areas that catch pointer and finger (#54). New controls go into CONTROLS.
import { computeDipStates } from '../../core/hardware';
import { canvasSelection } from '../../store/canvas-selection';
import { drawCircuitCanvas } from '../circuit-bridge';
import { setHwHover, updateBoardSvgState } from './board-layer';
import { getPendingLink } from './canvas-selection';
import { renderDockedComponentsAndWires } from './component-cards';
import { computeLayoutBounds } from './layout';
import { setHoveredNet } from './wires/net-highlight';

const CONTROLS = [
  // An invisible area without a name of its own
  '.hit-area',
  // Board
  '.kcomp-pin-hit', '#kcomp-onboard-hit-layer', '#kcomp-board-anchors-layer', '.hw-flash-group',
  // Modules
  '.comp-rotate-handle', '.comp-quick-btn', '.opt-pin-pad', '.pin-needs-free',
  // Wires; the coloured dots at their ends belong to the picture
  '.wire-hit-path', '.wire-seg-hit', '.wire-handle-hit', '.drag-hover-ring',
  // Circuit
  '.circuit-pin-ring',
  // Layers that only hold something while somebody works
  '#placementLayer', '#pinFlagsLayer', '#dragOverlayLayer'
].join(',');

function drawCanvas(): void {
  updateBoardSvgState(computeDipStates());
  renderDockedComponentsAndWires();
  drawCircuitCanvas();
}

/** A copy that shows the whole design; the canvas itself looks as before afterwards. `null`: there is no canvas. */
export function takeCleanPicture(): SVGSVGElement | null {
  const svg = document.querySelector<SVGSVGElement>('#masterSvg');
  if (!svg) return null;

  const selection = canvasSelection.get();
  getPendingLink()?.cancel();
  setHoveredNet(null);
  setHwHover(null);
  canvasSelection.set(null);
  drawCanvas();
  const picture = svg.cloneNode(true) as SVGSVGElement;
  canvasSelection.set(selection);
  drawCanvas();

  picture.removeAttribute('id');
  picture.querySelectorAll(CONTROLS).forEach((el) => el.remove());
  const { x, y, w, h } = computeLayoutBounds();
  picture.setAttribute('viewBox', [x, y, w, h].map((value) => value.toFixed(1)).join(' '));
  picture.setAttribute('width', String(Math.round(w)));
  picture.setAttribute('height', String(Math.round(h)));
  return picture;
}
