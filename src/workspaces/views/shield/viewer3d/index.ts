// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strictly Lazy-Loaded Interactive Three.js WebGL 3D PCB Assembly Viewer (chunk-shield-3d)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CATALOG } from '../../../../catalog';
import { getFootprintDef } from '../../../../core/shield';
import { hasCapability } from '../../../../services';
import type { Shield3DBoards, ShieldSessionStore } from '../session-store';
import { disposeObjectTree, disposeSharedDetailResources } from './base-instancing';
import { buildSyncedModule3D } from './module-meshes';
import { buildStandoff3D } from './standoff-meshes';
import {
  buildBaseboardBodiesGroup,
  buildExtrudedPcbMesh,
  buildMatingHeaders,
  buildShieldPart3D
} from './part-meshes';
import { createShieldPcbTextures, loadBaseboardSvgTexture, loadModuleSvgTexture } from './pcb-texture';
import { getFitDistance, getShown3D } from './shown-boards';

export type Camera3DPreset = 'iso' | 'top' | 'front' | 'side';

export interface Shield3DViewerHandle {
  update(store: ShieldSessionStore, lightTheme: boolean): void;
  setCameraPreset(preset: Camera3DPreset): void;
  setExplode(factor: number): void;
  /** Hides one of the two boards with everything on it; camera and scene stay as they are (#141). */
  setBoards(boards: Shield3DBoards): void;
  resize(): void;
  dispose(): void;
}

/**
 * Mounts an interactive Three.js WebGL 3D PCB viewer into `container`.
 * Returns `null` if WebGL2 is unavailable (e.g. headless/jsdom or disabled GPU) so the caller can fall back gracefully.
 * Phones drop the graphics context of a page under memory pressure: `onContextLost` tells the caller, who disposes (#96).
 */
export function createShield3DViewer(container: HTMLElement, onContextLost?: () => void): Shield3DViewerHandle | null {
  if (!hasCapability('webgl2')) return null;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch {
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'shield-3d-canvas';
  renderer.domElement.setAttribute('aria-label', 'Shield 3D PCB Preview');

  container.innerHTML = '';
  container.appendChild(renderer.domElement);
  const handleContextLost = (): void => onContextLost?.();
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1.5, 0.5, 1200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 20;
  controls.maxDistance = 420;
  controls.maxPolarAngle = Math.PI * 0.92;

  // Studio 3-point lighting
  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
  keyLight.position.set(60, 120, 75);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 350;
  keyLight.shadow.camera.left = -90;
  keyLight.shadow.camera.right = 90;
  keyLight.shadow.camera.top = 90;
  keyLight.shadow.camera.bottom = -90;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
  rimLight.position.set(-70, 50, -80);
  scene.add(rimLight);

  const rootGroup = new THREE.Group();
  scene.add(rootGroup);

  let gridHelper: THREE.GridHelper | null = null;
  let boardGroups: Record<'shield' | 'board', THREE.Group> | null = null;
  let upperBoardGroup: THREE.Group | null = null;
  let alignmentGuidesGroup: THREE.Group | null = null;
  let explodeFactor = 0;
  let boards: Shield3DBoards = 'both';
  let sceneRadiusMm = 55;
  let sceneMidY = 6;
  let cameraInitialized = false;
  let disposed = false;
  let rafId = 0;

  // Cached rasterized SVG textures (baseboard + breakout modules)
  let cachedBaseBoardId: string | null = null;
  let cachedBaseTex: THREE.CanvasTexture | null = null;
  let pendingBaseFetchId: string | null = null;
  const cachedModTex = new Map<string, THREE.CanvasTexture | null>();
  const pendingModFetch = new Set<string>();
  const compById = new Map(CATALOG.components.map((c) => [c.id, c]));
  let lastStore: ShieldSessionStore | null = null;
  let lastLightTheme = false;

  const applyThemeColors = (lightTheme: boolean): void => {
    scene.background = new THREE.Color(lightTheme ? 0xe8eef5 : 0x0b1120);
    if (gridHelper) {
      scene.remove(gridHelper);
      gridHelper.geometry.dispose();
      const mats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
      mats.forEach((m) => m.dispose());
    }
    gridHelper = new THREE.GridHelper(
      220,
      22,
      lightTheme ? 0x94a3b8 : 0x334155,
      lightTheme ? 0xcbd5e1 : 0x1e293b
    );
    gridHelper.position.y = -2.2;
    scene.add(gridHelper);
  };

  /** Height offset and visible boards; also after every rebuild, which starts with new groups. */
  const applyView = (): void => {
    const shown = getShown3D(boards, explodeFactor);
    if (upperBoardGroup) {
      upperBoardGroup.position.y = explodeFactor * 22;
    }
    if (boardGroups) {
      boardGroups.shield.visible = shown.shield;
      boardGroups.board.visible = shown.board;
    }
    if (alignmentGuidesGroup) {
      alignmentGuidesGroup.visible = shown.guides;
    }
  };

  /** Same direction of view, but the only visible board in the middle and as a whole. */
  const frameGroup = (group: THREE.Group): void => {
    const box = new THREE.Box3().setFromObject(group);
    const dir = camera.position.clone().sub(controls.target).normalize();
    const dist = getFitDistance(box.getSize(new THREE.Vector3()), dir, camera.fov, camera.aspect);
    box.getCenter(controls.target);
    camera.position.copy(controls.target).addScaledVector(dir, dist);
  };

  const setCameraPreset = (preset: Camera3DPreset): void => {
    const dist = Math.max(85, sceneRadiusMm * 2.05);
    const targetY = sceneMidY + explodeFactor * 8;
    controls.target.set(0, targetY, 0);
    if (preset === 'top') {
      camera.position.set(0, targetY + dist * 1.12, 0.01);
    } else if (preset === 'front') {
      camera.position.set(0, targetY + dist * 0.14, dist * 1.05);
    } else if (preset === 'side') {
      camera.position.set(dist * 1.05, targetY + dist * 0.14, 0);
    } else {
      camera.position.set(dist * 0.58, targetY + dist * 0.72, dist * 0.76);
    }
    if (boards !== 'both' && boardGroups) frameGroup(boardGroups[boards]);
    camera.lookAt(controls.target);
    controls.update();
  };

  const resize = (): void => {
    if (disposed) return;
    const w = Math.max(100, container.clientWidth || 640);
    const h = Math.max(100, container.clientHeight || 420);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };

  const rebuildScene = (store: ShieldSessionStore, lightTheme: boolean): void => {
    lastStore = store;
    lastLightTheme = lightTheme;
    const doc = store.doc;
    const asm = store.assembly;
    const board = store.board;
    if (!doc || !asm || !board) return;

    applyThemeColors(lightTheme);

    const keepTex = new Set<THREE.Texture>();
    if (cachedBaseTex) keepTex.add(cachedBaseTex);
    for (const mt of cachedModTex.values()) if (mt) keepTex.add(mt);
    disposeObjectTree(rootGroup, keepTex);
    rootGroup.clear();
    boardGroups = null;
    upperBoardGroup = null;
    alignmentGuidesGroup = null;

    // Kick off async SVG texture load if board changed
    if (board.id !== cachedBaseBoardId && pendingBaseFetchId !== board.id) {
      pendingBaseFetchId = board.id;
      void loadBaseboardSvgTexture(board).then((tex) => {
        if (disposed) {
          tex?.dispose();
          return;
        }
        if (cachedBaseTex && cachedBaseTex !== tex) cachedBaseTex.dispose();
        cachedBaseBoardId = board.id;
        cachedBaseTex = tex;
        pendingBaseFetchId = null;
        if (lastStore) rebuildScene(lastStore, lastLightTheme);
      });
    }

    const baseLayer = asm.layers.find((l) => l.id === 'base-board');
    const shieldLayer = asm.layers.find((l) => l.id === 'shield-pcb');
    if (!baseLayer || !shieldLayer) return;

    const b = asm.overallBoundsUm;
    const cxMm = ((b.minX + b.maxX) * 0.5) / 1000;
    const cyMm = ((b.minY + b.maxY) * 0.5) / 1000;
    const spanX = (b.maxX - b.minX) / 1000;
    const spanY = (b.maxY - b.minY) / 1000;
    sceneRadiusMm = Math.max(30, Math.hypot(spanX, spanY) * 0.55);
    sceneMidY = ((b.minZ + b.maxZ) * 0.5) / 1000;

    const collidingIds = new Set<string>();
    for (const c of asm.collisions) {
      collidingIds.add(c.bodyAId);
      collidingIds.add(c.bodyBId);
    }

    const baseGroup = new THREE.Group();
    const shieldGroup = new THREE.Group();

    // 1. Baseboard extruded PCB + SVG artwork texture + base 3D bodies
    const baseTex = cachedBaseBoardId === board.id ? cachedBaseTex : null;
    const baseHex = board.mechanical?.pcbColorHex
      ? new THREE.Color(board.mechanical.pcbColorHex).getHex()
      : 0x0f2942;
    const baseBotHex = new THREE.Color(baseHex).multiplyScalar(0.8).getHex();
    const baseBoardMesh = buildExtrudedPcbMesh(baseLayer, cxMm, cyMm, baseTex, null, {
      topColor: baseHex,
      botColor: baseBotHex,
      edgeColor: 0xb8a376
    });
    baseGroup.add(baseBoardMesh);
    baseGroup.add(buildBaseboardBodiesGroup(asm, cxMm, cyMm, collidingIds));

    // 2. Shield extruded PCB + live HiDPI top/bottom copper/silkscreen textures
    const shieldTextures = createShieldPcbTextures(doc, store.pours, shieldLayer, board);
    const shieldBoardMesh = buildExtrudedPcbMesh(shieldLayer, cxMm, cyMm, shieldTextures.top, shieldTextures.bottom, {
      topColor: 0x0d4f32,
      botColor: 0x0a3f28,
      edgeColor: 0xc2b280
    });
    shieldGroup.add(shieldBoardMesh);

    // 3. Mating headers (female housings on lower board, gold male pins on upper board)
    const { lowerHeaders, upperPins, alignmentGuides } = buildMatingHeaders(doc, baseLayer, shieldLayer, cxMm, cyMm);
    const isTopShield = asm.topology === 'top-shield';
    if (isTopShield) {
      baseGroup.add(lowerHeaders);
      shieldGroup.add(upperPins);
      upperBoardGroup = shieldGroup;
    } else {
      shieldGroup.add(lowerHeaders);
      baseGroup.add(upperPins);
      upperBoardGroup = baseGroup;
    }
    alignmentGuidesGroup = alignmentGuides;
    rootGroup.add(alignmentGuides);

    // 4. Shield placed electronic components & realistic synced breakout modules
    const shieldZBotMm = shieldLayer.zBottomUm / 1000;
    const shieldZTopMm = (shieldLayer.zBottomUm + shieldLayer.thicknessUm) / 1000;
    for (const part of doc.parts) {
      if (part.role === 'base-header') continue;
      if (part.standoff) {
        shieldGroup.add(
          buildStandoff3D(part, part.standoff, shieldZTopMm, shieldZBotMm, cxMm, cyMm, collidingIds.has(part.id))
        );
        continue;
      }
      if (part.role === 'mounting-hole') continue;
      const fp = getFootprintDef(part.footprintId);
      if (!fp) continue;
      if (part.role === 'module-bridge' && part.sourceModuleCompId) {
        const modDef = compById.get(part.sourceModuleCompId);
        if (modDef && !cachedModTex.has(modDef.id) && !pendingModFetch.has(modDef.id)) {
          pendingModFetch.add(modDef.id);
          void loadModuleSvgTexture(modDef).then((tex) => {
            pendingModFetch.delete(modDef.id);
            if (disposed) {
              tex?.dispose();
              return;
            }
            cachedModTex.set(modDef.id, tex);
            if (lastStore) rebuildScene(lastStore, lastLightTheme);
          });
        }
        const mTex = modDef ? cachedModTex.get(modDef.id) || null : null;
        shieldGroup.add(buildSyncedModule3D(part, fp, modDef, mTex, shieldZTopMm, shieldZBotMm, cxMm, cyMm, collidingIds.has(part.id)));
      } else {
        shieldGroup.add(buildShieldPart3D(part, fp, shieldZTopMm, shieldZBotMm, cxMm, cyMm, collidingIds.has(part.id)));
      }
    }

    rootGroup.add(baseGroup);
    rootGroup.add(shieldGroup);
    boardGroups = { shield: shieldGroup, board: baseGroup };
    applyView();

    if (!cameraInitialized) {
      cameraInitialized = true;
      setCameraPreset('iso');
    }
  };

  resize();
  const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  resizeObs?.observe(container);

  const animate = (): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  };
  animate();

  return {
    update(store: ShieldSessionStore, lightTheme: boolean): void {
      if (disposed) return;
      rebuildScene(store, lightTheme);
    },
    setCameraPreset(preset: Camera3DPreset): void {
      if (disposed) return;
      setCameraPreset(preset);
    },
    setExplode(factor: number): void {
      if (disposed) return;
      explodeFactor = Math.max(0, Math.min(1, factor));
      applyView();
    },
    setBoards(next: Shield3DBoards): void {
      if (disposed) return;
      boards = next;
      applyView();
    },
    resize,
    dispose(): void {
      disposed = true;
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      if (rafId) cancelAnimationFrame(rafId);
      resizeObs?.disconnect();
      controls.dispose();
      disposeObjectTree(rootGroup, new Set());
      disposeSharedDetailResources();
      cachedBaseTex?.dispose();
      cachedBaseTex = null;
      for (const mt of cachedModTex.values()) mt?.dispose();
      cachedModTex.clear();
      if (gridHelper) {
        gridHelper.geometry.dispose();
        const mats = Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material];
        mats.forEach((m) => m.dispose());
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    }
  };
}
