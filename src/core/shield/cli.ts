// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Eagle-Style Command Line Executor for Shield PCB Editor (100% DOM-Free, Full Undo/Redo Support)
import type { IntUm, PlacedShieldPart, PointUm, ShieldDocument, ShieldNetDef } from '../../types';
import {
  SHIELD_CLI_COMMANDS,
  parseCliCoordList,
  parseCliCoordPair,
  parseCliLayerToken,
  parseCliLengthUm,
  resolveShieldCliCommand,
  tokenizeShieldCliInput,
  type ShieldCliCommandId
} from './cli-parse';
import type { ShieldCliHost, ShieldCliResult, ShieldCliToolTarget } from './cli-types';
import {
  formatShieldCoordPair,
  formatShieldLength,
  type ShieldGridConfig,
  type ShieldGridStyle,
  type ShieldUnit
} from './grid';
import { distPointsUm } from './routing/geom';

export type { ShieldCliHost, ShieldCliPreflightSummary, ShieldCliResult, ShieldCliToolTarget } from './cli-types';

const okRes = (commandId: ShieldCliCommandId, message: string, refresh: ShieldCliResult['refresh'] = 'panels'): ShieldCliResult => ({ ok: true, severity: 'ok', commandId, message, refresh });
const infoRes = (commandId: ShieldCliCommandId, message: string, refresh: ShieldCliResult['refresh'] = 'chrome'): ShieldCliResult => ({ ok: true, severity: 'info', commandId, message, refresh });
const warnRes = (commandId: ShieldCliCommandId, message: string, refresh: ShieldCliResult['refresh'] = 'none'): ShieldCliResult => ({ ok: false, severity: 'warn', commandId, message, refresh });
const errRes = (message: string, commandId?: ShieldCliCommandId): ShieldCliResult => ({ ok: false, severity: 'error', ...(commandId ? { commandId } : {}), message, refresh: 'none' });

function findPartByRefDes(doc: ShieldDocument, token: string): PlacedShieldPart | null {
  const low = token.trim().toLowerCase();
  return low ? doc.parts.find((p) => p.refDes.toLowerCase() === low || p.id.toLowerCase() === low) || null : null;
}

function findNetByToken(doc: ShieldDocument, token: string): ShieldNetDef | null {
  const low = token.trim().toLowerCase();
  if (!low) return null;
  const stripped = low.replace(/^\+/, '');
  return doc.nets.find((n) => {
    const idLow = n.id.toLowerCase();
    const lblLow = n.label.toLowerCase();
    return idLow === low || lblLow === low || idLow.replace(/^net_/, '') === stripped || lblLow.replace(/^\+/, '') === stripped;
  }) || null;
}

const resolveOriginUm = (host: ShieldCliHost, fallback?: PointUm | null): PointUm =>
  host.markOriginUm ?? fallback ?? host.getLastCoordUm() ?? { xUm: 0, yUm: 0 };

const getEffectiveUnit = (host: ShieldCliHost): ShieldUnit => (host.allowMilUnit ? host.gridConfig.unit : 'mm');

function activateTool(host: ShieldCliHost, cmdId: ShieldCliCommandId, tool: ShieldCliToolTarget, label: string): ShieldCliResult {
  if (!host.canUseTool(tool)) return warnRes(cmdId, `Tool "${label}" is not available in the current skill preset.`);
  host.setToolMode(tool);
  return infoRes(cmdId, `Tool: ${label}`, 'chrome');
}

function execGrid(args: ReadonlyArray<string>, host: ShieldCliHost): ShieldCliResult {
  const unit = getEffectiveUnit(host);
  if (args.length === 0) {
    const cfg = host.gridConfig;
    return infoRes(
      'grid',
      `Grid: ${formatShieldLength(cfg.sizeUm, unit)} · Alt ${formatShieldLength(cfg.altSizeUm, unit)} · ${cfg.style}`,
      'none'
    );
  }
  let nextUnit: ShieldUnit = unit;
  let patch: Partial<ShieldGridConfig> = {};
  let sawAlt = false;

  for (let i = 0; i < args.length; i++) {
    const low = args[i].toLowerCase();
    if (low === 'reset') {
      host.resetGridConfig();
      return okRes('grid', 'Grid reset to defaults', 'panels');
    }
    if (low === 'mm' || low === 'mil') {
      if (low === 'mil' && !host.allowMilUnit) return warnRes('grid', 'mil unit requires Intermediate or Pro preset.');
      nextUnit = low;
      patch = { ...patch, unit: low };
      continue;
    }
    if (low === 'dots' || low === 'lines' || low === 'off') {
      patch = { ...patch, style: low as ShieldGridStyle };
      continue;
    }
    if (low === 'alt') {
      if (!host.allowAltGrid) return warnRes('grid', 'Alt-Grid requires Intermediate or Pro preset.');
      sawAlt = true;
      continue;
    }
    const len = parseCliLengthUm(args[i], nextUnit);
    if (len !== null && len > 0) {
      // Check if next token is an explicit unit override for this number
      let effUm = len;
      const hasInline = /(?:mm|mil)$/i.test(args[i]);
      if (!hasInline && i + 1 < args.length) {
        const nu = args[i + 1].toLowerCase();
        if (nu === 'mm' || nu === 'mil') {
          if (nu === 'mil' && !host.allowMilUnit) return warnRes('grid', 'mil unit requires Intermediate or Pro preset.');
          nextUnit = nu;
          patch = { ...patch, unit: nu };
          effUm = parseCliLengthUm(args[i], nu) ?? len;
          i += 1;
        }
      }
      patch = sawAlt ? { ...patch, altSizeUm: effUm } : { ...patch, sizeUm: effUm };
      sawAlt = false;
      continue;
    }
    return errRes(`Invalid GRID argument: "${args[i]}"`, 'grid');
  }

  host.updateGridConfig(patch);
  const effU = getEffectiveUnit(host);
  return okRes(
    'grid',
    `Grid: ${formatShieldLength(host.gridConfig.sizeUm, effU)} (Alt ${formatShieldLength(host.gridConfig.altSizeUm, effU)}, ${host.gridConfig.style})`,
    'panels'
  );
}

function execLayer(args: ReadonlyArray<string>, host: ShieldCliHost): ShieldCliResult {
  if (args.length === 0) {
    return infoRes('layer', `Active copper: ${host.activeLayer} · Draw layer: ${host.drawLayer}`, 'none');
  }
  const layer = parseCliLayerToken(args[0]);
  if (!layer) return errRes(`Unknown layer "${args[0]}" (use 1/top/F.Cu, 16/bot/B.Cu, 21/F.SilkS, 22/B.SilkS, 20/Edge.Cuts)`, 'layer');
  if (!host.availableLayers.includes(layer)) {
    return warnRes('layer', `Layer ${layer} is not available in the current skill preset.`);
  }
  host.setLayerVisible(layer, true);
  if (layer === 'F.Cu' || layer === 'B.Cu') {
    host.setActiveCopperLayer(layer);
    if (host.allowFreeCopperLayers) host.setDrawLayer(layer);
  } else {
    host.setDrawLayer(layer);
  }
  return okRes('layer', `Layer -> ${layer}`, 'chrome');
}

function execMove(args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) return activateTool(host, 'move', 'select', 'Move / Select');
  const part = findPartByRefDes(doc, args[0]);
  if (!part) return errRes(`Part "${args[0]}" not found.`, 'move');
  host.selectPart(part.id);
  if (args.length === 1) return infoRes('move', `Selected ${part.refDes}`, 'panels');
  if (part.locked) return warnRes('move', `${part.refDes} is locked and cannot be moved.`);

  const unit = getEffectiveUnit(host);
  const origin = resolveOriginUm(host, { xUm: part.xUm, yUm: part.yUm });
  const parsed = parseCliCoordPair(args, 1, unit, origin);
  if (!parsed) return errRes('Usage: MOVE <refDes> <x y | @dx dy>', 'move');

  const moved = host.movePartTo(part.id, parsed.point.xUm, parsed.point.yUm);
  host.setLastCoordUm(parsed.point);
  return moved
    ? okRes('move', `Moved ${part.refDes} -> ${formatShieldCoordPair(parsed.point.xUm, parsed.point.yUm, unit)}`, 'panels')
    : infoRes('move', `${part.refDes} already at target coordinates.`, 'none');
}

function execRotate(args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) {
    if (host.selectedPartId || host.selectedGraphicId) {
      return host.rotateSelected(host.rotateStepDeg)
        ? okRes('rotate', `Rotated selection +${host.rotateStepDeg}°`, 'panels')
        : warnRes('rotate', 'Selected item is locked.');
    }
    return activateTool(host, 'rotate', 'rotate', 'Rotate');
  }
  const maybeDegOnly = Number(args[0].replace(/^R/i, ''));
  if (args.length === 1 && Number.isFinite(maybeDegOnly) && (host.selectedPartId || host.selectedGraphicId)) {
    return host.rotateSelected(maybeDegOnly)
      ? okRes('rotate', `Rotated selection ${maybeDegOnly}°`, 'panels')
      : warnRes('rotate', 'Selected item is locked.');
  }
  const part = findPartByRefDes(doc, args[0]);
  if (!part) return errRes(`Part "${args[0]}" not found.`, 'rotate');
  if (part.locked) return warnRes('rotate', `${part.refDes} is locked.`);
  const deg = args.length >= 2 ? Number(args[1].replace(/^R/i, '')) : host.rotateStepDeg;
  if (!Number.isFinite(deg)) return errRes(`Invalid angle "${args[1]}"`, 'rotate');
  host.selectPart(part.id);
  host.rotatePart(part.id, deg);
  return okRes('rotate', `Rotated ${part.refDes} by ${deg}°`, 'panels');
}

function execNameOrValue(cmdId: 'name' | 'value', args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) return activateTool(host, cmdId, cmdId, cmdId === 'name' ? 'Name' : 'Value');
  if (args.length < 2) return errRes(`Usage: ${cmdId.toUpperCase()} <refDes> <new${cmdId === 'name' ? 'Name' : 'Value'}>`, cmdId);
  const part = findPartByRefDes(doc, args[0]);
  if (!part) return errRes(`Part "${args[0]}" not found.`, cmdId);
  if (part.locked) return warnRes(cmdId, `${part.refDes} is locked.`);
  const nextText = args.slice(1).join(' ').trim();
  if (!nextText) return errRes(`New ${cmdId} cannot be empty.`, cmdId);
  const changed = host.updatePartMeta(
    part.id,
    cmdId === 'name' ? { refDes: nextText } : { valueLabel: nextText }
  );
  return changed
    ? okRes(cmdId, `${part.refDes}: ${cmdId} -> "${nextText}"`, 'panels')
    : infoRes(cmdId, `No change for ${part.refDes}.`, 'none');
}

function execRoute(args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) return activateTool(host, 'route', 'route', 'Route');
  const unit = getEffectiveUnit(host);
  const netMatch = findNetByToken(doc, args[0]);
  const startIdx = netMatch ? 1 : 0;
  const { points } = parseCliCoordList(args, startIdx, unit, resolveOriginUm(host));
  if (points.length < 2) return errRes('Usage: ROUTE [net] <x1 y1> <x2 y2> ...', 'route');
  const netId = netMatch?.id || host.resolveNetAtPoint(points[0].xUm, points[0].yUm) || host.resolveNetAtPoint(points[points.length - 1].xUm, points[points.length - 1].yUm);
  if (!netId) return warnRes('route', 'Specify a net name or start on an assigned pad/via/trace.');
  const netLbl = doc.nets.find((n) => n.id === netId)?.label || netId;
  host.setLastCoordUm(points[points.length - 1]);
  return host.routePolyline(netId, points)
    ? okRes('route', `Routed ${netLbl} (${points.length - 1} leg(s) on ${host.activeLayer})`, 'panels')
    : warnRes('route', 'Route produced no copper segments.');
}

function execRipup(args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) return activateTool(host, 'ripup', 'ripup', 'Ripup');
  const first = args[0].toLowerCase();
  if (first === '@' || first === '*' || first === 'all') {
    return host.ripupAll()
      ? okRes('ripup', 'Removed all traces and vias.', 'panels')
      : infoRes('ripup', 'No copper traces or vias to ripup.', 'none');
  }
  if (first === 'pour' || first === 'pours' || first === 'zones') {
    return host.ripupPour()
      ? okRes('ripup', 'Unpoured copper zones.', 'panels')
      : infoRes('ripup', 'No poured zones to unpour.', 'none');
  }
  const net = findNetByToken(doc, args[0]);
  if (net) {
    const count = host.ripupNet(net.id);
    return count > 0
      ? okRes('ripup', `Ripup net ${net.label}: removed ${count} copper item(s).`, 'panels')
      : infoRes('ripup', `Net ${net.label} has no routed copper.`, 'none');
  }
  const pt = parseCliCoordPair(args, 0, getEffectiveUnit(host), resolveOriginUm(host));
  if (pt) {
    host.setLastCoordUm(pt.point);
    return host.ripupAtPoint(pt.point.xUm, pt.point.yUm)
      ? okRes('ripup', `Ripup at ${formatShieldCoordPair(pt.point.xUm, pt.point.yUm, getEffectiveUnit(host))}`, 'panels')
      : infoRes('ripup', 'No copper hit at target coordinates.', 'none');
  }
  return errRes(`Unknown RIPUP target "${args[0]}" (use @/all, pour, <net>, or <x y>)`, 'ripup');
}

function execVia(args: ReadonlyArray<string>, host: ShieldCliHost, doc: ShieldDocument): ShieldCliResult {
  if (args.length === 0) return activateTool(host, 'via', 'via', 'Via');
  const unit = getEffectiveUnit(host);
  const netMatch = findNetByToken(doc, args[0]);
  const startIdx = netMatch ? 1 : 0;
  const parsed = parseCliCoordPair(args, startIdx, unit, resolveOriginUm(host));
  if (!parsed) return errRes('Usage: VIA [net] <x y | @dx dy>', 'via');
  const netId = netMatch?.id || host.resolveNetAtPoint(parsed.point.xUm, parsed.point.yUm) || 'NET_GND';
  const netLbl = doc.nets.find((n) => n.id === netId)?.label || netId;
  host.setLastCoordUm(parsed.point);
  return host.placeVia(netId, parsed.point.xUm, parsed.point.yUm)
    ? okRes('via', `Placed Via (${netLbl}) at ${formatShieldCoordPair(parsed.point.xUm, parsed.point.yUm, unit)}`, 'panels')
    : warnRes('via', 'Could not place via.');
}

function execDrawShape(
  cmdId: 'poly' | 'wire' | 'arc' | 'circle' | 'text',
  args: ReadonlyArray<string>,
  host: ShieldCliHost
): ShieldCliResult {
  const toolMap: Record<typeof cmdId, ShieldCliToolTarget> = {
    poly: 'polygon',
    wire: 'wire',
    arc: 'arc',
    circle: 'circle',
    text: 'text'
  };
  if (args.length === 0) return activateTool(host, cmdId, toolMap[cmdId], cmdId.toUpperCase());
  if (!host.canUseTool(toolMap[cmdId])) return warnRes(cmdId, `${cmdId.toUpperCase()} is not available in this skill preset.`);

  const unit = getEffectiveUnit(host);
  const origin = resolveOriginUm(host);

  if (cmdId === 'text') {
    const label = args[0].trim();
    if (!label) return errRes("Usage: TEXT 'label' [x y | @dx dy]", 'text');
    host.setTextValue(label);
    if (args.length === 1) {
      host.setToolMode('text');
      return infoRes('text', `Text tool ready: "${label}"`, 'chrome');
    }
    const parsed = parseCliCoordPair(args, 1, unit, origin);
    if (!parsed) return errRes("Usage: TEXT 'label' <x y | @dx dy>", 'text');
    host.setLastCoordUm(parsed.point);
    return host.commitText(parsed.point.xUm, parsed.point.yUm, label)
      ? okRes('text', `Placed text "${label}" at ${formatShieldCoordPair(parsed.point.xUm, parsed.point.yUm, unit)}`, 'panels')
      : warnRes('text', 'Could not place text.');
  }

  if (cmdId === 'circle') {
    const ctr = parseCliCoordPair(args, 0, unit, origin);
    if (!ctr) return errRes('Usage: CIRCLE <cx cy> <radius | px py>', 'circle');
    let radiusUm: IntUm | null = null;
    if (ctr.nextIndex === args.length - 1) {
      radiusUm = parseCliLengthUm(args[ctr.nextIndex], unit);
    } else if (ctr.nextIndex + 1 < args.length) {
      const edge = parseCliCoordPair(args, ctr.nextIndex, unit, ctr.point);
      if (edge) radiusUm = Math.round(distPointsUm(ctr.point.xUm, ctr.point.yUm, edge.point.xUm, edge.point.yUm));
    }
    if (radiusUm === null || radiusUm < 50) return errRes('Circle radius must be >= 0.05 mm.', 'circle');
    host.setLastCoordUm(ctr.point);
    return host.commitCircle(ctr.point.xUm, ctr.point.yUm, radiusUm)
      ? okRes('circle', `Circle R=${formatShieldLength(radiusUm, unit)} on ${host.drawLayer}`, 'panels')
      : warnRes('circle', 'Could not create circle.');
  }

  const { points } = parseCliCoordList(args, 0, unit, origin);
  if (cmdId === 'wire') {
    if (points.length < 2) return errRes('Usage: WIRE <x1 y1> <x2 y2> [...]', 'wire');
    host.setLastCoordUm(points[points.length - 1]);
    return host.commitWire(points)
      ? okRes('wire', `Wire (${points.length} pts) on ${host.drawLayer}`, 'panels')
      : warnRes('wire', 'Could not create wire.');
  }
  if (cmdId === 'arc') {
    if (points.length < 3) return errRes('Usage: ARC <x1 y1> <x2 y2> <x3 y3>', 'arc');
    host.setLastCoordUm(points[2]);
    return host.commitArc3Pt(points[0], points[1], points[2])
      ? okRes('arc', `Arc on ${host.drawLayer}`, 'panels')
      : warnRes('arc', 'Arc points must not be collinear.');
  }
  // poly
  if (points.length < 3) return errRes('Usage: POLY <x1 y1> <x2 y2> <x3 y3> [...]', 'poly');
  host.setLastCoordUm(points[points.length - 1]);
  return host.commitPolygon(points)
    ? okRes('poly', `Polygon (${points.length} vertices) on ${host.drawLayer}`, 'panels')
    : warnRes('poly', 'Could not create polygon.');
}

/** Parses and executes a single Eagle-style command line against `host`. 100% DOM-free. */
export function executeShieldCliCommand(rawInput: string, host: ShieldCliHost): ShieldCliResult {
  const tokens = tokenizeShieldCliInput(rawInput);
  if (tokens.length === 0) return infoRes('help', 'Type HELP for available commands.', 'none');

  const cmd = resolveShieldCliCommand(tokens[0]);
  if (!cmd) {
    return errRes(`Unknown command "${tokens[0]}". Type HELP for a list of commands.`);
  }
  const args = tokens.slice(1);

  if (cmd.id === 'help') {
    if (args.length > 0) {
      const target = resolveShieldCliCommand(args[0]);
      if (!target) return errRes(`No help entry for "${args[0]}".`, 'help');
      return infoRes('help', `${target.syntax} — ${target.summary}`, 'none');
    }
    return infoRes('help', SHIELD_CLI_COMMANDS.map((c) => c.name).join(' · '), 'none');
  }

  const doc = host.doc;
  if (!doc) return warnRes(cmd.id, 'No active Shield PCB loaded.');

  switch (cmd.id) {
    case 'grid': return execGrid(args, host);
    case 'layer': return execLayer(args, host);
    case 'move': return execMove(args, host, doc);
    case 'rotate': return execRotate(args, host, doc);
    case 'name': return execNameOrValue('name', args, host, doc);
    case 'value': return execNameOrValue('value', args, host, doc);
    case 'route': return execRoute(args, host, doc);
    case 'ripup': return execRipup(args, host, doc);
    case 'via': return execVia(args, host, doc);
    case 'poly':
    case 'wire':
    case 'arc':
    case 'circle':
    case 'text':
      return execDrawShape(cmd.id, args, host);
    case 'ratsnest': {
      const repoured = host.repourAllZones();
      const pf = host.getPreflightSummary();
      const airTxt = pf ? `${pf.airwires} airwire(s) open (${pf.routed}/${pf.totalRoutable} nets routed)` : 'Ratsnest updated';
      return okRes('ratsnest', repoured ? `Re-poured zones · ${airTxt}` : airTxt, 'panels');
    }
    case 'drc': {
      host.setPhase('check');
      const pf = host.getPreflightSummary();
      if (!pf) return infoRes('drc', 'Opened Check phase.', 'panels');
      const sev: ShieldCliResult['severity'] = pf.errors > 0 ? 'warn' : 'ok';
      return {
        ok: true,
        severity: sev,
        commandId: 'drc',
        message: `DRC/ERC: ${pf.errors} error(s), ${pf.warnings} warning(s), ${pf.airwires} airwire(s)`,
        refresh: 'panels'
      };
    }
    case 'mark': {
      if (args.length === 0 || args[0].toLowerCase() === 'clear' || args[0].toLowerCase() === 'off') {
        host.setMarkOrigin(null);
        return okRes('mark', 'MARK origin cleared.', 'chrome');
      }
      const unit = getEffectiveUnit(host);
      const parsed = parseCliCoordPair(args, 0, unit, resolveOriginUm(host));
      if (!parsed) return errRes('Usage: MARK <x y | @dx dy> or MARK clear', 'mark');
      host.setMarkOrigin(parsed.point);
      host.setLastCoordUm(parsed.point);
      return okRes('mark', `MARK set to ${formatShieldCoordPair(parsed.point.xUm, parsed.point.yUm, unit)}`, 'chrome');
    }
    case 'undo':
      return host.undo() ? okRes('undo', 'Undid last action.', 'panels') : infoRes('undo', 'Nothing to undo.', 'none');
    case 'redo':
      return host.redo() ? okRes('redo', 'Redid last action.', 'panels') : infoRes('redo', 'Nothing to redo.', 'none');
    case 'fit':
      host.fitCanvas();
      return okRes('fit', 'Viewport fitted to board.', 'canvas');
    case 'zoom': {
      const sub = (args[0] || 'fit').toLowerCase();
      if (sub === 'fit' || sub === 'all') {
        host.fitCanvas();
        return okRes('zoom', 'Zoomed to fit.', 'canvas');
      }
      if (sub === 'in' || sub === '+') {
        host.zoomBy(1.3);
        return okRes('zoom', 'Zoomed in.', 'canvas');
      }
      if (sub === 'out' || sub === '-') {
        host.zoomBy(1 / 1.3);
        return okRes('zoom', 'Zoomed out.', 'canvas');
      }
      const pt = parseCliCoordPair(args, 0, getEffectiveUnit(host), resolveOriginUm(host));
      if (pt) {
        host.panTo(pt.point.xUm, pt.point.yUm);
        host.setLastCoordUm(pt.point);
        return okRes('zoom', `Centered at ${formatShieldCoordPair(pt.point.xUm, pt.point.yUm, getEffectiveUnit(host))}`, 'canvas');
      }
      return errRes('Usage: ZOOM [fit|in|out|<x y>]', 'zoom');
    }
  }
}
