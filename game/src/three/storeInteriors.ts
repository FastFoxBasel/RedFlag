import * as THREE from 'three';
import { CATEGORY_LABELS } from '../data/worldData';
import type { StoreDef } from '../types/redflag';
import { createCharacterGroup, type CharacterRig } from './cityModels';
import {
  createAwningTexture,
  createFacadeMasonryTexture,
  createStoreFloorTexture,
  createStoreSignTexture,
} from './proceduralTextures';

export interface AabbCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  storeDoorId?: string; // Active only when that store is banned/locked
}

export interface ShelfHotspot {
  id: string;
  storeId: string;
  itemId: string;
  itemName: string;
  price: number;
  worldPos: THREE.Vector3;
}

export interface WalkableStoreInstance {
  def: StoreDef;
  group: THREE.Group;
  leftDoor: THREE.Mesh;
  rightDoor: THREE.Mesh;
  doorOpenAmount: number;
  signMat: THREE.MeshStandardMaterial;
  ceilingLightMat: THREE.MeshStandardMaterial;
  bannedOverlayMat: THREE.MeshBasicMaterial;
  bannedOverlayMesh: THREE.Mesh;
  cashier: CharacterRig;
  security: CharacterRig;
  securityHomeWorld: THREE.Vector3;
  securityHomeYaw: number;
  checkoutWorldPos: THREE.Vector3;
  interiorBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  doorWorldPos: THREE.Vector3;
  outwardNormal: THREE.Vector3;
  shelfHotspots: ShelfHotspot[];
  colliders: AabbCollider[];
  banned: boolean;
}

/**
 * Helper: transforms a local point inside a store group to world coordinates.
 */
function localToWorld(
  storePos: { x: number; z: number },
  rotY: number,
  lx: number,
  ly: number,
  lz: number,
): THREE.Vector3 {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return new THREE.Vector3(storePos.x + lx * c + lz * s, ly, storePos.z - lx * s + lz * c);
}

/**
 * Helper: converts a local AABB box into a world-axis-aligned AABB (valid for 0/90/180/270 deg rotations).
 */
function localBoxToWorldCollider(
  storePos: { x: number; z: number },
  rotY: number,
  cx: number,
  cz: number,
  w: number,
  d: number,
  storeDoorId?: string,
): AabbCollider {
  const p1 = localToWorld(storePos, rotY, cx - w / 2, 0, cz - d / 2);
  const p2 = localToWorld(storePos, rotY, cx + w / 2, 0, cz + d / 2);
  return {
    minX: Math.min(p1.x, p2.x),
    maxX: Math.max(p1.x, p2.x),
    minZ: Math.min(p1.z, p2.z),
    maxZ: Math.max(p1.z, p2.z),
    storeDoorId,
  };
}

/**
 * Adds a tall multi-tier retail wall shelf unit stocked with InstancedMesh products.
 */
function addStockedShelfUnit(
  parent: THREE.Group,
  x: number,
  z: number,
  rotY: number,
  length: number,
  palette: number[],
  boxSize: [number, number, number],
  rows: number,
): void {
  const unit = new THREE.Group();
  unit.position.set(x, 0, z);
  unit.rotation.y = rotY;

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x262e3d, roughness: 0.45, metalness: 0.55 });
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6, metalness: 0.1 });

  // Backboard & uprights
  const back = new THREE.Mesh(new THREE.BoxGeometry(length, 2.55, 0.08), frameMat);
  back.position.set(0, 1.35, -0.34);
  unit.add(back);

  [-length / 2 + 0.06, 0, length / 2 - 0.06].forEach((ux) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.55, 0.72), frameMat);
    post.position.set(ux, 1.35, 0);
    unit.add(post);
  });

  // Shelves
  const shelfHeights: number[] = [];
  for (let r = 0; r < rows; r++) {
    const sy = 0.42 + r * (2.0 / Math.max(1, rows));
    shelfHeights.push(sy);
    const board = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, 0.74), shelfMat);
    board.position.set(0, sy, 0);
    unit.add(board);
  }

  // Stock shelves with InstancedMesh products (1 draw call per rack!)
  const [bw, bh, bd] = boxSize;
  const cols = Math.max(3, Math.floor((length - 0.5) / (bw + 0.14)));
  const totalCount = cols * shelfHeights.length;
  const itemGeo = new THREE.BoxGeometry(bw, bh, bd);
  const itemMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.1 });
  const inst = new THREE.InstancedMesh(itemGeo, itemMat, totalCount);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let idx = 0;
  for (let r = 0; r < shelfHeights.length; r++) {
    const sy = shelfHeights[r];
    for (let c = 0; c < cols; c++) {
      const ix = -((cols - 1) * (bw + 0.14)) / 2 + c * (bw + 0.14);
      const jitterZ = ((c * 17 + r * 31) % 7) * 0.015 - 0.04;
      dummy.position.set(ix, sy + 0.035 + bh / 2, 0.04 + jitterZ);
      dummy.rotation.y = (((c + r) % 5) - 2) * 0.06;
      dummy.scale.set(1, 0.9 + ((c * 13 + r * 7) % 3) * 0.1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      color.setHex(palette[(c + r * 3) % palette.length]);
      inst.setColorAt(idx, color);
      idx++;
    }
  }
  inst.computeBoundingSphere();
  unit.add(inst);
  parent.add(unit);
}

/**
 * Adds a sleek Tech Store demo table with angled glowing laptops, smartphones, and headphones.
 */
function addTechDemoTable(parent: THREE.Group, x: number, z: number): void {
  const table = new THREE.Group();
  table.position.set(x, 0, z);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0xd6bfa2, roughness: 0.52, metalness: 0.05 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.7 });
  const alumMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.85,
    roughness: 0.12,
  });

  const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 1.4), woodMat);
  top.position.y = 0.92;
  table.add(top);

  [
    [-1.55, -0.58],
    [1.55, -0.58],
    [-1.55, 0.58],
    [1.55, 0.58],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.9, 0.09), legMat);
    leg.position.set(lx, 0.45, lz);
    table.add(leg);
  });

  // 2 open laptops with glowing screens
  [-0.95, 0.25].forEach((lx) => {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.38), alumMat);
    base.position.set(lx, 0.99, 0.05);
    table.add(base);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.03), alumMat);
    lid.position.set(lx, 1.15, -0.14);
    lid.rotation.x = -0.25;
    table.add(lid);
    const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.31), screenMat);
    disp.position.set(lx, 1.15, -0.122);
    disp.rotation.x = -0.25;
    table.add(disp);
  });

  // 3 smartphones on angled stands
  [1.05, 1.3, 1.52].forEach((px, i) => {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.12), legMat);
    stand.position.set(px, 1.03, 0.15);
    table.add(stand);
    const phone = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.2, 0.02),
      new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        emissive: i === 1 ? 0xa855f7 : 0x0ea5e9,
        emissiveIntensity: 0.75,
      }),
    );
    phone.position.set(px, 1.09, 0.18);
    phone.rotation.x = -0.35;
    table.add(phone);
  });

  parent.add(table);
}

/**
 * Adds a Grocery Produce Crate Island overflowing with instanced apples/oranges/greens.
 */
function addProduceIsland(parent: THREE.Group, x: number, z: number): void {
  const island = new THREE.Group();
  island.position.set(x, 0, z);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.82 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.82, 1.5), woodMat);
  base.position.y = 0.41;
  island.add(base);

  const fruitGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const fruitMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
  const fruitColors = [0xdc2626, 0xf97316, 0x22c55e, 0xeab308];
  const count = 36;
  const inst = new THREE.InstancedMesh(fruitGeo, fruitMat, count);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const col = i % 9;
    const row = Math.floor(i / 9);
    dummy.position.set(-1.2 + col * 0.3, 0.9 + ((i % 3) * 0.04), -0.45 + row * 0.3);
    dummy.scale.setScalar(0.88 + (i % 3) * 0.1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    c.setHex(fruitColors[Math.floor(col / 3) % fruitColors.length]);
    inst.setColorAt(i, c);
  }
  inst.computeBoundingSphere();
  island.add(inst);
  parent.add(island);
}

/**
 * Adds a Luxury Watch / Jewelry Illuminated Glass Display Case.
 */
function addLuxuryShowcase(parent: THREE.Group, x: number, z: number): void {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.35, metalness: 0.45 });
  const velvetMat = new THREE.MeshStandardMaterial({ color: 0x172554, roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.28,
    roughness: 0.08,
    metalness: 0.3,
    depthWrite: false,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0x78350f,
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.92,
  });

  const ped = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.86, 1.15), woodMat);
  ped.position.y = 0.43;
  group.add(ped);

  const tray = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.98), velvetMat);
  tray.position.y = 0.89;
  group.add(tray);

  [-0.85, -0.28, 0.28, 0.85].forEach((wx) => {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.24), velvetMat);
    cushion.position.set(wx, 0.98, 0);
    group.add(cushion);
    const watch = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.032, 8, 16), goldMat);
    watch.position.set(wx, 1.08, 0);
    group.add(watch);
  });

  const dome = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.46, 1.08), glassMat);
  dome.position.y = 1.12;
  group.add(dome);

  parent.add(group);
}

/**
 * Adds a Fashion Boutique clothing rail with colorful hanging garments.
 */
function addClothingRack(parent: THREE.Group, x: number, z: number): void {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.2, metalness: 0.9 });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.8, 8), chromeMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 1.68;
  group.add(bar);

  [-1.35, 1.35].forEach((px) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.68, 8), chromeMat);
    post.position.set(px, 0.84, 0);
    group.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.72), chromeMat);
    foot.position.set(px, 0.03, 0);
    group.add(foot);
  });

  const colors = [0xdb2777, 0x1e293b, 0xf59e0b, 0x0f766e, 0xe2e8f0, 0x7c3aed, 0x991b1b];
  const shirtGeo = new THREE.BoxGeometry(0.14, 0.82, 0.48);
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
  const inst = new THREE.InstancedMesh(shirtGeo, shirtMat, 12);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i < 12; i++) {
    dummy.position.set(-1.1 + i * 0.2, 1.24, 0);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    c.setHex(colors[i % colors.length]);
    inst.setColorAt(i, c);
  }
  inst.computeBoundingSphere();
  group.add(inst);
  parent.add(group);
}

/**
 * Adds retro glowing arcade cabinets for the Cinema & Arcade store.
 */
function addArcadeRow(parent: THREE.Group, x: number, z: number, rotY: number): void {
  const row = new THREE.Group();
  row.position.set(x, 0, z);
  row.rotation.y = rotY;

  const cabColors = [0x7c3aed, 0xec4899, 0x06b6d4, 0xf59e0b];
  cabColors.forEach((col, i) => {
    const cx = -1.65 + i * 1.1;
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 1.95, 0.78),
      new THREE.MeshStandardMaterial({ color: 0x1e1b2e, roughness: 0.45 }),
    );
    cab.position.set(cx, 0.98, 0);
    row.add(cab);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.64, 0.5),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1 }),
    );
    screen.position.set(cx, 1.32, 0.4);
    screen.rotation.x = -0.18;
    row.add(screen);

    const marquee = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.2, 0.16),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9 }),
    );
    marquee.position.set(cx, 1.82, 0.36);
    row.add(marquee);
  });

  parent.add(row);
}

/**
 * Builds a complete, hollow, WALKABLE 3D storefront with automatic sliding doors,
 * transparent display windows, stocked shelves, checkout counter, Cashier, and Security Guard!
 */
export function createWalkableStore(
  store: StoreDef,
  maxAnisotropy: number,
  shadowTex: THREE.CanvasTexture,
): WalkableStoreInstance {
  const group = new THREE.Group();
  group.position.set(store.position.x, 0, store.position.z);

  const rotY =
    store.facing === 'south'
      ? 0
      : store.facing === 'north'
        ? Math.PI
        : store.facing === 'east'
          ? Math.PI / 2
          : -Math.PI / 2;
  group.rotation.y = rotY;

  const isSideFacing = store.facing === 'east' || store.facing === 'west';
  const frontW = isSideFacing ? store.depth : store.width;
  const sideD = isSideFacing ? store.width : store.depth;
  const h = store.height;
  const wallT = 0.55;
  const doorGap = 3.8; // Wide walkable automatic doorway

  const colliders: AabbCollider[] = [];
  const registerLocalBox = (cx: number, cz: number, w: number, d: number, doorId?: string) => {
    colliders.push(localBoxToWorldCollider(store.position, rotY, cx, cz, w, d, doorId));
  };

  // Materials
  const wallHexCss = `#${store.wallColorHex.toString(16).padStart(6, '0')}`;
  const masonryTex = createFacadeMasonryTexture(wallHexCss, maxAnisotropy);
  const extWallMat = new THREE.MeshStandardMaterial({
    map: masonryTex,
    roughness: 0.78,
    metalness: 0.05,
  });
  const intWallMat = new THREE.MeshStandardMaterial({
    color: store.theme === 'watches' || store.theme === 'arcade' ? 0x1e2432 : 0xeaeef5,
    roughness: 0.72,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.34, metalness: 0.68 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xcbe8ff,
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.35,
    depthWrite: false,
  });

  // 1. Interior tiled floor (offset y = 0.14 flush with sidewalk curb)
  const floorPalette: [string, string] =
    store.theme === 'watches' || store.theme === 'arcade'
      ? ['#1e2533', '#252d3e']
      : store.theme === 'bistro' || store.theme === 'home'
        ? ['#7c5838', '#6b4a2e']
        : ['#dce3ec', '#cbd5e1'];
  const floorTex = createStoreFloorTexture(floorPalette[0], floorPalette[1], maxAnisotropy);
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(frontW - 0.1, 0.18, sideD - 0.1),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.48, metalness: 0.08 }),
  );
  floor.position.y = 0.09;
  floor.receiveShadow = true;
  group.add(floor);

  // 2. Hollow outer & inner walls (Back, Left, Right)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(frontW, h, wallT), [
    extWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
    intWallMat,
    extWallMat,
  ]);
  backWall.position.set(0, h / 2, -sideD / 2 + wallT / 2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);
  registerLocalBox(0, -sideD / 2 + wallT / 2, frontW + 0.3, wallT + 0.5);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, h, sideD), [
    intWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
  ]);
  leftWall.position.set(-frontW / 2 + wallT / 2, h / 2, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  group.add(leftWall);
  registerLocalBox(-frontW / 2 + wallT / 2, 0, wallT + 0.5, sideD + 0.3);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, h, sideD), [
    extWallMat,
    intWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
    extWallMat,
  ]);
  rightWall.position.set(frontW / 2 - wallT / 2, h / 2, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  group.add(rightWall);
  registerLocalBox(frontW / 2 - wallT / 2, 0, wallT + 0.5, sideD + 0.3);

  // 3. Front wall with large transparent shop windows + center 3.8m doorway opening!
  const sideWingW = (frontW - doorGap) / 2;
  const frontZ = sideD / 2 - wallT / 2;

  [-1, 1].forEach((side) => {
    const cx = side * (doorGap / 2 + sideWingW / 2);

    // Lower knee wall below window
    const knee = new THREE.Mesh(new THREE.BoxGeometry(sideWingW, 0.85, wallT), extWallMat);
    knee.position.set(cx, 0.425, frontZ);
    knee.castShadow = true;
    group.add(knee);

    // Transparent shopfront glass pane (see right into the stocked shelves!)
    const pane = new THREE.Mesh(new THREE.BoxGeometry(sideWingW - 0.5, 2.75, 0.1), glassMat);
    pane.position.set(cx, 2.22, frontZ);
    group.add(pane);

    // Window aluminum mullions & outer stone pilaster
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.8, 0.24), trimMat);
    mullion.position.set(cx, 2.22, frontZ);
    group.add(mullion);

    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, wallT + 0.16), trimMat);
    pilaster.position.set(side * (frontW / 2 - 0.25), h / 2, frontZ);
    group.add(pilaster);

    const doorPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, wallT + 0.1), trimMat);
    doorPost.position.set(side * (doorGap / 2 + 0.12), 1.8, frontZ);
    group.add(doorPost);

    registerLocalBox(cx, frontZ, sideWingW + 0.2, wallT + 0.55);
  });

  // Upper facade header wall above doorway & windows
  const headerH = h - 3.6;
  const upperFront = new THREE.Mesh(new THREE.BoxGeometry(frontW, headerH, wallT), extWallMat);
  upperFront.position.set(0, 3.6 + headerH / 2, frontZ);
  upperFront.castShadow = true;
  group.add(upperFront);

  // Decorative upper floor architectural windows
  const upperWinMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0xffdfa6,
    emissiveIntensity: 0.3,
    roughness: 0.15,
    metalness: 0.4,
  });
  const winCount = Math.max(3, Math.floor(frontW / 4.2));
  const winSpan = frontW - 3.6;
  for (let i = 0; i < winCount; i++) {
    const ux = -winSpan / 2 + (i / Math.max(1, winCount - 1)) * winSpan;
    const uWin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.45, 0.16), upperWinMat);
    uWin.position.set(ux, h - 1.55, sideD / 2 + 0.04);
    group.add(uWin);
  }

  // 4. Roof slab, cornice parapet, rooftop HVAC, and bright interior ceiling light strips
  const roof = new THREE.Mesh(new THREE.BoxGeometry(frontW + 0.6, 0.45, sideD + 0.6), trimMat);
  roof.position.y = h + 0.18;
  roof.castShadow = true;
  group.add(roof);

  const hvac = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1.05, 2.5),
    new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.5, metalness: 0.5 }),
  );
  hvac.position.set(frontW * 0.22, h + 0.9, -sideD * 0.18);
  group.add(hvac);

  const ceilingLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xfff5e0),
    emissiveIntensity: 1.35,
    roughness: 0.2,
  });
  [-sideD * 0.22, sideD * 0.16].forEach((cz) => {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(frontW * 0.68, 0.1, 0.45), ceilingLightMat);
    tube.position.set(0, h - 0.12, cz);
    group.add(tube);
  });

  // 5. Striped canvas awning + illuminated signboard
  const awningTex = createAwningTexture(store.accentCss, maxAnisotropy);
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(frontW * 0.9, 0.2, 2.15),
    new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.68 }),
  );
  awning.position.set(0, 3.82, sideD / 2 + 0.98);
  awning.rotation.x = 0.24;
  awning.castShadow = true;
  group.add(awning);

  const signTex = createStoreSignTexture(
    store.shortSign,
    CATEGORY_LABELS[store.category] ?? store.category,
    store.accentCss,
    maxAnisotropy,
  );
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    emissiveMap: signTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.6,
    roughness: 0.25,
    metalness: 0.2,
  });
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(Math.min(frontW * 0.78, 10.6), 1.65, 0.34), [
    trimMat,
    trimMat,
    trimMat,
    trimMat,
    signMat,
    trimMat,
  ]);
  signBoard.position.set(0, 5.15, sideD / 2 + 0.26);
  group.add(signBoard);

  // 6. Automatic Double Sliding Glass Doors (+ banned lock collider)
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0.36,
    roughness: 0.1,
    metalness: 0.45,
    depthWrite: false,
  });
  const doorW = doorGap / 2 - 0.04;
  const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 3.35, 0.1), doorMat);
  leftDoor.position.set(-doorW / 2, 1.72, frontZ);
  const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(doorW, 3.35, 0.1), doorMat);
  rightDoor.position.set(doorW / 2, 1.72, frontZ);
  group.add(leftDoor, rightDoor);

  // Conditional door collider (enabled ONLY if store bans the player after kick-out!)
  registerLocalBox(0, frontZ, doorGap, wallT + 0.55, store.id);

  // Red BANNED laser/barrier bar shown across doorway when banned
  const bannedOverlayMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bannedOverlayMesh = new THREE.Mesh(new THREE.PlaneGeometry(doorGap, 3.2), bannedOverlayMat);
  bannedOverlayMesh.position.set(0, 1.7, frontZ + 0.32);
  group.add(bannedOverlayMesh);

  // Welcome entrance floor mat
  const welcomeMat = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.04, 1.6),
    new THREE.MeshStandardMaterial({ color: store.accentHex, roughness: 0.9 }),
  );
  welcomeMat.position.set(0, 0.19, frontZ - 0.9);
  group.add(welcomeMat);

  // 7. Back Checkout Counter + 3D POS Terminal + Cashier + Store Security Guard
  const counterZ = -sideD / 2 + 2.5;
  const counterMat = new THREE.MeshStandardMaterial({ color: 0x1e2533, roughness: 0.42, metalness: 0.25 });
  const counterTopMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.32, metalness: 0.15 });

  const counterBody = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.04, 1.15), counterMat);
  counterBody.position.set(0, 0.7, counterZ);
  counterBody.castShadow = true;
  group.add(counterBody);

  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(5.75, 0.09, 1.28), counterTopMat);
  counterTop.position.set(0, 1.25, counterZ);
  group.add(counterTop);

  // Glowing 3D POS Card Terminal & Register Monitor on counter
  const monitor = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.44, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: store.accentHex, emissiveIntensity: 0.7 }),
  );
  monitor.position.set(-0.55, 1.56, counterZ - 0.1);
  group.add(monitor);

  const posReader = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.16, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x10b981, emissiveIntensity: 0.8 }),
  );
  posReader.position.set(0.65, 1.38, counterZ + 0.36);
  posReader.rotation.x = 0.28;
  group.add(posReader);

  // Glowing checkout floor standing ring in front of the POS terminal
  const checkoutRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 0.98, 24),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  checkoutRing.rotation.x = -Math.PI / 2;
  checkoutRing.position.set(0, 0.2, counterZ + 1.55);
  group.add(checkoutRing);

  registerLocalBox(0, counterZ, 5.7, 1.35);

  // Cashier standing behind the counter facing customers (+Z)
  const cashier = createCharacterGroup({
    role: 'cashier',
    coatColor: store.accentHex,
    pantsColor: 0x1e293b,
    skinColor: 0xe6b58f,
    hairColor: 0x3b2618,
    shadowTex,
  });
  cashier.root.position.set(0, 0.18, counterZ - 1.05);
  group.add(cashier.root);

  // Store Security / Manager standing near side of counter (in world space so they can walk out to kick player!)
  const security = createCharacterGroup({
    role: 'security',
    coatColor: 0x111827,
    pantsColor: 0x0f172a,
    skinColor: 0xc98d62,
    hairColor: 0x111827,
    hasGlasses: true,
    shadowTex,
  });
  const securityHomeWorld = localToWorld(store.position, rotY, 3.6, 0.18, counterZ - 0.1);
  const securityHomeYaw = rotY;
  security.root.position.copy(securityHomeWorld);
  security.root.rotation.y = securityHomeYaw;

  // 8. Theme-Specific Stocked Interior Shelves, Displays, & Interactive Shelf Hotspots!
  const shelfHotspots: ShelfHotspot[] = [];
  const addHotspot = (itemIdx: number, lx: number, lz: number) => {
    const item = store.items[itemIdx];
    if (!item) return;
    shelfHotspots.push({
      id: `${store.id}-shelf-${item.id}`,
      storeId: store.id,
      itemId: item.id,
      itemName: item.name,
      price: item.price,
      worldPos: localToWorld(store.position, rotY, lx, 0, lz),
    });
  };

  // Left & right stocked wall shelving in every store tailored to its theme
  const sideWallX = frontW / 2 - 1.15;
  const shelfLen = Math.min(8.2, sideD - 5.2);

  if (store.theme === 'tech') {
    addStockedShelfUnit(
      group,
      -sideWallX,
      0.2,
      Math.PI / 2,
      shelfLen,
      [0x0ea5e9, 0x1e293b, 0x38bdf8, 0xf8fafc, 0x6366f1],
      [0.44, 0.36, 0.32],
      4,
    );
    addStockedShelfUnit(
      group,
      sideWallX,
      0.2,
      -Math.PI / 2,
      shelfLen,
      [0x0284c7, 0x0f172a, 0x22d3ee, 0xe2e8f0, 0x8b5cf6],
      [0.48, 0.32, 0.34],
      4,
    );
    addTechDemoTable(group, -3.4, 1.0);
    addTechDemoTable(group, 3.4, 1.0);
    registerLocalBox(-3.4, 1.0, 3.5, 1.5);
    registerLocalBox(3.4, 1.0, 3.5, 1.5);
    addHotspot(1, -3.4, 2.3);
    addHotspot(2, 3.4, 2.3);
    addHotspot(3, -sideWallX + 1.4, 0.2);
  } else if (store.theme === 'grocery') {
    addStockedShelfUnit(
      group,
      -sideWallX,
      0.2,
      Math.PI / 2,
      shelfLen,
      [0xef4444, 0x22c55e, 0xf59e0b, 0x3b82f6, 0xfacc15, 0xec4899],
      [0.34, 0.4, 0.24],
      4,
    );
    addStockedShelfUnit(
      group,
      sideWallX,
      0.2,
      -Math.PI / 2,
      shelfLen,
      [0x16a34a, 0xea580c, 0x0ea5e9, 0xfef08a, 0xdc2626],
      [0.32, 0.38, 0.24],
      4,
    );
    addProduceIsland(group, -3.3, 1.1);
    addProduceIsland(group, 3.3, 1.1);
    registerLocalBox(-3.3, 1.1, 3.3, 1.6);
    registerLocalBox(3.3, 1.1, 3.3, 1.6);
    addHotspot(0, -3.3, 2.4);
    addHotspot(1, 3.3, 2.4);
    addHotspot(3, sideWallX - 1.4, 0.2);
  } else if (store.theme === 'watches') {
    addStockedShelfUnit(
      group,
      -sideWallX,
      0.2,
      Math.PI / 2,
      shelfLen,
      [0xf59e0b, 0x1e293b, 0xd97706, 0x94a3b8],
      [0.36, 0.28, 0.28],
      3,
    );
    addStockedShelfUnit(
      group,
      sideWallX,
      0.2,
      -Math.PI / 2,
      shelfLen,
      [0xfbbf24, 0x0f172a, 0xe2e8f0, 0xb45309],
      [0.36, 0.28, 0.28],
      3,
    );
    addLuxuryShowcase(group, -3.0, 1.1);
    addLuxuryShowcase(group, 3.0, 1.1);
    registerLocalBox(-3.0, 1.1, 2.7, 1.25);
    registerLocalBox(3.0, 1.1, 2.7, 1.25);
    addHotspot(2, -3.0, 2.2);
    addHotspot(3, 3.0, 2.2);
  } else if (store.theme === 'boutique') {
    addStockedShelfUnit(
      group,
      -sideWallX,
      0.2,
      Math.PI / 2,
      shelfLen,
      [0xdb2777, 0xf8fafc, 0x1e293b, 0xf472b6, 0xf59e0b],
      [0.42, 0.26, 0.34],
      4,
    );
    addStockedShelfUnit(
      group,
      sideWallX,
      0.2,
      -Math.PI / 2,
      shelfLen,
      [0xbe185d, 0xe2e8f0, 0x334155, 0xfbbf24],
      [0.42, 0.26, 0.34],
      4,
    );
    addClothingRack(group, -3.5, 1.1);
    addClothingRack(group, 3.5, 1.1);
    registerLocalBox(-3.5, 1.1, 2.9, 0.85);
    registerLocalBox(3.5, 1.1, 2.9, 0.85);
    addHotspot(0, -3.5, 2.1);
    addHotspot(2, 3.5, 2.1);
  } else if (store.theme === 'arcade') {
    addArcadeRow(group, -sideWallX + 0.35, 0.4, Math.PI / 2);
    addArcadeRow(group, sideWallX - 0.35, 0.4, -Math.PI / 2);
    addHotspot(1, -sideWallX + 1.8, 0.4);
    addHotspot(2, sideWallX - 1.8, 0.4);
  } else if (store.theme === 'gas') {
    addStockedShelfUnit(
      group,
      -sideWallX,
      0.2,
      Math.PI / 2,
      shelfLen,
      [0xea580c, 0x2563eb, 0xfacc15, 0xef4444, 0x22c55e],
      [0.32, 0.38, 0.24],
      4,
    );
    addStockedShelfUnit(
      group,
      sideWallX,
      0.2,
      -Math.PI / 2,
      shelfLen,
      [0x0ea5e9, 0x1e3a8a, 0xf97316, 0xe2e8f0],
      [0.34, 0.42, 0.26],
      4,
    );
    // Exterior fuel canopy & 2 fuel pumps out front-right of gas station
    const pumpMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.4, metalness: 0.3 });
    [-4.2, 4.2].forEach((px) => {
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.72), pumpMat);
      pump.position.set(px, 0.92, sideD / 2 + 2.8);
      pump.castShadow = true;
      group.add(pump);
    });
    addHotspot(1, -sideWallX + 1.5, 0.2);
    addHotspot(2, sideWallX - 1.5, 0.2);
  } else {
    // Bistro, Athletic, Home, Travel — themed stocked shelves + central display pedestals
    const themePalettes: Record<string, number[]> = {
      bistro: [0x7f1d1d, 0x14532d, 0xd97706, 0xfef3c7],
      athletic: [0x0891b2, 0x0f172a, 0x22c55e, 0xf97316, 0xe2e8f0],
      home: [0x2563eb, 0xd6bfa2, 0xf8fafc, 0x64748b, 0xd97706],
      travel: [0x0284c7, 0x1e293b, 0xf59e0b, 0x94a3b8, 0xdc2626],
    };
    const pal = themePalettes[store.theme] ?? [0x64748b, 0xf59e0b, 0xe2e8f0];
    addStockedShelfUnit(group, -sideWallX, 0.2, Math.PI / 2, shelfLen, pal, [0.42, 0.36, 0.32], 4);
    addStockedShelfUnit(group, sideWallX, 0.2, -Math.PI / 2, shelfLen, pal, [0.42, 0.36, 0.32], 4);
    addLuxuryShowcase(group, -3.1, 1.1);
    addLuxuryShowcase(group, 3.1, 1.1);
    registerLocalBox(-3.1, 1.1, 2.7, 1.25);
    registerLocalBox(3.1, 1.1, 2.7, 1.25);
    addHotspot(1, -3.1, 2.2);
    addHotspot(2, 3.1, 2.2);
  }

  // Register shelf wall colliders so player can't walk through wall racks
  registerLocalBox(-sideWallX, 0.2, 0.9, shelfLen);
  registerLocalBox(sideWallX, 0.2, 0.9, shelfLen);

  // World-space interior detection bounds (slightly inside walls)
  const innerP1 = localToWorld(store.position, rotY, -frontW / 2 + 0.5, 0, -sideD / 2 + 0.5);
  const innerP2 = localToWorld(store.position, rotY, frontW / 2 - 0.5, 0, sideD / 2 - 0.5);
  const interiorBounds = {
    minX: Math.min(innerP1.x, innerP2.x),
    maxX: Math.max(innerP1.x, innerP2.x),
    minZ: Math.min(innerP1.z, innerP2.z),
    maxZ: Math.max(innerP1.z, innerP2.z),
  };

  const doorWorldPos = localToWorld(store.position, rotY, 0, 0, frontZ);
  const checkoutWorldPos = localToWorld(store.position, rotY, 0, 0, counterZ + 1.55);
  const outwardNormal = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY)).normalize();

  return {
    def: store,
    group,
    leftDoor,
    rightDoor,
    doorOpenAmount: 0,
    signMat,
    ceilingLightMat,
    bannedOverlayMat,
    bannedOverlayMesh,
    cashier,
    security,
    securityHomeWorld,
    securityHomeYaw,
    checkoutWorldPos,
    interiorBounds,
    doorWorldPos,
    outwardNormal,
    shelfHotspots,
    colliders,
    banned: false,
  };
}
