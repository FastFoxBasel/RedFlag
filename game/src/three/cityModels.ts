import * as THREE from 'three';

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  stealthArc?: THREE.Mesh;
  stealthMat?: THREE.MeshBasicMaterial;
}

export type CharacterRole = 'player' | 'pedestrian' | 'cashier' | 'security' | 'police';

/**
 * Builds a high-detail articulated procedural character rig (12+ parts, grounded at y=0).
 * Supports distinct roles: Player, Pedestrian, Cashier, Store Security, and Police Officer,
 * plus pose animation hooks (walk, surrender hands-up, handcuffed, shove/point).
 */
export function createCharacterGroup(options: {
  role: CharacterRole;
  coatColor: number;
  shirtColor?: number;
  pantsColor: number;
  skinColor: number;
  hairColor?: number;
  hasBag?: boolean;
  hasGlasses?: boolean;
  hasCap?: boolean;
  shadowTex: THREE.CanvasTexture;
}): CharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const isPlayer = options.role === 'player';
  const isPolice = options.role === 'police';
  const isSecurity = options.role === 'security';
  const isCashier = options.role === 'cashier';

  // Soft contact shadow disk (y = 0.035)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 1.18),
    new THREE.MeshBasicMaterial({
      map: options.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.035;
  root.add(shadow);

  const coatMat = new THREE.MeshStandardMaterial({
    color: options.coatColor,
    roughness: 0.72,
    metalness: 0.08,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: options.shirtColor ?? (isPolice ? 0x1d3557 : isSecurity ? 0x0f172a : 0xe2e8f0),
    roughness: 0.65,
    metalness: 0.04,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: options.pantsColor,
    roughness: 0.84,
    metalness: 0.03,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: 0x14171f,
    roughness: 0.38,
    metalness: 0.25,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinColor,
    roughness: 0.62,
    metalness: 0.02,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.42,
    metalness: 0.35,
  });
  const metalGoldMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.22,
    metalness: 0.88,
  });

  // Articulated legs pivoted at hip height (y = 0.78)
  const makeLeg = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 0.78, 0);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 0.24), pantsMat);
    upper.position.y = -0.18;
    upper.castShadow = true;
    pivot.add(upper);

    const lower = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.32, 0.21), pantsMat);
    lower.position.y = -0.51;
    lower.castShadow = true;
    pivot.add(lower);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.34), shoeMat);
    sole.position.set(0, -0.71, 0.05);
    sole.castShadow = true;
    pivot.add(sole);

    return pivot;
  };

  const leftLeg = makeLeg(-0.14);
  const rightLeg = makeLeg(0.14);
  bodyGroup.add(leftLeg, rightLeg);

  // Pelvis & utility belt with metallic buckle
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.3), pantsMat);
  pelvis.position.y = 0.82;
  bodyGroup.add(pelvis);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.08, 0.33), beltMat);
  belt.position.y = 0.89;
  bodyGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.04), metalGoldMat);
  buckle.position.set(0, 0.89, 0.165);
  bodyGroup.add(buckle);

  // Layered torso: inner shirt front + outer jacket panels + lapels
  const innerTorso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.29), shirtMat);
  innerTorso.position.y = 1.22;
  innerTorso.castShadow = true;
  bodyGroup.add(innerTorso);

  // Left & right jacket panels leaving a crisp V-front shirt detail
  const leftJacket = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.65, 0.33), coatMat);
  leftJacket.position.set(-0.19, 1.21, -0.01);
  leftJacket.castShadow = true;
  bodyGroup.add(leftJacket);

  const rightJacket = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.65, 0.33), coatMat);
  rightJacket.position.set(0.19, 1.21, -0.01);
  rightJacket.castShadow = true;
  bodyGroup.add(rightJacket);

  const backJacket = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.65, 0.16), coatMat);
  backJacket.position.set(0, 1.21, -0.1);
  backJacket.castShadow = true;
  bodyGroup.add(backJacket);

  // Role-specific torso details
  if (isPolice) {
    // Police gold chest badge + shoulder radio + dark tie
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.03), metalGoldMat);
    badge.position.set(0.14, 1.33, 0.17);
    bodyGroup.add(badge);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.03), beltMat);
    tie.position.set(0, 1.24, 0.16);
    bodyGroup.add(tie);
  } else if (isSecurity) {
    // Hi-vis yellow security chest stripe + radio badge
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.08, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4, metalness: 0.15 }),
    );
    stripe.position.y = 1.24;
    bodyGroup.add(stripe);
  } else if (isCashier) {
    // Store apron front
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.56, 0.05),
      new THREE.MeshStandardMaterial({ color: options.coatColor, roughness: 0.7 }),
    );
    apron.position.set(0, 1.06, 0.17);
    bodyGroup.add(apron);
  } else if (isPlayer) {
    // Sleek heist scarf/collar + matte tactical backpack
    const scarf = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.11, 0.35),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.55 }),
    );
    scarf.position.y = 1.5;
    bodyGroup.add(scarf);

    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.52, 0.21),
      new THREE.MeshStandardMaterial({ color: 0x181e2a, roughness: 0.42, metalness: 0.35 }),
    );
    pack.position.set(0, 1.22, -0.26);
    pack.castShadow = true;
    bodyGroup.add(pack);
    const packZip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.03), metalGoldMat);
    packZip.position.set(0, 1.36, -0.37);
    bodyGroup.add(packZip);
  }

  // Articulated arms pivoted at shoulder height (y = 1.44)
  const makeArm = (xOffset: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(xOffset, 1.44, 0);

    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.16, 0.21), coatMat);
    shoulder.position.y = -0.05;
    pivot.add(shoulder);

    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 0.18), coatMat);
    sleeve.position.y = -0.32;
    sleeve.castShadow = true;
    pivot.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.06, 0.16), shirtMat);
    cuff.position.y = -0.54;
    pivot.add(cuff);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.14), skinMat);
    hand.position.y = -0.62;
    pivot.add(hand);

    return pivot;
  };

  const leftArm = makeArm(-0.37);
  const rightArm = makeArm(0.37);
  bodyGroup.add(leftArm, rightArm);

  // Head group (neck, sculpted head, eyes, hair/hat, optional glasses)
  const headGroup = new THREE.Group();
  headGroup.position.y = 1.54;
  bodyGroup.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 8), skinMat);
  neck.position.y = 0.04;
  headGroup.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.34), skinMat);
  head.position.y = 0.24;
  head.castShadow = true;
  headGroup.add(head);

  // Crisp facial features (eyes + brows so characters clearly face forward)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25 });
  const leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), eyeMat);
  leftEye.position.set(-0.075, 0.26, 0.17);
  const rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), eyeMat);
  rightEye.position.set(0.075, 0.26, 0.17);
  headGroup.add(leftEye, rightEye);

  if (options.hasGlasses || isSecurity) {
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.12, metalness: 0.7 });
    const glassBar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.04), shadeMat);
    glassBar.position.set(0, 0.27, 0.175);
    headGroup.add(glassBar);
  }

  // Headgear / hair by role
  const hairMat = new THREE.MeshStandardMaterial({
    color: options.hairColor ?? 0x261c15,
    roughness: 0.78,
  });

  if (isPolice) {
    // Peaked police cap with gold emblem
    const capTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.2, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: 0x10203a, roughness: 0.5 }),
    );
    capTop.position.y = 0.45;
    headGroup.add(capTop);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.18), beltMat);
    visor.position.set(0, 0.39, 0.2);
    headGroup.add(visor);
    const capBadge = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.03), metalGoldMat);
    capBadge.position.set(0, 0.45, 0.21);
    headGroup.add(capBadge);
  } else if (isPlayer || options.hasCap) {
    const capMat = new THREE.MeshStandardMaterial({
      color: isPlayer ? 0x111827 : (options.hairColor ?? 0x334155),
      roughness: 0.58,
    });
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.38), capMat);
    crown.position.y = 0.44;
    headGroup.add(crown);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.16), capMat);
    brim.position.set(0, 0.38, 0.23);
    headGroup.add(brim);
  } else {
    // Layered hair volume
    const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.13, 0.38), hairMat);
    hairTop.position.set(0, 0.44, -0.01);
    headGroup.add(hairTop);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.26, 0.1), hairMat);
    hairBack.position.set(0, 0.28, -0.15);
    headGroup.add(hairBack);
  }

  // Carry prop for pedestrians
  if (options.role === 'pedestrian' && options.hasBag) {
    const bag = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.28, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.45, metalness: 0.2 }),
    );
    bag.position.set(0.06, -0.7, 0.04);
    rightArm.add(bag);
  }

  let stealthArc: THREE.Mesh | undefined;
  let stealthMat: THREE.MeshBasicMaterial | undefined;
  if (options.role === 'pedestrian') {
    stealthMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    stealthArc = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 2.3, 22, 1, Math.PI * 0.15, Math.PI * 0.7),
      stealthMat,
    );
    stealthArc.rotation.x = -Math.PI / 2;
    stealthArc.position.y = 0.045;
    root.add(stealthArc);
  }

  return { root, bodyGroup, headGroup, leftLeg, rightLeg, leftArm, rightArm, stealthArc, stealthMat };
}

export interface PoliceCruiserRig {
  group: THREE.Group;
  redBarMat: THREE.MeshStandardMaterial;
  blueBarMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  wheels: THREE.Mesh[];
}

/**
 * Composite 12-part Police Patrol Cruiser with flashing red/blue roof lightbar.
 */
export function createPoliceCruiser(): PoliceCruiserRig {
  const group = new THREE.Group();

  const navyMat = new THREE.MeshStandardMaterial({ color: 0x111c33, roughness: 0.26, metalness: 0.55 });
  const whiteDoorMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.75 });
  const bumperMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.55, metalness: 0.4 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });

  // Main chassis (+Z is front of car)
  const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.72, 4.7), navyMat);
  lowerHull.position.y = 0.68;
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = true;
  group.add(lowerHull);

  // White police side door panel
  const doorWrap = new THREE.Mesh(new THREE.BoxGeometry(2.19, 0.68, 2.05), whiteDoorMat);
  doorWrap.position.set(0, 0.69, -0.05);
  group.add(doorWrap);

  // Upper cabin & windshield
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 2.3), whiteDoorMat);
  cabin.position.set(0, 1.32, -0.15);
  cabin.castShadow = true;
  group.add(cabin);

  const windshields = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.46, 2.0), glassMat);
  windshields.position.set(0, 1.32, -0.15);
  group.add(windshields);

  // Front push bumper & headlights
  const pushBar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.48, 0.18), bumperMat);
  pushBar.position.set(0, 0.62, 2.42);
  group.add(pushBar);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xfff4cc),
    emissiveIntensity: 1.4,
  });
  [-0.75, 0.75].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.08), headlightMat);
    hl.position.set(hx, 0.74, 2.36);
    group.add(hl);
    const tl = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.18, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 0.9 }),
    );
    tl.position.set(hx, 0.74, -2.36);
    group.add(tl);
  });

  // Roof siren lightbar (red left, blue right)
  const barMount = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 0.34), bumperMat);
  barMount.position.set(0, 1.66, -0.05);
  group.add(barMount);

  const redBarMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: new THREE.Color(0xff1e2d),
    emissiveIntensity: 0.4,
    roughness: 0.15,
  });
  const blueBarMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: new THREE.Color(0x2563eb),
    emissiveIntensity: 0.4,
    roughness: 0.15,
  });
  const redBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.3), redBarMat);
  redBeacon.position.set(-0.34, 1.76, -0.05);
  const blueBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.3), blueBarMat);
  blueBeacon.position.set(0.34, 1.76, -0.05);
  group.add(redBeacon, blueBeacon);

  // 4 wheels with hubcaps
  const wheels: THREE.Mesh[] = [];
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10);
  rimGeo.rotateZ(Math.PI / 2);

  [
    [-1.08, 1.45],
    [1.08, 1.45],
    [-1.08, -1.45],
    [1.08, -1.45],
  ].forEach(([wx, wz]) => {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.position.set(wx, 0.38, wz);
    wheel.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheel.add(rim);
    group.add(wheel);
    wheels.push(wheel);
  });

  return { group, redBarMat, blueBarMat, headlightMat, wheels };
}

/**
 * Stylized parked sedan for boulevard realism.
 */
export function createParkedCar(x: number, z: number, yaw: number, bodyHex: number): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = yaw;

  const paintMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.3, metalness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x162033, roughness: 0.12, metalness: 0.7 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.88 });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.66, 4.2), paintMat);
  hull.position.y = 0.64;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 2.05), paintMat);
  cabin.position.set(0, 1.22, -0.15);
  cabin.castShadow = true;
  group.add(cabin);

  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.42, 1.82), glassMat);
  glass.position.set(0, 1.22, -0.15);
  group.add(glass);

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  [
    [-0.98, 1.28],
    [0.98, 1.28],
    [-0.98, -1.28],
    [0.98, -1.28],
  ].forEach(([wx, wz]) => {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(wx, 0.35, wz);
    group.add(w);
  });

  return group;
}

/**
 * Central Civic Park Fountain & Clock Plaza centerpiece (grounded at y=0).
 */
export function createCivicParkPlaza(): { group: THREE.Group; waterMesh: THREE.Mesh } {
  const group = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.78, metalness: 0.08 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.72, metalness: 0.12 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x2f6b48, roughness: 0.9 });

  // Raised park lawn pad with border curb
  const curb = new THREE.Mesh(new THREE.BoxGeometry(24, 0.24, 24), darkStoneMat);
  curb.position.y = 0.12;
  curb.receiveShadow = true;
  group.add(curb);

  const lawn = new THREE.Mesh(new THREE.BoxGeometry(22.8, 0.26, 22.8), grassMat);
  lawn.position.y = 0.14;
  lawn.receiveShadow = true;
  group.add(lawn);

  // Cross walkways across the park
  const pathNS = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.29, 24.1), stoneMat);
  pathNS.position.y = 0.15;
  pathNS.receiveShadow = true;
  const pathEW = new THREE.Mesh(new THREE.BoxGeometry(24.1, 0.29, 4.2), stoneMat);
  pathEW.position.y = 0.15;
  pathEW.receiveShadow = true;
  group.add(pathNS, pathEW);

  // Central circular stone apron + tiered fountain
  const apron = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.8, 0.32, 24), stoneMat);
  apron.position.y = 0.16;
  apron.receiveShadow = true;
  group.add(apron);

  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.75, 16), darkStoneMat);
  basinOuter.position.y = 0.65;
  basinOuter.castShadow = true;
  group.add(basinOuter);

  const waterMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(3.05, 3.05, 0.12, 16),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.25,
    }),
  );
  waterMesh.position.y = 0.96;
  group.add(waterMesh);

  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 2.2, 12), stoneMat);
  pillar.position.y = 1.65;
  pillar.castShadow = true;
  group.add(pillar);

  const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 0.55, 0.45, 12), stoneMat);
  upperBowl.position.y = 2.65;
  upperBowl.castShadow = true;
  group.add(upperBowl);

  const finial = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.42, 0),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.85 }),
  );
  finial.position.y = 3.35;
  group.add(finial);

  return { group, waterMesh };
}

/**
 * Composite 4-part streetlamp with dynamically glowing lantern.
 */
export function createStreetLampGroup(
  x: number,
  z: number,
  armYaw: number,
): { group: THREE.Group; bulbMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = armYaw;

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e2533, roughness: 0.35, metalness: 0.8 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.72, 8), poleMat);
  base.position.y = 0.36;
  base.castShadow = true;
  group.add(base);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.6, 8), poleMat);
  pole.position.y = 3.2;
  pole.castShadow = true;
  group.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.35), poleMat);
  arm.position.set(0, 5.92, 0.56);
  group.add(arm);

  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d1,
    emissive: new THREE.Color(0xffb84d),
    emissiveIntensity: 0.18,
    roughness: 0.2,
  });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.54), bulbMat);
  lamp.position.set(0, 5.78, 1.12);
  group.add(lamp);

  return { group, bulbMat };
}

/**
 * Composite 4-part stylized urban tree.
 */
export function createTreeGroup(x: number, z: number, scale = 1): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.scale.setScalar(scale);

  const planter = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.36, 1.55),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 }),
  );
  planter.position.y = 0.18;
  planter.receiveShadow = true;
  group.add(planter);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.23, 2.3, 7),
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 }),
  );
  trunk.position.y = 1.3;
  trunk.castShadow = true;
  group.add(trunk);

  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x2d6b4b, roughness: 0.78 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x3b845d, roughness: 0.74 });

  const crownLower = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), leafMat1);
  crownLower.position.set(0, 2.95, 0);
  crownLower.scale.set(1.12, 0.85, 1.12);
  crownLower.castShadow = true;
  group.add(crownLower);

  const crownUpper = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 0), leafMat2);
  crownUpper.position.set(0.22, 3.78, -0.15);
  crownUpper.castShadow = true;
  group.add(crownUpper);

  return group;
}

/**
 * Composite 3-part park bench.
 */
export function createBenchGroup(x: number, z: number, rotY: number): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotY;

  const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x854d27, roughness: 0.75 });

  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.1, 0.64), woodMat);
  seat.position.y = 0.52;
  seat.castShadow = true;
  group.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.44, 0.08), woodMat);
  back.position.set(0, 0.83, -0.27);
  back.rotation.x = -0.15;
  back.castShadow = true;
  group.add(back);

  [-0.86, 0.86].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 0.58), metalMat);
    leg.position.set(lx, 0.26, 0);
    group.add(leg);
  });

  return group;
}
