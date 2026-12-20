// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Transactional Undo/Redo Commands for 5-Layer Graphics, Custom Copper Zones & Hybrid Edge.Cuts Mode
import type {
  BoardProfile,
  IntUm,
  ShieldDocument,
  ShieldGraphicItem,
  ShieldOutlineMode,
  ShieldSilkscreenOptions
} from '../../types';
import type { ShieldCommand } from './commands';
import { convertOutlineToCustomEdgeCuts, restoreParametricOutline } from './edge-cuts';
import { flipGraphicItem, rotateGraphicItem, translateGraphicItem } from './graphics-geom';

export function cmdAddGraphic(item: ShieldGraphicItem, label?: string): ShieldCommand {
  return {
    label: label || `Add ${item.kind} (${item.layer})`,
    apply: (doc) => ({
      ...doc,
      graphics: doc.graphics.some((g) => g.id === item.id) ? doc.graphics : [...doc.graphics, item]
    }),
    undo: (doc) => ({
      ...doc,
      graphics: doc.graphics.filter((g) => g.id !== item.id)
    })
  };
}

export function cmdDeleteGraphic(item: ShieldGraphicItem, label?: string): ShieldCommand {
  return {
    label: label || `Delete ${item.kind} (${item.layer})`,
    apply: (doc) => ({
      ...doc,
      graphics: doc.graphics.filter((g) => g.id !== item.id)
    }),
    undo: (doc) => ({
      ...doc,
      graphics: doc.graphics.some((g) => g.id === item.id) ? doc.graphics : [...doc.graphics, item]
    })
  };
}

export function cmdMoveGraphic(graphicId: string, dxUm: IntUm, dyUm: IntUm): ShieldCommand {
  const dx = Math.round(dxUm);
  const dy = Math.round(dyUm);
  return {
    label: `Move Graphic ${graphicId}`,
    apply: (doc) => ({
      ...doc,
      graphics: doc.graphics.map((g) => (g.id === graphicId ? translateGraphicItem(g, dx, dy) : g))
    }),
    undo: (doc) => ({
      ...doc,
      graphics: doc.graphics.map((g) => (g.id === graphicId ? translateGraphicItem(g, -dx, -dy) : g))
    })
  };
}

export function cmdRotateGraphic(graphicId: string, deltaDeg: number): ShieldCommand {
  return {
    label: `Rotate Graphic ${graphicId}`,
    apply: (doc) => ({
      ...doc,
      graphics: doc.graphics.map((g) => (g.id === graphicId ? rotateGraphicItem(g, deltaDeg) : g))
    }),
    undo: (doc) => ({
      ...doc,
      graphics: doc.graphics.map((g) => (g.id === graphicId ? rotateGraphicItem(g, -deltaDeg) : g))
    })
  };
}

export function cmdFlipGraphic(graphicId: string): ShieldCommand {
  const toggle = (doc: ShieldDocument): ShieldDocument => ({
    ...doc,
    graphics: doc.graphics.map((g) => (g.id === graphicId ? flipGraphicItem(g) : g))
  });
  return {
    label: `Flip Graphic ${graphicId}`,
    apply: toggle,
    undo: toggle
  };
}

/** Switches the automatic silkscreen labels (#75); `undefined` options mean "all on". */
export function cmdSetSilkscreenOptions(
  prev: ShieldSilkscreenOptions | undefined,
  next: ShieldSilkscreenOptions | undefined
): ShieldCommand {
  const withOptions = (doc: ShieldDocument, opts: ShieldSilkscreenOptions | undefined): ShieldDocument => {
    const { silkscreenOptions: _drop, ...rest } = doc;
    return opts ? { ...rest, silkscreenOptions: opts } : rest;
  };
  return {
    label: 'Change Silkscreen Labels',
    apply: (doc) => withOptions(doc, next),
    undo: (doc) => withOptions(doc, prev)
  };
}

export function cmdSwitchOutlineMode(
  prevDoc: ShieldDocument,
  board: BoardProfile,
  nextMode: ShieldOutlineMode
): ShieldCommand {
  const nextDoc =
    nextMode === 'custom-edge-cuts'
      ? convertOutlineToCustomEdgeCuts(prevDoc)
      : restoreParametricOutline(prevDoc, board);
  return {
    label: nextMode === 'custom-edge-cuts' ? 'Switch to Free Edge.Cuts Outline' : 'Restore Parametric Outline',
    apply: () => nextDoc,
    undo: () => prevDoc
  };
}
