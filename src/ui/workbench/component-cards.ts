// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Draws the cards of all modules, also of those plugged into the wireless slot of the board. Moving and turning: ./card-drag.
import { escapeHtml } from '../../core/html';
import { state } from '../../store/state';
import { $ } from '../dom-utils';
import { usesTouchSizes } from '../layout/viewport';
import { getCompDef, getDisplayLabel, getInstanceAddress } from '../../core/hardware';
import { boardToMaster } from '../../core/routing';
import { getBoardGeometry } from '../../boards';
import { t } from '../../i18n/index';
import type { ComponentDef } from '../../types';
import { offersSupply } from '../circuit-scope';
import { getComponentArt } from '../component-art';
import { setTouchTarget } from '../input/touch-model';
import { buildMountedEsp01Art, buildMountedHc05Art } from './mounted-module-art';
import { createSvgEl } from './shared';
import { computePlacedBoxes, prepareCardFlipTexts, updateCardTextOrientations, type PlacedComponentBox } from './layout';
import { renderWiresAndHandles } from './wire-layer';
import { appBus } from '../../store/bus';
import { canvasSelection } from '../../store/canvas-selection';
import { removeComponent } from '../../store/project';
import { isLightTheme } from '../../store/ui-session';
import { updateCanvasDrawing } from './canvas-drawing';
import { toggleModule } from './canvas-selection';
import { renderComponentCard, type RenderedComponentCard } from './card-render';
import type { CardChromeOptions } from './card-chrome';
import { isClickIgnored } from './click-guard';
import { bindCanvasInfo } from './info-tip';
import { moduleTouch } from './module-actions';
import type { PlacedComponentEntry } from './wires/types';

/** [i] and [✕] on a mounted module; a finger reaches them only while the module is selected. */
function bindMountedButton(btnG: SVGElement, instId: string, run: () => void): void {
  btnG.addEventListener('click', (e: Event) => { e.stopPropagation(); run(); });
  setTouchTarget(btnG, {
    key: 'mounted-btn',
    direct() {
      if (canvasSelection.moduleId() !== instId) return false;
      run();
      return true;
    }
  });
}

function renderMountedWirelessModules(compLayer: Element): PlacedComponentEntry[] {
  const mounted = state.active.filter((i) => getCompDef(i.compId)?.onboardWirelessSlot);
  const isConflict = mounted.length > 1;
  const light = isLightTheme();
  const selectedId = canvasSelection.moduleId();

  return mounted.flatMap((inst, idx) => {
    const def = getCompDef(inst.compId);
    if (!def) return [];
    const isSelected = selectedId === inst.instanceId;
    const isHc05 = inst.compId === 'hc05';
    const rx = isHc05 ? 197 : 226; // pads (rx + 6, rx + 14) sit on the slot's contacts
    const ry = (isHc05 ? 198 : 204) + (isConflict && idx > 0 ? 7 : 0);
    const rw = isHc05 ? 99 : 73;
    const rh = isHc05 ? 64 : 52;

    const tl = boardToMaster(state, rx, ry);
    const br = boardToMaster(state, rx + rw, ry + rh);
    const box: PlacedComponentEntry['box'] = { inst, x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
    const cardG = createSvgEl('g', {
      class: `comp-card-svg onboard-mounted-module${isSelected ? ' is-focused' : ''}`,
      'data-inst-id': inst.instanceId,
      opacity: selectedId && !isSelected ? 0.45 : 1
    });

    const { tx, ty, scale } = getBoardGeometry(state);
    const pcbG = createSvgEl('g', { transform: `translate(${tx}, ${ty}) scale(${scale})` });
    if (isHc05) buildMountedHc05Art(pcbG, rx, ry, rw, rh, isSelected, isConflict);
    else buildMountedEsp01Art(pcbG, rx, ry, rw, rh, isSelected, isConflict);
    cardG.appendChild(pcbG);

    // Compact quick-action buttons [i] & [✕] at top-right (stripped cleanly on SVG export!)
    const btnY = box.y - 16;
    const infoBtnG = createSvgEl('g', { class: 'comp-quick-btn mounted-quick-btn' });
    infoBtnG.appendChild(createSvgEl('rect', {
      x: (box.x + box.w - 34).toFixed(1), y: btnY.toFixed(1), width: 15, height: 14, rx: 4,
      fill: light ? '#e0f2fe' : '#0f172a', stroke: '#38bdf8', 'stroke-width': 1.1
    }));
    infoBtnG.appendChild(createSvgEl('text', {
      x: (box.x + box.w - 26.5).toFixed(1), y: (btnY + 10.2).toFixed(1),
      fill: light ? '#0369a1' : '#7dd3fc', 'font-family': 'Georgia, serif', 'font-style': 'italic',
      'font-size': 9.5, 'font-weight': 700, 'text-anchor': 'middle'
    }, 'i'));
    bindMountedButton(infoBtnG, inst.instanceId, () => appBus.emit('modal:openComponentInfo', { compId: def.id }));
    cardG.appendChild(infoBtnG);

    const rmBtnG = createSvgEl('g', { class: 'comp-quick-btn mounted-quick-btn' });
    rmBtnG.appendChild(createSvgEl('rect', {
      x: (box.x + box.w - 16).toFixed(1), y: btnY.toFixed(1), width: 15, height: 14, rx: 4,
      fill: light ? '#fee2e2' : '#450a0a', stroke: '#ef4444', 'stroke-width': 1.1
    }));
    rmBtnG.appendChild(createSvgEl('text', {
      x: (box.x + box.w - 8.5).toFixed(1), y: (btnY + 10.2).toFixed(1),
      fill: light ? '#b91c1c' : '#fca5a5', 'font-family': 'sans-serif',
      'font-size': 9.5, 'font-weight': 800, 'text-anchor': 'middle'
    }, '✕'));
    bindMountedButton(rmBtnG, inst.instanceId, () => removeComponent(inst.instanceId));
    cardG.appendChild(rmBtnG);

    cardG.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isClickIgnored()) toggleModule(inst.instanceId);
    });
    bindCanvasInfo(cardG, (touch) => ({
      html: `<strong>${escapeHtml(getDisplayLabel(def))}</strong> (${escapeHtml(def.voltage)})<br><span class="tip-accent">${escapeHtml(t('tip.mountedSlot'))}</span>`
        + (touch ? `<br><span class="tip-muted">${escapeHtml(t('touch.actionsHint'))}</span>` : '')
    }), { key: `card:${inst.instanceId}`, solid: true, ...moduleTouch(inst, def) });

    compLayer.appendChild(cardG);
    return [{ box, def, cardG, drawX: box.x, drawY: box.y, scale: 1, isBoardMounted: true }];
  });
}

/** Static card look for the placement ghost (#70): cached module art, no buttons, handles or listeners. */
export function renderGhostCard(box: PlacedComponentBox, def: ComponentDef): RenderedComponentCard {
  return renderComponentCard(box, def, {
    light: isLightTheme(),
    svgEl: getComponentArt(def.svgFile),
    address: getInstanceAddress(state, box.inst),
    opacity: 1,
    focused: false,
    idPrefix: 'ghost_'
  });
}

export function renderDockedComponentsAndWires(): void {
  const compLayer = $('#componentsLayer');
  compLayer.innerHTML = '';

  const cards: PlacedComponentEntry[] = [];
  const light = isLightTheme();
  const selectedId = canvasSelection.moduleId();
  const chrome: CardChromeOptions = { mobile: usesTouchSizes(), offersSupply: offersSupply(state.circuit) };

  for (const box of computePlacedBoxes()) {
    const def = getCompDef(box.inst.compId);
    if (!def) continue;
    const isSelected = selectedId === box.inst.instanceId;
    const { cardG, drawX, drawY, scale } = renderComponentCard(box, def, {
      light,
      svgEl: getComponentArt(def.svgFile),
      address: getInstanceAddress(state, box.inst),
      opacity: selectedId && !isSelected ? 0.42 : 1,
      focused: isSelected,
      idPrefix: box.inst.instanceId + '_',
      chrome
    });
    compLayer.appendChild(cardG);
    prepareCardFlipTexts(cardG, box);
    updateCardTextOrientations(cardG, box.inst.rotation || 0);
    cards.push({ box, def, cardG, drawX, drawY, scale });
  }

  updateCanvasDrawing({ cards: [...cards, ...renderMountedWirelessModules(compLayer)] });
  renderWiresAndHandles(null, 0, 0);
}
