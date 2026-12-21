import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DAY_END_MIN, DAY_START_MIN, RANDOM_SPAWN_POINTS, STORES } from '../data/worldData';
import { soundEngine } from '../engine/sound';
import type {
  CameraMode,
  GamePhase,
  MinimapSnapshot,
  ProximityTarget,
} from '../types/redflag';
import {
  createBenchGroup,
  createCharacterGroup,
  createCivicParkPlaza,
  createParkedCar,
  createPoliceCruiser,
  createStreetLampGroup,
  createTreeGroup,
  type CharacterRig,
  type PoliceCruiserRig,
} from './cityModels';
import {
  createAsphaltTexture,
  createContactShadowTexture,
  createSidewalkTexture,
} from './proceduralTextures';
import {
  createWalkableStore,
  type AabbCollider,
  type WalkableStoreInstance,
} from './storeInteriors';

interface NpcEntity {
  id: string;
  nameHint: string;
  rig: CharacterRig;
  waypoints: Array<{ x: number; z: number }>;
  waypointIdx: number;
  speed: number;
  walkPhase: number;
  picked: boolean;
  startledTimer: number;
  yaw: number;
}

interface CutsceneState {
  type: 'arresting' | 'kicked_out';
  store: WalkableStoreInstance;
  elapsed: number;
  duration: number;
  cuffPlayed: boolean;
  playerStart: THREE.Vector3;
  doorMid: THREE.Vector3;
  outsideSpot: THREE.Vector3;
  officerStart: THREE.Vector3;
  onComplete: () => void;
}

export interface CitySceneCallbacks {
  onProximityChange: (target: ProximityTarget) => void;
  onClockTick: (gameMinutes: number) => void;
  onDayEnd: () => void;
  onInteract: (target: ProximityTarget) => void;
  onToggleCameraShortcut: () => void;
  onToggleHudShortcut: () => void;
  onMinimapUpdate: (snapshot: MinimapSnapshot) => void;
}

export const POLICE_RESPONSE_RADIUS = 56;

// Reusable math objects (zero GC allocations inside render loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _skyColor = new THREE.Color();
const _sunColor = new THREE.Color();
const _hemiSky = new THREE.Color();
const _hemiGround = new THREE.Color();

const SKY_MORNING = new THREE.Color(0x9ec5e8);
const SKY_NOON = new THREE.Color(0x7fb8e8);
const SKY_DUSK = new THREE.Color(0xc97b58);
const SKY_NIGHT = new THREE.Color(0x0b1020);

const SUN_MORNING = new THREE.Color(0xffdfa6);
const SUN_NOON = new THREE.Color(0xfff7e8);
const SUN_DUSK = new THREE.Color(0xff8c42);
const SUN_NIGHT = new THREE.Color(0x4b6ba8);

const HEMI_DAY_SKY = new THREE.Color(0xbcdfff);
const HEMI_NIGHT_SKY = new THREE.Color(0x1f2d4f);
const HEMI_DAY_GND = new THREE.Color(0x3b404c);
const HEMI_NIGHT_GND = new THREE.Color(0x0b0e16);

const NPC_COAT_COLORS = [
  0x2c4a6b, 0x6b2c3e, 0x2f5e4e, 0x5c4b2c, 0x4b3869, 0x3b4856, 0x7c3f28, 0x26546b, 0x4c5f36, 0x6d3b5c,
];
const NPC_SHIRT_COLORS = [0xf1f5f9, 0xdbeafe, 0xfef3c7, 0xe2e8f0, 0xfce7f3];
const NPC_SKIN_COLORS = [0xf1c29b, 0xd89f74, 0x9c6744, 0x6f4730, 0xe8b48c];
const NPC_HAIR_COLORS = [0x1c1917, 0x451a03, 0x713f12, 0x334155, 0x292524];
const NPC_ARCHETYPES = [
  'Commuter',
  'Shopper',
  'Executive',
  'Engineer',
  'Analyst',
  'Traveler',
  'Architect',
  'Collector',
  'Designer',
  'Consultant',
];

const POLICE_PATROL_LOOP: Array<{ x: number; z: number }> = [
  { x: -24, z: -24 },
  { x: 24, z: -24 },
  { x: 24, z: 24 },
  { x: -24, z: 24 },
];

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class CityScene {
  private container: HTMLElement;
  private callbacks: CitySceneCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();

  // Dynamic lights & emissives
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private policeRedLight: THREE.PointLight;
  private policeBlueLight: THREE.PointLight;
  private streetLampMats: THREE.MeshStandardMaterial[] = [];

  // World entities
  private stores: WalkableStoreInstance[] = [];
  private staticColliders: AabbCollider[] = [];
  private playerRig: CharacterRig;
  private policeOfficerRig: CharacterRig;
  private policeCruiser: PoliceCruiserRig;
  private policeWaypointIdx = 1;
  private policeYaw = Math.PI / 2;
  private npcs: NpcEntity[] = [];

  // Player state
  private playerPos = new THREE.Vector3(-16, 0, -18);
  private playerYaw = 0;
  private cameraYaw = 0;
  private cameraPitch = 0.22;
  private walkPhase = 0;
  private stepAccum = 0;
  private insideStoreId: string | null = null;

  // Runtime state synced from React
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'third';
  private timeSpeed = 1;
  private gameMinutes = DAY_START_MIN;
  private lastReportedMinute = -1;
  private dayEndedSent = false;
  private cutscene: CutsceneState | null = null;

  // Input state
  private keys = new Set<string>();
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Proximity & minimap throttling
  private lastProximityKey = '';
  private currentProximity: ProximityTarget = {
    type: 'none',
    id: '',
    label: '',
    sublabel: '',
    distance: 999,
    canInteract: false,
  };
  private minimapAccum = 0;

  // Loop management
  private frameId = 0;
  private disposed = false;
  private titleOrbitAngle = 0;
  private arrestOrbitTime = 0;

  // Bound event listeners
  private handleResizeBound: () => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerUpBound: () => void;
  private handleContextLostBound: (e: Event) => void;

  constructor(container: HTMLElement, callbacks: CitySceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene + horizon fog + RoomEnvironment PBR reflections
    this.scene = new THREE.Scene();
    this.scene.background = SKY_MORNING.clone();
    this.scene.fog = new THREE.FogExp2(SKY_MORNING.getHex(), 0.0072);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.15,
      340,
    );

    // Lighting rig (warm sun key + cool hemisphere fill)
    this.hemiLight = new THREE.HemisphereLight(HEMI_DAY_SKY.getHex(), HEMI_DAY_GND.getHex(), 0.78);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(SUN_MORNING.getHex(), 1.65);
    this.sunLight.position.set(45, 62, 35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 68;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 190;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    // Police arrest strobe lights
    this.policeRedLight = new THREE.PointLight(0xff1e2d, 0, 32, 1.4);
    this.policeBlueLight = new THREE.PointLight(0x2563eb, 0, 32, 1.4);
    this.scene.add(this.policeRedLight, this.policeBlueLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const shadowTex = createContactShadowTexture();

    this.buildExpandedDowntown(maxAniso, shadowTex);

    // Player detailed rig
    this.playerRig = createCharacterGroup({
      role: 'player',
      coatColor: 0x1d2536,
      shirtColor: 0x0f172a,
      pantsColor: 0x111520,
      skinColor: 0xe6b58f,
      hasCap: true,
      shadowTex,
    });
    this.scene.add(this.playerRig.root);

    // Police officer rig (hidden until arrest animation triggers!)
    this.policeOfficerRig = createCharacterGroup({
      role: 'police',
      coatColor: 0x10203a,
      shirtColor: 0x1e3a5f,
      pantsColor: 0x0b1526,
      skinColor: 0xdca57c,
      shadowTex,
    });
    this.policeOfficerRig.root.visible = false;
    this.scene.add(this.policeOfficerRig.root);

    // Live patrolling Police Cruiser
    this.policeCruiser = createPoliceCruiser();
    this.policeCruiser.group.position.set(POLICE_PATROL_LOOP[0].x, 0, POLICE_PATROL_LOOP[0].z);
    this.scene.add(this.policeCruiser.group);

    this.spawnNpcs(shadowTex);
    this.spawnPlayerRandomly();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.handleResizeBound = this.onResize.bind(this);
    this.handleKeyDownBound = this.onKeyDown.bind(this);
    this.handleKeyUpBound = this.onKeyUp.bind(this);
    this.handlePointerDownBound = this.onPointerDown.bind(this);
    this.handlePointerMoveBound = this.onPointerMove.bind(this);
    this.handlePointerUpBound = this.onPointerUp.bind(this);
    this.handleContextLostBound = (e: Event) => e.preventDefault();

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDownBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound);
    window.addEventListener('pointerup', this.handlePointerUpBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);

    this.applyDayNightLighting(this.gameMinutes);
    this.clock.start();
    this.tick();
  }

  private buildExpandedDowntown(maxAniso: number, shadowTex: THREE.CanvasTexture): void {
    // Extended ground extending far beyond playable zone into horizon fog
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(460, 460),
      new THREE.MeshStandardMaterial({ color: 0x1d232d, roughness: 0.94 }),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.03;
    outerGround.receiveShadow = true;
    this.scene.add(outerGround);

    // Asphalt avenue grid bed (-66..+66)
    const asphaltTex = createAsphaltTexture(maxAniso);
    const roadPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(132, 132),
      new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.86, metalness: 0.04 }),
    );
    roadPlane.rotation.x = -Math.PI / 2;
    roadPlane.position.y = 0;
    roadPlane.receiveShadow = true;
    this.scene.add(roadPlane);

    // Sidewalk concrete promenades (y = 0.07)
    const sidewalkTex = createSidewalkTexture(maxAniso);
    const sidewalkMat = new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.82, metalness: 0.03 });
    const addSidewalk = (x: number, z: number, w: number, d: number) => {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), sidewalkMat);
      pad.position.set(x, 0.07, z);
      pad.receiveShadow = true;
      this.scene.add(pad);
    };

    // North, South, West, East store block sidewalks
    addSidewalk(0, -44, 122, 26);
    addSidewalk(0, 44, 122, 26);
    addSidewalk(-46, 0, 28, 66);
    addSidewalk(46, 0, 28, 66);

    // Central Civic Park Plaza & Fountain (-12..+12)
    const park = createCivicParkPlaza();
    this.scene.add(park.group);
    // Fountain stone basin collider so player walks around the water basin
    this.staticColliders.push({ minX: -3.9, maxX: 3.9, minZ: -3.9, maxZ: 3.9 });

    // Boulevard amber lane dividers & white crosswalks (+0.025 Y offset + polygonOffset)
    const stripeMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const amberLineMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    for (const laneZ of [-22, 22]) {
      for (let x = -56; x <= 56; x += 5) {
        if (Math.abs(x) > 16 && Math.abs(x) < 29) continue;
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.28), amberLineMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x, 0.025, laneZ);
        this.scene.add(dash);
      }
    }
    for (const laneX of [-22, 22]) {
      for (let z = -56; z <= 56; z += 5) {
        if (Math.abs(z) > 16 && Math.abs(z) < 29) continue;
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 2.5), amberLineMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(laneX, 0.025, z);
        this.scene.add(dash);
      }
    }

    const addCrosswalk = (cx: number, cz: number, horizontal: boolean) => {
      for (let i = -2; i <= 2; i++) {
        const bar = new THREE.Mesh(
          new THREE.PlaneGeometry(horizontal ? 3.8 : 0.72, horizontal ? 0.72 : 3.8),
          stripeMat,
        );
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(cx + (horizontal ? 0 : i * 1.3), 0.028, cz + (horizontal ? i * 1.3 : 0));
        this.scene.add(bar);
      }
    };
    addCrosswalk(0, -22, false);
    addCrosswalk(0, 22, false);
    addCrosswalk(-22, 0, true);
    addCrosswalk(22, 0, true);
    addCrosswalk(-38, -22, false);
    addCrosswalk(38, -22, false);
    addCrosswalk(-38, 22, false);
    addCrosswalk(38, 22, false);

    // Build all 10 WALKABLE stocked storefronts!
    for (const def of STORES) {
      const storeInst = createWalkableStore(def, maxAniso, shadowTex);
      this.scene.add(storeInst.group);
      this.scene.add(storeInst.security.root);
      this.stores.push(storeInst);
    }

    // Parked city cars along curbs for downtown scale
    const parkedCarSpecs: Array<[number, number, number, number]> = [
      [-18, -30.5, Math.PI / 2, 0x3b4d63],
      [18, -30.5, -Math.PI / 2, 0x6b2f35],
      [-18, 30.5, Math.PI / 2, 0x2f5446],
      [18, 30.5, -Math.PI / 2, 0x4b5563],
      [-31.2, 2, 0, 0x334155],
      [31.2, 2, Math.PI, 0x5c4732],
    ];
    for (const [cx, cz, yaw, color] of parkedCarSpecs) {
      this.scene.add(createParkedCar(cx, cz, yaw, color));
      const isEW = Math.abs(Math.sin(yaw)) > 0.5;
      this.staticColliders.push({
        minX: cx - (isEW ? 2.4 : 1.3),
        maxX: cx + (isEW ? 2.4 : 1.3),
        minZ: cz - (isEW ? 1.3 : 2.4),
        maxZ: cz + (isEW ? 1.3 : 2.4),
      });
    }

    // Streetlamps lining avenues and Civic Park
    const lampCoords: Array<[number, number, number]> = [
      [-32, -32, Math.PI * 0.25],
      [32, -32, -Math.PI * 0.25],
      [-32, 32, Math.PI * 0.75],
      [32, 32, -Math.PI * 0.75],
      [-14, -32, 0],
      [14, -32, 0],
      [-14, 32, Math.PI],
      [14, 32, Math.PI],
      [-32, -2, Math.PI / 2],
      [32, -2, -Math.PI / 2],
      [-11, -11, -Math.PI * 0.75],
      [11, -11, Math.PI * 0.75],
      [-11, 11, -Math.PI * 0.25],
      [11, 11, Math.PI * 0.25],
    ];
    for (const [lx, lz, yaw] of lampCoords) {
      const lamp = createStreetLampGroup(lx, lz, yaw);
      this.scene.add(lamp.group);
      this.streetLampMats.push(lamp.bulbMat);
    }

    // Urban trees & park benches
    const treeCoords: Array<[number, number, number]> = [
      [-7.5, -7.5, 1.05],
      [7.5, -7.5, 0.98],
      [-7.5, 7.5, 1.02],
      [7.5, 7.5, 0.95],
      [-23, -33, 1.0],
      [23, -33, 0.96],
      [-23, 33, 1.04],
      [23, 33, 0.94],
      [-34, -24, 0.92],
      [34, -24, 1.0],
      [-34, 28, 0.96],
      [34, 28, 1.05],
    ];
    for (const [tx, tz, sc] of treeCoords) {
      this.scene.add(createTreeGroup(tx, tz, sc));
    }

    const benchCoords: Array<[number, number, number]> = [
      [-5.2, 10.6, 0],
      [5.2, 10.6, 0],
      [-5.2, -10.6, Math.PI],
      [5.2, -10.6, Math.PI],
      [-10.6, -5.2, -Math.PI / 2],
      [10.6, 5.2, Math.PI / 2],
    ];
    for (const [bx, bz, ry] of benchCoords) {
      this.scene.add(createBenchGroup(bx, bz, ry));
    }

    // Distant instanced city skyline perimeter (blends smoothly into fog)
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.16 });
    const count = 64;
    const instancedTowers = new THREE.InstancedMesh(towerGeo, towerMat, count);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const dist = 84 + (i % 4) * 18;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const w = 11 + (i % 5) * 3.8;
      const d = 11 + ((i + 2) % 4) * 3.8;
      const h = 18 + ((i * 7) % 32);
      dummy.position.set(x, h / 2, z);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      instancedTowers.setMatrixAt(i, dummy.matrix);
      const shade = 0.74 + (i % 5) * 0.08;
      tint.setRGB(0.22 * shade, 0.28 * shade, 0.37 * shade);
      instancedTowers.setColorAt(i, tint);
    }
    instancedTowers.computeBoundingSphere();
    this.scene.add(instancedTowers);
  }

  private spawnNpcs(shadowTex: THREE.CanvasTexture): void {
    const loops: Array<Array<{ x: number; z: number }>> = [
      // Central Civic Park perimeter promenade
      [
        { x: -14, z: -14 },
        { x: 14, z: -14 },
        { x: 14, z: 14 },
        { x: -14, z: 14 },
      ],
      // Outer storefront promenade clockwise
      [
        { x: -34, z: -33.5 },
        { x: 34, z: -33.5 },
        { x: 34, z: 33.5 },
        { x: -34, z: 33.5 },
      ],
      // Outer storefront promenade counter-clockwise
      [
        { x: -35.2, z: -35 },
        { x: -35.2, z: 35 },
        { x: 35.2, z: 35 },
        { x: 35.2, z: -35 },
      ],
      // North boulevard shopping strip
      [
        { x: -46, z: -33.8 },
        { x: 46, z: -33.8 },
        { x: 46, z: -32.2 },
        { x: -46, z: -32.2 },
      ],
      // South boulevard shopping strip
      [
        { x: 46, z: 33.8 },
        { x: -46, z: 33.8 },
        { x: -46, z: 32.2 },
        { x: 46, z: 32.2 },
      ],
    ];

    for (let i = 0; i < 22; i++) {
      const loop = loops[i % loops.length];
      const startIdx = i % loop.length;
      const nextIdx = (startIdx + 1) % loop.length;
      const t = ((i * 0.29) % 0.84) + 0.08;
      const sx = THREE.MathUtils.lerp(loop[startIdx].x, loop[nextIdx].x, t);
      const sz = THREE.MathUtils.lerp(loop[startIdx].z, loop[nextIdx].z, t);

      const rig = createCharacterGroup({
        role: 'pedestrian',
        coatColor: NPC_COAT_COLORS[i % NPC_COAT_COLORS.length],
        shirtColor: NPC_SHIRT_COLORS[i % NPC_SHIRT_COLORS.length],
        pantsColor: i % 3 === 0 ? 0x1e293b : 0x262c38,
        skinColor: NPC_SKIN_COLORS[i % NPC_SKIN_COLORS.length],
        hairColor: NPC_HAIR_COLORS[i % NPC_HAIR_COLORS.length],
        hasBag: i % 2 === 0,
        hasGlasses: i % 4 === 1,
        hasCap: i % 5 === 2,
        shadowTex,
      });
      rig.root.position.set(sx, 0, sz);
      this.scene.add(rig.root);

      this.npcs.push({
        id: `npc-${i + 1}`,
        nameHint: NPC_ARCHETYPES[i % NPC_ARCHETYPES.length],
        rig,
        waypoints: loop,
        waypointIdx: nextIdx,
        speed: 2.1 + (i % 4) * 0.35,
        walkPhase: i * 0.9,
        picked: false,
        startledTimer: 0,
        yaw: 0,
      });
    }
  }

  public spawnPlayerRandomly(): string {
    const pick = RANDOM_SPAWN_POINTS[Math.floor(Math.random() * RANDOM_SPAWN_POINTS.length)];
    this.playerPos.set(pick.x, 0, pick.z);
    this.playerYaw = pick.yaw;
    this.cameraYaw = pick.yaw;
    this.cameraPitch = 0.22;
    this.insideStoreId = null;
    this.resetCharacterPose(this.playerRig);
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerYaw;
    return pick.label;
  }

  public resetRun(): string {
    this.gameMinutes = DAY_START_MIN;
    this.lastReportedMinute = -1;
    this.dayEndedSent = false;
    this.arrestOrbitTime = 0;
    this.cutscene = null;
    this.policeRedLight.intensity = 0;
    this.policeBlueLight.intensity = 0;
    this.policeOfficerRig.root.visible = false;
    this.resetCharacterPose(this.policeOfficerRig);

    // Reset police patrol cruiser onto a random patrol corner
    const pStart = Math.floor(Math.random() * POLICE_PATROL_LOOP.length);
    this.policeWaypointIdx = (pStart + 1) % POLICE_PATROL_LOOP.length;
    this.policeCruiser.group.position.set(POLICE_PATROL_LOOP[pStart].x, 0, POLICE_PATROL_LOOP[pStart].z);

    for (const s of this.stores) {
      s.banned = false;
      s.bannedOverlayMat.opacity = 0;
      s.security.root.position.copy(s.securityHomeWorld);
      s.security.root.rotation.y = s.securityHomeYaw;
      this.resetCharacterPose(s.security);
      this.resetCharacterPose(s.cashier);
    }

    for (const npc of this.npcs) {
      npc.picked = false;
      npc.startledTimer = 0;
    }

    const label = this.spawnPlayerRandomly();
    this.applyDayNightLighting(this.gameMinutes);
    return label;
  }

  private resetCharacterPose(rig: CharacterRig): void {
    rig.leftLeg.rotation.set(0, 0, 0);
    rig.rightLeg.rotation.set(0, 0, 0);
    rig.leftArm.rotation.set(0, 0, 0);
    rig.rightArm.rotation.set(0, 0, 0);
    rig.bodyGroup.rotation.set(0, 0, 0);
    rig.bodyGroup.position.set(0, 0, 0);
  }

  /**
   * Returns current distance from the live patrolling Police Cruiser to a specific store.
   */
  public getPoliceDistanceToStore(storeId: string): number {
    const store = this.stores.find((s) => s.def.id === storeId);
    if (!store) return 999;
    return Math.hypot(
      this.policeCruiser.group.position.x - store.doorWorldPos.x,
      this.policeCruiser.group.position.z - store.doorWorldPos.z,
    );
  }

  /**
   * Plays the full 3D "Getting Arrested" animation: police cruiser pulls up outside with sirens,
   * officer sprints in through sliding doors, player puts hands up and gets cuffed!
   */
  public startArrestAnimation(storeId: string, onComplete: () => void): void {
    const store = this.stores.find((s) => s.def.id === storeId) ?? this.stores[0];
    this.keys.clear();
    this.isDraggingLook = false;
    this.playerRig.root.visible = true;

    // Pull Police Cruiser onto the street right outside the store entrance
    const cruiserSpot = store.doorWorldPos.clone().addScaledVector(store.outwardNormal, 9.5);
    this.policeCruiser.group.position.set(cruiserSpot.x, 0, cruiserSpot.z);
    // Park cruiser sideways dramatically in front of the store
    this.policeCruiser.group.rotation.y = Math.atan2(store.outwardNormal.z, -store.outwardNormal.x);

    const officerStart = store.doorWorldPos.clone().addScaledVector(store.outwardNormal, 5.5);
    this.policeOfficerRig.root.position.set(officerStart.x, 0.14, officerStart.z);
    this.policeOfficerRig.root.visible = true;
    this.resetCharacterPose(this.policeOfficerRig);

    this.cutscene = {
      type: 'arresting',
      store,
      elapsed: 0,
      duration: 3.6,
      cuffPlayed: false,
      playerStart: this.playerPos.clone(),
      doorMid: store.doorWorldPos.clone(),
      outsideSpot: store.doorWorldPos.clone().addScaledVector(store.outwardNormal, 5.2),
      officerStart,
      onComplete,
    };
  }

  /**
   * Plays the full 3D "Getting Kicked Out of the Store" animation when police are unavailable:
   * store security guard marches out, shoves player out through the sliding doors onto the sidewalk,
   * and locks/bans the store for the rest of the day!
   */
  public startKickOutAnimation(storeId: string, onComplete: () => void): void {
    const store = this.stores.find((s) => s.def.id === storeId) ?? this.stores[0];
    this.keys.clear();
    this.isDraggingLook = false;
    this.playerRig.root.visible = true;

    const outsideSpot = store.doorWorldPos.clone().addScaledVector(store.outwardNormal, 5.6);
    this.cutscene = {
      type: 'kicked_out',
      store,
      elapsed: 0,
      duration: 3.1,
      cuffPlayed: false,
      playerStart: this.playerPos.clone(),
      doorMid: store.doorWorldPos.clone(),
      outsideSpot,
      officerStart: store.security.root.position.clone(),
      onComplete,
    };
  }

  public markNpcPicked(npcId: string): void {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (npc) {
      npc.picked = true;
      if (npc.rig.stealthMat) npc.rig.stealthMat.opacity = 0;
    }
  }

  public markNpcStartled(npcId: string): void {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (npc) {
      npc.startledTimer = 9;
      npc.yaw = Math.atan2(
        this.playerPos.x - npc.rig.root.position.x,
        this.playerPos.z - npc.rig.root.position.z,
      );
    }
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (phase !== 'playing') {
      this.keys.clear();
      this.isDraggingLook = false;
    }
    if (phase !== 'arrested' && phase !== 'arresting') {
      this.policeRedLight.intensity = 0;
      this.policeBlueLight.intensity = 0;
    }
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (this.phase === 'playing') {
      this.playerRig.root.visible = mode === 'third';
    }
  }

  public setTimeSpeed(speed: number): void {
    this.timeSpeed = speed;
  }

  public getGameMinutes(): number {
    return this.gameMinutes;
  }

  private onResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private onKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'KeyV' && this.phase === 'playing') {
      this.callbacks.onToggleCameraShortcut();
      return;
    }
    if (e.code === 'KeyH' && this.phase === 'playing') {
      this.callbacks.onToggleHudShortcut();
      return;
    }
    if (e.code === 'KeyE' && this.phase === 'playing') {
      if (this.currentProximity.canInteract && this.currentProximity.type !== 'none') {
        this.callbacks.onInteract(this.currentProximity);
      }
      return;
    }
    if (this.phase === 'playing') {
      this.keys.add(e.code);
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onPointerDown(e: PointerEvent): void {
    if (this.phase !== 'playing') return;
    if (e.button === 0 || e.button === 2) {
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.isDraggingLook || this.phase !== 'playing') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sens = 0.0042;
    this.cameraYaw -= dx * sens;
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + dy * sens,
      this.cameraMode === 'first' ? -0.65 : 0.04,
      this.cameraMode === 'first' ? 0.65 : 0.8,
    );
  }

  private onPointerUp(): void {
    this.isDraggingLook = false;
  }

  private applyDayNightLighting(gameMinutes: number): void {
    const hour = ((gameMinutes / 60) % 24 + 24) % 24;

    let daylight = 0;
    if (hour >= 6 && hour <= 18) {
      daylight = Math.sin(((hour - 6) / 12) * Math.PI);
    }

    const duskFactor =
      hour >= 16.5 && hour <= 21
        ? Math.sin(((hour - 16.5) / 4.5) * Math.PI)
        : hour >= 5.5 && hour <= 8.5
          ? Math.sin(((hour - 5.5) / 3.0) * Math.PI) * 0.55
          : 0;

    if (daylight > 0.35) {
      _skyColor.copy(SKY_MORNING).lerp(SKY_NOON, Math.min(1, (daylight - 0.35) / 0.65));
    } else {
      _skyColor.copy(SKY_NIGHT).lerp(SKY_MORNING, daylight / 0.35);
    }
    if (duskFactor > 0) {
      _skyColor.lerp(SKY_DUSK, duskFactor * 0.65);
    }

    (this.scene.background as THREE.Color).copy(_skyColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(_skyColor);
      this.scene.fog.density = THREE.MathUtils.lerp(0.0105, 0.0062, daylight);
    }

    const sunAngle = ((hour - 6) / 12) * Math.PI;
    const sunHeight = Math.max(12, Math.sin(sunAngle) * 68);
    this.sunLight.position.set(Math.cos(sunAngle) * 62, sunHeight, 34);

    if (daylight > 0.15) {
      _sunColor.copy(SUN_MORNING).lerp(SUN_NOON, daylight);
      if (duskFactor > 0) _sunColor.lerp(SUN_DUSK, duskFactor * 0.8);
      this.sunLight.color.copy(_sunColor);
      this.sunLight.intensity = THREE.MathUtils.lerp(0.55, 1.82, daylight);
    } else {
      this.sunLight.color.copy(SUN_NIGHT);
      this.sunLight.intensity = 0.58;
    }

    _hemiSky.copy(HEMI_NIGHT_SKY).lerp(HEMI_DAY_SKY, daylight);
    _hemiGround.copy(HEMI_NIGHT_GND).lerp(HEMI_DAY_GND, daylight);
    this.hemiLight.color.copy(_hemiSky);
    this.hemiLight.groundColor.copy(_hemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.55, 0.9, daylight);

    const nightGlow = 1 - Math.min(1, daylight * 1.6);
    for (const mat of this.streetLampMats) {
      mat.emissiveIntensity = 0.18 + nightGlow * 2.1;
    }
    for (const s of this.stores) {
      s.signMat.emissiveIntensity = 0.45 + nightGlow * 0.7;
      s.ceilingLightMat.emissiveIntensity = 1.15 + nightGlow * 0.85;
    }
  }

  private resolveCollisions(nx: number, nz: number): { x: number; z: number } {
    const bound = 59.5;
    let x = THREE.MathUtils.clamp(nx, -bound, bound);
    let z = THREE.MathUtils.clamp(nz, -bound, bound);
    const radius = 0.42;

    const pushOut = (c: AabbCollider) => {
      const minX = c.minX - radius;
      const maxX = c.maxX + radius;
      const minZ = c.minZ - radius;
      const maxZ = c.maxZ + radius;
      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dxL = Math.abs(x - minX);
        const dxR = Math.abs(maxX - x);
        const dzT = Math.abs(z - minZ);
        const dzB = Math.abs(maxZ - z);
        const m = Math.min(dxL, dxR, dzT, dzB);
        if (m === dxL) x = minX;
        else if (m === dxR) x = maxX;
        else if (m === dzT) z = minZ;
        else z = maxZ;
      }
    };

    for (const c of this.staticColliders) pushOut(c);
    for (const s of this.stores) {
      for (const c of s.colliders) {
        if (c.storeDoorId && !s.banned) continue; // Open doorway unless player is banned from this store
        pushOut(c);
      }
    }
    return { x, z };
  }

  private updatePlayer(dt: number): void {
    if (this.keys.has('ArrowLeft')) this.cameraYaw += dt * 2.15;
    if (this.keys.has('ArrowRight')) this.cameraYaw -= dt * 2.15;

    let moveForward = 0;
    let moveRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveForward -= 1;
    if (this.keys.has('KeyD')) moveRight += 1;
    if (this.keys.has('KeyA')) moveRight -= 1;

    const moving = moveForward !== 0 || moveRight !== 0;
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = sprinting ? 10.2 : 6.6;

    if (moving) {
      const sinY = Math.sin(this.cameraYaw);
      const cosY = Math.cos(this.cameraYaw);
      const fx = -sinY;
      const fz = -cosY;
      const rx = cosY;
      const rz = -sinY;

      let vx = fx * moveForward + rx * moveRight;
      let vz = fz * moveForward + rz * moveRight;
      const len = Math.hypot(vx, vz) || 1;
      vx /= len;
      vz /= len;

      const resolved = this.resolveCollisions(
        this.playerPos.x + vx * speed * dt,
        this.playerPos.z + vz * speed * dt,
      );
      this.playerPos.x = resolved.x;
      this.playerPos.z = resolved.z;

      const targetYaw = Math.atan2(vx, vz);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 12);

      const cycleSpeed = sprinting ? 14 : 9.6;
      this.walkPhase += dt * cycleSpeed;
      const swing = Math.sin(this.walkPhase) * (sprinting ? 0.68 : 0.48);
      this.playerRig.leftLeg.rotation.x = swing;
      this.playerRig.rightLeg.rotation.x = -swing;
      this.playerRig.leftArm.rotation.x = -swing * 0.8;
      this.playerRig.rightArm.rotation.x = swing * 0.8;

      this.stepAccum += dt * (sprinting ? 3.2 : 2.2);
      if (this.stepAccum >= 1) {
        this.stepAccum = 0;
        soundEngine.playFootstep(sprinting);
      }
    } else {
      const damp = 1 - Math.exp(-10 * dt);
      this.playerRig.leftLeg.rotation.x *= 1 - damp;
      this.playerRig.rightLeg.rotation.x *= 1 - damp;
      this.playerRig.leftArm.rotation.x *= 1 - damp;
      this.playerRig.rightArm.rotation.x *= 1 - damp;
    }

    // Detect if player walked inside any store
    let currentStore: string | null = null;
    for (const s of this.stores) {
      const b = s.interiorBounds;
      if (
        this.playerPos.x >= b.minX &&
        this.playerPos.x <= b.maxX &&
        this.playerPos.z >= b.minZ &&
        this.playerPos.z <= b.maxZ
      ) {
        currentStore = s.def.id;
        break;
      }
    }
    if (currentStore && currentStore !== this.insideStoreId) {
      soundEngine.playDoorChime();
    }
    this.insideStoreId = currentStore;

    // Slight Y elevation when standing on sidewalk/store floor
    const floorY = currentStore ? 0.18 : 0.02;
    this.playerPos.y = THREE.MathUtils.lerp(this.playerPos.y, floorY, Math.min(1, dt * 12));
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerYaw;
  }

  private updateSlidingDoors(dt: number): void {
    const damp = 1 - Math.exp(-8 * dt);
    for (const s of this.stores) {
      const distToDoor = Math.hypot(
        this.playerPos.x - s.doorWorldPos.x,
        this.playerPos.z - s.doorWorldPos.z,
      );
      const cutsceneOpen =
        this.cutscene !== null &&
        this.cutscene.store.def.id === s.def.id &&
        (this.cutscene.type === 'arresting' || this.cutscene.elapsed < 2.35);

      const shouldOpen = (!s.banned && distToDoor < 4.8) || cutsceneOpen;
      const targetOpen = shouldOpen ? 1 : 0;
      s.doorOpenAmount = THREE.MathUtils.lerp(s.doorOpenAmount, targetOpen, damp);

      const closedHalf = 0.93;
      const slideShift = s.doorOpenAmount * 1.65;
      s.leftDoor.position.x = -closedHalf - slideShift;
      s.rightDoor.position.x = closedHalf + slideShift;
    }
  }

  private updatePoliceCruiser(dt: number): void {
    const isEmergency = this.phase === 'arresting' || this.phase === 'arrested';
    const t = this.clock.elapsedTime;

    if (isEmergency) {
      const flash = Math.sin(t * 18) > 0;
      this.policeCruiser.redBarMat.emissiveIntensity = flash ? 3.5 : 0.25;
      this.policeCruiser.blueBarMat.emissiveIntensity = flash ? 0.25 : 3.5;
      return;
    }

    // Subtle patrol strobe pulse while cruising avenues
    const patrolFlash = Math.sin(t * 5) > 0;
    this.policeCruiser.redBarMat.emissiveIntensity = patrolFlash ? 1.1 : 0.35;
    this.policeCruiser.blueBarMat.emissiveIntensity = patrolFlash ? 0.35 : 1.1;

    if (this.phase !== 'playing' && this.phase !== 'title') return;

    const target = POLICE_PATROL_LOOP[this.policeWaypointIdx];
    const dx = target.x - this.policeCruiser.group.position.x;
    const dz = target.z - this.policeCruiser.group.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 1.2) {
      this.policeWaypointIdx = (this.policeWaypointIdx + 1) % POLICE_PATROL_LOOP.length;
    } else {
      const speed = 11.5;
      this.policeCruiser.group.position.x += (dx / dist) * speed * dt;
      this.policeCruiser.group.position.z += (dz / dist) * speed * dt;

      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - this.policeYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.policeYaw += diff * Math.min(1, dt * 6);
      this.policeCruiser.group.rotation.y = this.policeYaw;

      for (const w of this.policeCruiser.wheels) {
        w.rotation.x += dt * 16;
      }
    }
  }

  private updateCutscene(dt: number): void {
    const cs = this.cutscene;
    if (!cs) return;
    cs.elapsed += dt;
    const t = cs.elapsed;

    if (cs.type === 'arresting') {
      // Flashing police red/blue lights flooding the store interior!
      const flash = Math.sin(t * 18) > 0;
      this.policeRedLight.position.set(this.playerPos.x - 2.2, 3.0, this.playerPos.z + 1.8);
      this.policeBlueLight.position.set(this.playerPos.x + 2.2, 3.0, this.playerPos.z - 1.8);
      this.policeRedLight.intensity = flash ? 14 : 0.6;
      this.policeBlueLight.intensity = flash ? 0.6 : 14;

      // Cashier throws hands up in alarm behind the register
      cs.store.cashier.leftArm.rotation.x = -2.45;
      cs.store.cashier.rightArm.rotation.x = -2.45;

      // Officer sprints in through sliding doors toward player (0 -> 1.45s)
      const approachP = THREE.MathUtils.clamp(t / 1.45, 0, 1);
      const stopPos = cs.playerStart.clone().addScaledVector(cs.store.outwardNormal, 1.05);
      this.policeOfficerRig.root.position.lerpVectors(cs.officerStart, stopPos, approachP);
      this.policeOfficerRig.root.position.y = 0.18;
      this.policeOfficerRig.root.rotation.y = Math.atan2(
        cs.playerStart.x - this.policeOfficerRig.root.position.x,
        cs.playerStart.z - this.policeOfficerRig.root.position.z,
      );

      if (approachP < 1) {
        const swing = Math.sin(t * 16) * 0.72;
        this.policeOfficerRig.leftLeg.rotation.x = swing;
        this.policeOfficerRig.rightLeg.rotation.x = -swing;
        this.policeOfficerRig.leftArm.rotation.x = -swing * 0.8;
        this.policeOfficerRig.rightArm.rotation.x = swing * 0.8;

        // Player turns toward approaching officer and throws hands up in surrender!
        const surr = THREE.MathUtils.clamp(t / 0.6, 0, 1);
        this.playerRig.leftArm.rotation.x = -2.85 * surr;
        this.playerRig.rightArm.rotation.x = -2.85 * surr;
        this.playerRig.root.rotation.y = Math.atan2(
          this.policeOfficerRig.root.position.x - cs.playerStart.x,
          this.policeOfficerRig.root.position.z - cs.playerStart.z,
        );
      } else {
        // Officer cuffs player!
        this.policeOfficerRig.leftLeg.rotation.x = 0;
        this.policeOfficerRig.rightLeg.rotation.x = 0;
        this.policeOfficerRig.leftArm.rotation.x = -1.25;
        this.policeOfficerRig.rightArm.rotation.x = -1.25;

        if (!cs.cuffPlayed && t >= 1.6) {
          cs.cuffPlayed = true;
          soundEngine.playHandcuffs();
        }

        // Player turns away and hands drop cuffed behind back
        const cuffP = THREE.MathUtils.clamp((t - 1.45) / 0.55, 0, 1);
        this.playerRig.leftArm.rotation.x = THREE.MathUtils.lerp(-2.85, 0.78, cuffP);
        this.playerRig.rightArm.rotation.x = THREE.MathUtils.lerp(-2.85, 0.78, cuffP);
        this.playerRig.leftArm.rotation.z = 0.35 * cuffP;
        this.playerRig.rightArm.rotation.z = -0.35 * cuffP;
        this.playerRig.bodyGroup.rotation.x = 0.14 * cuffP; // Bowed head
      }

      // Dramatic circling interior camera watching the arrest
      const camA = Math.atan2(cs.store.outwardNormal.x, cs.store.outwardNormal.z) + (t - 1.2) * 0.45;
      _camTarget.set(
        cs.playerStart.x + Math.sin(camA) * 4.2,
        2.35,
        cs.playerStart.z + Math.cos(camA) * 4.2,
      );
      this.camera.position.lerp(_camTarget, Math.min(1, dt * 6));
      this.camera.lookAt(cs.playerStart.x, 1.35, cs.playerStart.z);
    } else {
      // KICKED OUT OF THE STORE ANIMATION (when police are unavailable)
      const sec = cs.store.security;

      if (t < 0.95) {
        // Security guard storms over from counter waving arm toward exit
        const p = THREE.MathUtils.clamp(t / 0.95, 0, 1);
        const confrontPos = cs.playerStart.clone().addScaledVector(cs.store.outwardNormal, -1.15);
        sec.root.position.lerpVectors(cs.officerStart, confrontPos, p);
        sec.root.position.y = 0.18;
        sec.root.rotation.y = Math.atan2(
          cs.playerStart.x - sec.root.position.x,
          cs.playerStart.z - sec.root.position.z,
        );
        const swing = Math.sin(t * 14) * 0.6;
        sec.leftLeg.rotation.x = swing;
        sec.rightLeg.rotation.x = -swing;
        sec.rightArm.rotation.x = -1.75 + Math.sin(t * 16) * 0.25; // Pointing angrily out!
        this.playerRig.root.rotation.y = sec.root.rotation.y + Math.PI;
      } else if (t < 2.25) {
        // Security shoves player straight out the sliding doors onto the sidewalk!
        const p = THREE.MathUtils.clamp((t - 0.95) / 1.3, 0, 1);
        const eased = 1 - Math.pow(1 - p, 2);
        this.playerPos.lerpVectors(cs.playerStart, cs.outsideSpot, eased);
        // Stumble bounce as tossed onto the curb
        const stumbleHop = p > 0.65 ? Math.sin(((p - 0.65) / 0.35) * Math.PI) * 0.32 : 0;
        this.playerPos.y = (p < 0.5 ? 0.18 : 0.04) + stumbleHop;
        this.playerRig.root.position.copy(this.playerPos);
        this.playerRig.bodyGroup.rotation.x = p > 0.6 && p < 0.95 ? -0.26 : 0;
        this.playerRig.leftArm.rotation.x = -1.2;
        this.playerRig.rightArm.rotation.x = -1.2;
        const backLegs = Math.sin(t * 15) * 0.55;
        this.playerRig.leftLeg.rotation.x = backLegs;
        this.playerRig.rightLeg.rotation.x = -backLegs;

        // Security marches right behind to the doorway pushing arms forward
        const secStop = cs.doorMid.clone().addScaledVector(cs.store.outwardNormal, 0.4);
        sec.root.position.lerpVectors(
          cs.playerStart.clone().addScaledVector(cs.store.outwardNormal, -1.15),
          secStop,
          Math.min(1, p * 1.15),
        );
        sec.root.rotation.y = Math.atan2(cs.store.outwardNormal.x, cs.store.outwardNormal.z);
        sec.leftArm.rotation.x = -1.5;
        sec.rightArm.rotation.x = -1.5;
      } else {
        // Store slams sliding doors shut + activates red BANNED lock bar
        cs.store.banned = true;
        cs.store.bannedOverlayMat.opacity = 0.28;
        this.resetCharacterPose(this.playerRig);
        this.playerPos.copy(cs.outsideSpot);
        this.playerPos.y = 0.02;
        this.playerRig.root.position.copy(this.playerPos);
        this.insideStoreId = null;

        // Security returns smoothly back inside
        const retP = THREE.MathUtils.clamp((t - 2.25) / 0.85, 0, 1);
        sec.root.position.lerp(cs.store.securityHomeWorld, retP);
        sec.root.rotation.y = cs.store.securityHomeYaw;
        this.resetCharacterPose(sec);
      }

      // Exterior-side cinematic angle watching player get tossed out the glass doors
      const sideRight = new THREE.Vector3(-cs.store.outwardNormal.z, 0, cs.store.outwardNormal.x);
      _camTarget
        .copy(cs.doorMid)
        .addScaledVector(cs.store.outwardNormal, 7.6)
        .addScaledVector(sideRight, 3.8);
      _camTarget.y = 2.9;
      this.camera.position.lerp(_camTarget, Math.min(1, dt * 6));
      this.camera.lookAt(this.playerPos.x, 1.25, this.playerPos.z);
    }

    if (t >= cs.duration) {
      const cb = cs.onComplete;
      this.cutscene = null;
      if (cs.type === 'kicked_out') {
        this.cameraYaw = Math.atan2(cs.store.outwardNormal.x, cs.store.outwardNormal.z);
        this.playerRig.root.visible = this.cameraMode === 'third';
      }
      cb();
    }
  }

  private updateNpcs(dt: number): void {
    const animateNpcs = this.phase === 'playing' || this.phase === 'title';

    for (const npc of this.npcs) {
      if (npc.startledTimer > 0) {
        npc.startledTimer = Math.max(0, npc.startledTimer - dt);
      }

      if (animateNpcs) {
        const target = npc.waypoints[npc.waypointIdx];
        const dx = target.x - npc.rig.root.position.x;
        const dz = target.z - npc.rig.root.position.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.8) {
          npc.waypointIdx = (npc.waypointIdx + 1) % npc.waypoints.length;
        } else {
          const curSpeed = npc.startledTimer > 0 ? npc.speed * 1.9 : npc.speed;
          const vx = (dx / dist) * curSpeed;
          const vz = (dz / dist) * curSpeed;
          npc.rig.root.position.x += vx * dt;
          npc.rig.root.position.z += vz * dt;

          const desiredYaw = Math.atan2(vx, vz);
          let diff = desiredYaw - npc.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          npc.yaw += diff * Math.min(1, dt * 8);
          npc.rig.root.rotation.y = npc.yaw;

          npc.walkPhase += dt * (npc.startledTimer > 0 ? 13 : 6.8);
          const swing = Math.sin(npc.walkPhase) * 0.45;
          npc.rig.leftLeg.rotation.x = swing;
          npc.rig.rightLeg.rotation.x = -swing;
          npc.rig.leftArm.rotation.x = -swing * 0.7;
          npc.rig.rightArm.rotation.x = swing * 0.7;
        }
      }

      if (npc.rig.stealthMat) {
        if (this.phase === 'playing' && !this.insideStoreId && !npc.picked && npc.startledTimer <= 0) {
          const d = Math.hypot(
            this.playerPos.x - npc.rig.root.position.x,
            this.playerPos.z - npc.rig.root.position.z,
          );
          npc.rig.stealthMat.opacity = d < 7.0 ? THREE.MathUtils.clamp((7.0 - d) / 4.8, 0, 0.34) : 0;
        } else {
          npc.rig.stealthMat.opacity = 0;
        }
      }
    }
  }

  private updateProximity(): void {
    if (this.phase !== 'playing') {
      if (this.lastProximityKey !== 'none') {
        this.lastProximityKey = 'none';
        this.currentProximity = {
          type: 'none',
          id: '',
          label: '',
          sublabel: '',
          distance: 999,
          canInteract: false,
        };
        this.callbacks.onProximityChange(this.currentProximity);
      }
      return;
    }

    let best: ProximityTarget = {
      type: 'none',
      id: '',
      label: '',
      sublabel: '',
      distance: 999,
      canInteract: false,
    };

    // 1. If inside a walkable store: check Checkout Counter & Stocked Shelf Hotspots!
    if (this.insideStoreId) {
      const store = this.stores.find((s) => s.def.id === this.insideStoreId);
      if (store) {
        const distCheckout = Math.hypot(
          this.playerPos.x - store.checkoutWorldPos.x,
          this.playerPos.z - store.checkoutWorldPos.z,
        );
        if (distCheckout < 3.4) {
          best = {
            type: 'checkout',
            id: `${store.def.id}-checkout`,
            storeId: store.def.id,
            label: `Checkout at ${store.def.displayName}`,
            sublabel: `${store.def.category} · Press E to swipe card at register`,
            distance: distCheckout,
            canInteract: true,
          };
        }

        // Check nearby stocked shelves/display tables inside this store
        for (const shelf of store.shelfHotspots) {
          const d = Math.hypot(
            this.playerPos.x - shelf.worldPos.x,
            this.playerPos.z - shelf.worldPos.z,
          );
          if (d < 2.4 && d < best.distance) {
            best = {
              type: 'shelf',
              id: shelf.id,
              storeId: store.def.id,
              itemId: shelf.itemId,
              label: `Buy ${shelf.itemName} ($${shelf.price.toLocaleString()})`,
              sublabel: `Display shelf · Press E to take to POS checkout`,
              distance: d,
              canInteract: true,
            };
          }
        }
      }
    } else {
      // 2. Outside: check banned store doors & nearby pedestrians to pickpocket
      for (const s of this.stores) {
        if (!s.banned) continue;
        const d = Math.hypot(
          this.playerPos.x - s.doorWorldPos.x,
          this.playerPos.z - s.doorWorldPos.z,
        );
        if (d < 3.6 && d < best.distance) {
          best = {
            type: 'banned_store',
            id: s.def.id,
            storeId: s.def.id,
            label: `Banned from ${s.def.displayName}`,
            sublabel: 'Security locked the doors after your rejected swipe',
            distance: d,
            canInteract: false,
          };
        }
      }

      for (const npc of this.npcs) {
        if (npc.picked) continue;
        const dx = this.playerPos.x - npc.rig.root.position.x;
        const dz = this.playerPos.z - npc.rig.root.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 3.2 && dist < best.distance) {
          if (npc.startledTimer > 0) {
            best = {
              type: 'npc',
              id: npc.id,
              label: `${npc.nameHint} is alert`,
              sublabel: 'Wait or find another pedestrian',
              distance: dist,
              canInteract: false,
              reason: 'Alert',
            };
            continue;
          }
          const fwdX = Math.sin(npc.yaw);
          const fwdZ = Math.cos(npc.yaw);
          const dot = (fwdX * dx + fwdZ * dz) / Math.max(0.001, dist);
          const isBehind = dot < 0.25;

          best = {
            type: 'npc',
            id: npc.id,
            label: isBehind ? `Pickpocket ${npc.nameHint}` : `${npc.nameHint} sees you`,
            sublabel: isBehind
              ? 'Behind target · Press E for stealth check'
              : 'Circle behind their back to lift their card',
            distance: dist,
            canInteract: isBehind,
            reason: isBehind ? undefined : 'In sight',
          };
        }
      }
    }

    const key = `${best.type}|${best.id}|${best.canInteract}|${best.label}`;
    if (key !== this.lastProximityKey) {
      this.lastProximityKey = key;
      this.currentProximity = best;
      this.callbacks.onProximityChange(best);
    }
  }

  private updateCamera(dt: number): void {
    if (this.cutscene) return;

    if (this.phase === 'title') {
      this.titleOrbitAngle += dt * 0.12;
      const radius = 56;
      this.camera.position.set(
        Math.cos(this.titleOrbitAngle) * radius,
        26,
        Math.sin(this.titleOrbitAngle) * radius,
      );
      this.camera.lookAt(0, 4, 0);
      return;
    }

    if (this.phase === 'arrested') {
      this.arrestOrbitTime += dt;
      const orbitA = this.cameraYaw + this.arrestOrbitTime * 0.55;
      const r = this.insideStoreId ? 4.1 : 7.0;
      _camTarget.set(
        this.playerPos.x + Math.sin(orbitA) * r,
        this.playerPos.y + (this.insideStoreId ? 2.4 : 3.6),
        this.playerPos.z + Math.cos(orbitA) * r,
      );
      this.camera.position.lerp(_camTarget, 1 - Math.exp(-5 * dt));
      this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.25, this.playerPos.z);

      const flash = Math.sin(this.arrestOrbitTime * 16) > 0;
      this.policeRedLight.position.set(this.playerPos.x - 2.4, 3.0, this.playerPos.z + 1.8);
      this.policeBlueLight.position.set(this.playerPos.x + 2.4, 3.0, this.playerPos.z - 1.8);
      this.policeRedLight.intensity = flash ? 14 : 0.6;
      this.policeBlueLight.intensity = flash ? 0.6 : 14;
      return;
    }

    const damp = 1 - Math.exp(-12 * dt);

    if (this.cameraMode === 'first') {
      this.playerRig.root.visible = false;
      const bob = this.keys.size > 0 ? Math.sin(this.walkPhase) * 0.045 : 0;
      _camTarget.set(this.playerPos.x, this.playerPos.y + 1.7 + bob, this.playerPos.z);
      this.camera.position.lerp(_camTarget, Math.min(1, damp * 1.45));

      const lookDist = 10;
      _camLookTarget.set(
        this.camera.position.x - Math.sin(this.cameraYaw) * Math.cos(this.cameraPitch) * lookDist,
        this.camera.position.y - Math.sin(this.cameraPitch) * lookDist,
        this.camera.position.z - Math.cos(this.cameraYaw) * Math.cos(this.cameraPitch) * lookDist,
      );
      this.camera.lookAt(_camLookTarget);
    } else {
      this.playerRig.root.visible = true;
      // Pull camera slightly tighter & lower when inside a walkable store so it never clips roof/walls
      const indoors = this.insideStoreId !== null;
      const dist = indoors ? 3.7 : 6.4;
      const clampedPitch = indoors ? Math.min(this.cameraPitch, 0.34) : this.cameraPitch;
      const height = (indoors ? 1.95 : 2.65) + Math.sin(clampedPitch) * (indoors ? 2.1 : 4.2);
      const horiz = Math.cos(clampedPitch) * dist;

      _vecA.set(
        this.playerPos.x + Math.sin(this.cameraYaw) * horiz,
        this.playerPos.y + height,
        this.playerPos.z + Math.cos(this.cameraYaw) * horiz,
      );
      this.camera.position.lerp(_vecA, damp);

      _vecB.set(
        this.playerPos.x - Math.sin(this.cameraYaw) * (indoors ? 1.6 : 2.3),
        this.playerPos.y + 1.55,
        this.playerPos.z - Math.cos(this.cameraYaw) * (indoors ? 1.6 : 2.3),
      );
      this.camera.lookAt(_vecB);
    }
  }

  private emitMinimapSnapshot(dt: number): void {
    if (this.phase !== 'playing' && this.phase !== 'shopping') return;
    this.minimapAccum += dt;
    if (this.minimapAccum < 0.14) return;
    this.minimapAccum = 0;

    const pDist = Math.hypot(
      this.policeCruiser.group.position.x - this.playerPos.x,
      this.policeCruiser.group.position.z - this.playerPos.z,
    );

    this.callbacks.onMinimapUpdate({
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerYaw: this.cameraYaw,
      policeX: this.policeCruiser.group.position.x,
      policeZ: this.policeCruiser.group.position.z,
      policeAvailableNearPlayer: pDist <= POLICE_RESPONSE_RADIUS,
      policeDistanceToPlayer: Math.round(pDist),
      insideStoreId: this.insideStoreId,
      npcs: this.npcs.map((n) => ({
        x: n.rig.root.position.x,
        z: n.rig.root.position.z,
        picked: n.picked,
      })),
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.08);

    if (this.cutscene) {
      this.updateCutscene(dt);
    } else if (this.phase === 'playing') {
      this.gameMinutes += dt * 5 * this.timeSpeed;
      this.applyDayNightLighting(this.gameMinutes);

      const wholeMin = Math.floor(this.gameMinutes);
      if (wholeMin !== this.lastReportedMinute) {
        this.lastReportedMinute = wholeMin;
        this.callbacks.onClockTick(this.gameMinutes);
      }

      if (this.gameMinutes >= DAY_END_MIN && !this.dayEndedSent) {
        this.dayEndedSent = true;
        this.callbacks.onDayEnd();
      }

      this.updatePlayer(dt);
    } else if (this.phase === 'title') {
      this.gameMinutes = DAY_START_MIN + ((this.clock.elapsedTime * 18) % 900);
      this.applyDayNightLighting(this.gameMinutes);
    }

    this.updateSlidingDoors(dt);
    this.updatePoliceCruiser(dt);
    this.updateNpcs(dt);
    this.updateProximity();
    this.updateCamera(dt);
    this.emitMinimapSnapshot(dt);

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
