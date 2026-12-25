// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wiring steps the app does for the user: plug a source into the jack, put a protection diode into its lead (100% DOM-Free)
import type { BoardProfile, CircuitDocument, CircuitPartInstance } from '../../types';
import { resolveBoardNet } from '../board-nets';
import { isSourcePart } from '../power';
import { addDiscretePart, assignPartPinNet, connectPartPins, disconnectCircuitPin } from './circuit-ops';

/** Room between a battery and the diode placed below it on the canvas. */
const DIODE_OFFSET_Y = 76;

/** The jack of the board as long as nothing is plugged in; there is only one plug at a time. */
function findFreeJack(board: BoardProfile, doc: CircuitDocument): { readonly plusPin: string; readonly minusPin: string } | null {
  const jack = board.powerInputs?.find((i) => i.connector === 'barrel-jack');
  if (!jack) return null;
  const netId = resolveBoardNet(board, jack.plusPin).id;
  return doc.parts.some((p) => Object.values(p.pinNets).includes(netId)) ? null : jack;
}

/** True for a source that hangs in the air: neither of its two wires leads anywhere. */
function isUnwiredSource(part: CircuitPartInstance | undefined): boolean {
  return Boolean(part && isSourcePart(part) && !part.pinNets['+'] && !part.pinNets['-']);
}

export function canConnectToJack(doc: CircuitDocument, board: BoardProfile, partId: string): boolean {
  return isUnwiredSource(doc.parts.find((p) => p.id === partId)) && findFreeJack(board, doc) !== null;
}

/** Wires a source without wires to the DC jack. The circuit stays as it is when the jack is taken or does not exist. */
export function connectToJack(doc: CircuitDocument, board: BoardProfile, partId: string): CircuitDocument {
  const jack = findFreeJack(board, doc);
  if (!jack || !isUnwiredSource(doc.parts.find((p) => p.id === partId))) return doc;
  const plus = assignPartPinNet(doc, board, partId, '+', { kind: 'board-pin', boardPinId: jack.plusPin });
  return assignPartPinNet(plus, board, partId, '-', { kind: 'board-pin', boardPinId: jack.minusPin });
}

/** Cuts the plus wire of a source and puts a 1N5819 in between, bar towards the board. */
export function insertSupplyDiode(doc: CircuitDocument, partId: string): CircuitDocument {
  const source = doc.parts.find((p) => p.id === partId);
  const plusNet = source?.pinNets['+'];
  if (!source || !plusNet) return doc;
  const pos = source.workbenchPos;
  const added = addDiscretePart(doc, 'diode', {
    params: { diodeType: '1N5819' },
    pinNets: { K: plusNet },
    ...(pos ? { workbenchPos: { x: pos.x, y: pos.y + DIODE_OFFSET_Y } } : {})
  });
  // The net stays in the circuit, because the diode already uses it.
  const cut = disconnectCircuitPin(added.doc, partId, '+');
  return connectPartPins(cut, partId, '+', added.part.id, 'A').doc;
}
