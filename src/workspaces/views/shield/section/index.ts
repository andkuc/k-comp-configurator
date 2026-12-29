// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Linked Section View of the Shield Stack (#163, Lazy Chunk): Section Above Plan, Each With the Slider of the Other, as SVG Without WebGL
import {
  computeColumn,
  computeGapAlongCut,
  computeSection,
  pointOnCut,
  type AirGap,
  type CutAxis,
  type CutLine,
  type SectionFace,
  type ShieldSolid
} from '../../../../core/shield';
import { html, type HtmlValue } from '../../../../core/html';
import type { PointUm } from '../../../../types';
import { setHtml } from '../../../../ui/markup';
import type { WorkspaceContext } from '../../../types';
import type { ShieldSessionStore } from '../session-store';
import type { ShieldSkillCapabilities } from '../skill-capabilities';
import { drillClipPath, gapMapSvg, planOverlaySvg, planSvg } from './draw-plan';
import { sectionSvg, sideNamePlaces, sideViewSvg } from './draw-section';
import { bindCutHands, type CutGrip } from './hands';
import { computeCutLayout, planMatrix, type CutLayout } from './layout';
import { lookPlan, lookSection, lookSvg, positionInPart, type Look } from './look';
import { SAME_SPOT_UM, buildCutModel, cutLineAt, firstPositionUm, type CutModel } from './model';
import { createMotion } from './motion';
import { gapLength, gapNames, heightText, markModel, positionText, solidName, stopName } from './names';
import { LEVEL_KEYS, layersHtml, legendHtml, readingHtml, shellHtml, spotsHtml } from './panel';

/** From this width on the words stand beside the pictures (px). */
const WIDE_PX = 660;
/** Two positions closer than this are the same stop. */
const SAME_STOP_UM = 20;
const SAME_LEVEL_UM = 5;
/** The grips stay completely inside their picture (px). */
const GRIP_INSET_PX = 14;

export interface ShieldSectionHooks {
  getContext(): WorkspaceContext | null;
  getCaps(): ShieldSkillCapabilities;
  /** The button beside the pictures below the desktop width, where the switch above the canvas is hidden. */
  onLeave(): void;
}

export interface ShieldSectionHandle {
  update(store: ShieldSessionStore): void;
  resize(): void;
  dispose(): void;
}

interface CutNow {
  readonly line: CutLine;
  readonly startUm: number;
  readonly faces: ReadonlyArray<SectionFace<ShieldSolid>>;
  readonly gap: AirGap | null;
}

export function createShieldSectionView(slot: HTMLElement, hooks: ShieldSectionHooks): ShieldSectionHandle {
  let store: ShieldSessionStore | null = null;
  let model: CutModel | null = null;
  let source: ReadonlyArray<unknown> = [];
  let layout: CutLayout | null = null;
  let turnedFrom: CutLayout | null = null;
  let details: boolean | null = null;
  let now: CutNow | null = null;
  let look: Look | null = null;
  /** Place that the last click or tap has marked; without one the layers are those at the smallest gap. */
  let markUm: number | null = null;
  let nearSeen: number | null = null;
  let announce = false;
  let size = '';
  /** What the slow parts of the picture were drawn from. */
  const drawn = new Map<string, string>();

  const t: WorkspaceContext['t'] = (key, vars) => hooks.getContext()?.t(key, vars) ?? key;
  const el = <T extends Element = HTMLElement>(name: string): T | null => slot.querySelector<T>(`[data-cut-${name}]`);
  /** Writes a part only when its key has changed, so buttons keep the focus while the line moves. */
  const write = (name: string, key: string, content: () => HtmlValue): void => {
    if (drawn.get(name) === key) return;
    drawn.set(name, key);
    const target = el<Element>(name);
    if (target) setHtml(target, html`${content()}`);
  };
  const motion = createMotion(() => render());

  const clampTo = ([lo, hi]: readonly [number, number], v: number): number => Math.max(lo, Math.min(hi, v));
  const lowestUm = (m: CutModel): number => m.levels[m.levels.length - 1].zUm;
  const topUm = (m: CutModel): number => m.levels[0].zUm;
  const heightOf = (): number => (details ? motion.now.z : topUm(model!));

  const cutAt = (m: CutModel, axis: CutAxis, nearUm: number | null): CutNow => {
    const line = cutLineAt(m, axis, motion.now.at);
    const [startUm] = m.along[axis].all;
    const faces = computeSection(m.scene.solids, line);
    return { line, startUm, faces, gap: computeGapAlongCut(faces, m.scene, nearUm === null ? undefined : nearUm - startUm) };
  };

  // ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────────

  const drawPlan = (m: CutModel, l: CutLayout, cut: CutNow, showMap: boolean): void => {
    const zUm = heightOf();
    write('plan', `${zUm}`, () => planSvg(m, zUm));
    write('gaps', `${showMap}`, () => showMap && gapMapSvg(m.map));
    const turning = turnedFrom && motion.now.turn < 1 ? { from: turnedFrom, part: motion.now.turn } : null;
    el<SVGGElement>('world')!.setAttribute('transform', planMatrix(l, turning));
    write('over', turning ? 'turning' : `${size}|${motion.now.at}|${cut.gap?.sUm}`, () =>
      !turning && planOverlaySvg({ model: m, layout: l, ribbon: m.ribbon[l.axis], atUm: motion.now.at, startUm: cut.startUm, gap: cut.gap }));
  };

  const drawLook = (m: CutModel, l: CutLayout): void => {
    const shown = look ?? (markUm === null ? null : { view: 'section', sUm: markUm, solid: null, part: undefined, canJump: false, at: [0, 0] } as const);
    const lines = look?.solid ? [solidName(look.solid, m, t), ...(look.canJump ? [t('shield.cutJump')] : [])] : [];
    for (const view of ['section', 'plan'] as const) {
      setHtml(slot.querySelector(`[data-cut-look="${view}"]`)!, shown && lookSvg(shown, l, view, lines));
    }
    slot.querySelector('[data-cut-svg="section"]')!.classList.toggle('is-jump', !!look?.canJump);
  };

  const stopHere = (m: CutModel, l: CutLayout): string => {
    const stop = m.stops[l.axis].find((s) => Math.abs(s.atUm - motion.now.at) < SAME_STOP_UM);
    return stop ? stopName(stop, m) : '';
  };
  const levelHere = (m: CutModel): string => {
    const level = m.levels.find((q) => Math.abs(q.zUm - heightOf()) < SAME_LEVEL_UM);
    return level ? t(LEVEL_KEYS[level.id]) : '';
  };

  const setSlider = (grip: CutGrip, range: readonly [number, number], valueUm: number, words: string, yPx: number, heightPx: number): void => {
    const g = slot.querySelector<HTMLElement>(`[data-cut-grip="${grip}"]`);
    if (!g) return;
    const mm = (um: number): string => String(+(um / 1000).toFixed(3));
    g.setAttribute('aria-valuemin', mm(range[0]));
    g.setAttribute('aria-valuemax', mm(range[1]));
    g.setAttribute('aria-valuenow', mm(valueUm));
    g.setAttribute('aria-valuetext', words);
    g.style.top = `${clampTo([GRIP_INSET_PX, heightPx - GRIP_INSET_PX], yPx).toFixed(1)}px`;
  };

  const drawWords = (s: ShieldSessionStore, m: CutModel, l: CutLayout, cut: CutNow): void => {
    const { section: state } = s;
    const gapText = cut.gap ? markModel(gapLength(cut.gap.gapUm), cut.gap.upper, cut.gap.lower) : '';
    const at = positionText(l.axis, motion.now.at, s.unit);
    const stop = stopHere(m, l);
    const captionA = slot.querySelector<HTMLElement>('[data-cut-caption="a"]')!;
    const captionB = slot.querySelector<HTMLElement>('[data-cut-caption="b"]')!;
    captionA.textContent = [t('shield.cutSectionAt'), at, gapText || null, stop || null].filter(Boolean).join(' · ');
    const isTop = heightOf() >= topUm(m) - SAME_LEVEL_UM;
    captionB.textContent = isTop ? t('shield.cutPlan') : [t('shield.cutPlanAt'), heightText(heightOf()), levelHere(m) || null].filter(Boolean).join(' · ');

    const reading = readingHtml(cut.gap, state.nearUm !== null, m, t);
    write('read', reading.toString(), () => reading);
    write('spots', 'once', () => spotsHtml(m, t));
    write('legend', `${state.showMap}`, () => legendHtml(m, state.showMap, t));
    const place = cut.gap && pointOnCut(cut.line, cut.gap.sUm);
    const here = place ? m.spots.findIndex((q) => Math.hypot(q.xUm - place.xUm, q.yUm - place.yUm) < SAME_SPOT_UM) : -1;
    slot.querySelectorAll<HTMLElement>('[data-cut-spot]').forEach((b) => {
      if (Number(b.dataset.cutSpot) === here) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    if (details) {
      const sUm = look?.sUm ?? markUm ?? (cut.gap ? cut.gap.sUm + cut.startUm : null);
      const p = sUm === null ? null : pointOnCut(cut.line, sUm - cut.startUm);
      const layers = layersHtml(p ? computeColumn(m.scene.solids, p.xUm, p.yUm) : [], m, t);
      write('layers', layers.toString(), () => layers);
    }

    const [lo, hi] = m.range[l.axis];
    const words = [at, stop, cut.gap ? `${t('shield.cutGapSmallest')}: ${gapText}` : ''].filter(Boolean).join(', ');
    setSlider('a', [0, hi - lo], l.axis === 'x' ? hi - motion.now.at : motion.now.at - lo, words, l.atToPx(motion.now.at), l.planPx);
    setSlider('b', [lowestUm(m), topUm(m)], heightOf(), [heightText(heightOf()), levelHere(m)].filter(Boolean).join(', '), l.zToPx(heightOf()), l.sectionPx);
    if (announce && !motion.moves('at') && cut.gap) {
      announce = false;
      el('status')!.textContent = `${words}. ${gapNames(cut.gap, m, t)}`;
    }
  };

  const drawTools = (state: ShieldSessionStore['section']): void => {
    const press = (b: HTMLElement, on: boolean): void => {
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('active', on);
    };
    slot.querySelectorAll<HTMLElement>('button[data-cut-axis]').forEach((b) => press(b, b.dataset.cutAxis === state.axis));
    const map = slot.querySelector<HTMLElement>('[data-cut-map]');
    if (map) press(map, state.showMap);
  };

  function render(): void {
    if (!store || !model || !layout) return;
    const [s, m, l] = [store, model, layout];
    now = cutAt(m, l.axis, motion.moves('at') ? null : s.section.nearUm);
    nearSeen = s.section.nearUm;
    write('side', size, () => sideViewSvg(m, l));
    if (drawn.get('names') !== size) {
      drawn.set('names', size);
      paleNames = sideNamePlaces(m, l);
    }
    setHtml(el<Element>('faces')!, sectionSvg({ model: m, layout: l, faces: now.faces, startUm: now.startUm, gap: now.gap, paleNames, zUm: details ? heightOf() : null }));
    drawPlan(m, l, now, !!details && s.section.showMap);
    drawLook(m, l);
    drawTools(s.section);
    drawWords(s, m, l, now);
  }
  let paleNames: ReadonlyMap<string, readonly [number, number]> = new Map();

  // ── Size ───────────────────────────────────────────────────────────────────────────────────────────────────────

  const applyLayout = (): void => {
    if (!model || !store) return;
    const view = slot.firstElementChild as HTMLElement;
    view.classList.toggle('is-wide', slot.clientWidth >= WIDE_PX);
    const svgs = [...slot.querySelectorAll<SVGElement>('.cut-svg')];
    const stage = el('stage')!;
    const pictures = svgs.reduce((sum, svg) => sum + svg.getBoundingClientRect().height, 0);
    const besides = Math.max(0, stage.offsetHeight - pictures);
    const width = svgs[0].parentElement!.clientWidth || 600;
    const height = slot.clientHeight ? slot.clientHeight - besides - 1 : 520;
    const next = computeCutLayout(model, store.section.axis, width, height);
    const key = [next.axis, next.k, width, next.sectionPx, next.planPx].join('|');
    layout = next;
    if (key === size) return;
    size = key;
    svgs.forEach((svg, i) => {
      const h = i === 0 ? next.sectionPx : next.planPx;
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', h.toFixed(1));
      svg.setAttribute('viewBox', `0 0 ${width} ${h.toFixed(1)}`);
    });
    slot.querySelectorAll<SVGElement>('[data-cut-angle]').forEach((p) => p.setAttribute('patternTransform', `rotate(${p.dataset.cutAngle}) scale(${1 / next.k})`));
  };

  // ── Moving ─────────────────────────────────────────────────────────────────────────────────────────────────────

  /** The line leaves its place: what was marked there no longer counts. */
  const forget = (): void => {
    store!.section.nearUm = null;
    look = null;
    markUm = null;
  };
  const moveLine = (atUm: number, how: 'put' | 'glide', nearUm: number | null = null): void => {
    const { section: state } = store!;
    forget();
    state.atUm = clampTo(model!.range[state.axis], atUm);
    state.nearUm = nearUm;
    if (how === 'put') {
      motion.put('at', state.atUm);
      render();
    } else motion.glide('at', state.atUm);
  };
  const moveHeight = (zUm: number, how: 'put' | 'glide'): void => {
    const z = clampTo([lowestUm(model!), topUm(model!)], zUm);
    look = null;
    store!.section.zUm = z >= topUm(model!) - SAME_LEVEL_UM ? null : z;
    if (how === 'put') {
      motion.put('z', z);
      render();
    } else motion.glide('z', z, 260);
  };
  const snapped = (v: number, stops: ReadonlyArray<number>, withinUm: number): number => {
    const next = stops.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) ? s : best), Infinity);
    return Math.abs(next - v) < withinUm ? next : v;
  };
  const stopsAt = (): number[] => model!.stops[store!.section.axis].map((s) => s.atUm);
  /** Up on the screen is towards smaller y across, and towards larger x lengthwise. */
  const upward = (): 1 | -1 => (store!.section.axis === 'x' ? -1 : 1);

  const step = (grip: CutGrip, direction: 1 | -1): void => {
    const isLine = grip === 'a';
    const from = motion.target(isLine ? 'at' : 'z');
    const list = isLine ? stopsAt() : model!.levels.map((q) => q.zUm).reverse();
    const sign = isLine ? direction * upward() : direction;
    const same = isLine ? SAME_STOP_UM : SAME_LEVEL_UM;
    const next = sign > 0 ? list.find((v) => v > from + same) : list.filter((v) => v < from - same).pop();
    if (!isLine) {
      if (next !== undefined) moveHeight(next, 'glide');
      return;
    }
    if (list.length === 0) return;
    announce = true;
    moveLine(next ?? (sign > 0 ? list[0] : list[list.length - 1]), 'glide');
  };

  const turnTo = (axis: CutAxis): void => {
    const { section: state } = store!;
    if (state.axis === axis || !now || !model) return;
    // The other direction starts at the same spot
    const s = markUm ?? (now.gap ? now.gap.sUm + now.startUm : (model.along[state.axis].shield[0] + model.along[state.axis].shield[1]) / 2);
    const p: PointUm = pointOnCut(now.line, s - now.startUm);
    turnedFrom = layout;
    state.axis = axis;
    forget();
    applyLayout();
    const at = snapped(axis === 'x' ? p.yUm : p.xUm, stopsAt(), 5 / layout!.k);
    state.atUm = clampTo(model.range[axis], at);
    motion.put('at', state.atUm);
    motion.put('turn', 0);
    motion.glide('turn', 1, 500);
    render();
  };

  const bind = (): void => {
    slot.addEventListener('click', onClick);
    bindCutHands({ root: slot, scroller: slot, hasHeight: !!details }, {
      gripY: (grip) => (grip === 'a' ? layout!.atToPx(motion.now.at) : layout!.zToPx(motion.now.z)),
      dragTo(grip, yPx, snapPx) {
        const within = snapPx / layout!.k;
        if (grip === 'a') moveLine(snapped(layout!.pxToAt(yPx), stopsAt(), within), 'put');
        else moveHeight(snapped(layout!.pxToZ(yPx), model!.levels.map((q) => q.zUm), within), 'put');
      },
      nudge(grip, um) {
        if (grip === 'a') moveLine(motion.target('at') + um * upward(), 'put');
        else moveHeight(motion.target('z') + um, 'put');
      },
      step,
      toEnd(grip, end) {
        const range = grip === 'a' ? model!.range[store!.section.axis] : ([lowestUm(model!), topUm(model!)] as const);
        const upper = grip === 'a' ? end * upward() > 0 : end > 0;
        if (grip === 'a') moveLine(range[upper ? 1 : 0], 'glide');
        else moveHeight(range[upper ? 1 : 0], 'glide');
      },
      leaf(um) {
        const from = motion.target('at');
        const way = -um * upward(); // turned down: down on the screen
        const between = stopsAt().filter((v) => (v - from) * way > 0 && Math.abs(v - from) > SAME_STOP_UM && Math.abs(v - from) < Math.abs(way));
        moveLine(between.length === 0 ? from + way : way > 0 ? Math.min(...between) : Math.max(...between), 'put');
      },
      hover(view, at) {
        look = !at || !now || !model || !layout ? null : view === 'section' ? lookSection(model, layout, now.faces, now.startUm, at) : lookPlan(model, layout, heightOf(), at);
        if (now && layout && model && store) {
          drawLook(model, layout);
          drawWords(store, model, layout, now);
        }
      },
      pick(at) {
        const hit = lookSection(model!, layout!, now!.faces, now!.startUm, at);
        if (hit.canJump && hit.part) {
          announce = true;
          moveLine(positionInPart(model!, layout!, hit.part), 'glide');
        }
        markUm = hit.sUm;
        render();
      },
      tapPlan(at, snapPx) {
        const l = layout!;
        moveLine(snapped(l.pxToAt(at[1]), stopsAt(), snapPx / l.k), 'put');
        markUm = l.pxToS(at[0]);
        render();
      }
    });
  };

  function onClick(e: MouseEvent): void {
    const button = (e.target as Element | null)?.closest<HTMLElement>('button');
    if (!button || !store || !model) return;
    const { cutAxis, cutStep, cutSpot } = button.dataset;
    if (cutAxis) turnTo(cutAxis as CutAxis);
    else if (cutStep) step('a', cutStep === '1' ? -1 : 1);
    else if (cutSpot) {
      const spot = model.spots[Number(cutSpot)];
      announce = true;
      const [at, near] = store.section.axis === 'x' ? [spot.yUm, spot.xUm] : [spot.xUm, spot.yUm];
      moveLine(at, 'glide', near);
      slot.scrollTop = 0; // on a phone the list is below the pictures
    } else if ('cutMap' in button.dataset) {
      store.section.showMap = !store.section.showMap;
      render();
    } else if ('cutBack' in button.dataset) hooks.onLeave();
  }

  return {
    update(next) {
      const { board, doc, assembly, pours, cachedPads } = next;
      if (!board || !doc || !assembly) return;
      const inputs = [board, doc, assembly, pours, cachedPads];
      const isNew = !model || inputs.some((v, i) => v !== source[i]);
      const isOther = store !== null && !isNew;
      store = next;
      const caps = hooks.getCaps();
      if (caps.allowSectionDetails !== details) {
        details = caps.allowSectionDetails;
        setHtml(slot, shellHtml(t, { details }));
        slot.removeEventListener('click', onClick);
        drawn.clear();
        size = '';
        bind();
      }
      if (isNew) {
        source = inputs;
        model = buildCutModel({ board, doc, assembly, pours: pours?.islands ?? [], pads: cachedPads });
        drawn.clear();
        size = '';
        look = null;
        el<Element>('drills')?.setAttribute('d', drillClipPath(model));
      }
      const m = model!;
      const { section: state } = next;
      const at = clampTo(m.range[state.axis], state.atUm ?? firstPositionUm(m, state.axis));
      const z = clampTo([lowestUm(m), topUm(m)], state.zUm ?? topUm(m));
      if (Math.abs(motion.target('z') - z) > 0.5) motion.put('z', z);
      if (layout?.axis !== state.axis) motion.put('turn', 1);
      applyLayout();
      const isMoved = Math.abs(motion.target('at') - at) > 0.5;
      // Two findings can lie on the same line, such as both leads of a resistor
      if (isMoved || state.nearUm !== nearSeen) {
        markUm = null;
        announce = isOther;
      }
      if (isMoved) {
        if (isOther) motion.glide('at', at);
        else motion.put('at', at);
      }
      render();
    },
    resize() {
      if (!store || !model) return;
      applyLayout();
      render();
    },
    dispose() {
      motion.stop();
      slot.removeEventListener('click', onClick);
      slot.innerHTML = '';
      store = null;
      model = null;
      layout = null;
    }
  };
}
