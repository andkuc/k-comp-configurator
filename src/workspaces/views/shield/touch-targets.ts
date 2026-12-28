// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Touch Targets (#96): what a tap, a second tap and a long-press do with a part, trace, via, graphic, group or the
// outline. The canvas has no element per item, so the host builds the target from a hit test.
import { escapeHtml } from '../../../core/html';
import { formatShieldLength, getOutlineBoundsUm, getZonePolygonUm, netText, type OutlineResizeHandle, type RectBoundsUm } from '../../../core/shield';
import type { ActionSheetSpec, SheetAction } from '../../../ui/input/action-sheet';
import type { TouchTarget } from '../../../ui/input/touch-model';
import type { WorkspaceContext } from '../../types';
import { resolveShieldHoverTooltip } from './interaction-tools';
import { formatShieldLayerName } from './layer-popover';
import type { ShieldSessionStore } from './session-store';
import type { ShieldCopperHit } from './session-tools';
import { getMovableSelection, isInGroup, type ShieldHit } from './touch-hits';

export type ShieldSheetId = 'options' | 'parts' | 'properties' | 'grid' | 'view';

export interface ShieldTargetHost {
  readonly store: ShieldSessionStore;
  readonly t: WorkspaceContext['t'];
  refreshPanels(): void;
  drawCanvas(): void;
  zoomTo(box: RectBoundsUm): void;
  openSheet(id: ShieldSheetId): void;
  /** The frame shows its handles: only then a finger can drag them. */
  isOutlineArmed(): boolean;
  armOutline(handle: OutlineResizeHandle | null): void;
}

const ICONS = { rotate: '↻', flip: '⇅', zoom: '⌖', properties: '⚙', remove: '✕', ripup: '✂' } as const;

/** Runs an editing command and shows the result. */
const edit = (host: ShieldTargetHost, icon: string, label: string, run: () => void, danger = false): SheetAction => ({
  icon, label, danger, run: () => { run(); host.refreshPanels(); }
});

export function isRemovablePart(store: ShieldSessionStore): boolean {
  const part = store.getSelectedPart();
  return Boolean(part && !part.locked && !part.sourceModuleInstanceId && !part.sourceCircuitPartId);
}

/** Rotate, flip, zoom, properties and remove for the selected part, graphic or group; a copper area stays where it was drawn. */
export function selectionActions(host: ShieldTargetHost): ActionSheetSpec | null {
  const { store, t } = host;
  const sel = getMovableSelection(store);
  const rotate = t('action.rotate');
  const zoom = (box: RectBoundsUm): SheetAction => ({ icon: ICONS.zoom, label: t('shield.zoomToSelection'), run: () => host.zoomTo(box) });
  const properties: SheetAction = { icon: ICONS.properties, label: t('action.properties'), run: () => host.openSheet('properties') };

  if (sel?.kind === 'group') {
    const { partIds, traceIds, viaIds } = store.groupSelection;
    const actions = [
      ...(partIds.length ? [edit(host, ICONS.rotate, rotate, () => store.rotateGroup(store.screenRotationDeg(store.rotateStepDeg)))] : []),
      ...(partIds.length || traceIds.length ? [edit(host, ICONS.flip, t('shield.actFlip'), () => store.flipGroup())] : []),
      zoom(sel.box),
      ...(traceIds.length || viaIds.length ? [edit(host, ICONS.ripup, t('shield.toolRipup'), () => store.ripupGroupCopper())] : []),
      edit(host, ICONS.remove, t('action.remove'), () => store.deleteGroup(), true)
    ];
    return { title: t('shield.toolGroup'), actions };
  }

  const part = store.getSelectedPart();
  const graphic = store.getSelectedGraphic();
  const zone = store.getSelectedZone();
  if (!part && !graphic && zone && store.doc) {
    const box = getOutlineBoundsUm(getZonePolygonUm(store.doc, zone));
    return {
      title: `${netText(store.doc, zone.netId)} · ${formatShieldLayerName(zone.layer, t)}`,
      actions: [zoom(box), properties, edit(host, ICONS.remove, t('action.remove'), () => store.deleteZone(zone.id), true)]
    };
  }
  if (!part && !graphic) return null;
  const turn = edit(host, ICONS.rotate, rotate, () => store.rotateSelected(store.screenRotationDeg(store.rotateStepDeg)));
  const flip = edit(host, ICONS.flip, t('shield.actFlip'), () => store.flipSelectedSide());
  return {
    title: part ? [part.refDes, part.valueLabel].filter(Boolean).join(' · ') : t(GRAPHIC_LABELS[graphic!.kind] ?? 'shield.toolSvgLogo'),
    ...(part?.locked ? { note: escapeHtml(t('shield.optLockedProtected')) } : {}),
    actions: [
      ...(sel ? [turn, flip, zoom(sel.box)] : []),
      properties,
      ...(graphic || isRemovablePart(store) ? [edit(host, ICONS.remove, t('action.remove'), () => store.deleteSelected(), true)] : [])
    ]
  };
}

const GRAPHIC_LABELS: Readonly<Record<string, string>> = {
  polygon: 'shield.toolPolygon', wire: 'shield.toolWire', line: 'shield.toolWire', arc: 'shield.toolArc', circle: 'shield.toolCircle', text: 'shield.toolText'
};

function copperActions(host: ShieldTargetHost, copper: ShieldCopperHit): ActionSheetSpec {
  const { store, t } = host;
  const item = copper.kind === 'trace' ? copper.trace : copper.via;
  const net = store.doc?.nets.find((n) => n.id === item.netId)?.label ?? item.netId.replace(/^NET_/, '');
  const ripup = (mode: 'segment' | 'path' | 'net'): (() => void) => () => {
    store.ripupHit(copper, mode);
    store.clearSelection();
  };
  const width = copper.kind === 'trace' ? ` · ${formatShieldLength(copper.trace.widthUm, store.unit)}` : '';
  return {
    title: `${copper.kind === 'trace' ? t('shield.trace') : t('shield.toolVia')} · ${net}${width}`,
    actions: [
      edit(host, ICONS.remove, copper.kind === 'trace' ? t('shield.ripupModeSegment') : t('action.remove'), ripup('segment'), true),
      ...(copper.kind === 'trace' ? [edit(host, ICONS.ripup, t('shield.ripupModePath'), ripup('path'), true)] : []),
      edit(host, ICONS.ripup, t('shield.ripupModeNet'), ripup('net'), true)
    ]
  };
}

/** The same for whatever is selected, copper included (⋯ in the context bar). */
export function selectedItemActions(host: ShieldTargetHost): ActionSheetSpec | null {
  const { doc, selectedTraceId, selectedViaId } = host.store;
  const trace = doc?.traces.find((x) => x.id === selectedTraceId);
  const via = doc?.vias.find((x) => x.id === selectedViaId);
  if (trace) return copperActions(host, { kind: 'trace', trace });
  return via ? copperActions(host, { kind: 'via', via }) : selectionActions(host);
}

function outlineActions(host: ShieldTargetHost): ActionSheetSpec {
  const { store, t } = host;
  return {
    title: t('shield.outlineTitle'),
    note: escapeHtml(t('shield.outlineTouchHint')),
    actions: [
      edit(host, '⬚', t('shield.outlineFitBoard'), () => store.fitOutlineToBaseboard()),
      edit(host, '⤢', t('shield.outlineCompact'), () => store.compactOutlineToParts()),
      {
        icon: ICONS.properties,
        label: t('shield.outlineMenuBtn'),
        run: () => {
          store.openPopover = 'outline';
          host.openSheet('options');
        }
      }
    ]
  };
}

export function shieldTouchTarget(host: ShieldTargetHost, hit: ShieldHit): TouchTarget {
  const { store } = host;
  const select = (apply: () => void) => (): void => {
    store.clearSelection();
    apply();
    host.refreshPanels();
  };

  if (hit.kind === 'outline') {
    return {
      key: 'outline',
      isSelected: host.isOutlineArmed,
      select: select(() => host.armOutline(hit.handle)),
      actions: () => outlineActions(host)
    };
  }
  if (store.toolMode === 'group' && isInGroup(store, hit)) {
    return { key: 'group', isSelected: () => true, actions: () => selectionActions(host) };
  }
  if (hit.kind === 'copper') {
    const { copper } = hit;
    const item = copper.kind === 'trace' ? copper.trace : copper.via;
    const at = copper.kind === 'trace'
      ? { xUm: (copper.trace.x1Um + copper.trace.x2Um) / 2, yUm: (copper.trace.y1Um + copper.trace.y2Um) / 2 }
      : copper.via;
    return {
      key: `${copper.kind}:${item.id}`,
      isSelected: () => (copper.kind === 'trace' ? store.selectedTraceId : store.selectedViaId) === item.id,
      select: select(() => {
        if (copper.kind === 'trace') store.selectedTraceId = item.id;
        else store.selectedViaId = item.id;
      }),
      info: () => ({ html: resolveShieldHoverTooltip(store, at).tooltip ?? '', netId: item.netId }),
      actions: () => copperActions(host, copper)
    };
  }
  if (hit.kind === 'graphic') {
    const { id } = hit.graphic;
    return {
      key: `graphic:${id}`,
      isSelected: () => store.selectedGraphicId === id,
      select: select(() => { store.selectedGraphicId = id; }),
      actions: () => selectionActions(host)
    };
  }
  if (hit.kind === 'zone') {
    const { id, netId } = hit.zone;
    return {
      key: `zone:${id}`,
      isSelected: () => store.selectedZoneId === id,
      select: select(() => { store.selectedZoneId = id; }),
      info: () => ({ html: store.doc ? escapeHtml(netText(store.doc, netId)) : '', netId }),
      actions: () => selectionActions(host)
    };
  }
  const { part, pad } = hit;
  return {
    // Another pad of the same part is another question, so it gets its own answer before the actions
    key: `part:${part.id}:${pad?.key ?? ''}`,
    isSelected: () => store.selectedPartId === part.id,
    select: select(() => store.selectPart(part.id)),
    info: () => pad
      ? { html: resolveShieldHoverTooltip(store, pad).tooltip ?? '', netId: pad.netId || null }
      : { html: [part.refDes, part.valueLabel].filter(Boolean).join(' · ') },
    actions: () => selectionActions(host)
  };
}
