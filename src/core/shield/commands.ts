// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Transactional Command Pattern & Undo/Redo Stack for Shield PCB Editor (100% DOM-Free)
import type {
  BoardProfile,
  CircuitDocument,
  CircuitPatternInstance,
  IntUm,
  MountingSide,
  PlacedShieldPart,
  ShieldDesignRules,
  ShieldDocument,
  ShieldNetDef
} from '../../types';
import { withoutCustomOutlineGraphics } from './edge-cuts';
import { applyPresetToShield } from './model';

/** What the steps of the Shield work on. */
export interface ShieldDesign {
  readonly doc: ShieldDocument;
  readonly circuit?: CircuitDocument | null;
}

/** The half of a step that belongs to the circuit, e.g. the value of a part. */
export interface CircuitHalf {
  apply(circuit: CircuitDocument): CircuitDocument;
  undo(circuit: CircuitDocument): CircuitDocument;
}

/** One step. It writes only what it changes, so whatever else changed in the project since then stays. */
export interface ShieldCommand {
  readonly label: string;
  /** Runs first: `apply` and `undo` get the circuit as it is afterwards. */
  readonly circuit?: CircuitHalf;
  apply(doc: ShieldDocument, circuit?: CircuitDocument | null): ShieldDocument;
  undo(doc: ShieldDocument, circuit?: CircuitDocument | null): ShieldDocument;
}

function runCommand({ doc, circuit }: ShieldDesign, cmd: ShieldCommand, way: 'apply' | 'undo'): ShieldDesign {
  const nextCircuit = circuit && cmd.circuit ? cmd.circuit[way](circuit) : circuit;
  return { doc: cmd[way](doc, nextCircuit), circuit: nextCircuit };
}

export class ShieldCommandStack {
  private undoList: ShieldCommand[] = [];
  private redoList: ShieldCommand[] = [];
  private readonly maxDepth: number;

  constructor(maxDepth = 100) {
    this.maxDepth = Math.max(10, maxDepth);
  }

  execute(design: ShieldDesign, cmd: ShieldCommand): ShieldDesign {
    const next = runCommand(design, cmd, 'apply');
    this.undoList.push(cmd);
    if (this.undoList.length > this.maxDepth) this.undoList.shift();
    this.redoList = [];
    return next;
  }

  undo(design: ShieldDesign): ShieldDesign | null {
    const cmd = this.undoList.pop();
    if (!cmd) return null;
    this.redoList.push(cmd);
    return runCommand(design, cmd, 'undo');
  }

  redo(design: ShieldDesign): ShieldDesign | null {
    const cmd = this.redoList.pop();
    if (!cmd) return null;
    this.undoList.push(cmd);
    return runCommand(design, cmd, 'apply');
  }

  canUndo(): boolean {
    return this.undoList.length > 0;
  }

  /** The command `undo()` would take back. */
  peekUndo(): ShieldCommand | null {
    return this.undoList[this.undoList.length - 1] ?? null;
  }

  canRedo(): boolean {
    return this.redoList.length > 0;
  }

  clear(): void {
    this.undoList = [];
    this.redoList = [];
  }
}

export function cmdPlacePart(part: PlacedShieldPart): ShieldCommand {
  return {
    label: `Place ${part.refDes}`,
    apply: (doc) => ({ ...doc, parts: [...doc.parts, part] }),
    undo: (doc) => ({ ...doc, parts: doc.parts.filter((p) => p.id !== part.id) })
  };
}

export function cmdMovePart(
  partId: string,
  fromXUm: IntUm,
  fromYUm: IntUm,
  toXUm: IntUm,
  toYUm: IntUm
): ShieldCommand {
  return {
    label: `Move ${partId}`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, xUm: toXUm, yUm: toYUm } : p))
    }),
    undo: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, xUm: fromXUm, yUm: fromYUm } : p))
    })
  };
}

export function cmdRotatePart(partId: string, prevDeg: number, nextDeg: number): ShieldCommand {
  const normPrev = ((prevDeg % 360) + 360) % 360;
  const normNext = ((nextDeg % 360) + 360) % 360;
  return {
    label: `Rotate ${partId}`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, rotationDeg: normNext } : p))
    }),
    undo: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, rotationDeg: normPrev } : p))
    })
  };
}

export function cmdFlipPartSide(partId: string, prevSide: MountingSide, nextSide: MountingSide): ShieldCommand {
  return {
    label: `Flip ${partId}`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, side: nextSide } : p))
    }),
    undo: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId && !p.locked ? { ...p, side: prevSide } : p))
    })
  };
}

export function cmdUpdatePartProps(
  partId: string,
  prev: Partial<Pick<PlacedShieldPart, 'refDes' | 'valueLabel'>>,
  next: Partial<Pick<PlacedShieldPart, 'refDes' | 'valueLabel'>>
): ShieldCommand {
  return {
    label: `Edit ${partId}`,
    apply: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId ? { ...p, ...next } : p))
    }),
    undo: (doc) => ({
      ...doc,
      parts: doc.parts.map((p) => (p.id === partId ? { ...p, ...prev } : p))
    })
  };
}

export function cmdDeletePart(part: PlacedShieldPart): ShieldCommand {
  return {
    label: `Delete ${part.refDes}`,
    apply: (doc) => ({ ...doc, parts: doc.parts.filter((p) => p.id !== part.id || p.locked) }),
    undo: (doc) => ({ ...doc, parts: doc.parts.some((p) => p.id === part.id) ? doc.parts : [...doc.parts, part] })
  };
}

/**
 * Applies a board preset. A preset is a parametric outline, so the custom-mode outline graphics (frozen loops
 * and a user-drawn custom board outline) are dropped while the document is still in custom mode; other
 * user-drawn Edge.Cuts stay. Undo brings the previous outline, parts, nets and graphics back (#111, #112).
 */
export function cmdChangePreset(board: BoardProfile, prevDoc: ShieldDocument, nextPresetId: string): ShieldCommand {
  const prevOutline = prevDoc.outline;
  const prevParts = prevDoc.parts;
  const prevNets = prevDoc.nets;
  const prevGraphics = prevDoc.graphics;
  return {
    label: `Preset ${nextPresetId}`,
    apply: (doc) => applyPresetToShield(withoutCustomOutlineGraphics(doc), board, nextPresetId),
    undo: (doc) => ({ ...doc, outline: prevOutline, parts: prevParts, nets: prevNets, graphics: prevGraphics })
  };
}

export function cmdChangeDesignRules(prevRules: ShieldDesignRules, nextRules: ShieldDesignRules): ShieldCommand {
  return {
    label: `Rules ${nextRules.profileId}`,
    apply: (doc) => ({ ...doc, rules: { ...nextRules } }),
    undo: (doc) => ({ ...doc, rules: { ...prevRules } })
  };
}

export function cmdAddPatternBundle(
  instance: CircuitPatternInstance,
  parts: ReadonlyArray<PlacedShieldPart>,
  newNets: ReadonlyArray<ShieldNetDef>
): ShieldCommand {
  const partIds = new Set(parts.map((p) => p.id));
  const netIds = new Set(newNets.map((n) => n.id));
  return {
    label: `Pattern ${instance.label}`,
    apply: (doc) => ({
      ...doc,
      patterns: [...doc.patterns, instance],
      parts: [...doc.parts, ...parts],
      nets: [...doc.nets, ...newNets.filter((n) => !doc.nets.some((e) => e.id === n.id))]
    }),
    undo: (doc) => ({
      ...doc,
      patterns: doc.patterns.filter((p) => p.id !== instance.id),
      parts: doc.parts.filter((p) => !partIds.has(p.id)),
      nets: doc.nets.filter((n) => !netIds.has(n.id))
    })
  };
}

/** Opt-in scaffolding dissolve: converts a CircuitPatternInstance into independent discrete parts. */
export function cmdExplodePattern(prevInstance: CircuitPatternInstance): ShieldCommand {
  const idSet = new Set(prevInstance.partIds);
  return {
    label: `Explode ${prevInstance.label}`,
    apply: (doc) => ({
      ...doc,
      patterns: doc.patterns.filter((p) => p.id !== prevInstance.id),
      parts: doc.parts.map((p) => {
        if (!idSet.has(p.id)) return p;
        const { patternInstanceId: _drop, ...rest } = p;
        return rest;
      })
    }),
    undo: (doc) => ({
      ...doc,
      patterns: doc.patterns.some((p) => p.id === prevInstance.id) ? doc.patterns : [...doc.patterns, prevInstance],
      parts: doc.parts.map((p) => (idSet.has(p.id) ? { ...p, patternInstanceId: prevInstance.id } : p))
    })
  };
}
