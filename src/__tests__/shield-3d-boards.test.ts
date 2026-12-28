// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #141 "Both · Shield · Board" in the 3D viewer: the rules, then the real workspace with the real viewer in jsdom. Only the WebGL
// renderer and the textures are replaced; the scene is read from what the renderer is asked to draw.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBoardById } from '../boards';
import { registerCapabilityProbe } from '../services';
import { deriveWorkspace, settingsStore } from '../store';
import type { WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { createShield3DViewer, type Camera3DPreset, type Shield3DViewerHandle } from '../workspaces/views/shield/viewer3d/index';
import { getFitDistance, getShown3D } from '../workspaces/views/shield/viewer3d/shown-boards';
import { state } from './helpers/project-state';

const gl = vi.hoisted(() => ({
  scene: null as unknown,
  camera: null as unknown,
  created: 0,
  /** Answers of the board texture, which comes later and has the scene built again. */
  textures: [] as Array<() => void>
}));
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas');
    shadowMap = {};
    constructor() { gl.created++; }
    setPixelRatio(): void {}
    setSize(): void {}
    dispose(): void {}
    render(scene: unknown, camera: unknown): void { gl.scene = scene; gl.camera = camera; }
  }
}));
vi.mock('../workspaces/views/shield/viewer3d/pcb-texture', async (original) => ({
  ...(await original<object>()),
  createShieldPcbTextures: () => ({ top: null, bottom: null }),
  loadBaseboardSvgTexture: () => new Promise((done) => { gl.textures.push(() => done(null)); }),
  loadModuleSvgTexture: async () => null
}));

const scene = (): THREE.Scene => gl.scene as THREE.Scene;
const camera = (): THREE.PerspectiveCamera => gl.camera as THREE.PerspectiveCamera;
const PRESETS: readonly Camera3DPreset[] = ['iso', 'top', 'front', 'side'];
const KCOMP = 'kcomp-v2';
const ESP = 'esp32-s3-devkit';

/** Everything with a name of its own, the two PCBs by their height, and what is placed on the Shield by its part. */
function drawn(store: ShieldSessionStore): string[] {
  const names = new Set<string>();
  const heightOf = new Map(store.assembly!.layers.map((l) => [l.zBottomUm / 1000, l.id]));
  scene().traverseVisible((o) => {
    if (['baseboard-bodies', 'mating-sockets', 'mating-pins'].includes(o.name)) names.add(o.name);
    else if (o.type === 'Line') names.add('guides'); // the grid on the floor is made of `LineSegments`
    else if (o instanceof THREE.Mesh && o.geometry instanceof THREE.ExtrudeGeometry && Array.isArray(o.material) && heightOf.has(o.position.y)) names.add(heightOf.get(o.position.y)!);
    else if (isPart(o)) names.add('parts');
  });
  return [...names].sort();
}
/** A group of its own next to the PCB and the headers: a module, a standoff or another part. */
const isPart = (o: THREE.Object3D): boolean => o instanceof THREE.Group && o.name === '' && o.parent?.parent?.parent?.type === 'Scene' && o.children.some((c) => c instanceof THREE.Mesh);
const meshes = (): THREE.Object3D[] => { const all: THREE.Object3D[] = []; scene().traverse((o) => { all.push(o); }); return all; };
function visibleBox(): THREE.Box3 {
  const box = new THREE.Box3();
  scene().traverseVisible((o) => { if (o instanceof THREE.Mesh) box.union(new THREE.Box3().setFromObject(o)); });
  return box;
}
/** Largest distance of a corner from the middle of the picture: 1 is its edge. */
function reach(box: THREE.Box3, cam: THREE.PerspectiveCamera): number {
  cam.updateMatrixWorld();
  let max = 0;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const p = new THREE.Vector3(x, y, z).project(cam);
    max = Math.max(max, Math.abs(p.x), Math.abs(p.y));
  }
  return max;
}
const pose = (): number[] => [...camera().position.toArray(), ...camera().quaternion.toArray()];

function container(width = 0, height = 0): HTMLElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: width });
  Object.defineProperty(el, 'clientHeight', { value: height });
  return el;
}
/** A store with a standoff and two resistors in the same place, which collide. */
function filledStore(boardId: string): ShieldSessionStore {
  const store = new ShieldSessionStore();
  store.hydrateForBoard(getBoardById(boardId)!);
  for (const id of ['R_SMD_0805', 'R_SMD_0805', 'Standoff_Hex_FF_M3_L11mm']) store.placeNewPart(id, id.startsWith('R') ? 20_000 : 12_000, 30_000);
  return store;
}

beforeEach(() => {
  document.body.innerHTML = '';
  state.shield = null;
  gl.scene = null;
  gl.textures = [];
  registerCapabilityProbe('webgl2', () => true);
  settingsStore.applyPreset('professional', false);
});
afterEach(() => {
  registerCapabilityProbe('webgl2', null);
  settingsStore.applyPreset('beginner', false);
  state.shield = null;
});

describe('#141 the rules', () => {
  it('shows both boards, the Shield or the board; the guides only between two boards that are pulled apart', () => {
    expect(getShown3D('both', 0)).toEqual({ shield: true, board: true, guides: false });
    expect(getShown3D('both', 0.5)).toEqual({ shield: true, board: true, guides: true });
    for (const explode of [0, 0.5, 1]) {
      expect(getShown3D('shield', explode)).toEqual({ shield: true, board: false, guides: false });
      expect(getShown3D('board', explode)).toEqual({ shield: false, board: true, guides: false });
    }
  });

  it.each([['wide', 1.6], ['narrow', 0.6]])('the distance shows a whole box and leaves room for the bars, %s picture', (_name, aspect) => {
    const size = new THREE.Vector3(70, 25, 40);
    for (const dir of [[0.58, 0.72, 0.76], [0, 1, 0.0001], [0, 0.14, 1.05], [1.05, 0.14, 0]].map((d) => new THREE.Vector3(...d).normalize())) {
      const cam = new THREE.PerspectiveCamera(40, aspect, 0.5, 1200);
      cam.position.copy(dir).multiplyScalar(getFitDistance(size, dir, cam.fov, aspect));
      cam.lookAt(0, 0, 0);
      const edge = reach(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), size), cam);
      expect(edge).toBeLessThan(0.87);
      expect(edge).toBeGreaterThan(0.8);
    }
  });
});

describe.each([[KCOMP, 'the Shield is on top'], [ESP, 'the board is on top']])('#141 the viewer with %s, %s', (boardId) => {
  let store: ShieldSessionStore;
  let viewer: Shield3DViewerHandle;
  const shieldOnTop = boardId === KCOMP;
  const SHIELD = [shieldOnTop ? 'mating-pins' : 'mating-sockets', 'parts', 'shield-pcb'];
  const BOARD = ['base-board', 'baseboard-bodies', shieldOnTop ? 'mating-sockets' : 'mating-pins'];
  const BOTH = [...SHIELD, ...BOARD].sort();
  const mount = (el = container()): void => {
    viewer = createShield3DViewer(el)!;
    viewer.update(store, false);
  };
  beforeEach(() => { store = filledStore(boardId); });
  afterEach(() => viewer.dispose());

  it('each board with its own headers and parts', () => {
    mount();
    expect(store.assembly!.topology === 'top-shield').toBe(shieldOnTop);
    expect(drawn(store)).toEqual(BOTH);
    viewer.setBoards('shield');
    expect(drawn(store)).toEqual(SHIELD);
    viewer.setBoards('board');
    expect(drawn(store)).toEqual(BOARD);
    viewer.setBoards('both');
    expect(drawn(store)).toEqual(BOTH);
  });

  it('switching moves neither the camera nor the upper board, and builds nothing', () => {
    mount();
    viewer.setExplode(0.5);
    viewer.setCameraPreset('front');
    expect(drawn(store)).toEqual([...BOTH, 'guides'].sort());
    const before = { pose: pose(), objects: meshes(), heights: meshes().map((o) => o.getWorldPosition(new THREE.Vector3()).y) };
    for (const [boards, visible] of [['shield', SHIELD], ['board', BOARD], ['both', [...BOTH, 'guides'].sort()]] as const) {
      viewer.setBoards(boards);
      expect(drawn(store), boards).toEqual(visible);
      expect(pose(), boards).toEqual(before.pose);
      expect(meshes().every((o, i) => o === before.objects[i]), boards).toBe(true);
      expect(meshes().map((o) => o.getWorldPosition(new THREE.Vector3()).y), boards).toEqual(before.heights);
    }
  });

  it('the choice is still there after an edit and after the texture of the board has come', async () => {
    mount();
    viewer.setBoards('shield');
    const first = meshes();
    viewer.update(store, true);
    expect(meshes().some((o) => first.includes(o) && o instanceof THREE.Mesh)).toBe(false);
    expect(drawn(store)).toEqual(SHIELD);
    const second = meshes();
    gl.textures.forEach((come) => come());
    await vi.waitFor(() => expect(meshes().some((o) => second.includes(o) && o instanceof THREE.Mesh)).toBe(false));
    expect(drawn(store)).toEqual(SHIELD);
  });

  it('parts that collide stay red', () => {
    mount();
    const red = (): number => {
      let count = 0;
      scene().traverseVisible((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && o.material.color.getHex() === 0xef4444) count++; });
      return count;
    };
    const counts = (['both', 'shield', 'board'] as const).map((boards) => { viewer.setBoards(boards); return red(); });
    expect(counts).toEqual([2, 2, 0]);
  });

  it.each([['wide', 900, 560], ['phone', 390, 560]])('the camera buttons frame the only visible board, %s picture', (_name, width, height) => {
    mount(container(width, height));
    viewer.setExplode(1);
    for (const boards of ['shield', 'board'] as const) {
      viewer.setBoards(boards);
      for (const preset of PRESETS) {
        viewer.setCameraPreset(preset);
        const edge = reach(visibleBox(), camera());
        expect(edge, `${boards} ${preset}`).toBeLessThan(0.87);
        expect(edge, `${boards} ${preset}`).toBeGreaterThan(0.8);
        const middle = visibleBox().getCenter(new THREE.Vector3()).project(camera());
        expect(Math.hypot(middle.x, middle.y), `${boards} ${preset}`).toBeLessThan(0.001);
      }
    }
  });

  it('with both boards the camera buttons do what they did', () => {
    mount();
    viewer.setBoards('shield');
    viewer.setCameraPreset('top');
    viewer.setBoards('both');
    viewer.setExplode(0.5);
    const b = store.assembly!.overallBoundsUm;
    const dist = Math.max(85, Math.max(30, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 1000 * 0.55) * 2.05);
    const y = (b.minZ + b.maxZ) / 2000 + 0.5 * 8;
    const expected: Record<Camera3DPreset, number[]> = {
      iso: [dist * 0.58, y + dist * 0.72, dist * 0.76],
      top: [0, y + dist * 1.12, 0.01],
      front: [0, y + dist * 0.14, dist * 1.05],
      side: [dist * 1.05, y + dist * 0.14, 0]
    };
    for (const preset of PRESETS) {
      viewer.setCameraPreset(preset);
      camera().position.toArray().forEach((v, i) => expect(v, `${preset} ${'xyz'[i]}`).toBeCloseTo(expected[preset][i], 6));
    }
  });
});

describe('#141 the switch in the workspace', () => {
  const q = <T extends HTMLElement = HTMLElement>(sel: string): T => {
    const el = document.querySelector<T>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const click = (sel: string): void => q(sel).click();
  const button = (id: string): string => `.shield-boards3d [data-boards3d="${id}"]`;
  const pressed = (): string[] => [...document.querySelectorAll<HTMLElement>('.shield-boards3d button')].map((b) => `${b.dataset.boards3d}:${b.getAttribute('aria-pressed')}`);
  const slider = (): HTMLInputElement => q<HTMLInputElement>('[data-shield-explode]');
  const originalWidth = window.innerWidth;
  const setWidth = (value: number): void => { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value }); };
  /** Without parts, the PCBs are told apart by the bodies on the board. */
  const boardIsDrawn = (): boolean => { let found = false; scene().traverseVisible((o) => { found ||= o.name === 'baseboard-bodies'; }); return found; };
  const pinsAreDrawn = (): boolean => { let found = false; scene().traverseVisible((o) => { found ||= o.name === 'mating-pins'; }); return found; };

  let mod: WorkspaceModule;
  async function open(width = 1440): Promise<void> {
    setWidth(width);
    const host = document.createElement('div');
    document.body.appendChild(host);
    mod = createShieldWorkspaceModule();
    mod.mount(host, {
      getDerived: () => ({ ...deriveWorkspace(), board: getBoardById(KCOMP)! }), getActiveNodeId: () => 'main', switchWorkspace: async (id) => id,
      openHardwareCodeTab: () => {}, setSection: () => {}, t: (key) => key
    });
    mod.onViewportChange!({ size: width < 600 ? 'compact' : width < 1024 ? 'medium' : 'expanded' });
  }
  async function show3d(): Promise<void> {
    const before = gl.created;
    const alive = document.querySelector('.shield-3d-canvas');
    if (window.innerWidth < 1024) mod.onSectionChange!('3d');
    else click('[data-view-mode="3d"]');
    if (!alive) await vi.waitFor(() => expect(gl.created).toBe(before + 1));
    await vi.waitFor(() => expect(scene()?.getObjectByName('mating-pins')).toBeTruthy());
  }
  afterEach(() => {
    mod.unmount();
    setWidth(originalWidth);
  });

  it.each([1440, 768, 390])('is there in 3D only, as a named group, at %i px', async (width) => {
    await open(width);
    expect(document.querySelector('.shield-boards3d')).toBeNull();
    await show3d();
    expect([q('.shield-boards3d').getAttribute('role'), q('.shield-boards3d').getAttribute('aria-label')]).toEqual(['group', 'shield.boards3dLabel']);
    expect(pressed()).toEqual(['both:true', 'shield:false', 'board:false']);
    expect(document.querySelector('.shield-canvas-hud [data-boards3d]'), 'no room in the bar below').toBeNull();
    if (width < 1024) mod.onSectionChange!('board');
    else click('[data-view-mode="section"]');
    expect(document.querySelector('.shield-boards3d')).toBeNull();
  });

  it('switches the scene, says so with aria-pressed, and is no edit of the project', async () => {
    await open();
    await show3d();
    const before = JSON.stringify(state.shield);
    const update = vi.spyOn(ShieldSessionStore.prototype, 'execute');
    const objects = meshes();
    for (const [id, states, board, pins] of [
      ['shield', ['both:false', 'shield:true', 'board:false'], false, true],
      ['board', ['both:false', 'shield:false', 'board:true'], true, false],
      ['both', ['both:true', 'shield:false', 'board:false'], true, true]
    ] as const) {
      click(button(id));
      expect([pressed(), boardIsDrawn(), pinsAreDrawn()], id).toEqual([states, board, pins]);
      expect(q(button(id)).classList.contains('active')).toBe(true);
    }
    expect(meshes().every((o, i) => o === objects[i]), 'the scene is not built again').toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect([JSON.stringify(state.shield) === before, mod.history!.canUndo()]).toEqual([true, false]);
    update.mockRestore();
  });

  it('locks the slider for a single board, and its value stays', async () => {
    await open();
    await show3d();
    slider().value = '40';
    slider().dispatchEvent(new Event('input', { bubbles: true }));
    for (const [id, disabled] of [['shield', true], ['board', true], ['both', false]] as const) {
      click(button(id));
      expect([slider().disabled, slider().value], id).toEqual([disabled, '40']);
    }
  });

  it('keeps the choice on the way to 2D and back, after an edit, and for a new viewer, which frames that board', async () => {
    await open();
    await show3d();
    click(button('shield'));
    click('[data-view-mode="2d"]');
    await show3d();
    expect([pressed()[1], boardIsDrawn()]).toEqual(['shield:true', false]);
    mod.onProjectChange!({ ...deriveWorkspace(), board: getBoardById(KCOMP)! });
    expect(boardIsDrawn()).toBe(false);
    const viewers = gl.created;
    gl.scene = null;
    mod.onLocaleChange!(); // everything is drawn again, with a new viewer
    await vi.waitFor(() => expect(gl.created).toBe(viewers + 1));
    await vi.waitFor(() => expect(scene()?.getObjectByName('mating-pins')).toBeTruthy());
    expect([pressed()[1], boardIsDrawn(), slider().disabled]).toEqual(['shield:true', false, true]);
    const first = pose();
    click('[data-cam3d="iso"]');
    pose().forEach((v, i) => expect(v).toBeCloseTo(first[i], 6));
    const middle = visibleBox().getCenter(new THREE.Vector3()).project(camera());
    expect(Math.hypot(middle.x, middle.y)).toBeLessThan(0.001);
  });

  it('Enter keeps the focus on the button that was pressed', async () => {
    await open();
    await show3d();
    for (const id of ['shield', 'board', 'both']) {
      const old = q(button(id));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      old.focus();
      const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      old.dispatchEvent(ev);
      expect(ev.defaultPrevented, 'the key is for the button').toBe(false);
      old.click();
      expect([old.isConnected, document.activeElement === q(button(id)), q(button(id)).getAttribute('aria-pressed')], id).toEqual([false, true, 'true']);
    }
  });
});
