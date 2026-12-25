// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [COMPLEXITY] ratchet for check-boundaries.mjs (#150): branches per function, which the LOC budget per file cannot see.
// Pure functions, unit-tested in scripts.test.mjs. The parser is the `typescript` package that the build needs anyway.
import ts from 'typescript';

/** Most branches a function may have: 1 + every if, loop, case, catch, ?:, &&, ||, ?? (and &&=, ||=, ??=) of its own body. */
export const COMPLEXITY_LIMIT = 40;

/**
 * Functions that were above the limit when the ratchet came. Values may only shrink and no entry may be added; a renamed or
 * moved function takes its entry along. Key: `file#outer.inner`, `*` stands for a function without a name.
 */
export const COMPLEXITY_BASELINE = {
  'src/boards/board-validator.ts#validateBoardJson': 95,
  'src/catalog/driver-pack-validator.ts#validateDriverPackCore': 98,
  'src/catalog/driver-pack-validator.ts#validateDriverPackL10n': 71,
  'src/catalog/module-validator.ts#validateModuleJson': 66,
  'src/core/circuit-summary.ts#sanitizeCircuitDocument': 57,
  'src/core/circuit/parts-registry.ts#normalizePartParamsAndLabel': 64,
  'src/core/circuit/shield-sync.ts#syncHardwareAndCircuitToShield': 57,
  'src/core/codegen/cpp-emitter.ts#buildCppSketchModel': 41,
  'src/core/codegen/hardware-emitter.ts#emitHardwareInit': 91,
  'src/core/codegen/micropython-emitter.ts#buildMicroPythonModel': 72,
  'src/core/hardware/pin-allocator.ts#getSharedPinCandidates': 42,
  'src/core/hardware/pin-allocator.ts#getSuitableBoardPins': 57,
  'src/core/hardware/rules/driver-resources.ts#evaluate': 63,
  'src/core/netlist.ts#deriveElectricalNetlist': 72,
  'src/core/routing.ts#routeSmartWires': 49,
  'src/core/routing/corridors.ts#assembleWirePolylines': 49,
  'src/core/routing/corridors.ts#assignCorridorTracks': 51,
  'src/core/selftest.ts#buildSelfTestSpec': 78,
  'src/core/shield/cli.ts#executeShieldCliCommand': 46,
  'src/core/shield/copper-pour.ts#computeShieldCopperPours': 60,
  'src/core/shield/dc-solver.ts#solveShieldDcOperatingPoint': 140,
  'src/core/shield/drc/drc.ts#runShieldDrc': 64,
  'src/core/shield/drc/erc.ts#runShieldErc': 50,
  'src/core/shield/export/kicad-pcb.ts#generateShieldKicadPcb': 76,
  'src/core/shield/graphics-geom.ts#flattenGraphicItem': 60,
  'src/core/shield/routing/astar-assist.ts#runGridPass': 70,
  'src/core/shield/routing/connectivity.ts#computeShieldConnectivity': 60,
  'src/core/shield/svg-importer.ts#parsePathD': 41,
  'src/core/shield/svg-importer.ts#sanitizeAndFlattenSvg': 53,
  'src/services/flash/stk500v1-flasher.ts#Stk500v1Flasher.flash': 47,
  'src/ui/api-browser.ts#formatApiDescription': 41,
  'src/ui/api-browser.ts#resolveActiveApiEntries': 59,
  'src/ui/circuit/part-svg.ts#renderPartGraphicInnerSvg': 50,
  'src/ui/doc-editor.ts#mountDocEditor.renderPreview': 44,
  'src/ui/modals/component-info.ts#openComponentInfo': 66,
  'src/ui/modals/labsheet.ts#buildBomData': 44,
  'src/ui/modals/labsheet.ts#openPrintStopSheet': 70,
  'src/ui/modals/onboard-info.ts#openOnboardInfo': 68,
  'src/ui/shortcuts.ts#bindGlobalShortcuts.*': 41,
  'src/ui/workbench/wire-layer.ts#renderWiresAndHandles': 53,
  'src/ui/workbench/wires/drag-overlay.ts#renderDragOverlay': 44,
  'src/ui/workbench/wires/wire-drag.ts#onWireDragEnd': 41,
  'src/workspaces/views/device/device-compile-panel.ts#createDeviceCompilePanel.runCompileFlow': 52,
  'src/workspaces/views/device/device-compile-panel.ts#createDeviceCompilePanel.update': 93,
  'src/workspaces/views/device/device-flash-controls.ts#createDeviceFlashControls.update': 69,
  'src/workspaces/views/device/device-selftest-panel.ts#createDeviceSelfTestPanel.update': 44,
  'src/workspaces/views/device/plotter/plotter-time-canvas.ts#drawTimeDomain': 88,
  'src/workspaces/views/shield/canvas-renderer.ts#drawPart': 53,
  'src/workspaces/views/shield/canvas-renderer.ts#renderShieldCanvas2D': 53,
  'src/workspaces/views/shield/interaction-keys.ts#dispatchShieldKeyDown': 89,
  'src/workspaces/views/shield/options-bar-draw.ts#renderShieldDrawOptionsHtml': 53,
  'src/workspaces/views/shield/options-bar.ts#renderShieldOptionsBarHtml': 94,
  'src/workspaces/views/shield/stackup-view.ts#renderShieldStackupView': 49,
  'src/workspaces/views/shield/viewer3d/component-meshes.ts#buildShieldPart3D': 54
};

const K = ts.SyntaxKind;
const BRANCHING_NODES = new Set([
  K.IfStatement, K.ConditionalExpression, K.CaseClause, K.CatchClause,
  K.ForStatement, K.ForOfStatement, K.ForInStatement, K.WhileStatement, K.DoStatement
]);
const BRANCHING_OPERATORS = new Set([
  K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken,
  K.AmpersandAmpersandEqualsToken, K.BarBarEqualsToken, K.QuestionQuestionEqualsToken
]);

function isBranch(node) {
  return BRANCHING_NODES.has(node.kind) || (ts.isBinaryExpression(node) && BRANCHING_OPERATORS.has(node.operatorToken.kind));
}

/** Name of a function, class or object that holds functions, or null for a node that only passes the name of its parent on. */
function ownName(node) {
  if (ts.isClassLike(node)) return node.name?.text ?? '*';
  if (!ts.isFunctionLike(node)) return null;
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  const named = node.name ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name : null);
  return named ? named.getText() : '*';
}

/** Every function of a source file with its complexity. Nested functions count for themselves, not for the outer one. */
export function measureFunctions(rel, code) {
  const source = ts.createSourceFile(rel, code, ts.ScriptTarget.ES2022, true);
  const found = [];
  const visit = (node, path, current) => {
    let fn = current;
    let inner = path;
    const name = ownName(node);
    if (name !== null) {
      inner = [...path, name];
      if (ts.isFunctionLike(node) && node.body) {
        fn = { key: `${rel}#${inner.join('.')}`, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, complexity: 1 };
        found.push(fn);
      }
    } else if (fn && isBranch(node)) {
      fn.complexity++;
    }
    ts.forEachChild(node, (child) => visit(child, inner, fn));
  };
  visit(source, [], null);
  return found;
}

/** Compares measured functions with limit and baseline and returns `{ errors, hints, overLimit }`. */
export function evaluateComplexity(functions, { limit = COMPLEXITY_LIMIT, baseline = COMPLEXITY_BASELINE } = {}) {
  const errors = [];
  const hints = [];
  const worst = new Map();
  for (const fn of functions) {
    if (fn.complexity > limit && fn.complexity > (worst.get(fn.key)?.complexity ?? 0)) worst.set(fn.key, fn);
  }
  for (const { key, line, complexity } of worst.values()) {
    const ceiling = baseline[key];
    if (ceiling === undefined) {
      errors.push(`[COMPLEXITY] ${key} (line ${line}) has ${complexity} branches (limit: ${limit}); move a part of it into a function of its own. Only renamed or moved? Then rename its entry in COMPLEXITY_BASELINE`);
    } else if (complexity > ceiling) {
      errors.push(`[COMPLEXITY] ${key} (line ${line}) grew to ${complexity} branches (ratchet ceiling: ${ceiling}); move the new part into a function of its own`);
    } else if (complexity < ceiling) {
      hints.push(`[COMPLEXITY] ${key} is down to ${complexity} branches — lower its entry in COMPLEXITY_BASELINE from ${ceiling}`);
    }
  }
  for (const key of Object.keys(baseline)) {
    if (!worst.has(key)) hints.push(`[COMPLEXITY] ${key} is within the limit of ${limit} or gone — remove it from COMPLEXITY_BASELINE`);
  }
  return { errors, hints, overLimit: worst.size };
}
