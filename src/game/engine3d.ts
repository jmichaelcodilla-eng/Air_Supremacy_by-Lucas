import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SoundEngine } from './audio';
import {
  buildAlpinePeaksGeometry,
  buildDesertDunesGeometry,
  buildFlatCorridorTerrainGeometry,
  buildMountainHeightfieldGeometry,
  createCampGroundPBR,
  createCarrierWakeMaterial,
  createCityAvenuePBR,
  createDesertSandPBR,
  createMountainTerrainLOD,
  createMountainTerrainPBR,
  createReflectiveOceanMaterial,
  createVolumetricCloudGroup,
  PBRTextureSet,
} from './materials3d';
import {
  applyTextureSetToGroup,
  attachTierUpgradeHardware,
  disposeObject3D,
  extractSculptedGeometry,
  instantiateFighterFromGlb,
  instantiatePickupFromGlb,
  instantiateStealthDroneFromGlb,
  loadAllMilitaryModels,
  LoadedMilitaryModels,
} from './models3d';
import {
  AmmoStyleId,
  BOSS_ARCHETYPE_SUBTITLES,
  BossArchetype,
  CameraViewMode,
  EnemyTierLevel,
  FIGHTERS,
  FighterId,
  FighterSpec,
  generateBossCommanderName,
  getDifficultyTier,
  getEnemyUpgradeTier,
  HudSnapshot,
  QualityMode,
  resetUsedBossNames,
  THEATER_ZONES,
  ZoneVictorySummary,
} from './types';
import {
  createPrandtlGlauertMaterial,
  createVortexRibbonMaterial,
  disposeSharedVfxGeometries,
  getSharedVaporConeGeometry,
} from './vfx3d';

// Pre-allocated GC-free math & color helpers (NEVER allocate inside 60fps tick!)
const _vec3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _ribbonHeadColor = new THREE.Color();
const _ribbonTailColor = new THREE.Color();
const _ribbonSegColor = new THREE.Color();

const COL_TRACER_ORANGE = new THREE.Color('#FF6E00');
const COL_TRACER_HOT = new THREE.Color('#FF8C1A');
const COL_TRACER_CORE = new THREE.Color('#FF9E2C');
const COL_FIRE_AMBER = new THREE.Color('#FF5500');
const COL_ELECTRIC_BLUE = new THREE.Color('#00D8FF');
const COL_ELECTRIC_CORE = new THREE.Color('#7DD3FC');
const COL_ELECTRIC_DEEP = new THREE.Color('#0EA5E9');
const COL_HOSTILE_ORANGE = new THREE.Color('#FF4500');
const COL_HOSTILE_AMBER = new THREE.Color('#FF7A00');
const COL_MISSILE_NEUTRAL = new THREE.Color('#E2E8F0');
const COL_SMOKE_LIGHT = new THREE.Color('#94A3B8');
const COL_SMOKE_DARK = new THREE.Color('#334155');
const COL_DUST_TAN = new THREE.Color('#B59167');
const COL_BRASS_SHELL = new THREE.Color('#D99B26');
const COL_EMERALD_TORP = new THREE.Color('#10B981');
const COL_VORTEX_HEAD = new THREE.Color('#DCE8F5');
const COL_VORTEX_TAIL = new THREE.Color('#8FA6C0');

const MAX_TRAIL_PTS = 16;
const MAX_VORTEX_PTS = 24;

type ProjectileKind = 'tracer' | 'missile' | 'fire' | 'electric';
type EnemyAiPattern = 'flank_left' | 'flank_right' | 'sine_weave' | 'dive_strike';

interface TrailBufferPoolItem {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
}

interface VortexTrailData {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  alpha: Float32Array;
  count: number;
  phase: number;
}

interface VaporConeInstance {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  target: THREE.Object3D | null;
  offsetZ: number;
  baseScale: number;
  active: boolean;
  life: number;
  maxLife: number;
}

const _arcTrailBuf: TrailBufferPoolItem = {
  x: new Float32Array(MAX_TRAIL_PTS),
  y: new Float32Array(MAX_TRAIL_PTS),
  z: new Float32Array(MAX_TRAIL_PTS),
};

const _arcForkBuf: TrailBufferPoolItem = {
  x: new Float32Array(MAX_TRAIL_PTS),
  y: new Float32Array(MAX_TRAIL_PTS),
  z: new Float32Array(MAX_TRAIL_PTS),
};

interface Bullet3D {
  active: boolean;
  isPlayer: boolean;
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  damageMult: number;
  color: THREE.Color;
  homing: boolean;
  piercing: boolean;
  splitting: boolean;
  smokeTimer: number;
  isDroneMissile?: boolean;
  bossHit?: boolean;
  dying?: boolean;
  fade?: number;
  age?: number;
  trail?: TrailBufferPoolItem;
  trailCount?: number;
}

interface ShellCasing3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
}

interface ElectricArc3D {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  life: number;
  maxLife: number;
}

interface EnemyUnit3D {
  id: number;
  kind: 'jet' | 'heli' | 'tank';
  tier: EnemyTierLevel;
  aiPattern: EnemyAiPattern;
  weaponKind: ProjectileKind;
  phase: number;
  dustTimer: number;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  fireTimer: number;
  hitFlash: number;
  frozenTimer: number;
  rotorMain?: THREE.Object3D;
  rotorTail?: THREE.Object3D;
  turretPivot?: THREE.Object3D;
  tierRadar?: THREE.Object3D;
  leftVortex?: VortexTrailData;
  rightVortex?: VortexTrailData;
  diveConeTriggered?: boolean;
}

interface Boss3D {
  archetype: BossArchetype;
  commanderName: string;
  tier: EnemyTierLevel;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  targetZ: number;
  vx: number;
  hp: number;
  maxHp: number;
  phaseTimer: number;
  patternIndex: number;
  hitFlash: number;
  frozenTimer: number;
  leftTurret?: THREE.Object3D;
  rightTurret?: THREE.Object3D;
  leftTurretHp: number;
  rightTurretHp: number;
  radar?: THREE.Object3D;
  tierRadar?: THREE.Object3D;
  wakeHelper?: ReturnType<typeof createCarrierWakeMaterial>;
}

interface PowerUp3D {
  type: 'P' | 'F' | 'B' | 'COIN' | 'LIFE' | 'DRONE';
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinSpeed: number;
  isScattered?: boolean;
  lifeTimer?: number;
  powerValue?: number;
}

interface ActiveDrone3D {
  group: THREE.Group;
  fireTimer: number;
  phase: number;
  shotCount: number;
}

interface BombBlastEvent {
  delay: number;
  x: number;
  z: number;
  scale: number;
}

interface BombFireball3D {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  targetScale: number;
}

interface BombShockwave3D {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  targetScale: number;
}

interface Particle3D {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  isSmoke?: boolean;
}

export interface Engine3DCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onModelsProgress: (loaded: number, total: number) => void;
  onZoneCleared: (summary: ZoneVictorySummary) => void;
  onGameOver: (score: number, stage: number, bossesDefeated: number) => void;
  onAchievement: (id: string) => void;
  onError: (src: string, msg: string) => void;
}

const ARENA_HALF_X = 14;
const ARENA_MIN_Z = -26;
const ARENA_MAX_Z = 14;
const FLIGHT_Y = 6.2;

/**
 * Fallback sculpted LatheGeometry for tracer rounds before GLB swap (never a primitive capsule/box/sphere).
 */
function createFallbackTracerGeo(): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.005, -0.65),
      new THREE.Vector2(0.075, -0.25),
      new THREE.Vector2(0.085, 0.25),
      new THREE.Vector2(0.015, 0.78),
    ],
    8
  );
  geo.rotateX(Math.PI / 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  cols.fill(1);
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function createFallbackPlumeGeo(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.42, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const d = 0.8 + 0.35 * Math.sin(x * 3.1 + z * 2.7);
    pos.setXYZ(i, x * d, y * d, z * d);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted displaced fiery icosahedron mesh for Tactical Bomb fireballs (never a plain sphere).
 */
function createSculptedFireballGeo(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const lobe =
      0.84 +
      0.24 * Math.sin(x * 4.2 + y * 3.1) +
      0.16 * Math.cos(z * 5.0 - x * 2.3);
    pos.setXYZ(i, x * lobe, y * lobe * 0.78, z * lobe);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted beveled 3D shockwave ring via LatheGeometry (never a flat 2D RingGeometry).
 */
function createSculptedShockwaveGeo(): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.72, -0.04),
      new THREE.Vector2(0.84, 0.14),
      new THREE.Vector2(1.0, 0.18),
      new THREE.Vector2(1.16, 0.06),
      new THREE.Vector2(1.22, -0.05),
      new THREE.Vector2(0.95, -0.08),
      new THREE.Vector2(0.72, -0.04),
    ],
    36
  );
}

export class AirSupremacy3DEngine {
  private mountEl: HTMLElement;
  private sound: SoundEngine;
  private callbacks: Engine3DCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private ssaoPass: SSAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTex: THREE.Texture | null = null;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private weaponLight: THREE.PointLight;
  private fog: THREE.FogExp2;

  private oceanMesh: THREE.Mesh;
  private oceanHelper: ReturnType<typeof createReflectiveOceanMaterial>;
  private terrainPBR: PBRTextureSet;
  private desertPBR: PBRTextureSet;
  private campPBR: PBRTextureSet;
  private cityPBR: PBRTextureSet;
  private terrainHiGeo: THREE.BufferGeometry;
  private terrainLoGeo: THREE.BufferGeometry;
  private desertHiGeo: THREE.BufferGeometry;
  private desertLoGeo: THREE.BufferGeometry;
  private alpineHiGeo: THREE.BufferGeometry;
  private alpineLoGeo: THREE.BufferGeometry;
  private flatHiGeo: THREE.BufferGeometry;
  private flatLoGeo: THREE.BufferGeometry;
  private terrainMat: THREE.MeshStandardMaterial;
  private terrainA: THREE.LOD;
  private terrainB: THREE.LOD;
  private clouds: Array<{ group: THREE.Group; speed: number; dispose: () => void }> = [];

  // Scrolling 3D environmental prop chunks (Scene 4 Animated Camp & Scene 5 City View)
  private campChunkA: THREE.Group | null = null;
  private campChunkB: THREE.Group | null = null;
  private cityChunkA: THREE.Group | null = null;
  private cityChunkB: THREE.Group | null = null;
  private animatedRadars: THREE.Object3D[] = [];
  private animatedAATurrets: THREE.Object3D[] = [];

  // 3D Virtual Metallic Joystick Sub-Scene (Bottom-Left Scissor Viewport)
  private joystickScene: THREE.Scene;
  private joystickCamera: THREE.PerspectiveCamera;
  private joystickRoot: THREE.Group | null = null;
  private joystickStickPivot: THREE.Object3D | undefined;
  private joyStickTiltX = 0;
  private joyStickTiltZ = 0;
  private joyActive = false;
  private joyPointerId: number | null = null;
  private joyPadX = 16;
  private joyPadY = 16;
  private joyViewportSize = 138;

  // 3D Tactical Metallic Bomb Button Sub-Scene (Bottom-Right Scissor Viewport)
  private bombScene: THREE.Scene;
  private bombCamera: THREE.PerspectiveCamera;
  private bombRoot: THREE.Group | null = null;
  private bombCapPivot: THREE.Object3D | undefined;
  private bombCapRestY = 0.24;
  private bombPressSpring = 0;
  private bombPadX = 16;
  private bombPadY = 26;
  private bombViewportSize = 112;

  private patrolCarrier: THREE.Group | null = null;
  private patrolCarrierRadar: THREE.Object3D | undefined;
  private patrolCarrierWake: ReturnType<typeof createCarrierWakeMaterial> | null = null;

  private assets: LoadedMilitaryModels | null = null;
  private modelsReady = false;
  private modelsLoadedCount = 0;
  private modelsTotalCount = 23;

  // Player
  private fighterSpec: FighterSpec = FIGHTERS[0];
  private playerGroup: THREE.Group | null = null;
  private disposePlayerTextures: (() => void) | null = null;
  private muzzleFlashLeft: THREE.Mesh;
  private muzzleFlashRight: THREE.Mesh;
  private muzzleTimer = 0;

  private playerX = 0;
  private playerZ = 8;
  private playerBank = 0;
  private playerPitch = 0;
  private playerThrottle = 0.24;
  private prevPlayerX = 0;
  private prevPlayerZ = 8;
  private prevPlayerBank = 0;
  private prevPlayerSpeed = 0;
  private sonicCooldown = 0;
  private weaponLevel = 1;
  private readonly maxWeaponLevel = 8;
  private accumulatedPowerCrystals = 0;
  private overdriveTimer = 0;
  private bombs = 3;
  private lives = 10;
  private infiniteLives = false;
  private virtualJoystick = false;
  private qualityMode: QualityMode = 'HD';
  private cameraView: CameraViewMode = 'tactical';
  private ammoStyle: AmmoStyleId = 'ribbon_orange';
  private invulnTimer = 0;
  private shieldTimer = 0;
  private fireCooldown = 0;
  private activeMusicIntensity: 'hangar' | 'patrol' | 'combat' | 'boss' = 'hangar';

  // Autonomous Stealth Drone Wingmen (Strictly capped at 4 active drones)
  private readonly maxActiveDrones = 4;
  private activeDrones: ActiveDrone3D[] = [];
  private collectedDroneCrystals = 0;
  private droneOverclockTimer = 0;

  // Squad / AI Wingmen
  private aiWingmenCount = 0;
  private wingmenMeshes: Array<{ group: THREE.Group; dispose: () => void }> = [];
  private channel: BroadcastChannel | null = null;
  private localSlot = 0;
  private remoteMates = new Map<
    string,
    { fighterId: FighterId; x: number; z: number; lastSeen: number; group?: THREE.Group; dispose?: () => void }
  >();
  private syncTimer = 0;

  // Combat state
  private mode: 'preview' | 'combat' = 'preview';
  private paused = false;
  private destroyed = false;
  private frameId = 0;
  private lastTs = 0;
  private totalTime = 0;
  private hitstopTimer = 0;
  private shakeIntensity = 0;

  private score = 0;
  private stage = 1;
  private stageTimer = 30;
  private warningTimer = 0;
  private upcomingBossName: string | null = null;
  private spawnTimer = 0.6;
  private enemySeq = 0;
  private bossesDefeatedRun = 0;
  private activeZoneIndex = 0;
  private defeatedInZoneCommanders: string[] = [];

  private enemies: EnemyUnit3D[] = [];
  private boss: Boss3D | null = null;
  private powerUps: PowerUp3D[] = [];

  // InstancedMesh weapon pools (Tracers, Missiles, Brass Casings, Fire/Smoke Particles)
  private readonly maxTracers = 300;
  private readonly maxMissiles = 90;
  private readonly maxCasings = 140;
  private readonly maxParticles = 340;

  private bullets: Bullet3D[] = [];
  private casings: ShellCasing3D[] = [];
  private electricArcs: ElectricArc3D[] = [];
  private particles: Particle3D[] = [];

  private tracerMesh: THREE.InstancedMesh;
  private missileMesh: THREE.InstancedMesh;
  private casingMesh: THREE.InstancedMesh;
  private particleMesh: THREE.InstancedMesh;

  // Dynamic Continuous Flowing 3D Ribbon Trails (Glow Streaks + Missile Smoke/Vapor Ribbons)
  private trailPool: TrailBufferPoolItem[] = [];
  private readonly maxGlowRibbonVerts = 16000;
  private readonly maxGlowRibbonIndices = 45000;
  private glowRibbonPos: Float32Array;
  private glowRibbonCol: Float32Array;
  private glowRibbonAlpha: Float32Array;
  private glowRibbonGeo: THREE.BufferGeometry;
  private glowRibbonMesh: THREE.Mesh;

  private readonly maxSmokeRibbonVerts = 8000;
  private readonly maxSmokeRibbonIndices = 22000;
  private smokeRibbonPos: Float32Array;
  private smokeRibbonCol: Float32Array;
  private smokeRibbonAlpha: Float32Array;
  private smokeRibbonGeo: THREE.BufferGeometry;
  private smokeRibbonMesh: THREE.Mesh;

  // Pooled 24-Segment Wingtip G-Force Vapor Trails + Supersonic Prandtl-Glauert Vapor Cones
  private vortexPool: VortexTrailData[] = [];
  private playerLeftVortex: VortexTrailData;
  private playerRightVortex: VortexTrailData;
  private wingmenVortices: Array<{ left: VortexTrailData; right: VortexTrailData }> = [];
  private readonly maxVortexVerts = 2800;
  private readonly maxVortexIndices = 8000;
  private vortexPos: Float32Array;
  private vortexCol: Float32Array;
  private vortexAlpha: Float32Array;
  private vortexEdge: Float32Array;
  private vortexGeo: THREE.BufferGeometry;
  private vortexMesh: THREE.Mesh;
  private vaporCones: VaporConeInstance[] = [];

  // Special Bomb Cascading 3D Fireballs & Sculpted Shockwave Rings
  private bombFxMesh: THREE.Mesh;
  private bombFxTimer = 0;
  private blackHoleTimer = 0;
  private bombBlastQueue: BombBlastEvent[] = [];
  private bombFireballs: BombFireball3D[] = [];
  private bombShockwaves: BombShockwave3D[] = [];
  private bombFireballGeo: THREE.BufferGeometry;
  private bombShockwaveGeo: THREE.BufferGeometry;

  // Input
  private heldKeys = new Set<string>();
  private dragging = false;
  private lastPtrX = 0;
  private lastPtrY = 0;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyVecX = 0;
  private joyVecY = 0;

  // Telemetry
  private hudTimer = 0;
  private fps = 60;
  private frameMs = 16.6;

  constructor(
    mountEl: HTMLElement,
    sound: SoundEngine,
    initialQuality: QualityMode,
    callbacks: Engine3DCallbacks
  ) {
    this.mountEl = mountEl;
    this.sound = sound;
    this.qualityMode = initialQuality;
    this.callbacks = callbacks;

    // 1. Software-WebGL Guard
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && initialQuality === 'HD',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.mountEl.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onError('WEBGL', 'WebGL context lost');
    });

    // 2. Scene, Controlled Environment IBL & Late-Afternoon / Golden-Hour Lighting Rig
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(THEATER_ZONES[0].skyTop);
    this.fog = new THREE.FogExp2(THEATER_ZONES[0].fogColor, 0.0085);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    // Dedicated 3D Virtual Joystick Sub-Scene (Bottom-Left Scissor Overlay with Real Cast Shadows)
    this.joystickScene = new THREE.Scene();
    this.joystickScene.environment = this.envTex;
    this.joystickScene.environmentIntensity = 0.45;
    this.joystickCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    this.joystickCamera.position.set(0, 3.65, 3.35);
    this.joystickCamera.lookAt(0, 0.45, 0);

    const joyKey = new THREE.DirectionalLight(0xffe6bd, 2.2);
    joyKey.position.set(3.5, 5.5, 4.2);
    joyKey.castShadow = !this.isSoftwareGl;
    joyKey.shadow.mapSize.set(512, 512);
    joyKey.shadow.camera.near = 0.5;
    joyKey.shadow.camera.far = 14;
    joyKey.shadow.camera.left = -2.2;
    joyKey.shadow.camera.right = 2.2;
    joyKey.shadow.camera.top = 2.2;
    joyKey.shadow.camera.bottom = -2.2;
    joyKey.shadow.bias = -0.0006;
    this.joystickScene.add(joyKey);

    const joyRim = new THREE.DirectionalLight(0x38bdf8, 0.85);
    joyRim.position.set(-3.5, 2.5, -3.5);
    this.joystickScene.add(joyRim);
    this.joystickScene.add(new THREE.HemisphereLight(0x64748b, 0x090f1a, 0.45));

    // Dedicated 3D Tactical Bomb Button Sub-Scene (Bottom-Right Scissor Viewport)
    this.bombScene = new THREE.Scene();
    this.bombScene.environment = this.envTex;
    this.bombScene.environmentIntensity = 0.48;
    this.bombCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    this.bombCamera.position.set(0, 3.45, 2.95);
    this.bombCamera.lookAt(0, 0.35, 0);

    const bombKey = new THREE.DirectionalLight(0xffe6bd, 2.25);
    bombKey.position.set(-3.2, 5.2, 4.0);
    bombKey.castShadow = !this.isSoftwareGl;
    bombKey.shadow.mapSize.set(512, 512);
    bombKey.shadow.bias = -0.0006;
    this.bombScene.add(bombKey);

    const bombRim = new THREE.DirectionalLight(0xf97316, 1.15);
    bombRim.position.set(3.2, 2.5, -3.2);
    this.bombScene.add(bombRim);
    this.bombScene.add(new THREE.HemisphereLight(0x64748b, 0x090f1a, 0.45));

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.5, 320);
    this.camera.position.set(0, 28, 26);
    this.camera.lookAt(0, 2, -6);

    // Lower ~29 deg golden-hour / late-afternoon sun angle for dramatic mountain & airframe relief
    this.sunLight = new THREE.DirectionalLight(0xffdfb0, 2.15);
    this.sunLight.position.set(48, 34, 38);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(
      initialQuality === 'HD' ? 2048 : 512,
      initialQuality === 'HD' ? 2048 : 512
    );
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 155;
    const d = 44;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    // Subtle cool sky / deep navy ground bounce (zero flat washout)
    this.hemiLight = new THREE.HemisphereLight(0x4b6b8f, 0x090f1a, 0.36);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x4e79a7, 0.42);
    this.rimLight.position.set(-28, 14, -36);
    this.scene.add(this.rimLight);

    // Dynamic glow light for electric blue lasers & orange muzzle flashes
    this.weaponLight = new THREE.PointLight(0xff8a1a, 0, 22, 2);
    this.weaponLight.position.set(0, FLIGHT_Y + 0.6, 8);
    this.scene.add(this.weaponLight);

    // 3. Dynamic Moving Ocean + Multi-Theater LOD Terrains (Ocean, Desert, Mountains, Camp, City)
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.oceanHelper = createReflectiveOceanMaterial(
      THEATER_ZONES[0].surfaceColor,
      this.isSoftwareGl,
      maxAniso
    );
    const oceanGeo = new THREE.PlaneGeometry(250, 270, 88, 96);
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(oceanGeo, this.oceanHelper.material);
    this.oceanMesh.position.set(0, 0, -25);
    this.oceanMesh.receiveShadow = true;
    this.scene.add(this.oceanMesh);

    this.terrainPBR = createMountainTerrainPBR(maxAniso, 512);
    this.desertPBR = createDesertSandPBR(maxAniso, 512);
    this.campPBR = createCampGroundPBR(maxAniso, 512);
    this.cityPBR = createCityAvenuePBR(maxAniso, 512);

    this.terrainHiGeo = buildMountainHeightfieldGeometry(210, 160, 80, 64);
    this.terrainLoGeo = buildMountainHeightfieldGeometry(210, 160, 26, 22);
    this.desertHiGeo = buildDesertDunesGeometry(210, 160, 80, 64);
    this.desertLoGeo = buildDesertDunesGeometry(210, 160, 26, 22);
    this.alpineHiGeo = buildAlpinePeaksGeometry(210, 160, 80, 64);
    this.alpineLoGeo = buildAlpinePeaksGeometry(210, 160, 26, 22);
    this.flatHiGeo = buildFlatCorridorTerrainGeometry(210, 160, 48, 36);
    this.flatLoGeo = buildFlatCorridorTerrainGeometry(210, 160, 20, 16);

    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.terrainPBR.map,
      roughnessMap: this.terrainPBR.roughnessMap,
      metalnessMap: this.terrainPBR.metalnessMap,
      normalMap: this.terrainPBR.normalMap,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughness: 0.94,
      metalness: 0.04,
    });
    this.terrainA = createMountainTerrainLOD(this.terrainMat, this.terrainHiGeo, this.terrainLoGeo);
    this.terrainA.position.set(0, 0, -20);
    this.terrainB = createMountainTerrainLOD(this.terrainMat, this.terrainHiGeo, this.terrainLoGeo);
    this.terrainB.position.set(0, 0, -180);
    this.scene.add(this.terrainA, this.terrainB);

    // Volumetric sculpted 3D cloud banks drifting above ridges
    for (let i = 0; i < 6; i++) {
      const cloud = createVolumetricCloudGroup(i * 11 + 3);
      cloud.group.position.set(
        (i % 2 === 0 ? -1 : 1) * (12 + (i % 3) * 8),
        12.5 + (i % 3) * 2.2,
        -60 + i * 18
      );
      cloud.group.scale.setScalar(1.25 + (i % 2) * 0.4);
      this.scene.add(cloud.group);
      this.clouds.push({ group: cloud.group, speed: 6 + (i % 3) * 2.2, dispose: cloud.dispose });
    }

    // 4. Sculpted Weapon & Ordnance InstancedMesh Pools (Vibrant Glowing Orange & Electric Blue, Anti-Glare Capped)
    const fallbackTracer = createFallbackTracerGeo();
    const applyInstanceEmissiveTint = (shader: THREE.WebGLProgramParametersWithUniforms) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )\n  totalEmissiveRadiance *= vColor.rgb;\n#endif'
      );
    };

    const tracerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.32,
      roughness: 0.24,
      metalness: 0.25,
      transparent: true,
      opacity: 0.84,
      blending: THREE.NormalBlending,
      vertexColors: true,
    });
    tracerMat.customProgramCacheKey = () => 'instance-emissive-tint';
    tracerMat.onBeforeCompile = applyInstanceEmissiveTint;
    this.tracerMesh = new THREE.InstancedMesh(fallbackTracer, tracerMat, this.maxTracers);
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.count = 0;
    this.scene.add(this.tracerMesh);

    const missileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.24,
      metalness: 0.58,
      roughness: 0.28,
      transparent: true,
      opacity: 0.96,
      blending: THREE.NormalBlending,
      vertexColors: true,
    });
    missileMat.customProgramCacheKey = () => 'instance-emissive-tint';
    missileMat.onBeforeCompile = applyInstanceEmissiveTint;
    this.missileMesh = new THREE.InstancedMesh(fallbackTracer.clone(), missileMat, this.maxMissiles);
    this.missileMesh.frustumCulled = false;
    this.missileMesh.count = 0;
    this.scene.add(this.missileMesh);

    const casingMat = new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      metalness: 0.9,
      roughness: 0.24,
    });
    this.casingMesh = new THREE.InstancedMesh(fallbackTracer.clone(), casingMat, this.maxCasings);
    this.casingMesh.frustumCulled = false;
    this.casingMesh.count = 0;
    this.scene.add(this.casingMesh);

    const plumeGeo = createFallbackPlumeGeo();
    const partMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 1.28,
      roughness: 0.38,
      metalness: 0.05,
      transparent: true,
      opacity: 0.74,
      blending: THREE.NormalBlending,
    });
    partMat.customProgramCacheKey = () => 'instance-emissive-tint';
    partMat.onBeforeCompile = applyInstanceEmissiveTint;
    this.particleMesh = new THREE.InstancedMesh(plumeGeo, partMat, this.maxParticles);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.count = 0;
    this.scene.add(this.particleMesh);

    // Twin flickering rotary cannon muzzle flashes (rich glowing orange without white blowout)
    const muzzleGeo = createFallbackTracerGeo();
    const muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xff7a00,
      transparent: true,
      opacity: 0.68,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.muzzleFlashLeft = new THREE.Mesh(muzzleGeo, muzzleMat);
    this.muzzleFlashRight = new THREE.Mesh(muzzleGeo, muzzleMat);
    this.muzzleFlashLeft.visible = false;
    this.muzzleFlashRight.visible = false;
    this.scene.add(this.muzzleFlashLeft, this.muzzleFlashRight);

    // Volumetric 3D Electric Blue Laser Beams & Crackling Lightning Forks render inside glowRibbonMesh

    // Continuous Flowing 3D Ribbon Trails (Glowing Orange/Electric-Blue Streaks + Missile Vapor/Smoke Ribbons)
    const createRibbonMaterial = () => {
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
      });
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vRibbonAlpha;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRibbonAlpha = aAlpha;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vRibbonAlpha;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vRibbonAlpha;');
      };
      return mat;
    };

    this.glowRibbonPos = new Float32Array(this.maxGlowRibbonVerts * 3);
    this.glowRibbonCol = new Float32Array(this.maxGlowRibbonVerts * 3);
    this.glowRibbonAlpha = new Float32Array(this.maxGlowRibbonVerts);
    this.glowRibbonGeo = new THREE.BufferGeometry();
    this.glowRibbonGeo.setAttribute('position', new THREE.BufferAttribute(this.glowRibbonPos, 3));
    this.glowRibbonGeo.setAttribute('color', new THREE.BufferAttribute(this.glowRibbonCol, 3));
    this.glowRibbonGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.glowRibbonAlpha, 1));
    this.glowRibbonGeo.setIndex(
      new THREE.BufferAttribute(new Uint16Array(this.maxGlowRibbonIndices), 1)
    );
    this.glowRibbonGeo.setDrawRange(0, 0);
    this.glowRibbonMesh = new THREE.Mesh(this.glowRibbonGeo, createRibbonMaterial());
    this.glowRibbonMesh.frustumCulled = false;
    this.glowRibbonMesh.renderOrder = 6;
    this.scene.add(this.glowRibbonMesh);

    this.smokeRibbonPos = new Float32Array(this.maxSmokeRibbonVerts * 3);
    this.smokeRibbonCol = new Float32Array(this.maxSmokeRibbonVerts * 3);
    this.smokeRibbonAlpha = new Float32Array(this.maxSmokeRibbonVerts);
    this.smokeRibbonGeo = new THREE.BufferGeometry();
    this.smokeRibbonGeo.setAttribute('position', new THREE.BufferAttribute(this.smokeRibbonPos, 3));
    this.smokeRibbonGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeRibbonCol, 3));
    this.smokeRibbonGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.smokeRibbonAlpha, 1));
    this.smokeRibbonGeo.setIndex(
      new THREE.BufferAttribute(new Uint16Array(this.maxSmokeRibbonIndices), 1)
    );
    this.smokeRibbonGeo.setDrawRange(0, 0);
    this.smokeRibbonMesh = new THREE.Mesh(this.smokeRibbonGeo, createRibbonMaterial());
    this.smokeRibbonMesh.frustumCulled = false;
    this.smokeRibbonMesh.renderOrder = 5;
    this.scene.add(this.smokeRibbonMesh);

    // Pooled 24-segment Wingtip G-Force Vapor Trails (soft alpha-blended edges via custom ShaderMaterial)
    const createVortexBuf = (phase = 0): VortexTrailData => ({
      x: new Float32Array(MAX_VORTEX_PTS),
      y: new Float32Array(MAX_VORTEX_PTS),
      z: new Float32Array(MAX_VORTEX_PTS),
      alpha: new Float32Array(MAX_VORTEX_PTS),
      count: 0,
      phase,
    });
    this.playerLeftVortex = createVortexBuf(0);
    this.playerRightVortex = createVortexBuf(Math.PI);

    this.vortexPos = new Float32Array(this.maxVortexVerts * 3);
    this.vortexCol = new Float32Array(this.maxVortexVerts * 3);
    this.vortexAlpha = new Float32Array(this.maxVortexVerts);
    this.vortexEdge = new Float32Array(this.maxVortexVerts);
    this.vortexGeo = new THREE.BufferGeometry();
    this.vortexGeo.setAttribute('position', new THREE.BufferAttribute(this.vortexPos, 3));
    this.vortexGeo.setAttribute('color', new THREE.BufferAttribute(this.vortexCol, 3));
    this.vortexGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.vortexAlpha, 1));
    this.vortexGeo.setAttribute('aEdge', new THREE.BufferAttribute(this.vortexEdge, 1));
    this.vortexGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(this.maxVortexIndices), 1));
    this.vortexGeo.setDrawRange(0, 0);
    this.vortexMesh = new THREE.Mesh(this.vortexGeo, createVortexRibbonMaterial());
    this.vortexMesh.frustumCulled = false;
    this.vortexMesh.renderOrder = 7;
    this.scene.add(this.vortexMesh);

    // Pooled Prandtl-Glauert Supersonic Vapor Cones (4 pre-allocated shader meshes, zero runtime GC)
    const vaporConeGeo = getSharedVaporConeGeometry();
    for (let i = 0; i < 4; i++) {
      const mat = createPrandtlGlauertMaterial();
      const mesh = new THREE.Mesh(vaporConeGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      this.scene.add(mesh);
      this.vaporCones.push({
        mesh,
        mat,
        target: null,
        offsetZ: 0.15,
        baseScale: 0.72,
        active: false,
        life: 0,
        maxLife: 0.48,
      });
    }

    // Smart Bomb Shockwave Ring (sculpted beveled 3D LatheGeometry — never flat RingGeometry)
    this.bombFireballGeo = createSculptedFireballGeo();
    this.bombShockwaveGeo = createSculptedShockwaveGeo();
    const fxMat = new THREE.MeshBasicMaterial({
      color: 0xff7a00,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.74,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    this.bombFxMesh = new THREE.Mesh(this.bombShockwaveGeo, fxMat);
    this.bombFxMesh.visible = false;
    this.scene.add(this.bombFxMesh);

    // 5. Post-Processing Bloom Pipeline (Hardware HD GPU only, guarded for Software-WebGL)
    this.setupPostProcessing();
    this.applyQualitySettings(initialQuality);
    this.updateViewport();
    this.bindEvents();
    this.initBroadcastSquad();

    this.loadAssets(maxAniso);
    this.lastTs = performance.now();
    this.scheduleNextTick();
  }

  private setupPostProcessing() {
    if (this.isSoftwareGl) return;
    const w = Math.max(1, this.mountEl.clientWidth);
    const h = Math.max(1, this.mountEl.clientHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Grounded Screen-Space Ambient Occlusion (SSAO) for mountain valleys & beneath vehicles
    this.ssaoPass = new SSAOPass(this.scene, this.camera, w, h, 16);
    this.ssaoPass.kernelRadius = 5.5;
    this.ssaoPass.minDistance = 0.002;
    this.ssaoPass.maxDistance = 0.085;
    this.composer.addPass(this.ssaoPass);

    // Controlled bloom calibrated so glowing orange & electric blue pop crisply without white glare
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.42, 0.24, 0.88);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
  }

  private async loadAssets(maxAniso: number) {
    try {
      this.assets = await loadAllMilitaryModels(maxAniso, (loaded, total) => {
        this.modelsLoadedCount = loaded;
        this.modelsTotalCount = total;
        this.callbacks.onModelsProgress(loaded, total);
      });
      this.modelsReady = true;

      // Swap InstancedMesh geometries to sculpted GLB meshes (tracers, missiles, brass casings)
      const tracerGeo = extractSculptedGeometry(this.assets.templates.tracer);
      if (tracerGeo.attributes.position) {
        this.tracerMesh.geometry.dispose();
        this.tracerMesh.geometry = tracerGeo;
      }
      const missileGeo = extractSculptedGeometry(this.assets.templates.missile);
      if (missileGeo.attributes.position) {
        this.missileMesh.geometry.dispose();
        this.missileMesh.geometry = missileGeo;
      }
      const casingGeo = extractSculptedGeometry(this.assets.templates.casing);
      if (casingGeo.attributes.position) {
        this.casingMesh.geometry.dispose();
        this.casingMesh.geometry = casingGeo;
      }

      // Spawn patrolling Nimitz Carrier with animated white seafoam wake (Scene 1)
      this.patrolCarrier = this.assets.templates.carrier.clone(true);
      this.patrolCarrier.scale.setScalar(0.85);
      this.patrolCarrier.position.set(10.5, -0.35, -38);
      this.patrolCarrierRadar = this.patrolCarrier.getObjectByName('RadarArray');

      this.patrolCarrierWake = createCarrierWakeMaterial(maxAniso);
      const wakeGeo = new THREE.PlaneGeometry(8.5, 28, 1, 1);
      wakeGeo.rotateX(-Math.PI / 2);
      const wakeMesh = new THREE.Mesh(wakeGeo, this.patrolCarrierWake.material);
      wakeMesh.position.set(0, 0.55, 24);
      this.patrolCarrier.add(wakeMesh);

      this.scene.add(this.patrolCarrier);

      // Load 3D Metallic Virtual Flight Joystick into dedicated bottom-left sub-scene
      this.joystickRoot = this.assets.templates.joystick.clone(true);
      this.joystickRoot.scale.setScalar(1.0);
      this.joystickStickPivot = this.joystickRoot.getObjectByName('JoystickStick');
      this.joystickScene.add(this.joystickRoot);

      // Load 3D Metallic Tactical Bomb Trigger Button into dedicated bottom-right sub-scene
      this.bombRoot = this.assets.templates.bomb_button.clone(true);
      this.bombRoot.scale.setScalar(1.0);
      this.bombCapPivot = this.bombRoot.getObjectByName('BombCap');
      if (this.bombCapPivot) this.bombCapRestY = this.bombCapPivot.position.y;
      this.bombScene.add(this.bombRoot);

      // Build scrolling 3D environmental prop chunks for Scene 4 (Military Camp) & Scene 5 (City View)
      this.buildEnvironmentalChunks();
      this.applyTheaterZone(this.activeZoneIndex);

      this.rebuildPlayerJet();
      this.rebuildWingmen();

      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
        this.renderer.compile(this.joystickScene, this.joystickCamera);
        this.renderer.compile(this.bombScene, this.bombCamera);
      }
      this.emitHud();
    } catch (err) {
      this.callbacks.onError('GLTF_LOAD', String(err));
    }
  }

  private buildEnvironmentalChunks() {
    if (!this.assets) return;

    const createCampChunk = () => {
      const group = new THREE.Group();
      const placements: Array<{
        slot: 'camp_radar' | 'camp_aa' | 'camp_bunker' | 'camp_truck' | 'camp_watchtower';
        x: number;
        z: number;
        ry: number;
        scale: number;
      }> = [
        { slot: 'camp_bunker', x: -20, z: -48, ry: 0.25, scale: 1.45 },
        { slot: 'camp_radar', x: 19, z: -52, ry: -0.4, scale: 1.5 },
        { slot: 'camp_aa', x: -16, z: -12, ry: 0.4, scale: 1.35 },
        { slot: 'camp_aa', x: 17, z: 18, ry: -0.35, scale: 1.35 },
        { slot: 'camp_truck', x: -8.5, z: -26, ry: 0.08, scale: 1.45 },
        { slot: 'camp_truck', x: 9.2, z: 24, ry: Math.PI - 0.1, scale: 1.45 },
        { slot: 'camp_bunker', x: 22, z: -18, ry: -0.6, scale: 1.4 },
        { slot: 'camp_watchtower', x: -25, z: 28, ry: 0.2, scale: 1.35 },
        { slot: 'camp_watchtower', x: 25, z: -60, ry: -0.2, scale: 1.35 },
        { slot: 'camp_radar', x: -21, z: 48, ry: 0.5, scale: 1.45 },
        { slot: 'camp_aa', x: 18, z: 54, ry: 0.1, scale: 1.35 },
      ];

      for (const p of placements) {
        const inst = this.assets!.templates[p.slot].clone(true);
        inst.position.set(p.x, 0, p.z);
        inst.rotation.y = p.ry;
        inst.scale.setScalar(p.scale);
        const dish = inst.getObjectByName('CampRadarDish');
        if (dish) this.animatedRadars.push(dish);
        const aa = inst.getObjectByName('AATurretHead');
        if (aa) this.animatedAATurrets.push(aa);
        group.add(inst);
      }
      return group;
    };

    const createCityChunk = () => {
      const group = new THREE.Group();
      const skyRows = [-62, -36, -8, 22, 50];
      skyRows.forEach((rz, idx) => {
        // West metropolitan skyline blocks
        const tW1 = this.assets!.templates.city_skyscraper.clone(true);
        tW1.position.set(-19 - (idx % 2) * 3, 0, rz);
        tW1.scale.set(1.25, 0.9 + (idx % 3) * 0.28, 1.25);
        tW1.rotation.y = (idx % 4) * (Math.PI / 2);
        group.add(tW1);

        const tW2 = this.assets!.templates.city_skyscraper.clone(true);
        tW2.position.set(-30, 0, rz + 11);
        tW2.scale.set(1.35, 1.15 + ((idx + 1) % 3) * 0.3, 1.35);
        tW2.rotation.y = ((idx + 1) % 4) * (Math.PI / 2);
        group.add(tW2);

        // East metropolitan skyline blocks
        const tE1 = this.assets!.templates.city_skyscraper.clone(true);
        tE1.position.set(19 + (idx % 2) * 3, 0, rz + 5);
        tE1.scale.set(1.25, 0.95 + ((idx + 2) % 3) * 0.25, 1.25);
        tE1.rotation.y = ((idx + 2) % 4) * (Math.PI / 2);
        group.add(tE1);

        const tE2 = this.assets!.templates.city_skyscraper.clone(true);
        tE2.position.set(31, 0, rz - 8);
        tE2.scale.set(1.35, 1.2 + (idx % 3) * 0.28, 1.35);
        tE2.rotation.y = ((idx + 3) % 4) * (Math.PI / 2);
        group.add(tE2);
      });

      const bridge = this.assets!.templates.city_bridge.clone(true);
      bridge.position.set(0, 0, -20);
      bridge.scale.set(1.15, 0.85, 1.15);
      group.add(bridge);

      return group;
    };

    this.campChunkA = createCampChunk();
    this.campChunkB = createCampChunk();
    this.terrainA.add(this.campChunkA);
    this.terrainB.add(this.campChunkB);

    this.cityChunkA = createCityChunk();
    this.cityChunkB = createCityChunk();
    this.terrainA.add(this.cityChunkA);
    this.terrainB.add(this.cityChunkB);
  }

  public setQuality(q: QualityMode) {
    this.qualityMode = q;
    this.applyQualitySettings(q);
    this.emitHud();
  }

  private applyQualitySettings(q: QualityMode) {
    const pr =
      this.isSoftwareGl || q === 'SD'
        ? 1
        : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
    const shadowRes = q === 'HD' ? 2048 : 512;
    if (this.sunLight.shadow.mapSize.width !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public setCameraView(view: CameraViewMode) {
    this.cameraView = view;
  }

  public setAmmoStyle(style: AmmoStyleId) {
    this.ammoStyle = style;
    this.emitHud();
  }

  public configure(opts: {
    fighterId: FighterId;
    infiniteLives: boolean;
    virtualJoystick: boolean;
    qualityMode: QualityMode;
    cameraView: CameraViewMode;
    ammoStyle?: AmmoStyleId;
  }) {
    const fighterChanged = this.fighterSpec.id !== opts.fighterId;
    this.fighterSpec = FIGHTERS.find((f) => f.id === opts.fighterId) ?? FIGHTERS[0];
    this.infiniteLives = opts.infiniteLives;
    this.virtualJoystick = opts.virtualJoystick;
    this.cameraView = opts.cameraView;
    if (opts.ammoStyle) {
      this.ammoStyle = opts.ammoStyle;
    }
    if (this.qualityMode !== opts.qualityMode) {
      this.setQuality(opts.qualityMode);
    }
    if (fighterChanged && this.modelsReady) {
      this.rebuildPlayerJet();
    }
  }

  public setAiWingmen(count: number) {
    this.aiWingmenCount = Math.max(0, Math.min(4, count));
    if (this.modelsReady) this.rebuildWingmen();
  }

  public applyCustomPlayerModel(customGroup: THREE.Group) {
    if (this.playerGroup) {
      this.scene.remove(this.playerGroup);
      this.disposePlayerTextures?.();
      this.disposePlayerTextures = null;
    }
    customGroup.scale.setScalar(0.75);
    customGroup.position.set(this.playerX, FLIGHT_Y, this.playerZ);
    this.playerGroup = customGroup;
    this.scene.add(customGroup);
  }

  private rebuildPlayerJet() {
    if (!this.assets) return;
    if (this.playerGroup) {
      for (const vc of this.vaporCones) {
        if (vc.target === this.playerGroup) {
          vc.active = false;
          vc.target = null;
          vc.mesh.visible = false;
        }
      }
      this.scene.remove(this.playerGroup);
      this.disposePlayerTextures?.();
      this.disposePlayerTextures = null;
    }
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const { group, disposeExtra } = instantiateFighterFromGlb(
      this.fighterSpec,
      this.assets.templates,
      maxAniso,
      false
    );
    group.scale.setScalar(0.58);
    group.position.set(this.playerX, FLIGHT_Y, this.playerZ);
    this.playerGroup = group;
    this.disposePlayerTextures = disposeExtra;
    this.scene.add(group);
  }

  private rebuildWingmen() {
    this.wingmenMeshes.forEach((w) => {
      this.scene.remove(w.group);
      w.dispose();
    });
    this.wingmenMeshes = [];
    for (const v of this.wingmenVortices) {
      this.releaseVortexTrail(v.left);
      this.releaseVortexTrail(v.right);
    }
    this.wingmenVortices = [];
    if (!this.assets || this.aiWingmenCount <= 0) return;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (let i = 0; i < this.aiWingmenCount; i++) {
      const spec = FIGHTERS[(i + 1) % FIGHTERS.length];
      const { group, disposeExtra } = instantiateFighterFromGlb(
        spec,
        this.assets.templates,
        maxAniso,
        false
      );
      group.scale.setScalar(0.45);
      this.scene.add(group);
      this.wingmenMeshes.push({ group, dispose: disposeExtra });
      this.wingmenVortices.push({
        left: this.acquireVortexTrail(i * 1.1),
        right: this.acquireVortexTrail(i * 1.1 + Math.PI),
      });
    }
  }

  public enterPreviewMode() {
    this.mode = 'preview';
    this.paused = false;
    this.clearCombatEntities();
    this.playerX = 0;
    this.playerZ = 5;
    this.activeZoneIndex = 0;
    this.activeMusicIntensity = 'hangar';
    this.sound.setAudioState('HANGAR');
    this.applyTheaterZone(0);
    this.emitHud();
  }

  public startNewRun() {
    this.mode = 'combat';
    this.paused = false;
    this.clearCombatEntities();
    resetUsedBossNames();
    this.score = 0;
    this.stage = 1;
    this.stageTimer = 30.0;
    this.warningTimer = 0;
    this.upcomingBossName = null;
    this.spawnTimer = 0.5;
    this.bossesDefeatedRun = 0;
    this.activeZoneIndex = 0;
    this.defeatedInZoneCommanders = [];
    this.playerX = 0;
    this.playerZ = 8;
    this.prevPlayerX = 0;
    this.prevPlayerZ = 8;
    this.playerBank = 0;
    this.prevPlayerBank = 0;
    this.playerPitch = 0;
    this.playerThrottle = 0.24;
    this.prevPlayerSpeed = 0;
    this.sonicCooldown = 0;
    this.weaponLevel = 1;
    this.accumulatedPowerCrystals = 0;
    this.overdriveTimer = 0;
    this.collectedDroneCrystals = 0;
    this.droneOverclockTimer = 0;
    this.bombs = 3;
    this.lives = this.infiniteLives ? 999 : 10;
    this.invulnTimer = 2.0;
    this.shieldTimer = 0;
    this.bombFxTimer = 0;
    this.blackHoleTimer = 0;
    this.activeMusicIntensity = 'patrol';
    this.sound.setAudioState('STATE_NORMAL');
    this.applyTheaterZone(0);
    this.emitHud();
  }

  public advanceToNextZoneAndResume() {
    this.activeZoneIndex = (this.activeZoneIndex + 1) % THEATER_ZONES.length;
    this.bullets = [];
    this.invulnTimer = 2.5;
    this.applyTheaterZone(this.activeZoneIndex);
    this.paused = false;
    this.activeMusicIntensity = 'patrol';
    this.sound.setAudioState('STATE_NORMAL');
    this.emitHud();
  }

  public setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.sound.setAudioState('PAUSED');
    } else if (this.mode === 'combat') {
      if (this.warningTimer > 0) {
        this.sound.setAudioState('STATE_BOSS_WARNING');
      } else if (this.boss) {
        this.activeMusicIntensity = 'boss';
        this.sound.setAudioState('STATE_BOSS_COMBAT');
      } else {
        this.activeMusicIntensity = this.enemies.length > 0 ? 'combat' : 'patrol';
        this.sound.setAudioState('STATE_NORMAL');
        this.sound.setMusicState(this.activeMusicIntensity);
      }
    } else {
      this.activeMusicIntensity = 'hangar';
      this.sound.setAudioState('HANGAR');
    }
  }

  private clearCombatEntities() {
    this.enemies.forEach((e) => {
      if (e.leftVortex) this.releaseVortexTrail(e.leftVortex);
      if (e.rightVortex) this.releaseVortexTrail(e.rightVortex);
      this.scene.remove(e.mesh);
      disposeObject3D(e.mesh);
    });
    this.enemies = [];
    this.playerLeftVortex.count = 0;
    this.playerRightVortex.count = 0;
    for (const v of this.wingmenVortices) {
      v.left.count = 0;
      v.right.count = 0;
    }
    for (const vc of this.vaporCones) {
      vc.active = false;
      vc.target = null;
      vc.mesh.visible = false;
    }
    this.vortexGeo.setDrawRange(0, 0);

    if (this.boss) {
      this.boss.wakeHelper?.dispose();
      this.scene.remove(this.boss.mesh);
      disposeObject3D(this.boss.mesh);
      this.boss = null;
    }

    this.powerUps.forEach((p) => {
      this.scene.remove(p.mesh);
      disposeObject3D(p.mesh);
    });
    this.powerUps = [];

    this.activeDrones.forEach((d) => {
      this.scene.remove(d.group);
      disposeObject3D(d.group);
    });
    this.activeDrones = [];
    this.droneOverclockTimer = 0;

    this.bombBlastQueue = [];
    this.bombFireballs.forEach((f) => {
      this.scene.remove(f.mesh);
      (f.mesh.material as THREE.Material).dispose();
    });
    this.bombFireballs = [];
    this.bombShockwaves.forEach((s) => {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    });
    this.bombShockwaves = [];

    for (const b of this.bullets) {
      if (b.trail) this.trailPool.push(b.trail);
    }
    this.bullets = [];
    this.casings = [];
    this.electricArcs = [];
    this.particles = [];
    this.tracerMesh.count = 0;
    this.missileMesh.count = 0;
    this.casingMesh.count = 0;
    this.particleMesh.count = 0;
    this.glowRibbonGeo.setDrawRange(0, 0);
    this.smokeRibbonGeo.setDrawRange(0, 0);
    this.muzzleFlashLeft.visible = false;
    this.muzzleFlashRight.visible = false;
    this.weaponLight.intensity = 0;
  }

  private setTerrainLodGeometry(hiGeo: THREE.BufferGeometry, loGeo: THREE.BufferGeometry) {
    [this.terrainA, this.terrainB].forEach((lod) => {
      const mHi = lod.levels[0]?.object as THREE.Mesh | undefined;
      const mLo = lod.levels[1]?.object as THREE.Mesh | undefined;
      if (mHi) mHi.geometry = hiGeo;
      if (mLo) mLo.geometry = loGeo;
    });
  }

  private applyTheaterZone(zoneIdx: number) {
    const z = THEATER_ZONES[((zoneIdx % THEATER_ZONES.length) + THEATER_ZONES.length) % THEATER_ZONES.length];
    this.scene.background = _color.set(z.skyTop).clone();
    this.fog.color.set(z.fogColor);
    this.fog.density = z.id === 'desert' ? 0.0102 : 0.0085;
    this.sunLight.color.set(z.sunColor);
    this.sunLight.intensity = z.sunIntensity;
    this.hemiLight.color.set(z.hemiSky);
    this.hemiLight.groundColor.set(z.hemiGround);

    if (z.id === 'ocean') {
      this.oceanMesh.visible = true;
      this.oceanHelper.setWaterTint(z.surfaceColor);
      this.setTerrainLodGeometry(this.terrainHiGeo, this.terrainLoGeo);
      this.terrainMat.map = this.terrainPBR.map;
      this.terrainMat.roughnessMap = this.terrainPBR.roughnessMap;
      this.terrainMat.metalnessMap = this.terrainPBR.metalnessMap;
      this.terrainMat.normalMap = this.terrainPBR.normalMap;
      this.terrainMat.normalScale.set(1.35, 1.35);
    } else if (z.id === 'desert') {
      this.oceanMesh.visible = false;
      this.setTerrainLodGeometry(this.desertHiGeo, this.desertLoGeo);
      this.terrainMat.map = this.desertPBR.map;
      this.terrainMat.roughnessMap = this.desertPBR.roughnessMap;
      this.terrainMat.metalnessMap = this.desertPBR.metalnessMap;
      this.terrainMat.normalMap = this.desertPBR.normalMap;
      this.terrainMat.normalScale.set(1.45, 1.45);
    } else if (z.id === 'mountains') {
      this.oceanMesh.visible = false;
      this.setTerrainLodGeometry(this.alpineHiGeo, this.alpineLoGeo);
      this.terrainMat.map = this.terrainPBR.map;
      this.terrainMat.roughnessMap = this.terrainPBR.roughnessMap;
      this.terrainMat.metalnessMap = this.terrainPBR.metalnessMap;
      this.terrainMat.normalMap = this.terrainPBR.normalMap;
      this.terrainMat.normalScale.set(1.5, 1.5);
    } else if (z.id === 'military_camp') {
      this.oceanMesh.visible = false;
      this.setTerrainLodGeometry(this.flatHiGeo, this.flatLoGeo);
      this.terrainMat.map = this.campPBR.map;
      this.terrainMat.roughnessMap = this.campPBR.roughnessMap;
      this.terrainMat.metalnessMap = this.campPBR.metalnessMap;
      this.terrainMat.normalMap = this.campPBR.normalMap;
      this.terrainMat.normalScale.set(1.15, 1.15);
    } else {
      this.oceanMesh.visible = false;
      this.setTerrainLodGeometry(this.flatHiGeo, this.flatLoGeo);
      this.terrainMat.map = this.cityPBR.map;
      this.terrainMat.roughnessMap = this.cityPBR.roughnessMap;
      this.terrainMat.metalnessMap = this.cityPBR.metalnessMap;
      this.terrainMat.normalMap = this.cityPBR.normalMap;
      this.terrainMat.normalScale.set(1.1, 1.1);
    }

    if (this.patrolCarrier) this.patrolCarrier.visible = z.id === 'ocean';
    if (this.campChunkA) this.campChunkA.visible = z.id === 'military_camp';
    if (this.campChunkB) this.campChunkB.visible = z.id === 'military_camp';
    if (this.cityChunkA) this.cityChunkA.visible = z.id === 'city_view';
    if (this.cityChunkB) this.cityChunkB.visible = z.id === 'city_view';
  }

  public triggerSmartBomb() {
    if (this.mode !== 'combat' || this.paused || this.bombs <= 0) return;
    this.sound.ensureResumed();
    this.bombs -= 1;
    this.bombPressSpring = 1.0;
    this.shakeIntensity = 1.25;
    this.sound.playTacticalBombStrike();

    this.bombFxTimer = 1.4;
    this.bombFxMesh.visible = true;
    this.bombFxMesh.position.set(this.playerX, FLIGHT_Y, this.playerZ);
    this.bombFxMesh.scale.setScalar(1);

    // Queue 15 cascading, overlapping realistic 3D detonations across the entire visible screen
    for (let i = 0; i < 15; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const bx = (col - 1) * 9.5 + (Math.random() - 0.5) * 4.5;
      const bz = -22 + row * 7.8 + (Math.random() - 0.5) * 3.5;
      this.bombBlastQueue.push({
        delay: i * 0.055,
        x: THREE.MathUtils.clamp(bx, -ARENA_HALF_X, ARENA_HALF_X),
        z: THREE.MathUtils.clamp(bz, ARENA_MIN_Z, ARENA_MAX_Z),
        scale: 2.2 + Math.random() * 1.4,
      });
    }

    // Clear all hostile projectiles, missiles & bullets on screen
    this.bullets = this.bullets.filter((b) => b.isPlayer);

    // Electric blue lightning sweeps + fiery blast bursts
    this.spawnBurst(this.playerX, FLIGHT_Y, this.playerZ - 6, '#FF6A00', 28, true);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      this.spawnElectricArc(
        this.playerX,
        FLIGHT_Y,
        this.playerZ,
        this.playerX + Math.cos(ang) * 16,
        FLIGHT_Y,
        this.playerZ + Math.sin(ang) * 16,
        0.65
      );
    }

    // Instantly wipe out all standard enemy aircraft, helicopters, and light ground units on screen
    this.enemies.forEach((e) => {
      e.hp = 0;
    });

    // Special jet tactical overrides (freeze / shield / black hole) + exact flat 20% max-HP Boss Damage
    if (this.fighterSpec.id === 'xf04' && this.boss) {
      this.boss.frozenTimer = 4.5;
    } else if (this.fighterSpec.id === 'fa38') {
      this.shieldTimer = 5.0;
    } else if (this.fighterSpec.id === 'sr91') {
      this.blackHoleTimer = 3.2;
    }

    if (this.boss) {
      const flatBossDamage = this.boss.maxHp * 0.2;
      this.boss.hp -= flatBossDamage;
      this.boss.hitFlash = 0.25;
      this.spawnBombExplosionVisual(this.boss.x, this.boss.z, 3.6);
      if (this.boss.hp <= 0) {
        this.handleBossDefeated();
      }
    }
    this.emitHud();
  }

  private spawnBombExplosionVisual(x: number, z: number, targetScale: number) {
    // 1. Sculpted rich glowing orange displaced fireball (zero plain spheres or white glare)
    const fbMat = new THREE.MeshStandardMaterial({
      color: 0xff8c1a,
      emissive: 0xff5500,
      emissiveIntensity: 1.55,
      roughness: 0.3,
      metalness: 0.06,
      transparent: true,
      opacity: 0.88,
      blending: THREE.NormalBlending,
    });
    const fbMesh = new THREE.Mesh(this.bombFireballGeo, fbMat);
    fbMesh.position.set(x, FLIGHT_Y + (Math.random() - 0.5) * 1.4, z);
    fbMesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    fbMesh.scale.setScalar(0.35);
    this.scene.add(fbMesh);
    this.bombFireballs.push({
      mesh: fbMesh,
      life: 0.68,
      maxLife: 0.68,
      targetScale,
    });

    // 2. Sculpted beveled 3D shockwave ring (LatheGeometry)
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xff7a00,
      transparent: true,
      opacity: 0.74,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const swMesh = new THREE.Mesh(this.bombShockwaveGeo, swMat);
    swMesh.position.set(x, FLIGHT_Y, z);
    swMesh.scale.setScalar(0.6);
    this.scene.add(swMesh);
    this.bombShockwaves.push({
      mesh: swMesh,
      life: 0.62,
      maxLife: 0.62,
      targetScale: targetScale * 2.8,
    });

    // 3. Shrapnel, ember sparks & dark smoke billows
    this.spawnBurst(x, FLIGHT_Y, z, '#FF6E00', 18, true);
  }

  private scheduleNextTick() {
    if (this.destroyed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.destroyed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick() {
    if (this.destroyed) return;
    const now = performance.now();
    const rawMs = now - this.lastTs;
    this.lastTs = now;
    const dt = Math.min(Math.max(rawMs / 1000, 0.001), 0.05);

    if (rawMs > 0) {
      this.frameMs = this.frameMs * 0.9 + rawMs * 0.1;
      this.fps = Math.round(1000 / Math.max(this.frameMs, 1));
    }

    if (!this.paused) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.update(dt);
      }
    }

    if (this.composer && !this.isSoftwareGl && this.qualityMode === 'HD') {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Render 3D Metallic Virtual Flight Joystick (bottom-left) & 3D Tactical Bomb Button (bottom-right)
    if (this.mode === 'combat' && (this.joystickRoot || this.bombRoot)) {
      const w = Math.max(1, this.mountEl.clientWidth);
      const h = Math.max(1, this.mountEl.clientHeight);
      this.renderer.autoClear = false;
      this.renderer.setScissorTest(true);

      if (this.joystickRoot) {
        const jSize = this.joyViewportSize;
        this.renderer.setViewport(this.joyPadX, this.joyPadY, jSize, jSize);
        this.renderer.setScissor(this.joyPadX, this.joyPadY, jSize, jSize);
        this.renderer.clearDepth();
        this.renderer.render(this.joystickScene, this.joystickCamera);
      }

      if (this.bombRoot) {
        const bSize = this.bombViewportSize;
        const bx = Math.max(0, w - this.bombPadX - bSize);
        this.renderer.setViewport(bx, this.bombPadY, bSize, bSize);
        this.renderer.setScissor(bx, this.bombPadY, bSize, bSize);
        this.renderer.clearDepth();
        this.renderer.render(this.bombScene, this.bombCamera);
      }

      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, w, h);
      this.renderer.autoClear = true;
    }

    this.scheduleNextTick();
  }

  private update(dt: number) {
    this.totalTime += dt;
    this.oceanHelper.updateTime(this.totalTime);
    this.patrolCarrierWake?.updateTime(this.totalTime);

    // Animate Military Camp rotating radar dishes & scanning AA turrets
    if (this.activeZoneIndex === 3) {
      for (let i = 0; i < this.animatedRadars.length; i++) {
        this.animatedRadars[i].rotation.y += 1.45 * dt;
      }
      for (let i = 0; i < this.animatedAATurrets.length; i++) {
        this.animatedAATurrets[i].rotation.y = Math.sin(this.totalTime * 1.15 + i * 2.1) * 1.4;
      }
    }

    // Scroll LOD terrain & attached Camp/City chunks seamlessly
    const scrollSpd = 18;
    this.terrainA.position.z += scrollSpd * dt;
    this.terrainB.position.z += scrollSpd * dt;
    if (this.terrainA.position.z > 140) this.terrainA.position.z = this.terrainB.position.z - 160;
    if (this.terrainB.position.z > 140) this.terrainB.position.z = this.terrainA.position.z - 160;
    this.terrainA.update(this.camera);
    this.terrainB.update(this.camera);

    // Drift 3D volumetric cloud banks
    for (const c of this.clouds) {
      c.group.position.z += c.speed * dt;
      if (c.group.position.z > 32) {
        c.group.position.z = -95;
      }
    }

    // Patrol Nimitz Carrier (Scene 1)
    if (this.patrolCarrier && this.patrolCarrier.visible) {
      this.patrolCarrier.position.z += 2.2 * dt;
      if (this.patrolCarrier.position.z > 28) this.patrolCarrier.position.z = -75;
      if (this.patrolCarrierRadar) {
        this.patrolCarrierRadar.rotation.y += 1.6 * dt;
      }
    }

    this.updateCameraDamping(dt);

    if (this.mode === 'preview') {
      if (this.playerGroup) {
        const nextX = Math.sin(this.totalTime * 0.65) * 4.5;
        const nextZ = 3 + Math.cos(this.totalTime * 0.45) * 2.0;
        const targetBank = -Math.cos(this.totalTime * 0.65) * 0.32;
        this.playerBank = THREE.MathUtils.damp(this.playerBank, targetBank, 5, dt);
        this.playerThrottle = THREE.MathUtils.damp(
          this.playerThrottle,
          0.26 + Math.abs(this.playerBank) * 0.95,
          6,
          dt
        );
        this.playerX = nextX;
        this.playerZ = nextZ;
        this.playerGroup.position.set(
          this.playerX,
          FLIGHT_Y + Math.sin(this.totalTime * 2) * 0.35,
          this.playerZ
        );
        this.playerGroup.rotation.set(0.05, 0, this.playerBank);
        this.playerGroup.updateMatrixWorld();
        this.updateAfterburnerUniforms(this.playerGroup, this.playerThrottle);

        const gIntensity = Math.min(1.0, Math.abs(this.playerBank) * 1.8);
        _vec3.set(-3.55, 0.02, 1.1).applyMatrix4(this.playerGroup.matrixWorld);
        this.stepWingtipVortex(this.playerLeftVortex, _vec3.x, _vec3.y, _vec3.z, gIntensity, -1, dt);
        _vec3.set(3.55, 0.02, 1.1).applyMatrix4(this.playerGroup.matrixWorld);
        this.stepWingtipVortex(this.playerRightVortex, _vec3.x, _vec3.y, _vec3.z, gIntensity, 1, dt);
      }
      this.updateWingmenTransforms(dt);
      this.updateVaporCones(dt);
      this.rebuildVortexRibbonMesh();
      return;
    }

    // COMBAT MODE
    if (this.shakeIntensity > 0) this.shakeIntensity = Math.max(0, this.shakeIntensity - 2.4 * dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt);
    if (this.overdriveTimer > 0) this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    if (this.droneOverclockTimer > 0) this.droneOverclockTimer = Math.max(0, this.droneOverclockTimer - dt);

    // Physical spring-back animation for 3D Tactical Bomb Button cap
    if (this.bombPressSpring > 0) {
      this.bombPressSpring = Math.max(0, this.bombPressSpring - dt * 5.2);
    }
    if (this.bombCapPivot) {
      this.bombCapPivot.position.y = this.bombCapRestY - this.bombPressSpring * 0.16;
    }
    if (this.bombRoot) {
      this.bombRoot.rotation.y = Math.sin(this.totalTime * 1.4) * 0.08;
    }

    // Update cascading screen-wide Tactical Bomb explosions (fireballs & shockwaves)
    if (this.bombBlastQueue.length > 0) {
      const remaining: BombBlastEvent[] = [];
      for (const ev of this.bombBlastQueue) {
        ev.delay -= dt;
        if (ev.delay <= 0) {
          this.spawnBombExplosionVisual(ev.x, ev.z, ev.scale);
        } else {
          remaining.push(ev);
        }
      }
      this.bombBlastQueue = remaining;
    }
    if (this.bombFireballs.length > 0) {
      const aliveFb: BombFireball3D[] = [];
      for (const fb of this.bombFireballs) {
        fb.life -= dt;
        if (fb.life <= 0) {
          this.scene.remove(fb.mesh);
          (fb.mesh.material as THREE.Material).dispose();
          continue;
        }
        const prog = 1 - fb.life / fb.maxLife;
        const ease = 1 - Math.pow(1 - prog, 2.2);
        fb.mesh.scale.setScalar(0.4 + ease * fb.targetScale);
        fb.mesh.rotation.y += 2.2 * dt;
        const m = fb.mesh.material as THREE.MeshStandardMaterial;
        m.opacity = Math.max(0, (1 - prog) * 0.88);
        m.emissiveIntensity = 1.55 * (1 - prog * 0.65);
        aliveFb.push(fb);
      }
      this.bombFireballs = aliveFb;
    }
    if (this.bombShockwaves.length > 0) {
      const aliveSw: BombShockwave3D[] = [];
      for (const sw of this.bombShockwaves) {
        sw.life -= dt;
        if (sw.life <= 0) {
          this.scene.remove(sw.mesh);
          (sw.mesh.material as THREE.Material).dispose();
          continue;
        }
        const prog = 1 - sw.life / sw.maxLife;
        sw.mesh.scale.setScalar(0.6 + prog * sw.targetScale);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - prog) * 0.74);
        aliveSw.push(sw);
      }
      this.bombShockwaves = aliveSw;
    }

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      const flicker = 0.7 + Math.random() * 0.6;
      this.muzzleFlashLeft.visible = true;
      this.muzzleFlashRight.visible = true;
      this.muzzleFlashLeft.position.set(this.playerX - 0.56, FLIGHT_Y - 0.1, this.playerZ - 1.35);
      this.muzzleFlashRight.position.set(this.playerX + 0.56, FLIGHT_Y - 0.1, this.playerZ - 1.35);
      this.muzzleFlashLeft.scale.set(1.3 * flicker, 1.3 * flicker, 1.7 * flicker);
      this.muzzleFlashRight.scale.set(1.3 * flicker, 1.3 * flicker, 1.7 * flicker);
    } else {
      this.muzzleFlashLeft.visible = false;
      this.muzzleFlashRight.visible = false;
    }

    this.weaponLight.intensity = Math.max(0, this.weaponLight.intensity - 12 * dt);

    if (this.bombFxTimer > 0) {
      this.bombFxTimer = Math.max(0, this.bombFxTimer - dt);
      const progress = 1 - this.bombFxTimer / 1.4;
      this.bombFxMesh.scale.setScalar(1 + progress * 24);
      (this.bombFxMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - progress);
      if (this.bombFxTimer <= 0) this.bombFxMesh.visible = false;
    }

    let mx = 0;
    let mz = 0;
    if (this.heldKeys.has('ArrowLeft') || this.heldKeys.has('KeyA')) mx -= 1;
    if (this.heldKeys.has('ArrowRight') || this.heldKeys.has('KeyD')) mx += 1;
    if (this.heldKeys.has('ArrowUp') || this.heldKeys.has('KeyW')) mz -= 1;
    if (this.heldKeys.has('ArrowDown') || this.heldKeys.has('KeyS')) mz += 1;

    if (mx !== 0 || mz !== 0) {
      const len = Math.hypot(mx, mz);
      const nx = mx / len;
      const nz = mz / len;
      this.playerX = THREE.MathUtils.clamp(
        this.playerX + nx * this.fighterSpec.speed * dt,
        -ARENA_HALF_X,
        ARENA_HALF_X
      );
      this.playerZ = THREE.MathUtils.clamp(
        this.playerZ + nz * this.fighterSpec.speed * dt,
        ARENA_MIN_Z,
        ARENA_MAX_Z
      );
      this.playerBank = THREE.MathUtils.damp(this.playerBank, -nx * 0.55, 10, dt);
      this.playerPitch = THREE.MathUtils.damp(this.playerPitch, -nz * 0.16, 8, dt);
      this.joyStickTiltX = THREE.MathUtils.damp(this.joyStickTiltX, nz * 0.5, 14, dt);
      this.joyStickTiltZ = THREE.MathUtils.damp(this.joyStickTiltZ, -nx * 0.5, 14, dt);
    } else if ((this.joyActive || this.virtualJoystick) && this.dragging) {
      this.playerX = THREE.MathUtils.clamp(
        this.playerX + this.joyVecX * this.fighterSpec.speed * dt,
        -ARENA_HALF_X,
        ARENA_HALF_X
      );
      this.playerZ = THREE.MathUtils.clamp(
        this.playerZ + this.joyVecY * this.fighterSpec.speed * dt,
        ARENA_MIN_Z,
        ARENA_MAX_Z
      );
      this.playerBank = THREE.MathUtils.damp(this.playerBank, -this.joyVecX * 0.55, 10, dt);
      this.playerPitch = THREE.MathUtils.damp(this.playerPitch, -this.joyVecY * 0.16, 8, dt);
      this.joyStickTiltX = THREE.MathUtils.damp(this.joyStickTiltX, this.joyVecY * 0.52, 16, dt);
      this.joyStickTiltZ = THREE.MathUtils.damp(this.joyStickTiltZ, -this.joyVecX * 0.52, 16, dt);
    } else {
      this.joyStickTiltX = THREE.MathUtils.damp(this.joyStickTiltX, 0, 14, dt);
      this.joyStickTiltZ = THREE.MathUtils.damp(this.joyStickTiltZ, 0, 14, dt);
      if (!this.dragging) {
        this.playerBank = THREE.MathUtils.damp(this.playerBank, 0, 8, dt);
        this.playerPitch = THREE.MathUtils.damp(this.playerPitch, 0, 8, dt);
      }
    }

    if (this.joystickStickPivot) {
      this.joystickStickPivot.rotation.set(this.joyStickTiltX, 0, this.joyStickTiltZ);
    }

    if (this.playerGroup) {
      const blinkHide = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 18) % 2 === 0;
      this.playerGroup.visible = !blinkHide;
      this.playerGroup.position.set(this.playerX, FLIGHT_Y, this.playerZ);
      this.playerGroup.rotation.set(this.playerPitch, 0, this.playerBank);
      this.playerGroup.updateMatrixWorld();
    }

    // Dynamic Jet Afterburner Throttle, G-Force Wingtip Vortices & Supersonic Prandtl-Glauert Vapor Cones
    const safeDt = Math.max(0.001, dt);
    const velX = (this.playerX - this.prevPlayerX) / safeDt;
    const velZ = (this.playerZ - this.prevPlayerZ) / safeDt;
    const speed = Math.hypot(velX, velZ);
    const forwardClimb = Math.max(0, -velZ);
    const bankRate = Math.abs(this.playerBank - this.prevPlayerBank) / safeDt;
    const speedAccel = (speed - this.prevPlayerSpeed) / safeDt;

    const targetThrottle = Math.min(
      1.0,
      0.22 +
        Math.min(0.46, forwardClimb / 22) +
        Math.min(0.28, Math.abs(this.playerBank) * 0.52) +
        (this.overdriveTimer > 0 ? 0.35 : 0)
    );
    this.playerThrottle = THREE.MathUtils.damp(this.playerThrottle, targetThrottle, 7.5, dt);
    this.updateAfterburnerUniforms(this.playerGroup, this.playerThrottle);

    if (this.sonicCooldown > 0) this.sonicCooldown = Math.max(0, this.sonicCooldown - dt);
    const brokeMach =
      (speed > this.fighterSpec.speed * 0.85 && (speedAccel > 42 || forwardClimb > 16.5)) ||
      (this.playerThrottle > 0.8 && bankRate > 1.9);
    if (brokeMach && this.sonicCooldown <= 0 && this.playerGroup) {
      this.triggerVaporCone(this.playerGroup, 0.72, 0.12, 0.48);
      this.sound.playSonicBoomThump(this.playerX);
      this.sonicCooldown = 1.55;
    }

    if (this.playerGroup) {
      const gForceIntensity = Math.min(
        1.0,
        Math.abs(this.playerBank) * 1.45 +
          bankRate * 0.24 +
          Math.min(0.45, forwardClimb / 24) +
          (this.overdriveTimer > 0 ? 0.32 : 0)
      );
      _vec3.set(-3.55, 0.02, 1.1).applyMatrix4(this.playerGroup.matrixWorld);
      this.stepWingtipVortex(this.playerLeftVortex, _vec3.x, _vec3.y, _vec3.z, gForceIntensity, -1, dt);
      _vec3.set(3.55, 0.02, 1.1).applyMatrix4(this.playerGroup.matrixWorld);
      this.stepWingtipVortex(this.playerRightVortex, _vec3.x, _vec3.y, _vec3.z, gForceIntensity, 1, dt);
    }

    this.prevPlayerX = this.playerX;
    this.prevPlayerZ = this.playerZ;
    this.prevPlayerBank = this.playerBank;
    this.prevPlayerSpeed = speed;

    this.updateWingmenTransforms(dt);
    this.updateActiveDrones(dt);
    this.updateVaporCones(dt);

    if (this.blackHoleTimer > 0) {
      this.blackHoleTimer -= dt;
      for (const e of this.enemies) {
        e.x += (0 - e.x) * 3.0 * dt;
        e.z += (-8 - e.z) * 3.0 * dt;
        e.hp -= 85 * dt;
      }
    }

    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0) {
      this.fireWeapons();
      this.fireCooldown = this.overdriveTimer > 0 ? 0.082 : 0.105;
    }

    this.syncTimer += dt;
    if (this.channel && this.syncTimer >= 0.033) {
      this.syncTimer = 0;
      this.channel.postMessage({
        sender: this.localSlot,
        fighterId: this.fighterSpec.id,
        x: this.playerX,
        z: this.playerZ,
      });
      const now = performance.now();
      for (const [k, mate] of this.remoteMates) {
        if (now - mate.lastSeen > 2500) {
          if (mate.group) {
            this.scene.remove(mate.group);
            mate.dispose?.();
          }
          this.remoteMates.delete(k);
        } else if (mate.group) {
          mate.group.position.set(mate.x, FLIGHT_Y, mate.z);
        }
      }
    }

    const tier = getDifficultyTier(this.stage);
    if (!this.boss) {
      if (this.warningTimer > 0) {
        this.warningTimer -= dt;
        if (this.warningTimer <= 0) {
          this.spawnBoss();
        }
      } else {
        const targetIntensity = this.enemies.length > 0 ? 'combat' : 'patrol';
        if (this.activeMusicIntensity !== targetIntensity) {
          this.activeMusicIntensity = targetIntensity;
          this.sound.setMusicState(targetIntensity);
        }

        this.stageTimer -= dt;
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnEnemyWave(tier.densityMult, tier.hpMult, tier.bulletSpeedMult);
          this.spawnTimer = Math.max(0.45, 1.25 / tier.densityMult);
        }
        if (this.stageTimer <= 0) {
          this.stageTimer = 0;
          this.warningTimer = 2.6;
          this.upcomingBossName = generateBossCommanderName(this.stage, this.bossesDefeatedRun);
          this.sound.setAudioState('STATE_BOSS_WARNING');
          this.callbacks.onAchievement('first_sortie');
        }
      }
    } else {
      if (this.activeMusicIntensity !== 'boss') {
        this.activeMusicIntensity = 'boss';
        this.sound.setAudioState('STATE_BOSS_COMBAT');
      }
      this.updateBoss(dt, tier.bulletSpeedMult, tier.densityMult);
    }

    this.updateBullets(dt);
    this.updateCasings(dt);
    this.updateElectricArcs(dt);
    this.updateEnemies(dt, tier.bulletSpeedMult, tier.densityMult);
    this.updatePowerUps(dt);
    this.updateParticles(dt);
    this.syncInstancedMeshes();

    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private updateCameraDamping(dt: number) {
    const aspect = this.camera.aspect || 1;
    const targetFov = aspect < 0.72 ? 56 : aspect < 1.1 ? 49 : 42;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
      if (this.ssaoPass) {
        this.ssaoPass.ssaoMaterial.uniforms['cameraProjectionMatrix'].value.copy(
          this.camera.projectionMatrix
        );
        this.ssaoPass.ssaoMaterial.uniforms['cameraInverseProjectionMatrix'].value.copy(
          this.camera.projectionMatrixInverse
        );
      }
    }

    const isChase = this.cameraView === 'chase' && this.mode === 'combat';
    const targetCamX =
      (isChase ? this.playerX * 0.55 : this.playerX * 0.16) +
      (Math.random() - 0.5) * this.shakeIntensity;
    const targetCamY = isChase ? 14.5 : aspect < 0.8 ? 33 : 28;
    const targetCamZ = isChase ? this.playerZ + 17 : 26;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetCamX, 7, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetCamY, 6, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetCamZ, 6, dt);

    const lookZ = isChase ? this.playerZ - 16 : -6;
    this.camera.lookAt(this.playerX * 0.15, 2.5, lookZ);
  }

  private updateWingmenTransforms(dt: number) {
    for (let i = 0; i < this.wingmenMeshes.length; i++) {
      const off = (i - (this.wingmenMeshes.length - 1) / 2) * 3.8;
      const wx = THREE.MathUtils.clamp(this.playerX + off, -ARENA_HALF_X, ARENA_HALF_X);
      const wz = Math.min(ARENA_MAX_Z, this.playerZ + 2.8 + Math.abs(off) * 0.2);
      const wg = this.wingmenMeshes[i].group;
      wg.position.x = THREE.MathUtils.damp(wg.position.x, wx, 8, dt);
      wg.position.y = FLIGHT_Y - 0.3;
      wg.position.z = THREE.MathUtils.damp(wg.position.z, wz, 8, dt);
      wg.rotation.z = this.playerBank * 0.85;
      wg.updateMatrixWorld();
      this.updateAfterburnerUniforms(wg, 0.24 + this.playerThrottle * 0.68);

      const wv = this.wingmenVortices[i];
      if (wv) {
        const wingG = Math.min(1.0, Math.abs(wg.rotation.z) * 1.65 + (this.overdriveTimer > 0 ? 0.28 : 0));
        _vec3.set(-3.55, 0.02, 1.1).applyMatrix4(wg.matrixWorld);
        this.stepWingtipVortex(wv.left, _vec3.x, _vec3.y, _vec3.z, wingG, -1, dt);
        _vec3.set(3.55, 0.02, 1.1).applyMatrix4(wg.matrixWorld);
        this.stepWingtipVortex(wv.right, _vec3.x, _vec3.y, _vec3.z, wingG, 1, dt);
      }
    }
  }

  private acquireTrailBuffer(): TrailBufferPoolItem {
    return (
      this.trailPool.pop() ?? {
        x: new Float32Array(MAX_TRAIL_PTS),
        y: new Float32Array(MAX_TRAIL_PTS),
        z: new Float32Array(MAX_TRAIL_PTS),
      }
    );
  }

  private releaseTrailBuffer(b: Bullet3D) {
    if (b.trail) {
      this.trailPool.push(b.trail);
      b.trail = undefined;
    }
  }

  private spawnBullet(b: Bullet3D) {
    if (this.bullets.length >= this.maxTracers + this.maxMissiles + 90) return;
    const trail = this.acquireTrailBuffer();
    let headX = b.x;
    let headY = b.y;
    let headZ = b.z;
    if (b.kind === 'missile') {
      const spd = Math.max(0.1, Math.hypot(b.vx, b.vy, b.vz));
      const tailOffset = (b.isDroneMissile ? 1.15 : 0.78) * b.scale;
      headX -= (b.vx / spd) * tailOffset;
      headY -= (b.vy / spd) * tailOffset;
      headZ -= (b.vz / spd) * tailOffset;
    }
    trail.x[0] = headX;
    trail.y[0] = headY;
    trail.z[0] = headZ;
    trail.x[1] = headX - b.vx * 0.035;
    trail.y[1] = headY - b.vy * 0.035;
    trail.z[1] = headZ - b.vz * 0.035;
    b.trail = trail;
    b.trailCount = 2;
    b.age = 0;
    b.dying = false;
    b.fade = 1.0;
    this.bullets.push(b);
  }

  private spawnCasing(x: number, y: number, z: number, side: number) {
    if (this.casings.length >= this.maxCasings) return;
    this.casings.push({
      x,
      y,
      z,
      vx: side * (3.2 + Math.random() * 2.5),
      vy: 1.8 + Math.random() * 1.4,
      vz: 4.0 + Math.random() * 2.0,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      life: 0.75,
    });
  }

  private updateActiveDrones(dt: number) {
    if (this.activeDrones.length === 0) return;
    const offsets: [number, number][] = [
      [-2.6, 1.1],
      [2.6, 1.1],
      [-4.6, 2.3],
      [4.6, 2.3],
    ];
    const fireInterval = this.droneOverclockTimer > 0 ? 0.36 : 0.62;

    for (let i = 0; i < this.activeDrones.length; i++) {
      const d = this.activeDrones[i];
      d.phase += dt * 4.2;
      const [ox, oz] = offsets[i] ?? [0, 2];
      const tx = THREE.MathUtils.clamp(this.playerX + ox, -ARENA_HALF_X, ARENA_HALF_X);
      const tz = THREE.MathUtils.clamp(this.playerZ + oz, ARENA_MIN_Z, ARENA_MAX_Z);
      const ty = FLIGHT_Y + 0.15 + Math.sin(d.phase) * 0.24;

      d.group.position.x = THREE.MathUtils.damp(d.group.position.x, tx, 10, dt);
      d.group.position.y = THREE.MathUtils.damp(d.group.position.y, ty, 10, dt);
      d.group.position.z = THREE.MathUtils.damp(d.group.position.z, tz, 10, dt);
      d.group.rotation.z = THREE.MathUtils.damp(d.group.rotation.z, this.playerBank * 0.9, 10, dt);
      this.updateAfterburnerUniforms(d.group, this.droneOverclockTimer > 0 ? 0.84 : 0.28 + this.playerThrottle * 0.35);

      d.fireTimer -= dt;
      if (d.fireTimer <= 0) {
        d.fireTimer = fireInterval;
        // Lock onto nearest enemy unit or active Warlord boss and launch clearly visible 3D homing missile
        let targetX = d.group.position.x;
        let targetY = FLIGHT_Y;
        let targetZ = -26;
        let bestDist = Infinity;
        for (const e of this.enemies) {
          if (e.hp <= 0 || e.z > 12) continue;
          const dist = Math.hypot(e.x - d.group.position.x, e.z - d.group.position.z);
          if (dist < bestDist) {
            bestDist = dist;
            targetX = e.x;
            targetY = e.y;
            targetZ = e.z;
          }
        }
        if (
          this.boss &&
          (bestDist === Infinity ||
            Math.hypot(this.boss.x - d.group.position.x, this.boss.z - d.group.position.z) < bestDist)
        ) {
          targetX = this.boss.x;
          targetY = this.boss.y;
          targetZ = this.boss.z;
        }

        const side = (d.shotCount % 2 === 0 ? -1 : 1) * 0.46;
        d.shotCount += 1;

        // Spawn clearly ahead and outboard of the drone hull so the full 3D missile silhouette is immediately readable
        const spawnX = d.group.position.x + side;
        const spawnY = d.group.position.y - 0.08;
        const spawnZ = d.group.position.z - 1.48;

        const dx = targetX - spawnX;
        const dy = targetY - spawnY;
        const dz = targetZ - spawnZ;
        const len = Math.max(0.1, Math.hypot(dx, dy, dz));
        const spd = 34;

        this.sound.playDroneMissile();
        // Subtle ignition spark burst cleanly outside pylon rail
        if (this.particles.length < this.maxParticles) {
          this.particles.push({
            active: true,
            x: spawnX,
            y: spawnY,
            z: spawnZ + 0.6,
            vx: side * 2.5,
            vy: 0.4,
            vz: 4.0,
            life: 0.2,
            maxLife: 0.2,
            size: 0.48,
            color: COL_TRACER_HOT,
            isSmoke: false,
          });
        }

        this.spawnBullet({
          active: true,
          isPlayer: true,
          kind: 'missile',
          isDroneMissile: true,
          x: spawnX,
          y: spawnY,
          z: spawnZ,
          vx: (dx / len) * spd * 0.72 + side * 12,
          vy: (dy / len) * spd + 1.5,
          vz: (dz / len) * spd,
          scale: 1.08,
          damageMult: 0.85 + (this.weaponLevel - 1) * 0.08,
          color: COL_TRACER_HOT,
          homing: true,
          piercing: false,
          splitting: false,
          smokeTimer: 0,
        });
      }
    }
  }

  private spawnElectricArc(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    life = 0.14
  ) {
    if (this.electricArcs.length >= 28) return;
    this.electricArcs.push({ x1, y1, z1, x2, y2, z2, life, maxLife: life });
    this.weaponLight.color.copy(COL_ELECTRIC_BLUE);
    this.weaponLight.position.set(x1, y1 + 0.5, z1 - 2);
    this.weaponLight.intensity = 1.95;
    this.sound.playElectricLaserSurge();
  }

  private fireWeapons() {
    const effectiveLv = Math.min(9, this.weaponLevel + (this.overdriveTimer > 0 ? 3 : 0));
    const projScale = 1.0 + (effectiveLv - 1) * 0.22;
    const damageMult = 1.0 + (effectiveLv - 1) * 0.34;
    const fIdx = FIGHTERS.findIndex((f) => f.id === this.fighterSpec.id);
    this.sound.playShot(fIdx);

    this.muzzleTimer = 0.055;
    this.spawnCasing(this.playerX - 0.6, FLIGHT_Y - 0.2, this.playerZ - 0.4, -1);
    this.spawnCasing(this.playerX + 0.6, FLIGHT_Y - 0.2, this.playerZ - 0.4, 1);

    const isElectricJet = this.fighterSpec.id === 'xf04' || this.fighterSpec.id === 'su57x';
    const isFireJet = this.fighterSpec.id === 'a24';
    const style = this.ammoStyle;

    const muzzleMat = this.muzzleFlashLeft.material as THREE.MeshBasicMaterial;
    muzzleMat.color.copy(
      style === 'dual_orange_blue' && isElectricJet ? COL_ELECTRIC_BLUE : COL_TRACER_ORANGE
    );

    this.weaponLight.color.copy(
      style === 'dual_orange_blue' || isElectricJet ? COL_ELECTRIC_BLUE : COL_TRACER_ORANGE
    );
    this.weaponLight.position.set(this.playerX, FLIGHT_Y + 0.3, this.playerZ - 1.5);
    this.weaponLight.intensity = 1.38 + Math.min(0.75, effectiveLv * 0.08);

    const baseStreams = this.fighterSpec.id === 'su57x' ? 3 : 2;
    const count = Math.min(9, baseStreams + Math.floor((effectiveLv - 1) * 0.95));
    const mid = (count - 1) / 2;
    const barrelOffset = 0.44 + Math.min(0.46, (effectiveLv - 1) * 0.065);
    const spreadArc = 1.75 + (effectiveLv - 1) * 0.52;

    for (let i = 0; i < count; i++) {
      const off = i - mid;
      const isOuterStream = i === 0 || i === count - 1;
      const isOuterMissile =
        (this.fighterSpec.id === 'vx99' && isOuterStream) ||
        (this.fighterSpec.id === 'fa38' && effectiveLv >= 3 && (i === 0 || (effectiveLv >= 5 && i === count - 1))) ||
        (effectiveLv >= 4 && isOuterStream);

      let kind: ProjectileKind = 'tracer';
      let col = COL_TRACER_ORANGE;

      if (isOuterMissile) {
        kind = 'missile';
        col =
          this.fighterSpec.id === 'fa38'
            ? COL_EMERALD_TORP
            : isElectricJet || style === 'dual_orange_blue'
              ? COL_ELECTRIC_BLUE
              : COL_TRACER_HOT;
      } else if (style === 'ember_flame' || isFireJet) {
        kind = style === 'ember_flame' || i % 2 === 0 ? 'fire' : 'tracer';
        col = kind === 'fire' ? COL_FIRE_AMBER : COL_TRACER_ORANGE;
      } else if (style === 'dual_orange_blue') {
        const useBlue =
          (count >= 3 && isOuterStream) ||
          (count === 2 && i === 1) ||
          (isElectricJet && i % 2 === 0);
        kind = useBlue ? 'electric' : 'tracer';
        col = useBlue ? COL_ELECTRIC_BLUE : COL_TRACER_ORANGE;
      } else if (isElectricJet) {
        kind = i % 2 === 0 ? 'electric' : 'tracer';
        col = kind === 'electric' ? COL_ELECTRIC_BLUE : COL_TRACER_ORANGE;
      } else {
        col = i === Math.round(mid) ? COL_TRACER_HOT : COL_TRACER_ORANGE;
      }

      const vx =
        this.fighterSpec.id === 'su57x'
          ? off * (3.6 + effectiveLv * 0.48)
          : this.fighterSpec.id === 'sr91'
            ? Math.sin(this.totalTime * 10 + i) * (3.2 + effectiveLv * 0.45) + off * 1.2
            : off * spreadArc;

      this.spawnBullet({
        active: true,
        isPlayer: true,
        kind,
        x: this.playerX + off * barrelOffset,
        y: FLIGHT_Y,
        z: this.playerZ - 1.85,
        vx,
        vy: 0,
        vz: kind === 'missile' ? -44 : -56,
        scale: projScale,
        damageMult,
        color: col,
        homing: this.fighterSpec.id === 'vx99' && isOuterStream,
        piercing: this.fighterSpec.id === 'xf04' || effectiveLv >= 6,
        splitting: this.fighterSpec.id === 'fa38' && effectiveLv >= 3 && i === 0,
        smokeTimer: 0,
      });
    }

    // Constantly glowing electric blue laser beams (xf04, Lv >= 4, or Dual-Tone wing edge energy)
    if (this.fighterSpec.id === 'xf04' || effectiveLv >= 4 || style === 'dual_orange_blue') {
      const targetZ = this.boss ? this.boss.z : -28;
      const beamPairs =
        this.fighterSpec.id === 'xf04'
          ? Math.min(4, 1 + Math.floor(effectiveLv / 2))
          : 1;
      for (let b = 0; b < beamPairs; b++) {
        const bxOff = 0.52 + b * (0.36 + effectiveLv * 0.05);
        this.spawnElectricArc(
          this.playerX - bxOff,
          FLIGHT_Y,
          this.playerZ - 1.85,
          this.playerX - bxOff * 1.18,
          FLIGHT_Y,
          targetZ,
          0.095
        );
        this.spawnElectricArc(
          this.playerX + bxOff,
          FLIGHT_Y,
          this.playerZ - 1.85,
          this.playerX + bxOff * 1.18,
          FLIGHT_Y,
          targetZ,
          0.095
        );
      }
    } else if (this.fighterSpec.id === 'su57x' && this.enemies.length > 0) {
      const tgt = this.enemies[0];
      if (tgt.z > -26 && tgt.z < 12) {
        const arcs = Math.min(3, 1 + Math.floor(effectiveLv / 3));
        for (let a = 0; a < arcs; a++) {
          this.spawnElectricArc(
            this.playerX + (a - (arcs - 1) * 0.5) * 0.3,
            FLIGHT_Y,
            this.playerZ - 1.85,
            tgt.x,
            tgt.y,
            tgt.z,
            0.11
          );
        }
      }
    }

    // AI Wingmen fire continuous glowing orange streams scaling cleanly with player wing power
    for (const w of this.wingmenMeshes) {
      this.spawnBullet({
        active: true,
        isPlayer: true,
        kind: style === 'ember_flame' ? 'fire' : 'tracer',
        x: w.group.position.x,
        y: FLIGHT_Y - 0.3,
        z: w.group.position.z - 1.4,
        vx: 0,
        vy: 0,
        vz: -50,
        scale: Math.min(1.6, 0.95 + (effectiveLv - 1) * 0.12),
        damageMult: 0.8 + (effectiveLv - 1) * 0.12,
        color: style === 'dual_orange_blue' ? COL_ELECTRIC_BLUE : COL_TRACER_ORANGE,
        homing: false,
        piercing: false,
        splitting: false,
        smokeTimer: 0,
      });
    }
  }

  private spawnEnemyWave(density: number, hpMult: number, speedMult: number) {
    if (!this.assets) return;
    const tierInfo = getEnemyUpgradeTier(this.stage);
    const count = Math.min(4, 1 + Math.floor(this.stage / 3) + (density > 1.5 ? 1 : 0));
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const aiPatterns: EnemyAiPattern[] = ['flank_left', 'flank_right', 'sine_weave', 'dive_strike'];
    const weaponKinds: ProjectileKind[] = ['tracer', 'missile', 'fire', 'electric'];

    for (let i = 0; i < count; i++) {
      const roll = (this.stage + i + this.enemySeq) % 3;
      const kind: EnemyUnit3D['kind'] = roll === 0 ? 'jet' : roll === 1 ? 'heli' : 'tank';
      const aiPattern = aiPatterns[(this.enemySeq + i + Math.floor(Math.random() * 4)) % aiPatterns.length];
      const weaponKind =
        kind === 'tank'
          ? Math.random() > 0.45
            ? 'fire'
            : 'missile'
          : kind === 'heli'
            ? Math.random() > 0.5
              ? 'missile'
              : 'tracer'
            : weaponKinds[(this.stage + this.enemySeq + i) % weaponKinds.length];

      const startX =
        aiPattern === 'flank_left'
          ? -12 - Math.random() * 2
          : aiPattern === 'flank_right'
            ? 12 + Math.random() * 2
            : (Math.random() - 0.5) * 22;
      const ez = -34 - i * 4.8;

      let mesh: THREE.Group;
      let ey = FLIGHT_Y;
      let hp = 42 * hpMult * tierInfo.hpMult;
      let rotorMain: THREE.Object3D | undefined;
      let rotorTail: THREE.Object3D | undefined;
      let turretPivot: THREE.Object3D | undefined;

      const scaleJitter = 0.92 + ((this.enemySeq + i) % 4) * 0.08;
      const tierCamo = this.assets.enemyTierCamos[tierInfo.tier - 1];

      if (kind === 'jet') {
        const hostileSpec = FIGHTERS[(this.stage + i + this.enemySeq) % FIGHTERS.length];
        const sharedCamo =
          tierInfo.tier >= 2
            ? tierCamo
            : this.assets.enemyJetCamos[(this.stage + i + this.enemySeq) % this.assets.enemyJetCamos.length];
        mesh = instantiateFighterFromGlb(
          hostileSpec,
          this.assets.templates,
          maxAniso,
          true,
          sharedCamo
        ).group;
        mesh.scale.setScalar(0.5 * scaleJitter);
        mesh.rotation.y = Math.PI;
      } else if (kind === 'heli') {
        mesh = this.assets.templates.helicopter.clone(true);
        if (tierInfo.tier >= 2) {
          applyTextureSetToGroup(mesh, tierCamo, ['olive_camo']);
        }
        mesh.scale.setScalar(0.55 * scaleJitter);
        mesh.rotation.y = Math.PI;
        ey = 4.5 + (i % 2) * 0.6;
        hp = 58 * hpMult * tierInfo.hpMult;
        rotorMain = mesh.getObjectByName('MainRotor');
        rotorTail = mesh.getObjectByName('TailRotor');
      } else {
        mesh = this.assets.templates.tank.clone(true);
        const tankCamo =
          tierInfo.tier >= 2
            ? tierCamo
            : this.assets.enemyTankCamos[(this.stage + i + this.enemySeq) % this.assets.enemyTankCamos.length];
        applyTextureSetToGroup(mesh, tankCamo, ['tank_camo', 'era_reactive']);
        mesh.scale.setScalar(0.68 * scaleJitter);
        mesh.rotation.y = Math.PI;
        ey = 0.4;
        hp = 82 * hpMult * tierInfo.hpMult;
        turretPivot = mesh.getObjectByName('TurretPivot');
      }

      attachTierUpgradeHardware(mesh, kind, tierInfo.tier);
      const tierRadar = mesh.getObjectByName('TierRadarDish');

      mesh.position.set(startX, ey, ez);
      this.scene.add(mesh);

      const isEnemyJet = kind === 'jet';
      this.enemies.push({
        id: ++this.enemySeq,
        kind,
        tier: tierInfo.tier,
        aiPattern,
        weaponKind,
        phase: Math.random() * Math.PI * 2,
        dustTimer: Math.random() * 0.12,
        mesh,
        x: startX,
        y: ey,
        z: ez,
        vx:
          kind === 'tank'
            ? 0
            : aiPattern === 'flank_left'
              ? 4.2
              : aiPattern === 'flank_right'
                ? -4.2
                : (Math.random() - 0.5) * 6.5,
        vz: (kind === 'tank' ? 8.5 : aiPattern === 'dive_strike' ? 12.2 : 10.2) * speedMult,
        hp,
        maxHp: hp,
        fireTimer: 0.65 + Math.random() * 0.9,
        hitFlash: 0,
        frozenTimer: 0,
        rotorMain,
        rotorTail,
        turretPivot,
        tierRadar,
        leftVortex: isEnemyJet ? this.acquireVortexTrail(this.enemySeq * 0.7) : undefined,
        rightVortex: isEnemyJet ? this.acquireVortexTrail(this.enemySeq * 0.7 + Math.PI) : undefined,
      });
    }
  }

  private spawnBoss() {
    if (!this.assets) return;
    const archetypes: BossArchetype[] =
      this.activeZoneIndex === 0
        ? ['carrier', 'dreadnought', 'tank_column', 'satellite']
        : ['dreadnought', 'tank_column', 'satellite'];
    const arch = archetypes[(this.stage - 1) % archetypes.length];
    const tier = getDifficultyTier(this.stage);
    const tierInfo = getEnemyUpgradeTier(this.stage);
    const commanderName =
      this.upcomingBossName ?? generateBossCommanderName(this.stage, this.bossesDefeatedRun);

    // High-command warlord takes meaningful tactical time to destroy even at max weapon/drone power
    const maxHp = (28000 * tier.hpMult + this.stage * 7500) * (1 + (tierInfo.tier - 1) * 0.18);
    const turretHp = 6500 * tier.hpMult + this.stage * 1600;

    let mesh: THREE.Group;
    let by = FLIGHT_Y + 0.8;
    let targetZ = -18;
    let wakeHelper: ReturnType<typeof createCarrierWakeMaterial> | undefined;

    if (arch === 'carrier') {
      mesh = this.assets.templates.carrier.clone(true);
      mesh.scale.setScalar(0.95);
      mesh.rotation.y = Math.PI / 2;
      by = -0.3;
      targetZ = -19;

      wakeHelper = createCarrierWakeMaterial(this.renderer.capabilities.getMaxAnisotropy());
      const wakeGeo = new THREE.PlaneGeometry(9.5, 28, 1, 1);
      wakeGeo.rotateX(-Math.PI / 2);
      const wakeMesh = new THREE.Mesh(wakeGeo, wakeHelper.material);
      wakeMesh.position.set(0, 0.55, 24);
      mesh.add(wakeMesh);
    } else if (arch === 'tank_column') {
      mesh = this.assets.templates.tank.clone(true);
      if (tierInfo.tier >= 2) {
        applyTextureSetToGroup(mesh, this.assets.enemyTierCamos[tierInfo.tier - 1], ['tank_camo', 'era_reactive']);
      }
      mesh.scale.setScalar(1.85);
      mesh.rotation.y = Math.PI;
      by = 0.5;
      targetZ = -17;
    } else {
      mesh = this.assets.templates.dreadnought.clone(true);
      if (tierInfo.tier >= 2) {
        applyTextureSetToGroup(mesh, this.assets.enemyTierCamos[tierInfo.tier - 1], ['dreadnought_armor']);
      }
      mesh.scale.setScalar(0.92);
      mesh.rotation.y = Math.PI;
      by = FLIGHT_Y + 1.2;
      targetZ = -18;
    }

    attachTierUpgradeHardware(mesh, 'boss', tierInfo.tier);

    mesh.position.set(0, by, -44);
    this.scene.add(mesh);

    this.boss = {
      archetype: arch,
      commanderName,
      tier: tierInfo.tier,
      mesh,
      x: 0,
      y: by,
      z: -44,
      targetZ,
      vx: 5.8 * tier.bulletSpeedMult,
      hp: maxHp,
      maxHp,
      phaseTimer: 0,
      patternIndex: 0,
      hitFlash: 0,
      frozenTimer: 0,
      leftTurret: mesh.getObjectByName('LeftTurret'),
      rightTurret: mesh.getObjectByName('RightTurret'),
      leftTurretHp: turretHp,
      rightTurretHp: turretHp,
      radar: mesh.getObjectByName('RadarArray') ?? mesh.getObjectByName('TurretPivot'),
      tierRadar: mesh.getObjectByName('TierRadarDish'),
      wakeHelper,
    };
    this.sound.startBossMusic();
    this.emitHud();
  }

  private updateBoss(dt: number, speedMult: number, densityMult: number) {
    const b = this.boss;
    if (!b) return;
    if (b.hitFlash > 0) b.hitFlash -= dt;
    b.wakeHelper?.updateTime(this.totalTime);
    if (b.tierRadar) b.tierRadar.rotation.y += 2.6 * dt;

    if (b.radar) {
      if (b.archetype === 'tank_column') {
        const ang = Math.atan2(this.playerX - b.x, this.playerZ - b.z);
        b.radar.rotation.y = ang - Math.PI;
      } else {
        b.radar.rotation.y += 1.8 * dt;
      }
    }

    if (b.frozenTimer > 0) {
      b.frozenTimer -= dt;
      return;
    }

    if (b.z < b.targetZ) {
      b.z += 9 * dt;
      b.mesh.position.set(b.x, b.y, b.z);
      return;
    }

    const hpRatio = b.hp / b.maxHp;
    const enragedMult = hpRatio < 0.3 ? 1.45 : hpRatio < 0.65 ? 1.2 : 1.0;

    b.x += b.vx * enragedMult * dt;
    if (b.x < -8.5 || b.x > 8.5) b.vx = -b.vx;
    b.mesh.position.set(b.x, b.y, b.z);

    b.phaseTimer += dt;
    const interval = Math.max(0.38, 0.92 / (densityMult * enragedMult));
    if (b.phaseTimer >= interval) {
      b.phaseTimer = 0;
      b.patternIndex = (b.patternIndex + 1) % 4;
      const spd = 16 * speedMult;

      if (b.patternIndex === 0) {
        // Glowing amber-orange tracer ring
        const ringCount = Math.min(20, 10 + Math.floor(this.stage / 2) + (hpRatio < 0.5 ? 4 : 0));
        for (let i = 0; i < ringCount; i++) {
          const ang = (i / ringCount) * Math.PI * 2 + this.totalTime * 0.45;
          this.spawnBullet({
            active: true,
            isPlayer: false,
            kind: 'tracer',
            x: b.x,
            y: FLIGHT_Y,
            z: b.z + 2.5,
            vx: Math.cos(ang) * spd,
            vy: 0,
            vz: Math.sin(ang) * spd,
            scale: 1.15,
            damageMult: 1.0,
            color: COL_HOSTILE_AMBER,
            homing: false,
            piercing: false,
            splitting: false,
            smokeTimer: 0,
          });
        }
      } else if (b.patternIndex === 1) {
        // Incendiary fire fan aimed at player (Tier 5 adds twin heavy mortar flanks)
        const base = Math.atan2(this.playerX - b.x, this.playerZ - b.z);
        const span = b.tier >= 5 ? 3 : 2;
        for (let k = -span; k <= span; k++) {
          const a = base + k * 0.16;
          this.spawnBullet({
            active: true,
            isPlayer: false,
            kind: 'fire',
            x: b.x,
            y: FLIGHT_Y,
            z: b.z + 2,
            vx: Math.sin(a) * spd * 1.15,
            vy: 0,
            vz: Math.cos(a) * spd * 1.15,
            scale: 1.2,
            damageMult: 1.0,
            color: COL_FIRE_AMBER,
            homing: false,
            piercing: false,
            splitting: false,
            smokeTimer: 0,
          });
        }
      } else if (b.patternIndex === 2) {
        // Wing Turret Missile & Tier 3/5 VLS Multi-Rack Barrage
        const missileSpread = b.tier >= 5 ? [-0.24, 0, 0.24] : b.tier >= 3 ? [-0.14, 0.14] : [0];
        [-4.2, 4.2].forEach((tx, idx) => {
          if ((idx === 0 && b.leftTurretHp <= 0) || (idx === 1 && b.rightTurretHp <= 0)) return;
          const a = Math.atan2(this.playerX - (b.x + tx), this.playerZ - b.z);
          missileSpread.forEach((off) => {
            this.spawnBullet({
              active: true,
              isPlayer: false,
              kind: 'missile',
              x: b.x + tx,
              y: FLIGHT_Y,
              z: b.z + 1.5,
              vx: Math.sin(a + off) * spd * 1.05,
              vy: 0,
              vz: Math.cos(a + off) * spd * 1.05,
              scale: 1.15,
              damageMult: 1.0,
              color: COL_HOSTILE_ORANGE,
              homing: false,
              piercing: false,
              splitting: false,
              smokeTimer: 0,
            });
          });
        });
      } else {
        // Phase 2/3 Electric Cobalt-Blue Laser Sweeps (intensified at Tier 4+)
        this.spawnElectricArc(b.x - 2.2, FLIGHT_Y, b.z + 2, this.playerX - 3, FLIGHT_Y, this.playerZ + 6, 0.25);
        this.spawnElectricArc(b.x + 2.2, FLIGHT_Y, b.z + 2, this.playerX + 3, FLIGHT_Y, this.playerZ + 6, 0.25);
        const base = Math.atan2(this.playerX - b.x, this.playerZ - b.z);
        const laserSpan = b.tier >= 4 ? 2 : 1;
        for (let k = -laserSpan; k <= laserSpan; k++) {
          const a = base + k * 0.2;
          this.spawnBullet({
            active: true,
            isPlayer: false,
            kind: 'electric',
            x: b.x,
            y: FLIGHT_Y,
            z: b.z + 2.2,
            vx: Math.sin(a) * spd * 1.25,
            vy: 0,
            vz: Math.cos(a) * spd * 1.25,
            scale: 1.25,
            damageMult: 1.0,
            color: COL_ELECTRIC_BLUE,
            homing: false,
            piercing: false,
            splitting: false,
            smokeTimer: 0,
          });
        }
      }
    }
  }

  private updateBullets(dt: number) {
    const next: Bullet3D[] = [];
    for (const b of this.bullets) {
      if (!b.active) {
        this.releaseTrailBuffer(b);
        continue;
      }

      if (b.dying) {
        b.fade = (b.fade ?? 1) - dt * 8.5;
        if (b.fade > 0) {
          next.push(b);
        } else {
          this.releaseTrailBuffer(b);
        }
        continue;
      }

      b.age = (b.age ?? 0) + dt;

      if (b.homing && b.isPlayer) {
        let tgtX: number | null = null;
        let tgtY = FLIGHT_Y;
        let tgtZ: number | null = null;
        if (this.enemies.length > 0) {
          let bestDist = Infinity;
          for (const e of this.enemies) {
            if (e.hp <= 0) continue;
            const d = Math.hypot(e.x - b.x, e.z - b.z);
            if (d < bestDist) {
              bestDist = d;
              tgtX = e.x;
              tgtY = e.y;
              tgtZ = e.z;
            }
          }
        }
        if (tgtX === null && this.boss) {
          tgtX = this.boss.x;
          tgtY = this.boss.y;
          tgtZ = this.boss.z;
        }
        if (tgtX !== null && tgtZ !== null) {
          const dx = tgtX - b.x;
          const dy = tgtY - b.y;
          const dz = tgtZ - b.z;
          const len = Math.max(0.1, Math.hypot(dx, dy, dz));
          const turnAccel = b.isDroneMissile ? 96 : 76;
          b.vx += (dx / len) * turnAccel * dt;
          b.vy += (dy / len) * 48 * dt;
          b.vz += (dz / len) * turnAccel * dt;
          if (b.isDroneMissile) {
            const curSpd = Math.hypot(b.vx, b.vy, b.vz);
            if (curSpd > 39) {
              const s = 39 / curSpd;
              b.vx *= s;
              b.vy *= s;
              b.vz *= s;
            }
          }
        }
      }

      // Emit glowing orange or blue rocket flames, volumetric fire puffs, embers & smoke from missiles and fire weapons
      if (b.kind === 'missile' || b.kind === 'fire' || this.ammoStyle === 'ember_flame') {
        b.smokeTimer -= dt;
        if (b.smokeTimer <= 0 && this.particles.length < this.maxParticles) {
          b.smokeTimer = b.isDroneMissile
            ? 0.028
            : b.kind === 'missile'
              ? 0.036
              : this.ammoStyle === 'ember_flame'
                ? 0.042
                : 0.034;
          const isSmokePuff = b.kind === 'missile' || (this.ammoStyle === 'ember_flame' && Math.random() > 0.72);
          const isBlueMissile = b.kind === 'missile' && b.color === COL_ELECTRIC_BLUE;
          this.particles.push({
            active: true,
            x: b.x + (Math.random() - 0.5) * 0.22,
            y: b.y + (Math.random() - 0.5) * 0.14,
            z: b.z + (b.isPlayer ? 0.85 : -0.85),
            vx: (Math.random() - 0.5) * (b.kind === 'fire' ? 2.4 : 1.5),
            vy: 0.65 + Math.random() * 0.95,
            vz: (Math.random() - 0.5) * 1.5,
            life: b.isDroneMissile ? 0.36 : b.kind === 'missile' ? 0.32 : 0.26,
            maxLife: b.isDroneMissile ? 0.36 : b.kind === 'missile' ? 0.32 : 0.26,
            size: b.isDroneMissile ? 0.52 : b.kind === 'missile' ? 0.42 : 0.58,
            color:
              b.kind === 'fire' || (this.ammoStyle === 'ember_flame' && !isSmokePuff)
                ? Math.random() > 0.35
                  ? COL_FIRE_AMBER
                  : COL_TRACER_HOT
                : isBlueMissile
                  ? Math.random() > 0.45
                    ? COL_ELECTRIC_BLUE
                    : COL_SMOKE_DARK
                  : Math.random() > 0.5
                    ? COL_TRACER_ORANGE
                    : COL_SMOKE_DARK,
            isSmoke: isSmokePuff,
          });
        }
      }

      const slow = !b.isPlayer && this.boss && this.boss.frozenTimer > 0 ? 0.25 : 1;
      b.x += b.vx * dt * slow;
      b.y += b.vy * dt * slow;
      b.z += b.vz * dt * slow;

      // Update continuous 3D ribbon trail spine
      if (b.trail) {
        let headX = b.x;
        let headY = b.y;
        let headZ = b.z;
        if (b.kind === 'missile') {
          const spd = Math.max(0.1, Math.hypot(b.vx, b.vy, b.vz));
          const tailOffset = (b.isDroneMissile ? 1.15 : 0.78) * b.scale;
          headX -= (b.vx / spd) * tailOffset;
          headY -= (b.vy / spd) * tailOffset;
          headZ -= (b.vz / spd) * tailOffset;
        }
        const tr = b.trail;
        tr.x[0] = headX;
        tr.y[0] = headY;
        tr.z[0] = headZ;
        const cnt = b.trailCount ?? 2;
        const dx = headX - tr.x[1];
        const dy = headY - tr.y[1];
        const dz = headZ - tr.z[1];
        const stepDist = b.isDroneMissile
          ? 0.74
          : b.kind === 'missile'
            ? 0.7
            : this.ammoStyle === 'tracer_lances'
              ? 0.4
              : b.isPlayer
                ? 0.76 + Math.max(0, b.scale - 1.0) * 0.14
                : 0.45;
        const maxPts = b.isDroneMissile
          ? 16
          : b.kind === 'missile'
            ? 14
            : this.ammoStyle === 'tracer_lances'
              ? 10
              : b.isPlayer
                ? 14
                : 11;

        if (dx * dx + dy * dy + dz * dz >= stepDist * stepDist) {
          const newCnt = Math.min(maxPts, cnt + 1);
          for (let k = newCnt - 1; k >= 1; k--) {
            tr.x[k] = tr.x[k - 1];
            tr.y[k] = tr.y[k - 1];
            tr.z[k] = tr.z[k - 1];
          }
          b.trailCount = newCnt;
        }
      }

      if (Math.abs(b.x) > 28 || b.z < -48 || b.z > 24) {
        this.releaseTrailBuffer(b);
        continue;
      }

      let consumed = false;
      if (b.isPlayer) {
        const dmg = 18 * b.damageMult;
        const hitRadius = 2.15 + Math.max(0, b.scale - 1.0) * 0.55;
        for (const e of this.enemies) {
          if (Math.hypot(b.x - e.x, b.z - e.z) < hitRadius) {
            const shieldMitigation = e.tier >= 5 ? 0.8 : 1.0;
            e.hp -= dmg * shieldMitigation;
            e.hitFlash = 0.08;
            if (b.splitting) {
              this.spawnBullet({
                ...b,
                kind: 'missile',
                vx: -10,
                vz: -36,
                splitting: false,
                color: COL_EMERALD_TORP,
              });
              this.spawnBullet({
                ...b,
                kind: 'missile',
                vx: 10,
                vz: -36,
                splitting: false,
                color: COL_EMERALD_TORP,
              });
            }
            if (!b.piercing) {
              consumed = true;
              break;
            }
          }
        }

        if (!consumed && !b.bossHit && this.boss && this.boss.z >= this.boss.targetZ - 2) {
          // Adaptive armor ensures Warlord bosses remain epic multi-phase encounters even vs max gear + 4 drones
          const loadoutPower =
            (this.weaponLevel - 1) * 0.08 +
            this.activeDrones.length * 0.14 +
            this.aiWingmenCount * 0.07 +
            (this.overdriveTimer > 0 ? 0.22 : 0);
          const bossArmorScale = 1 / (1 + loadoutPower * 0.9);
          const bossDmg = dmg * bossArmorScale;

          if (
            this.boss.leftTurretHp > 0 &&
            Math.hypot(b.x - (this.boss.x - 4.2), b.z - this.boss.z) < 2.3
          ) {
            b.bossHit = true;
            this.boss.leftTurretHp -= bossDmg;
            if (this.boss.leftTurretHp <= 0) {
              if (this.boss.leftTurret) this.boss.leftTurret.visible = false;
              this.score += 5000;
              this.hitstopTimer = 0.045;
              this.shakeIntensity = 0.65;
              this.spawnBurst(this.boss.x - 4.2, FLIGHT_Y, this.boss.z, '#FF7A00', 22, true);
              this.sound.playExplosion3D({
                kind: 'missile',
                x: this.boss.x - 4.2,
                z: this.boss.z,
                listenerX: this.playerX,
                listenerZ: this.playerZ,
                velocity: 18,
              });
            }
            consumed = !b.piercing;
          } else if (
            this.boss.rightTurretHp > 0 &&
            Math.hypot(b.x - (this.boss.x + 4.2), b.z - this.boss.z) < 2.3
          ) {
            b.bossHit = true;
            this.boss.rightTurretHp -= bossDmg;
            if (this.boss.rightTurretHp <= 0) {
              if (this.boss.rightTurret) this.boss.rightTurret.visible = false;
              this.score += 5000;
              this.hitstopTimer = 0.045;
              this.shakeIntensity = 0.65;
              this.spawnBurst(this.boss.x + 4.2, FLIGHT_Y, this.boss.z, '#FF7A00', 22, true);
              this.sound.playExplosion3D({
                kind: 'missile',
                x: this.boss.x + 4.2,
                z: this.boss.z,
                listenerX: this.playerX,
                listenerZ: this.playerZ,
                velocity: 18,
              });
            }
            consumed = !b.piercing;
          } else if (
            Math.abs(b.x - this.boss.x) < 6.5 &&
            Math.abs(b.z - this.boss.z) < 4.5
          ) {
            b.bossHit = true;
            // Armor shield mitigates hull damage to 45% until wing turrets are knocked out; Tier 5 energy pylons add 15% shield mitigation
            const turretsIntact = this.boss.leftTurretHp > 0 || this.boss.rightTurretHp > 0;
            const tierShield = this.boss.tier >= 5 ? 0.85 : 1.0;
            const hullDmg = (turretsIntact ? bossDmg * 0.45 : bossDmg) * tierShield;
            this.boss.hp -= hullDmg;
            this.boss.hitFlash = 0.05;
            consumed = !b.piercing;
            if (this.boss.hp <= 0) {
              this.handleBossDefeated();
            }
          }
        }
      } else if (this.invulnTimer <= 0 && this.shieldTimer <= 0) {
        if (Math.hypot(b.x - this.playerX, b.z - this.playerZ) < 1.05) {
          consumed = true;
          this.handlePlayerHit();
        }
      }

      if (!consumed) {
        next.push(b);
      } else {
        b.dying = true;
        b.fade = 1.0;
        next.push(b);
      }
    }
    this.bullets = next;
  }

  private updateCasings(dt: number) {
    const next: ShellCasing3D[] = [];
    for (const c of this.casings) {
      c.vy -= 14 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      c.rx += 18 * dt;
      c.ry += 14 * dt;
      c.rz += 22 * dt;
      c.life -= dt;
      if (c.life > 0 && c.y > 0.2) next.push(c);
    }
    this.casings = next;
  }

  private updateElectricArcs(dt: number) {
    const alive: ElectricArc3D[] = [];
    for (const a of this.electricArcs) {
      a.life -= dt;
      if (a.life > 0) alive.push(a);
    }
    this.electricArcs = alive;
  }

  private handleBossDefeated() {
    if (!this.boss) return;
    const bx = this.boss.x;
    const bz = this.boss.z;
    const defeatedName = this.boss.commanderName;
    this.boss.wakeHelper?.dispose();
    this.scene.remove(this.boss.mesh);
    disposeObject3D(this.boss.mesh);
    this.boss = null;

    this.sound.playExplosion3D({
      kind: 'boss',
      x: bx,
      z: bz,
      listenerX: this.playerX,
      listenerZ: this.playerZ,
      velocity: 22,
    });
    this.hitstopTimer = 0.065;
    this.shakeIntensity = 1.0;
    this.spawnBurst(bx, FLIGHT_Y, bz, '#FF6A00', 48, true);
    this.score += 25000 * this.stage;
    this.bossesDefeatedRun += 1;
    this.defeatedInZoneCommanders.push(defeatedName);
    this.callbacks.onAchievement('boss_slayer');
    this.spawnPowerUp('P', bx - 1.8, bz);
    if (Math.random() < 0.55) {
      this.spawnPowerUp('DRONE', bx, bz + 1.0);
    }
    if (Math.random() < 0.48) {
      this.spawnPowerUp('LIFE', bx + 1.8, bz);
    }

    this.stage += 1;
    this.stageTimer = 30.0;
    this.upcomingBossName = null;
    if (this.stage >= 6) this.callbacks.onAchievement('veteran_pilot');
    if (this.stage >= 11) this.callbacks.onAchievement('ace_pilot');

    if (this.bossesDefeatedRun % 5 === 0) {
      this.paused = true;
      this.dragging = false;
      this.joyActive = false;
      this.joyPointerId = null;
      this.joyVecX = 0;
      this.joyVecY = 0;
      this.sound.playVictoryStinger();
      this.sound.setAudioState('VICTORY_BRIEFING');
      const clearedZone = THEATER_ZONES[this.activeZoneIndex];
      const nextZone = THEATER_ZONES[(this.activeZoneIndex + 1) % THEATER_ZONES.length];
      const clearedList = [...this.defeatedInZoneCommanders];
      this.defeatedInZoneCommanders = [];
      this.callbacks.onZoneCleared({
        clearedZone,
        nextZone,
        defeatedCommanders: clearedList,
        totalCommandersDefeated: this.bossesDefeatedRun,
        nextStage: this.stage,
      });
    } else {
      this.activeMusicIntensity = 'patrol';
      this.sound.setAudioState('STATE_VICTORY');
    }

    this.emitHud();
  }

  private updateEnemies(dt: number, speedMult: number, densityMult: number) {
    const alive: EnemyUnit3D[] = [];
    for (const e of this.enemies) {
      if (e.hp <= 0) {
        this.score += 400 * this.stage;
        this.sound.playExplosion3D({
          kind: e.kind === 'tank' ? 'tank' : 'air',
          x: e.x,
          z: e.z,
          listenerX: this.playerX,
          listenerZ: this.playerZ,
          velocity: Math.hypot(e.vx, e.vz),
        });
        this.spawnBurst(e.x, e.y, e.z, '#FF7A00', 16, true);
        const r = Math.random();
        if (r < 0.055) this.spawnPowerUp('LIFE', e.x, e.z);
        else if (r < 0.125) this.spawnPowerUp('DRONE', e.x, e.z);
        else if (r < 0.25) this.spawnPowerUp('P', e.x, e.z);
        else if (r < 0.31) this.spawnPowerUp('F', e.x, e.z);
        else if (r < 0.37) this.spawnPowerUp('B', e.x, e.z);
        else if (r < 0.78) this.spawnPowerUp('COIN', e.x, e.z);
        if (e.leftVortex) this.releaseVortexTrail(e.leftVortex);
        if (e.rightVortex) this.releaseVortexTrail(e.rightVortex);
        for (const vc of this.vaporCones) {
          if (vc.target === e.mesh) vc.target = null;
        }
        this.scene.remove(e.mesh);
        disposeObject3D(e.mesh);
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash -= dt;

      if (e.rotorMain) e.rotorMain.rotation.y += 26 * dt;
      if (e.rotorTail) e.rotorTail.rotation.x += 34 * dt;
      if (e.tierRadar) e.tierRadar.rotation.y += 3.0 * dt;
      if (e.turretPivot) {
        const ang = Math.atan2(this.playerX - e.x, this.playerZ - e.z);
        e.turretPivot.rotation.y = ang - Math.PI;
      }

      if (e.frozenTimer > 0) {
        e.frozenTimer -= dt;
        alive.push(e);
        continue;
      }

      e.phase += dt * 2.4;
      if (e.kind !== 'tank') {
        const tierAgility = e.tier >= 4 ? 1.25 : 1.0;
        if (e.aiPattern === 'sine_weave') {
          e.vx = Math.cos(e.phase) * 7.8 * tierAgility;
        } else if (e.aiPattern === 'flank_left' && e.z > -14) {
          e.vx = THREE.MathUtils.damp(e.vx, 5.2 * tierAgility, 2.5, dt);
        } else if (e.aiPattern === 'flank_right' && e.z > -14) {
          e.vx = THREE.MathUtils.damp(e.vx, -5.2 * tierAgility, 2.5, dt);
        } else if (e.aiPattern === 'dive_strike' && e.z > -18) {
          e.vx = THREE.MathUtils.damp(e.vx, Math.sign(this.playerX - e.x) * 4.5 * tierAgility, 2.2, dt);
        }
        e.mesh.rotation.z = THREE.MathUtils.damp(e.mesh.rotation.z, -e.vx * 0.045, 7, dt);
      } else {
        // Armored tank tread dust kick-up particles (GC-free)
        e.dustTimer -= dt;
        if (e.dustTimer <= 0 && this.particles.length < this.maxParticles) {
          e.dustTimer = 0.09;
          this.particles.push({
            active: true,
            x: e.x + (Math.random() - 0.5) * 1.4,
            y: e.y + 0.18,
            z: e.z - 1.1,
            vx: (Math.random() - 0.5) * 1.2,
            vy: 0.7 + Math.random() * 0.9,
            vz: -1.8,
            life: 0.32,
            maxLife: 0.32,
            size: 0.52,
            color: COL_DUST_TAN,
            isSmoke: true,
          });
        }
      }

      e.x += e.vx * dt;
      e.z += e.vz * dt;
      if (e.x < -ARENA_HALF_X || e.x > ARENA_HALF_X) {
        e.x = THREE.MathUtils.clamp(e.x, -ARENA_HALF_X, ARENA_HALF_X);
        e.vx = -e.vx;
      }
      e.mesh.position.set(e.x, e.y, e.z);
      if (e.kind === 'jet') {
        e.mesh.updateMatrixWorld();
        const jetThrottle = Math.min(
          0.95,
          0.35 + (e.aiPattern === 'dive_strike' ? 0.38 : 0.15) + Math.abs(e.vx) * 0.03
        );
        this.updateAfterburnerUniforms(e.mesh, jetThrottle);
        if (e.aiPattern === 'dive_strike' && e.tier >= 2 && !e.diveConeTriggered && e.z > -18) {
          e.diveConeTriggered = true;
          this.triggerVaporCone(e.mesh, 0.54, -0.1, 0.42);
        }
        const jetG = Math.min(0.95, Math.abs(e.mesh.rotation.z) * 1.85 + (e.aiPattern === 'dive_strike' ? 0.25 : 0));
        if (e.leftVortex && e.rightVortex) {
          _vec3.set(-3.55, 0.02, 1.1).applyMatrix4(e.mesh.matrixWorld);
          this.stepWingtipVortex(e.leftVortex, _vec3.x, _vec3.y, _vec3.z, jetG, -1, dt, -12.0);
          _vec3.set(3.55, 0.02, 1.1).applyMatrix4(e.mesh.matrixWorld);
          this.stepWingtipVortex(e.rightVortex, _vec3.x, _vec3.y, _vec3.z, jetG, 1, dt, -12.0);
        }
      }

      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && e.z > -24 && e.z < 6) {
        const tierInfo = getEnemyUpgradeTier(this.stage);
        e.fireTimer = Math.max(0.58, 1.8 / (densityMult * tierInfo.fireRateMult));
        const ang = Math.atan2(this.playerX - e.x, this.playerZ - e.z);
        const spd = 15 * speedMult;

        // Scaled combat based on 5-stage visual hardware upgrades
        if (e.tier >= 5 && (e.id % 2 === 0 || e.kind === 'tank')) {
          // Tier 5: Quad missile / twin fire mortar barrage
          [-0.24, -0.08, 0.08, 0.24].forEach((off) => {
            this.spawnBullet({
              active: true,
              isPlayer: false,
              kind: e.kind === 'tank' ? 'fire' : 'missile',
              x: e.x + off * 2.4,
              y: FLIGHT_Y,
              z: e.z + 1.2,
              vx: Math.sin(ang + off) * spd * 1.05,
              vy: 0,
              vz: Math.cos(ang + off) * spd * 1.05,
              scale: 1.05,
              damageMult: 1.0,
              color: e.kind === 'tank' ? COL_FIRE_AMBER : COL_HOSTILE_ORANGE,
              homing: false,
              piercing: false,
              splitting: false,
              smokeTimer: 0,
            });
          });
        } else if (e.tier >= 4 && e.weaponKind === 'electric') {
          // Tier 4+: Shoulder railgun electric cobalt-blue laser bursts
          this.spawnElectricArc(e.x, e.y, e.z + 1.2, e.x + Math.sin(ang) * 14, FLIGHT_Y, e.z + Math.cos(ang) * 14, 0.16);
          [-0.12, 0.12].forEach((off) => {
            this.spawnBullet({
              active: true,
              isPlayer: false,
              kind: 'electric',
              x: e.x + off * 3.0,
              y: FLIGHT_Y,
              z: e.z + 1.2,
              vx: Math.sin(ang + off) * spd * 1.15,
              vy: 0,
              vz: Math.cos(ang + off) * spd * 1.15,
              scale: 1.05,
              damageMult: 1.0,
              color: COL_ELECTRIC_BLUE,
              homing: false,
              piercing: false,
              splitting: false,
              smokeTimer: 0,
            });
          });
        } else if (e.tier >= 3 && (e.kind === 'heli' || e.weaponKind === 'missile')) {
          // Tier 3+: VLS Multi-tube twin missile salvo
          [-0.14, 0.14].forEach((off) => {
            this.spawnBullet({
              active: true,
              isPlayer: false,
              kind: 'missile',
              x: e.x + off * 3.2,
              y: FLIGHT_Y,
              z: e.z + 1.2,
              vx: Math.sin(ang + off) * spd,
              vy: 0,
              vz: Math.cos(ang + off) * spd,
              scale: 1.0,
              damageMult: 1.0,
              color: COL_HOSTILE_ORANGE,
              homing: false,
              piercing: false,
              splitting: false,
              smokeTimer: 0,
            });
          });
        } else if (e.tier >= 2) {
          // Tier 2+: Twin wing-mounted podded autocannon burst
          [-0.75, 0.75].forEach((bx) => {
            this.spawnBullet({
              active: true,
              isPlayer: false,
              kind: e.weaponKind,
              x: e.x + bx,
              y: FLIGHT_Y,
              z: e.z + 1.2,
              vx: Math.sin(ang) * spd,
              vy: 0,
              vz: Math.cos(ang) * spd,
              scale: 1.0,
              damageMult: 1.0,
              color:
                e.weaponKind === 'electric'
                  ? COL_ELECTRIC_BLUE
                  : e.weaponKind === 'fire'
                    ? COL_FIRE_AMBER
                    : e.weaponKind === 'missile'
                      ? COL_HOSTILE_ORANGE
                      : COL_HOSTILE_AMBER,
              homing: false,
              piercing: false,
              splitting: false,
              smokeTimer: 0,
            });
          });
        } else {
          // Tier 1: Standard single ordnance
          const kind = e.weaponKind;
          const col =
            kind === 'electric'
              ? COL_ELECTRIC_BLUE
              : kind === 'fire'
                ? COL_FIRE_AMBER
                : kind === 'missile'
                  ? COL_HOSTILE_ORANGE
                  : COL_HOSTILE_AMBER;
          this.spawnBullet({
            active: true,
            isPlayer: false,
            kind,
            x: e.x,
            y: FLIGHT_Y,
            z: e.z + 1.2,
            vx: Math.sin(ang) * spd,
            vy: 0,
            vz: Math.cos(ang) * spd,
            scale: 1.0,
            damageMult: 1.0,
            color: col,
            homing: false,
            piercing: false,
            splitting: false,
            smokeTimer: 0,
          });
        }
      }

      if (e.z > 20) {
        if (e.leftVortex) this.releaseVortexTrail(e.leftVortex);
        if (e.rightVortex) this.releaseVortexTrail(e.rightVortex);
        for (const vc of this.vaporCones) {
          if (vc.target === e.mesh) vc.target = null;
        }
        this.scene.remove(e.mesh);
        disposeObject3D(e.mesh);
        continue;
      }

      if (
        e.kind !== 'tank' &&
        this.invulnTimer <= 0 &&
        this.shieldTimer <= 0 &&
        Math.hypot(e.x - this.playerX, e.z - this.playerZ) < 2.0
      ) {
        this.handlePlayerHit();
        e.hp = 0;
        alive.push(e);
        continue;
      }

      alive.push(e);
    }
    this.enemies = alive;
  }

  private spawnPowerUp(type: PowerUp3D['type'], x: number, z: number) {
    if (!this.assets) return;
    const group = instantiatePickupFromGlb(type, this.assets, this.isSoftwareGl);
    group.position.set(x, FLIGHT_Y, z);
    this.scene.add(group);
    this.powerUps.push({
      type,
      mesh: group,
      x,
      y: FLIGHT_Y,
      z,
      vx: 0,
      vy: 0,
      vz: 8.5,
      spinSpeed: type === 'LIFE' || type === 'DRONE' ? 3.2 : 2.6,
      powerValue: 1,
    });
  }

  private deployStealthDrone() {
    if (!this.assets || this.activeDrones.length >= this.maxActiveDrones) return;
    const droneGroup = instantiateStealthDroneFromGlb(this.assets.templates);
    droneGroup.position.set(this.playerX, FLIGHT_Y, this.playerZ + 1.2);
    this.scene.add(droneGroup);
    this.activeDrones.push({
      group: droneGroup,
      fireTimer: 0.25 + this.activeDrones.length * 0.12,
      phase: this.activeDrones.length * 1.4,
      shotCount: this.activeDrones.length,
    });
  }

  private scatterDroneCrystals() {
    if (!this.assets) return;
    const activeCount = this.activeDrones.length;
    const totalToScatter = Math.max(activeCount, this.collectedDroneCrystals);
    this.activeDrones.forEach((d) => {
      this.spawnBurst(d.group.position.x, d.group.position.y, d.group.position.z, '#D97706', 10, true);
      this.scene.remove(d.group);
      disposeObject3D(d.group);
    });
    this.activeDrones = [];
    this.collectedDroneCrystals = 0;
    this.droneOverclockTimer = 0;
    if (totalToScatter <= 0) return;

    const scatterCount = Math.min(8, totalToScatter);
    for (let i = 0; i < scatterCount; i++) {
      const ang = (i / scatterCount) * Math.PI * 2 + 0.45;
      const spd = 7.0 + Math.random() * 4.8;
      const group = instantiatePickupFromGlb('DRONE', this.assets, this.isSoftwareGl);
      group.position.set(this.playerX, FLIGHT_Y + 0.45, this.playerZ);
      this.scene.add(group);
      this.powerUps.push({
        type: 'DRONE',
        mesh: group,
        x: this.playerX,
        y: FLIGHT_Y + 0.45,
        z: this.playerZ,
        vx: Math.cos(ang) * spd,
        vy: 6.2 + Math.random() * 3.8,
        vz: Math.sin(ang) * spd * 0.72 - 3.0,
        spinSpeed: 6.4 + Math.random() * 2.8,
        isScattered: true,
        lifeTimer: 12.0,
        powerValue: 1,
      });
    }
  }

  private scatterPowerCrystals() {
    if (!this.assets) return;
    const totalStored = Math.max(
      this.weaponLevel > 1 ? this.weaponLevel - 1 : 0,
      this.accumulatedPowerCrystals
    );
    // Completely strip 100% of upgraded weapon power levels back to starting level 1
    this.weaponLevel = 1;
    this.accumulatedPowerCrystals = 0;
    this.overdriveTimer = 0;
    this.shieldTimer = 0;
    if (totalStored <= 0) return;

    this.sound.playPlayerScatter();
    const crystalCount = Math.min(15, Math.max(1, totalStored));
    const baseVal = Math.floor(totalStored / crystalCount);
    const remainder = totalStored % crystalCount;

    for (let i = 0; i < crystalCount; i++) {
      const val = baseVal + (i < remainder ? 1 : 0);
      const ang = (i / crystalCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = 7.5 + Math.random() * 5.5;
      const group = instantiatePickupFromGlb('P', this.assets, this.isSoftwareGl);
      group.position.set(this.playerX, FLIGHT_Y + 0.4, this.playerZ);
      this.scene.add(group);
      this.powerUps.push({
        type: 'P',
        mesh: group,
        x: this.playerX,
        y: FLIGHT_Y + 0.4,
        z: this.playerZ,
        vx: Math.cos(ang) * spd,
        vy: 5.5 + Math.random() * 4.5,
        vz: Math.sin(ang) * spd * 0.72 - 3.6,
        spinSpeed: 6.5 + Math.random() * 3.5,
        isScattered: true,
        lifeTimer: 12.0,
        powerValue: val,
      });
    }
  }

  private updatePowerUps(dt: number) {
    const next: PowerUp3D[] = [];
    for (const p of this.powerUps) {
      if (p.isScattered) {
        p.vy -= 13.5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        if (p.y < FLIGHT_Y - 0.6) {
          p.y = FLIGHT_Y - 0.6;
          p.vy = Math.abs(p.vy) * 0.42;
        }
        if (p.x < -ARENA_HALF_X || p.x > ARENA_HALF_X) {
          p.x = THREE.MathUtils.clamp(p.x, -ARENA_HALF_X, ARENA_HALF_X);
          p.vx = -p.vx * 0.8;
        }
        if (p.z < ARENA_MIN_Z + 1) {
          p.z = ARENA_MIN_Z + 1;
          p.vz = Math.abs(p.vz) * 0.65;
        }

        p.vx *= Math.pow(0.48, dt);
        p.vz = THREE.MathUtils.damp(p.vz, 2.2, 1.9, dt);
        p.lifeTimer = (p.lifeTimer ?? 11.5) - dt;

        // Spinning electric-cyan glow trail particles while airborne
        if (Math.hypot(p.vx, p.vy) > 2.2 && this.particles.length < this.maxParticles && Math.random() < 0.45) {
          this.particles.push({
            active: true,
            x: p.x,
            y: p.y,
            z: p.z,
            vx: -p.vx * 0.15,
            vy: 0.4,
            vz: -p.vz * 0.15,
            life: 0.24,
            maxLife: 0.24,
            size: 0.34,
            color: COL_ELECTRIC_BLUE,
            isSmoke: false,
          });
        }

        const blinkHide = (p.lifeTimer ?? 10) < 2.2 && Math.floor((p.lifeTimer ?? 0) * 14) % 2 === 0;
        p.mesh.visible = !blinkHide;
        p.mesh.position.set(p.x, p.y, p.z);
        p.mesh.rotation.y += p.spinSpeed * dt;
        p.mesh.rotation.x += p.spinSpeed * 0.35 * dt;
      } else {
        p.z += p.vz * dt;
        p.mesh.position.set(p.x, p.y + Math.sin(this.totalTime * 4 + p.x) * 0.25, p.z);
        p.mesh.rotation.y += p.spinSpeed * dt;
      }

      if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) < 2.6) {
        if (p.type === 'COIN') {
          this.sound.playCoin();
          const topThresholdZ = ARENA_MIN_Z + (ARENA_MAX_Z - ARENA_MIN_Z) * 0.3;
          let pts = 10000;
          if (p.z > topThresholdZ) {
            const ratio = Math.min(1, (p.z - topThresholdZ) / (ARENA_MAX_Z - topThresholdZ));
            pts = Math.round(10000 - ratio * 9000);
          } else {
            this.callbacks.onAchievement('top_collector');
          }
          this.score += pts;
        } else {
          this.sound.playPowerUp(p.type);
          if (p.type === 'P') {
            const gain = p.powerValue ?? 1;
            this.accumulatedPowerCrystals = Math.min(15, this.accumulatedPowerCrystals + gain);
            this.weaponLevel = Math.min(this.maxWeaponLevel, this.weaponLevel + gain);
            this.score += 1500 * gain;
          } else if (p.type === 'LIFE') {
            if (!this.infiniteLives) {
              this.lives = Math.min(20, this.lives + 1);
            } else {
              this.score += 5000;
            }
          } else if (p.type === 'DRONE') {
            this.collectedDroneCrystals = Math.min(12, this.collectedDroneCrystals + 1);
            if (this.activeDrones.length < this.maxActiveDrones) {
              this.deployStealthDrone();
              this.score += 2000;
            } else {
              // Strict max cap of 4 active drones: extra crystals award bonus score & drone fire-rate boost
              this.score += 5000;
              this.droneOverclockTimer = 10.0;
            }
          } else if (p.type === 'F') {
            this.overdriveTimer = 8.0;
            this.callbacks.onAchievement('overdrive_ace');
            if (this.playerGroup) {
              this.triggerVaporCone(this.playerGroup, 0.85, 0.12, 0.52);
              this.sound.playSonicBoomThump(this.playerX);
            }
          } else if (p.type === 'B') {
            this.bombs = Math.min(6, this.bombs + 1);
          }
        }
        this.scene.remove(p.mesh);
        disposeObject3D(p.mesh);
        this.emitHud();
        continue;
      }

      const expired = p.isScattered && (p.lifeTimer ?? 0) <= 0;
      if (p.z < 20 && !expired) {
        next.push(p);
      } else {
        this.scene.remove(p.mesh);
        disposeObject3D(p.mesh);
      }
    }
    this.powerUps = next;
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    _colorHex: string,
    count: number,
    withSmoke = false
  ) {
    const cap = this.qualityMode === 'SD' ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < cap; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const theta = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 14;
      const life = 0.35 + Math.random() * 0.35;
      const isSmoke = withSmoke && i % 3 === 0;
      this.particles.push({
        active: true,
        x,
        y,
        z,
        vx: Math.cos(theta) * spd,
        vy: (Math.random() - 0.2) * 9,
        vz: Math.sin(theta) * spd,
        life,
        maxLife: life,
        size: isSmoke ? 0.8 + Math.random() * 0.8 : 0.45 + Math.random() * 0.7,
        color: isSmoke
          ? COL_SMOKE_DARK
          : Math.random() > 0.45
            ? COL_FIRE_AMBER
            : COL_TRACER_HOT,
        isSmoke,
      });
    }
  }

  private updateParticles(dt: number) {
    const next: Particle3D[] = [];
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.life -= dt;
      if (p.life > 0) next.push(p);
    }
    this.particles = next;
  }

  private rebuildRibbonMeshes() {
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;

    let glowVert = 0;
    let glowIdx = 0;
    const glowIndexArr = this.glowRibbonGeo.index!.array as Uint16Array;

    let smokeVert = 0;
    let smokeIdx = 0;
    const smokeIndexArr = this.smokeRibbonGeo.index!.array as Uint16Array;

    const style = this.ammoStyle;

    const appendRibbonStrip = (
      tr: TrailBufferPoolItem,
      ptCount: number,
      headW: number,
      tailW: number,
      headAlpha: number,
      headCol: THREE.Color,
      tailCol: THREE.Color,
      wobbleAmp: number,
      phaseOffset: number,
      target: 'glow' | 'smoke'
    ) => {
      if (ptCount < 2) return;
      const maxVerts = target === 'glow' ? this.maxGlowRibbonVerts : this.maxSmokeRibbonVerts;
      const maxIndices = target === 'glow' ? this.maxGlowRibbonIndices : this.maxSmokeRibbonIndices;
      const baseVert = target === 'glow' ? glowVert : smokeVert;
      const baseIdx = target === 'glow' ? glowIdx : smokeIdx;

      if (baseVert + ptCount * 2 >= maxVerts || baseIdx + (ptCount - 1) * 6 >= maxIndices) return;

      const posArr = target === 'glow' ? this.glowRibbonPos : this.smokeRibbonPos;
      const colArr = target === 'glow' ? this.glowRibbonCol : this.smokeRibbonCol;
      const alphaArr = target === 'glow' ? this.glowRibbonAlpha : this.smokeRibbonAlpha;
      const indexArr = target === 'glow' ? glowIndexArr : smokeIndexArr;

      let vCursor = baseVert;
      let iCursor = baseIdx;

      for (let k = 0; k < ptCount; k++) {
        const t = ptCount > 1 ? k / (ptCount - 1) : 0;
        let px = tr.x[k];
        const py = tr.y[k];
        const pz = tr.z[k];

        if (wobbleAmp > 0 && k > 0) {
          px += Math.sin(phaseOffset + k * 1.45) * wobbleAmp * t;
        }

        const nextIdx = Math.min(ptCount - 1, k + 1);
        const prevIdx = Math.max(0, k - 1);
        const tx = tr.x[nextIdx] - tr.x[prevIdx];
        const ty = tr.y[nextIdx] - tr.y[prevIdx];
        const tz = tr.z[nextIdx] - tr.z[prevIdx];

        const vx = camX - px;
        const vy = camY - py;
        const vz = camZ - pz;

        let nx = ty * vz - tz * vy;
        let ny = tz * vx - tx * vz;
        let nz = tx * vy - ty * vx;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > 0.0001) {
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
        } else {
          nx = 1;
          ny = 0;
          nz = 0;
        }

        const w = headW + (tailW - headW) * t;
        const a = Math.max(0, headAlpha * (1 - t) * (1 - t * 0.25));
        _ribbonSegColor.copy(headCol).lerp(tailCol, t);

        const vLeft = vCursor;
        const p3 = vLeft * 3;
        posArr[p3] = px - nx * w;
        posArr[p3 + 1] = py - ny * w;
        posArr[p3 + 2] = pz - nz * w;
        colArr[p3] = _ribbonSegColor.r;
        colArr[p3 + 1] = _ribbonSegColor.g;
        colArr[p3 + 2] = _ribbonSegColor.b;
        alphaArr[vLeft] = a;

        const vRight = vCursor + 1;
        const pr3 = vRight * 3;
        posArr[pr3] = px + nx * w;
        posArr[pr3 + 1] = py + ny * w;
        posArr[pr3 + 2] = pz + nz * w;
        colArr[pr3] = _ribbonSegColor.r;
        colArr[pr3 + 1] = _ribbonSegColor.g;
        colArr[pr3 + 2] = _ribbonSegColor.b;
        alphaArr[vRight] = a;

        if (k < ptCount - 1) {
          indexArr[iCursor++] = vLeft;
          indexArr[iCursor++] = vRight;
          indexArr[iCursor++] = vLeft + 2;
          indexArr[iCursor++] = vRight;
          indexArr[iCursor++] = vRight + 2;
          indexArr[iCursor++] = vLeft + 2;
        }
        vCursor += 2;
      }

      if (target === 'glow') {
        glowVert = vCursor;
        glowIdx = iCursor;
      } else {
        smokeVert = vCursor;
        smokeIdx = iCursor;
      }
    };

    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      if (!b.trail || (b.trailCount ?? 0) < 2) continue;
      const cnt = b.trailCount!;
      const fade = b.fade ?? 1.0;

      if (b.kind === 'missile') {
        // 1. Unmistakable glowing orange or electric blue rocket exhaust flame ribbon behind missile
        const glowPts = Math.min(cnt, b.isDroneMissile ? 9 : 7);
        const isBlueExhaust = b.color === COL_ELECTRIC_BLUE;
        if (isBlueExhaust) {
          _ribbonHeadColor.copy(COL_ELECTRIC_CORE);
          _ribbonTailColor.copy(COL_ELECTRIC_BLUE);
        } else {
          _ribbonHeadColor.copy(COL_TRACER_CORE);
          _ribbonTailColor.copy(COL_FIRE_AMBER);
        }
        appendRibbonStrip(
          b.trail,
          glowPts,
          (b.isDroneMissile ? 0.25 : 0.21) * b.scale,
          0.05 * b.scale,
          (b.isDroneMissile ? 0.88 : 0.82) * fade,
          _ribbonHeadColor,
          _ribbonTailColor,
          0,
          0,
          'glow'
        );

        // 2. Visible continuous gray/slate smoke & vapor ribbon along entire curved path
        _ribbonHeadColor.copy(COL_SMOKE_LIGHT);
        _ribbonTailColor.copy(COL_SMOKE_DARK);
        appendRibbonStrip(
          b.trail,
          cnt,
          (b.isDroneMissile ? 0.36 : 0.28) * b.scale,
          (b.isDroneMissile ? 0.54 : 0.4) * b.scale,
          (b.isDroneMissile ? 0.6 : 0.48) * fade,
          _ribbonHeadColor,
          _ribbonTailColor,
          b.isDroneMissile ? 0.08 : 0.05,
          (b.age ?? 0) * 12,
          'smoke'
        );
      } else {
        const isBlue = b.kind === 'electric' || b.color === COL_ELECTRIC_BLUE;
        const isEmber = style === 'ember_flame' || b.kind === 'fire';

        if (isBlue) {
          _ribbonHeadColor.copy(COL_ELECTRIC_BLUE);
          _ribbonTailColor.copy(COL_ELECTRIC_DEEP);
        } else if (isEmber) {
          _ribbonHeadColor.copy(COL_TRACER_HOT);
          _ribbonTailColor.copy(COL_HOSTILE_ORANGE);
        } else {
          _ribbonHeadColor.copy(COL_TRACER_CORE);
          _ribbonTailColor.copy(b.isPlayer ? COL_FIRE_AMBER : COL_HOSTILE_ORANGE);
        }

        const baseW = isEmber
          ? b.isPlayer
            ? 0.25
            : 0.17
          : style === 'tracer_lances'
            ? b.isPlayer
              ? 0.16
              : 0.13
            : b.isPlayer
              ? 0.2
              : 0.15;

        appendRibbonStrip(
          b.trail,
          cnt,
          baseW * b.scale,
          (style === 'tracer_lances' ? 0.015 : 0.04) * b.scale,
          (b.isPlayer ? 0.82 : 0.76) * fade,
          _ribbonHeadColor,
          _ribbonTailColor,
          isEmber ? (b.isPlayer ? 0.13 : 0.06) : 0,
          (b.age ?? 0) * 26 + i * 0.7,
          'glow'
        );

        if (isEmber && b.isPlayer) {
          _ribbonHeadColor.copy(COL_SMOKE_LIGHT);
          _ribbonTailColor.copy(COL_SMOKE_DARK);
          appendRibbonStrip(
            b.trail,
            Math.min(cnt, 9),
            0.22 * b.scale,
            0.3 * b.scale,
            0.24 * fade,
            _ribbonHeadColor,
            _ribbonTailColor,
            0.1,
            (b.age ?? 0) * 18,
            'smoke'
          );
        }
      }
    }

    // Volumetric 3D Electric Blue Laser Beams + Crackling Side-Arc Lightning Branches
    const arcPts = 9;
    for (let i = 0; i < this.electricArcs.length; i++) {
      const a = this.electricArcs[i];
      const fade = THREE.MathUtils.clamp(a.life / Math.max(0.01, a.maxLife), 0, 1);
      for (let s = 0; s < arcPts; s++) {
        const t = s / (arcPts - 1);
        const endFade = s === 0 || s === arcPts - 1 ? 0 : 1;
        const cracklePhase = this.totalTime * 52 + i * 4.7 + s * 2.9;
        const jx = (Math.sin(cracklePhase) * 0.34 + (Math.random() - 0.5) * 0.32) * endFade;
        const jy = (Math.cos(cracklePhase * 1.3) * 0.16 + (Math.random() - 0.5) * 0.14) * endFade;
        const jz = (Math.sin(cracklePhase * 0.85) * 0.22 + (Math.random() - 0.5) * 0.2) * endFade;
        _arcTrailBuf.x[s] = THREE.MathUtils.lerp(a.x1, a.x2, t) + jx;
        _arcTrailBuf.y[s] = THREE.MathUtils.lerp(a.y1, a.y2, t) + jy;
        _arcTrailBuf.z[s] = THREE.MathUtils.lerp(a.z1, a.z2, t) + jz;
      }

      // Outer glowing electric-blue plasma aura
      _ribbonHeadColor.copy(COL_ELECTRIC_BLUE);
      _ribbonTailColor.copy(COL_ELECTRIC_DEEP);
      appendRibbonStrip(
        _arcTrailBuf,
        arcPts,
        0.28,
        0.22,
        0.42 * fade,
        _ribbonHeadColor,
        _ribbonTailColor,
        0,
        0,
        'glow'
      );

      // Bright inner electric-blue core (steady vibrant blue, never blinding #FFFFFF)
      _ribbonHeadColor.copy(COL_ELECTRIC_CORE);
      _ribbonTailColor.copy(COL_ELECTRIC_BLUE);
      appendRibbonStrip(
        _arcTrailBuf,
        arcPts,
        0.095,
        0.075,
        0.88 * fade,
        _ribbonHeadColor,
        _ribbonTailColor,
        0,
        0,
        'glow'
      );

      // Two crackling side-arc lightning branches off mid segments
      for (let br = 0; br < 2; br++) {
        const anchorIdx = br === 0 ? 2 : 5;
        const dirSign = (i + br) % 2 === 0 ? 1 : -1;
        const bx = _arcTrailBuf.x[anchorIdx];
        const by = _arcTrailBuf.y[anchorIdx];
        const bz = _arcTrailBuf.z[anchorIdx];
        const forkLen = 1.25 + ((i * 7 + br * 3) % 5) * 0.16;
        _arcForkBuf.x[0] = bx;
        _arcForkBuf.y[0] = by;
        _arcForkBuf.z[0] = bz;
        for (let f = 1; f < 4; f++) {
          const ft = f / 3;
          _arcForkBuf.x[f] = bx + dirSign * forkLen * ft + (Math.random() - 0.5) * 0.25;
          _arcForkBuf.y[f] = by + (br === 0 ? 0.35 : -0.25) * ft + (Math.random() - 0.5) * 0.15;
          _arcForkBuf.z[f] = bz - forkLen * 0.85 * ft + (Math.random() - 0.5) * 0.22;
        }
        _ribbonHeadColor.copy(COL_ELECTRIC_CORE);
        _ribbonTailColor.copy(COL_ELECTRIC_BLUE);
        appendRibbonStrip(
          _arcForkBuf,
          4,
          0.07,
          0.015,
          0.72 * fade,
          _ribbonHeadColor,
          _ribbonTailColor,
          0,
          0,
          'glow'
        );
      }
    }

    this.glowRibbonGeo.attributes.position.needsUpdate = true;
    this.glowRibbonGeo.attributes.color.needsUpdate = true;
    this.glowRibbonGeo.attributes.aAlpha.needsUpdate = true;
    this.glowRibbonGeo.index!.needsUpdate = true;
    this.glowRibbonGeo.setDrawRange(0, glowIdx);

    this.smokeRibbonGeo.attributes.position.needsUpdate = true;
    this.smokeRibbonGeo.attributes.color.needsUpdate = true;
    this.smokeRibbonGeo.attributes.aAlpha.needsUpdate = true;
    this.smokeRibbonGeo.index!.needsUpdate = true;
    this.smokeRibbonGeo.setDrawRange(0, smokeIdx);

    this.rebuildVortexRibbonMesh();
  }

  private acquireVortexTrail(phase = 0): VortexTrailData {
    const recycled = this.vortexPool.pop();
    if (recycled) {
      recycled.count = 0;
      recycled.phase = phase;
      return recycled;
    }
    return {
      x: new Float32Array(MAX_VORTEX_PTS),
      y: new Float32Array(MAX_VORTEX_PTS),
      z: new Float32Array(MAX_VORTEX_PTS),
      alpha: new Float32Array(MAX_VORTEX_PTS),
      count: 0,
      phase,
    };
  }

  private releaseVortexTrail(v: VortexTrailData) {
    v.count = 0;
    if (this.vortexPool.length < 48) {
      this.vortexPool.push(v);
    }
  }

  private updateAfterburnerUniforms(group: THREE.Object3D | null, throttle: number) {
    if (!group) return;
    const mats = group.userData?.afterburnerMats as THREE.ShaderMaterial[] | undefined;
    if (!mats) return;
    for (let i = 0; i < mats.length; i++) {
      mats[i].uniforms.uTime.value = this.totalTime;
      mats[i].uniforms.uThrottle.value = throttle;
    }
  }

  private triggerVaporCone(
    target: THREE.Object3D | null,
    baseScale = 0.72,
    offsetZ = 0.12,
    maxLife = 0.48
  ) {
    if (!target) return;
    let slot: VaporConeInstance | null = null;
    for (let i = 0; i < this.vaporCones.length; i++) {
      if (!this.vaporCones[i].active) {
        slot = this.vaporCones[i];
        break;
      }
    }
    if (!slot) slot = this.vaporCones[0];
    slot.active = true;
    slot.target = target;
    slot.baseScale = baseScale;
    slot.offsetZ = offsetZ;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.mat.uniforms.uProgress.value = 0;
    slot.mat.uniforms.uTime.value = this.totalTime;
    slot.mesh.position.copy(target.position);
    slot.mesh.rotation.copy(target.rotation);
    slot.mesh.scale.setScalar(baseScale);
    slot.mesh.visible = true;
  }

  private updateVaporCones(dt: number) {
    for (let i = 0; i < this.vaporCones.length; i++) {
      const vc = this.vaporCones[i];
      if (!vc.active) continue;
      vc.life -= dt;
      if (vc.life <= 0) {
        vc.active = false;
        vc.target = null;
        vc.mesh.visible = false;
        continue;
      }
      const progress = THREE.MathUtils.clamp(1 - vc.life / vc.maxLife, 0, 1);
      vc.mat.uniforms.uProgress.value = progress;
      vc.mat.uniforms.uTime.value = this.totalTime;
      if (vc.target) {
        vc.mesh.position.set(vc.target.position.x, vc.target.position.y, vc.target.position.z + vc.offsetZ);
        vc.mesh.rotation.copy(vc.target.rotation);
      }
      vc.mesh.scale.setScalar(vc.baseScale);
    }
  }

  private stepWingtipVortex(
    trail: VortexTrailData,
    wx: number,
    wy: number,
    wz: number,
    intensity: number,
    sideSign: number,
    dt: number,
    airflowVz = 18.5
  ) {
    trail.phase += dt * 14.0;
    let maxAlpha = 0;
    for (let k = 0; k < trail.count; k++) {
      // Drift vapor vortices aft in airflow and curl in a gentle helical tip vortex
      trail.z[k] += airflowVz * dt;
      const curlT = k * 0.45 + trail.phase;
      const curlAmp = 0.22 * (k / MAX_VORTEX_PTS);
      trail.x[k] += Math.cos(curlT) * curlAmp * sideSign * dt * 8.0;
      trail.y[k] += Math.sin(curlT) * curlAmp * dt * 8.0;
      trail.alpha[k] = Math.max(0, trail.alpha[k] - dt * 1.45);
      if (trail.alpha[k] > maxAlpha) maxAlpha = trail.alpha[k];
    }

    if (intensity > 0.14) {
      if (trail.count === 0) {
        trail.x[0] = wx;
        trail.y[0] = wy;
        trail.z[0] = wz;
        trail.alpha[0] = Math.min(0.6, intensity * 0.56);
        trail.x[1] = wx;
        trail.y[1] = wy;
        trail.z[1] = wz + Math.sign(airflowVz) * 0.35;
        trail.alpha[1] = trail.alpha[0] * 0.7;
        trail.count = 2;
      } else {
        const dx = wx - trail.x[0];
        const dy = wy - trail.y[0];
        const dz = wz - trail.z[0];
        if (dx * dx + dy * dy + dz * dz >= 0.13) {
          const newCnt = Math.min(MAX_VORTEX_PTS, trail.count + 1);
          for (let k = newCnt - 1; k >= 1; k--) {
            trail.x[k] = trail.x[k - 1];
            trail.y[k] = trail.y[k - 1];
            trail.z[k] = trail.z[k - 1];
            trail.alpha[k] = trail.alpha[k - 1];
          }
          trail.x[0] = wx;
          trail.y[0] = wy;
          trail.z[0] = wz;
          trail.alpha[0] = Math.min(0.6, intensity * 0.56);
          trail.count = newCnt;
        } else {
          trail.x[0] = wx;
          trail.y[0] = wy;
          trail.z[0] = wz;
          trail.alpha[0] = Math.max(trail.alpha[0], Math.min(0.6, intensity * 0.56));
        }
      }
    } else if (trail.count > 0 && maxAlpha < 0.012) {
      trail.count = 0;
    }
  }

  private rebuildVortexRibbonMesh() {
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    const indexArr = this.vortexGeo.index!.array as Uint16Array;

    let vCursor = 0;
    let iCursor = 0;

    const appendVortex = (tr: VortexTrailData | undefined, baseW: number) => {
      if (!tr || tr.count < 2) return;
      const ptCount = tr.count;
      if (vCursor + ptCount * 2 >= this.maxVortexVerts || iCursor + (ptCount - 1) * 6 >= this.maxVortexIndices) {
        return;
      }
      for (let k = 0; k < ptCount; k++) {
        const t = ptCount > 1 ? k / (ptCount - 1) : 0;
        const px = tr.x[k];
        const py = tr.y[k];
        const pz = tr.z[k];

        const nextIdx = Math.min(ptCount - 1, k + 1);
        const prevIdx = Math.max(0, k - 1);
        const tx = tr.x[nextIdx] - tr.x[prevIdx];
        const ty = tr.y[nextIdx] - tr.y[prevIdx];
        const tz = tr.z[nextIdx] - tr.z[prevIdx];

        const vx = camX - px;
        const vy = camY - py;
        const vz = camZ - pz;

        let nx = ty * vz - tz * vy;
        let ny = tz * vx - tx * vz;
        let nz = tx * vy - ty * vx;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > 0.0001) {
          nx /= nLen;
          ny /= nLen;
          nz /= nLen;
        } else {
          nx = 1;
          ny = 0;
          nz = 0;
        }

        const w = baseW * (1.0 + t * 1.45);
        const a = tr.alpha[k] * (1.0 - t) * (1.0 - t * 0.2);
        _ribbonSegColor.copy(COL_VORTEX_HEAD).lerp(COL_VORTEX_TAIL, t);

        const vLeft = vCursor;
        const p3 = vLeft * 3;
        this.vortexPos[p3] = px - nx * w;
        this.vortexPos[p3 + 1] = py - ny * w;
        this.vortexPos[p3 + 2] = pz - nz * w;
        this.vortexCol[p3] = _ribbonSegColor.r;
        this.vortexCol[p3 + 1] = _ribbonSegColor.g;
        this.vortexCol[p3 + 2] = _ribbonSegColor.b;
        this.vortexAlpha[vLeft] = a;
        this.vortexEdge[vLeft] = -1.0;

        const vRight = vCursor + 1;
        const pr3 = vRight * 3;
        this.vortexPos[pr3] = px + nx * w;
        this.vortexPos[pr3 + 1] = py + ny * w;
        this.vortexPos[pr3 + 2] = pz + nz * w;
        this.vortexCol[pr3] = _ribbonSegColor.r;
        this.vortexCol[pr3 + 1] = _ribbonSegColor.g;
        this.vortexCol[pr3 + 2] = _ribbonSegColor.b;
        this.vortexAlpha[vRight] = a;
        this.vortexEdge[vRight] = 1.0;

        if (k < ptCount - 1) {
          indexArr[iCursor++] = vLeft;
          indexArr[iCursor++] = vRight;
          indexArr[iCursor++] = vLeft + 2;
          indexArr[iCursor++] = vRight;
          indexArr[iCursor++] = vRight + 2;
          indexArr[iCursor++] = vLeft + 2;
        }
        vCursor += 2;
      }
    };

    appendVortex(this.playerLeftVortex, 0.12);
    appendVortex(this.playerRightVortex, 0.12);
    for (let i = 0; i < this.wingmenVortices.length; i++) {
      appendVortex(this.wingmenVortices[i].left, 0.085);
      appendVortex(this.wingmenVortices[i].right, 0.085);
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.kind === 'jet') {
        appendVortex(e.leftVortex, 0.095);
        appendVortex(e.rightVortex, 0.095);
      }
    }

    this.vortexGeo.attributes.position.needsUpdate = true;
    this.vortexGeo.attributes.color.needsUpdate = true;
    this.vortexGeo.attributes.aAlpha.needsUpdate = true;
    this.vortexGeo.attributes.aEdge.needsUpdate = true;
    this.vortexGeo.index!.needsUpdate = true;
    this.vortexGeo.setDrawRange(0, iCursor);
  }

  private syncInstancedMeshes() {
    let tracerCount = 0;
    let missileCount = 0;

    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      if (b.dying) continue;

      _vec3.set(b.x, b.y, b.z);
      const horiz = Math.max(0.01, Math.hypot(b.vx, b.vz));
      const yaw = Math.atan2(b.vx, b.vz) + Math.PI;
      const pitch = Math.atan2(b.vy, horiz);
      const bank = b.kind === 'missile' ? THREE.MathUtils.clamp(-b.vx * 0.032, -0.62, 0.62) : 0;
      _euler.set(pitch, yaw, bank, 'YXZ');
      _quat.setFromEuler(_euler);

      if (b.kind === 'missile') {
        if (missileCount < this.maxMissiles) {
          const missileScaleFactor = b.isDroneMissile ? 1.28 : b.isPlayer ? 0.78 : 0.84;
          _scale.setScalar(missileScaleFactor * b.scale);
          _mat4.compose(_vec3, _quat, _scale);
          this.missileMesh.setMatrixAt(missileCount, _mat4);
          this.missileMesh.setColorAt(missileCount, b.isPlayer ? COL_MISSILE_NEUTRAL : b.color);
          missileCount++;
        }
      } else {
        if (tracerCount < this.maxTracers) {
          const base = b.kind === 'fire' ? 1.32 : b.kind === 'electric' ? 1.18 : 1.04;
          const s = base * b.scale;
          _scale.set(s, s, s * (this.ammoStyle === 'tracer_lances' ? 2.15 : 1.7));
          _mat4.compose(_vec3, _quat, _scale);
          this.tracerMesh.setMatrixAt(tracerCount, _mat4);
          this.tracerMesh.setColorAt(tracerCount, b.color);
          tracerCount++;
        }
      }
    }

    this.tracerMesh.count = tracerCount;
    this.tracerMesh.instanceMatrix.needsUpdate = true;
    if (this.tracerMesh.instanceColor) this.tracerMesh.instanceColor.needsUpdate = true;

    this.missileMesh.count = missileCount;
    this.missileMesh.instanceMatrix.needsUpdate = true;
    if (this.missileMesh.instanceColor) this.missileMesh.instanceColor.needsUpdate = true;

    // Spent brass shell casings
    this.casingMesh.count = this.casings.length;
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      _vec3.set(c.x, c.y, c.z);
      _euler.set(c.rx, c.ry, c.rz);
      _quat.setFromEuler(_euler);
      _scale.setScalar(0.85);
      _mat4.compose(_vec3, _quat, _scale);
      this.casingMesh.setMatrixAt(i, _mat4);
      this.casingMesh.setColorAt(i, COL_BRASS_SHELL);
    }
    this.casingMesh.instanceMatrix.needsUpdate = true;
    if (this.casingMesh.instanceColor) this.casingMesh.instanceColor.needsUpdate = true;

    // Fire embers & smoke plumes
    this.particleMesh.count = this.particles.length;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      _vec3.set(p.x, p.y, p.z);
      _quat.identity();
      const s = p.isSmoke
        ? p.size * (1.4 - (p.life / p.maxLife) * 0.5)
        : p.size * (p.life / p.maxLife);
      _scale.setScalar(Math.max(0.05, s));
      _mat4.compose(_vec3, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    this.rebuildRibbonMeshes();
  }

  private handlePlayerHit() {
    this.sound.playExplosion3D({
      kind: 'player',
      x: this.playerX,
      z: this.playerZ,
      listenerX: this.playerX,
      listenerZ: this.playerZ,
      velocity: 25,
    });
    this.shakeIntensity = 0.95;
    this.spawnBurst(this.playerX, FLIGHT_Y, this.playerZ, '#FF6A00', 34, true);

    // Violently burst & scatter accumulated 'P' power crystals & deployed 'D' Drone Crystals outward
    this.scatterPowerCrystals();
    this.scatterDroneCrystals();

    if (this.infiniteLives) {
      this.invulnTimer = 3.0;
      this.emitHud();
      return;
    }

    this.lives -= 1;
    if (this.lives <= 0) {
      this.mode = 'preview';
      this.activeMusicIntensity = 'hangar';
      this.sound.setAudioState('HANGAR');
      this.emitHud();
      this.callbacks.onGameOver(this.score, this.stage, this.bossesDefeatedRun);
    } else {
      this.invulnTimer = 3.0;
      this.emitHud();
    }
  }

  private emitHud() {
    const tier = getDifficultyTier(this.stage);
    const zone = THEATER_ZONES[this.activeZoneIndex] ?? THEATER_ZONES[0];
    this.callbacks.onHudUpdate({
      score: this.score,
      stage: this.stage,
      stageTimer: this.stageTimer,
      tierLabel: tier.label,
      biomeName: zone.name,
      zoneIndex: this.activeZoneIndex,
      zoneProgress: this.bossesDefeatedRun % 5,
      lives: this.lives,
      infiniteLives: this.infiniteLives,
      weaponLevel: this.weaponLevel,
      overdriveRemaining: this.overdriveTimer,
      bombs: this.bombs,
      dronesCount: this.activeDrones.length,
      droneOverclockRemaining: this.droneOverclockTimer,
      bossName: this.boss
        ? `${this.boss.commanderName} · ${BOSS_ARCHETYPE_SUBTITLES[this.boss.archetype]}`
        : null,
      upcomingBossName: this.upcomingBossName,
      bossHpRatio: this.boss ? Math.max(0, this.boss.hp / this.boss.maxHp) : 0,
      warningActive: this.warningTimer > 0,
      fps: this.fps,
      frameMs: Number(this.frameMs.toFixed(1)),
      squadCount: 1 + this.aiWingmenCount + this.remoteMates.size,
      quality: this.qualityMode,
      ammoStyle: this.ammoStyle,
      modelsLoaded: this.modelsLoadedCount,
      modelsTotal: this.modelsTotalCount,
    });
  }

  private initBroadcastSquad() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.localSlot = Math.floor(Math.random() * 100000);
      this.channel = new BroadcastChannel('air-supremacy-squad-v1');
      this.channel.onmessage = (ev) => {
        const d = ev.data;
        if (!d || d.sender === this.localSlot) return;
        const key = String(d.sender);
        let entry = this.remoteMates.get(key);
        if (!entry) {
          entry = {
            fighterId: d.fighterId ?? 'vx99',
            x: d.x ?? 0,
            z: d.z ?? 6,
            lastSeen: performance.now(),
          };
          if (this.assets) {
            const spec = FIGHTERS.find((f) => f.id === entry!.fighterId) ?? FIGHTERS[0];
            const inst = instantiateFighterFromGlb(
              spec,
              this.assets.templates,
              this.renderer.capabilities.getMaxAnisotropy(),
              false
            );
            inst.group.scale.setScalar(0.5);
            this.scene.add(inst.group);
            entry.group = inst.group;
            entry.dispose = inst.disposeExtra;
          }
          this.remoteMates.set(key, entry);
        } else {
          entry.x = d.x ?? entry.x;
          entry.z = d.z ?? entry.z;
          entry.lastSeen = performance.now();
        }
      };
    } catch {
      // ignore if BroadcastChannel unavailable
    }
  }

  public updateViewport = () => {
    const w = Math.max(1, this.mountEl.clientWidth);
    const h = Math.max(1, this.mountEl.clientHeight);
    this.joyViewportSize = Math.round(THREE.MathUtils.clamp(Math.min(w, h) * 0.25, 118, 168));
    this.bombViewportSize = Math.round(THREE.MathUtils.clamp(Math.min(w, h) * 0.2, 98, 138));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.ssaoPass?.setSize(w, h);
    this.bloomPass?.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    this.sound.ensureResumed();
    this.heldKeys.add(e.code);
    if ((e.code === 'Space' || e.code === 'KeyB') && this.mode === 'combat' && !this.paused) {
      e.preventDefault();
      this.triggerSmartBomb();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private onBlur = () => {
    this.heldKeys.clear();
    this.dragging = false;
    this.joyActive = false;
    this.joyPointerId = null;
    this.joyVecX = 0;
    this.joyVecY = 0;
  };

  private updateAnalogJoystickVector(clientX: number, clientY: number) {
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const maxRadius = Math.max(38, this.joyViewportSize * 0.42);
    const norm = Math.min(1, dist / maxRadius);
    if (norm < 0.12 || dist < 0.001) {
      this.joyVecX = 0;
      this.joyVecY = 0;
      return;
    }
    const scaled = (norm - 0.12) / 0.88;
    this.joyVecX = (dx / dist) * scaled;
    this.joyVecY = (dy / dist) * scaled;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.sound.ensureResumed();
    if (this.mode !== 'combat' || this.paused) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    // Check bottom-right 3D Tactical Bomb Button hit zone first
    const inBombZone =
      localX >= rect.width - this.bombPadX - this.bombViewportSize - 16 &&
      localY >= rect.height - this.bombPadY - this.bombViewportSize - 16;
    if (inBombZone) {
      this.triggerSmartBomb();
      return;
    }

    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.dragging = true;
    this.lastPtrX = e.clientX;
    this.lastPtrY = e.clientY;

    const inJoystickZone =
      localX <= this.joyPadX + this.joyViewportSize + 28 &&
      localY >= rect.height - this.joyPadY - this.joyViewportSize - 28;

    if (inJoystickZone) {
      this.joyActive = true;
      this.joyPointerId = e.pointerId;
      this.joyOriginX = rect.left + this.joyPadX + this.joyViewportSize * 0.5;
      this.joyOriginY = rect.top + rect.height - this.joyPadY - this.joyViewportSize * 0.5;
      this.updateAnalogJoystickVector(e.clientX, e.clientY);
    } else if (this.virtualJoystick) {
      this.joyActive = true;
      this.joyPointerId = e.pointerId;
      this.joyOriginX = e.clientX;
      this.joyOriginY = e.clientY;
      this.joyVecX = 0;
      this.joyVecY = 0;
    } else {
      this.joyActive = false;
      this.joyPointerId = null;
      this.joyVecX = 0;
      this.joyVecY = 0;
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging || this.mode !== 'combat' || this.paused) return;
    const w = Math.max(1, this.mountEl.clientWidth);
    const h = Math.max(1, this.mountEl.clientHeight);

    if (this.joyActive || this.virtualJoystick) {
      if (this.joyPointerId !== null && e.pointerId !== this.joyPointerId) return;
      this.updateAnalogJoystickVector(e.clientX, e.clientY);
    } else {
      const dx = ((e.clientX - this.lastPtrX) / w) * 32;
      const dy = ((e.clientY - this.lastPtrY) / h) * 42;
      this.playerX = THREE.MathUtils.clamp(this.playerX + dx, -ARENA_HALF_X, ARENA_HALF_X);
      this.playerZ = THREE.MathUtils.clamp(this.playerZ + dy, ARENA_MIN_Z, ARENA_MAX_Z);
      this.playerBank = THREE.MathUtils.clamp(-dx * 0.45, -0.58, 0.58);
      this.lastPtrX = e.clientX;
      this.lastPtrY = e.clientY;
    }
  };

  private onPointerUp = (e?: PointerEvent) => {
    if (e && this.joyPointerId !== null && e.pointerId !== this.joyPointerId && this.joyActive) {
      return;
    }
    this.dragging = false;
    this.joyActive = false;
    this.joyPointerId = null;
    this.joyVecX = 0;
    this.joyVecY = 0;
  };

  private bindEvents() {
    window.addEventListener('resize', this.updateViewport);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
  }

  public destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.updateViewport);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerUp);

    this.clearCombatEntities();
    this.wingmenMeshes.forEach((w) => {
      this.scene.remove(w.group);
      w.dispose();
    });
    this.wingmenMeshes = [];
    this.remoteMates.forEach((m) => {
      if (m.group) this.scene.remove(m.group);
      m.dispose?.();
    });
    this.remoteMates.clear();

    this.clouds.forEach((c) => {
      this.scene.remove(c.group);
      c.dispose();
    });
    this.clouds = [];

    this.patrolCarrierWake?.dispose();
    if (this.joystickRoot) {
      this.joystickScene.remove(this.joystickRoot);
      disposeObject3D(this.joystickRoot);
      this.joystickRoot = null;
    }
    if (this.bombRoot) {
      this.bombScene.remove(this.bombRoot);
      disposeObject3D(this.bombRoot);
      this.bombRoot = null;
    }
    if (this.campChunkA) {
      this.terrainA.remove(this.campChunkA);
      disposeObject3D(this.campChunkA);
      this.campChunkA = null;
    }
    if (this.campChunkB) {
      this.terrainB.remove(this.campChunkB);
      disposeObject3D(this.campChunkB);
      this.campChunkB = null;
    }
    if (this.cityChunkA) {
      this.terrainA.remove(this.cityChunkA);
      disposeObject3D(this.cityChunkA);
      this.cityChunkA = null;
    }
    if (this.cityChunkB) {
      this.terrainB.remove(this.cityChunkB);
      disposeObject3D(this.cityChunkB);
      this.cityChunkB = null;
    }
    this.disposePlayerTextures?.();
    this.assets?.dispose();
    this.oceanHelper.dispose();
    this.oceanMesh.geometry.dispose();
    this.terrainPBR.dispose();
    this.desertPBR.dispose();
    this.campPBR.dispose();
    this.cityPBR.dispose();
    this.terrainHiGeo.dispose();
    this.terrainLoGeo.dispose();
    this.desertHiGeo.dispose();
    this.desertLoGeo.dispose();
    this.alpineHiGeo.dispose();
    this.alpineLoGeo.dispose();
    this.flatHiGeo.dispose();
    this.flatLoGeo.dispose();
    this.terrainMat.dispose();
    this.tracerMesh.geometry.dispose();
    (this.tracerMesh.material as THREE.Material).dispose();
    this.missileMesh.geometry.dispose();
    (this.missileMesh.material as THREE.Material).dispose();
    this.casingMesh.geometry.dispose();
    (this.casingMesh.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.muzzleFlashLeft.geometry.dispose();
    (this.muzzleFlashLeft.material as THREE.Material).dispose();
    this.glowRibbonGeo.dispose();
    (this.glowRibbonMesh.material as THREE.Material).dispose();
    this.smokeRibbonGeo.dispose();
    (this.smokeRibbonMesh.material as THREE.Material).dispose();
    this.vortexGeo.dispose();
    (this.vortexMesh.material as THREE.Material).dispose();
    for (const vc of this.vaporCones) {
      this.scene.remove(vc.mesh);
      vc.mat.dispose();
    }
    this.vaporCones = [];
    disposeSharedVfxGeometries();
    this.bombFireballGeo.dispose();
    this.bombShockwaveGeo.dispose();
    (this.bombFxMesh.material as THREE.Material).dispose();
    this.ssaoPass?.dispose();
    this.bloomPass?.dispose();
    this.composer?.dispose();
    this.envTex?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.width = 0;
    el.height = 0;
    if (el.parentElement === this.mountEl) {
      this.mountEl.removeChild(el);
    }
    this.channel?.close();
    this.channel = null;
  }
}
