import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  PLAY_BOUNDS,
  QUALITY_LEVELS,
  addEmpCharge,
  applyCellRefill,
  applyShieldDamage,
  calculateEmpClearPoints,
  calculateNearMissReward,
  calculateScore,
  clamp,
  computeBarrelRollTarget,
  computeFlightSpeed,
  computeTargetFov,
  damp,
  evaluateObstacleProximity,
  getPhaseInfo,
  getSafeCorridorCenter,
  isInsideCorridor,
  isWithinEmpEnvelope,
  loadBestScore,
  mapTiltToSteer,
  saveBestScore,
  smoothDelta,
  stepBoostMeter,
  stepQualityTier,
} from './rules';
import { createInterceptorShip, type ShipRig } from './ship';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  getPaletteById,
  getSmoothnessProfile,
  loadSavedPaletteId,
  loadSavedSmoothnessId,
  type AccentPalette,
  type SmoothnessProfile,
} from './themes';
import type {
  AccentPaletteId,
  AsteroidKind,
  ControlMode,
  GameState,
  HudSnapshot,
  NearMissToast,
  PhaseBanner,
  RunSummary,
  SmoothnessPresetId,
  TiltStatus,
} from './types';

export interface EngineCallbacks {
  onStateChange: (state: GameState) => void;
  onHudFrame: (hud: HudSnapshot) => void;
  onBestScoreChange: (best: number) => void;
  onNearMiss: (toast: NearMissToast) => void;
  onPhaseBanner: (banner: PhaseBanner) => void;
  onRunOver: (summary: RunSummary) => void;
  onTiltStatusChange: (status: TiltStatus) => void;
  onControlHintChange: (visible: boolean) => void;
  onMuteChange: (muted: boolean) => void;
  onContextLost?: () => void;
}

export interface GameEngineHandle {
  startRun: (fromGesture?: boolean) => void;
  togglePause: () => void;
  returnToTitle: () => void;
  setTouchBoost: (active: boolean) => void;
  triggerEmpPulse: () => boolean;
  triggerBarrelRoll: (direction?: -1 | 1) => boolean;
  setPalette: (id: AccentPaletteId) => void;
  setSmoothness: (id: SmoothnessPresetId) => void;
  toggleMute: () => boolean;
  requestTiltPermission: () => Promise<boolean>;
  recalibrateTilt: () => void;
  dispose: () => void;
}

interface AsteroidPool {
  kind: AsteroidKind;
  collidable: boolean;
  decorative: boolean;
  mesh: THREE.InstancedMesh;
  capacity: number;
  activeLimit: number;
  minRadius: number;
  maxRadius: number;
  speedMult: number;
  spreadX: number;
  spreadY: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  rx: Float32Array;
  ry: Float32Array;
  rz: Float32Array;
  vrx: Float32Array;
  vry: Float32Array;
  vrz: Float32Array;
  radius: Float32Array;
  sx: Float32Array;
  sy: Float32Array;
  sz: Float32Array;
  nearMissed: Uint8Array;
  hitConsumed: Uint8Array;
  active: Uint8Array;
}

interface CellPool {
  count: number;
  coreMesh: THREE.InstancedMesh;
  ringMesh: THREE.InstancedMesh;
  haloMesh: THREE.InstancedMesh;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  phase: Float32Array;
  active: Uint8Array;
}

interface ParticlePool {
  capacity: number;
  cursor: number;
  mesh: THREE.InstancedMesh;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  size: Float32Array;
  cr: Float32Array;
  cg: Float32Array;
  cb: Float32Array;
}

interface DustPool {
  count: number;
  mesh: THREE.InstancedMesh;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  speed: Float32Array;
  thick: Float32Array;
}

interface StreakPool {
  count: number;
  mesh: THREE.InstancedMesh;
  angle: Float32Array;
  dist: Float32Array;
  z: Float32Array;
  speed: Float32Array;
  len: Float32Array;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

// Pre-allocated module-scope scratch objects — zero allocations inside the render loop.
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _color = new THREE.Color();
const _nozzleWorld = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _desiredCam = new THREE.Vector3();

const FIELD_FAR_Z = -440;
const FIELD_NEAR_Z = 28;
const FIELD_DEPTH = FIELD_NEAR_Z - FIELD_FAR_Z;

export interface WebGLProbeResult {
  available: boolean;
  isSoftware: boolean;
}

/**
 * Probes WebGL2 availability and GPU renderer string before instantiating Three.js
 * so disabled/sandboxed browser GPUs fall back cleanly without console errors.
 */
export function probeWebGL2(): WebGLProbeResult {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl || gl.isContextLost()) {
      return { available: false, isSoftware: true };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererName = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/disabled/i.test(rendererName)) {
      return { available: false, isSoftware: true };
    }
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
    return { available: true, isSoftware };
  } catch {
    return { available: false, isSoftware: true };
  }
}

function createSafeWebGLRenderer(isSoftwareGl: boolean): THREE.WebGLRenderer {
  const attempts: THREE.WebGLRendererParameters[] = [
    {
      antialias: !isSoftwareGl,
      powerPreference: isSoftwareGl ? 'default' : 'high-performance',
      alpha: false,
      failIfMajorPerformanceCaveat: false,
    },
    {
      antialias: false,
      powerPreference: 'default',
      alpha: false,
      failIfMajorPerformanceCaveat: false,
    },
  ];

  let lastError: unknown = null;
  for (const params of attempts) {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      antialias: params.antialias,
      powerPreference: params.powerPreference,
      alpha: params.alpha,
      failIfMajorPerformanceCaveat: false,
    });
    if (!gl || gl.isContextLost()) continue;
    try {
      return new THREE.WebGLRenderer({ ...params, canvas, context: gl });
    } catch (err) {
      lastError = err;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }

  throw lastError instanceof Error ? lastError : new Error('WebGL2 context unavailable.');
}

/** Deterministic watertight vertex displacement over an icosahedron keyed by unit direction. */
function createAsteroidGeometry(
  detail: number,
  seed: number,
  jaggedness: number,
  elongateZ = 1.0,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const posAttr = geo.attributes.position;
  const s1 = seed * 1.37;
  const s2 = seed * 2.91;
  const s3 = seed * 4.19;

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const invLen = 1 / Math.max(1e-5, Math.hypot(x, y, z));
    const nx = x * invLen;
    const ny = y * invLen;
    const nz = z * invLen;

    const n1 = Math.sin(nx * 2.7 + s1) * Math.cos(ny * 2.5 - s2) * Math.sin(nz * 2.9 + s3);
    const n2 = Math.cos((nx + ny) * 4.8 + s2) * Math.sin((ny - nz) * 4.4 - s1);
    const ridge = 1 - Math.abs(Math.sin(nx * 3.6 - nz * 3.1 + s3));
    // Concave impact depression along two seeded axes.
    const cDotA = nx * 0.62 + ny * 0.58 + nz * 0.53;
    const craterA = cDotA > 0.72 ? -((cDotA - 0.72) / 0.28) * 0.24 : 0;
    const cDotB = -nx * 0.51 + ny * 0.44 - nz * 0.74;
    const craterB = cDotB > 0.76 ? -((cDotB - 0.76) / 0.24) * 0.2 : 0;

    const disp = 1 + n1 * jaggedness + n2 * (jaggedness * 0.44) + (ridge - 0.5) * (jaggedness * 0.34) + craterA + craterB;
    posAttr.setXYZ(i, nx * disp, ny * disp * 0.88, nz * disp * elongateZ);
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildRingGeometryWithRadialUV(
  innerRadius: number,
  outerRadius: number,
  segments: number,
): THREE.RingGeometry {
  const geo = new THREE.RingGeometry(innerRadius, outerRadius, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = outerRadius - innerRadius;
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getY(i));
    uv.setXY(i, (r - innerRadius) / span, 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

export class AsteroidTiltEngine implements GameEngineHandle {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget;
  private textures: ProceduralTextureSet;
  private sound: SoundEngine;
  private resizeObserver: ResizeObserver;

  private geometriesToDispose: THREE.BufferGeometry[] = [];
  private materialsToDispose: THREE.Material[] = [];

  private ship: ShipRig;
  private backdropGroup: THREE.Group;
  private planetMesh!: THREE.Mesh;
  private starPoints!: THREE.Points;
  private magmaMat!: THREE.MeshStandardMaterial;

  private asteroidPools: AsteroidPool[] = [];
  private cells!: CellPool;
  private dust!: DustPool;
  private streaks!: StreakPool;
  private trailPool!: ParticlePool;
  private burstPool!: ParticlePool;
  private shockRings: ShockRing[] = [];
  private shockCursor = 0;
  private overdriveGroup!: THREE.Group;
  private overdriveRingA!: THREE.Mesh;
  private overdriveRingB!: THREE.Mesh;
  private overdriveOrbX = 0;
  private overdriveOrbY = 0;
  private overdriveOrbZ = -260;
  private overdriveOrbActive = true;

  private palette: AccentPalette = getPaletteById(loadSavedPaletteId());
  private smoothness: SmoothnessProfile = getSmoothnessProfile(loadSavedSmoothnessId());
  private accentRgb: [number, number, number] = [0.93, 0.49, 0.2];
  private accentBrightRgb: [number, number, number] = [1.0, 0.84, 0.55];

  private width = 1280;
  private height = 720;
  private aspect = 16 / 9;

  // Frame loop & adaptive performance budget.
  private frameId = 0;
  private frameIsTimeout = false;
  private disposed = false;
  private lastNowMs = 0;
  private smoothedDt = 1 / 60;
  private worldTime = 0;
  private emaFrameMs = 16.6;
  private qualityCheckAccum = 0;
  private qualityTier = 0;

  // Game state & run telemetry.
  private state: GameState = 'title';
  private crashing = false;
  private crashTimer = 0;
  private hitstopTimer = 0;
  private retryLockout = 0;
  private invulnTimer = 0;
  private shieldFlashTimer = 0;
  private shieldFlashColor = 0x3ef0ff;

  private elapsedRunSec = 0;
  private distance = 0;
  private depthCursor = 0;
  private currentSpeed = 56;
  private peakSpeed = 56;
  private shield: number = PLAY_BOUNDS.maxShield;
  private shieldGhost: number = PLAY_BOUNDS.maxShield;
  private boost = 100;
  private boostRegenDelay = 0;
  private boosting = false;
  private boostTimeSec = 0;
  private empCharge = 100;
  private overdriveTimer = 0;
  private asteroidsCleared = 0;
  private overdrivesCollected = 0;
  private barrelRollTimer = 0;
  private barrelRollDir: -1 | 1 = 1;
  private barrelRollCooldown = 0;
  private lastSteerDir: -1 | 1 = 1;
  private lastTapLeftMs = 0;
  private lastTapRightMs = 0;
  private currentPhase = 1;
  private nearMisses = 0;
  private nearMissBonus = 0;
  private nearMissChain = 0;
  private timeSinceNearMiss = 99;
  private cellsCollected = 0;
  private hitsTaken = 0;
  private lastCrashCause: AsteroidKind = 'standard';
  private steerMagSum = 0;
  private steerMagSamples = 0;
  private bestScore = 0;

  private toastSeq = 0;
  private bannerSeq = 0;

  // Ship kinematics & camera shake.
  private shipX = 0;
  private shipY = 0;
  private shipVx = 0;
  private shipVy = 0;
  private shipBaseRoll = 0;
  private targetX = 0;
  private targetY = 0;
  private camTrauma = 0;
  private camBankRoll = 0;
  private exhaustAccum = 0;
  private nearMissFlash = 0;
  private pickupFlash = 0;
  private damageFlash = 0;
  private empFlash = 0;
  private hudDomSyncAccum = 0;
  private hudSnapshot: HudSnapshot;

  // Unified input state.
  private keysHeld = new Set<string>();
  private touchBoostHeld = false;
  private pointerActive = false;
  private mouseSteerActive = false;
  private mouseNormX = 0;
  private mouseNormY = 0;
  private lastMouseClientX = -999;
  private lastMouseClientY = -999;
  private touchId: number | null = null;
  private touchLastX = 0;
  private touchLastY = 0;
  private touchTargetX = 0;
  private touchTargetY = 0;

  private activeControlMode: ControlMode = 'keyboard';
  private tiltStatus: TiltStatus = 'unknown';
  private tiltListening = false;
  private tiltReceived = false;
  private tiltNeedsCalibration = true;
  private tiltBaseGamma = 0;
  private tiltBaseBeta = 42;
  private tiltRawGamma = 0;
  private tiltRawBeta = 42;
  private tiltSteerX = 0;
  private tiltSteerY = 0;
  private tiltWatchdogTimer = 0;
  private controlHintVisible = false;
  private controlHintAutoHide = 0;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.bestScore = loadBestScore();
    this.callbacks.onBestScoreChange(this.bestScore);

    this.hudSnapshot = {
      score: 0,
      distance: 0,
      speed: 56,
      shield: PLAY_BOUNDS.maxShield,
      shieldGhost: PLAY_BOUNDS.maxShield,
      boost: 100,
      boosting: false,
      empCharge: 100,
      empReady: true,
      overdriveLeft: 0,
      rollCooldownRatio: 0,
      phase: 1,
      phaseName: 'Outer Drift',
      nearMissChain: 0,
      nearMissFlash: 0,
      pickupFlash: 0,
      damageFlash: 0,
      empFlash: 0,
      lowShield: false,
    };

    // === 1. SETUP ===
    const probe = probeWebGL2();
    if (!probe.available) {
      throw new Error('WebGL2 context unavailable.');
    }
    this.isSoftwareGl = probe.isSoftware;
    this.renderer = createSafeWebGLRenderer(this.isSoftwareGl);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = 'block w-full h-full touch-playfield';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    this.renderer.domElement.setAttribute('data-renderer', 'webgl2');
    this.renderer.domElement.addEventListener('webglcontextlost', this.onWebGLContextLost, false);
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050811);
    this.scene.fog = new THREE.FogExp2(0x070c19, 0.00285);

    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(1, rect.width || window.innerWidth);
    this.height = Math.max(1, rect.height || window.innerHeight);
    this.aspect = this.width / this.height;

    const isPortraitInit = this.aspect < 0.85;
    this.camera = new THREE.PerspectiveCamera(isPortraitInit ? 68 : 54, this.aspect, 0.25, 1100);
    this.camera.position.set(isPortraitInit ? 1.4 : -3.65, isPortraitInit ? 2.0 : 1.9, isPortraitInit ? 11.4 : 8.7);
    this.camera.lookAt(isPortraitInit ? 0 : -2.1, isPortraitInit ? -0.55 : 0.25, -6.5);
    this.renderer.setSize(this.width, this.height, false);

    // Procedural studio IBL so metallic nacelles and dark carbonaceous asteroids retain sculpted specular rim detail.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.78;
    roomEnv.dispose();
    pmrem.dispose();

    // Balanced warm/cool three-point space lighting rig.
    const keyLight = new THREE.DirectionalLight(0xffd6a0, 2.85);
    keyLight.position.set(-72, 48, 35);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 160;
    const sBound = 24;
    keyLight.shadow.camera.left = -sBound;
    keyLight.shadow.camera.right = sBound;
    keyLight.shadow.camera.top = sBound;
    keyLight.shadow.camera.bottom = -sBound;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    this.scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x527db8, 0x2c1b16, 0.9);
    this.scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x6ec2ff, 1.05);
    rimLight.position.set(80, -28, -50);
    this.scene.add(rimLight);

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.sound = new SoundEngine();

    // === 2. WORLD GENERATION ===
    this.backdropGroup = new THREE.Group();
    this.scene.add(this.backdropGroup);
    this.buildBackdrop();
    this.buildStarfield();
    this.buildAsteroidPools();
    this.buildEnergyCells();
    this.buildOverdriveOrb();
    this.buildDustAndStreaks();
    this.buildParticlePools();

    // === 3. SHIP ===
    this.ship = createInterceptorShip(this.textures);
    this.scene.add(this.ship.root);
    this.applyPaletteToShip();

    this.populateInitialField(true);
    this.applyQualityTier(0);

    // Pre-warm shaders once on hardware GPUs.
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // === 4. INPUT ===
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.bindInputListeners();
    this.detectTiltSupport();

    this.syncBodyDataset(true);
    this.callbacks.onStateChange(this.state);
    this.callbacks.onHudFrame(this.hudSnapshot);

    this.lastNowMs = performance.now();
    this.scheduleNextFrame();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometriesToDispose.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materialsToDispose.push(m);
    return m;
  }

  private buildBackdrop(): void {
    // Gas nebula equirectangular sky dome unaffected by exponential distance fog.
    const skyGeo = this.trackGeo(new THREE.SphereGeometry(780, 32, 20));
    const skyMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.textures.nebula,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.rotation.y = 0.25;
    this.backdropGroup.add(skyMesh);

    // Distant banded exoplanet positioned upper-right of the horizon to counter-balance left title copy.
    const planetGroup = new THREE.Group();
    planetGroup.position.set(132, 74, -470);
    this.backdropGroup.add(planetGroup);

    const pGeo = this.trackGeo(new THREE.SphereGeometry(116, 36, 24));
    const pMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: this.textures.planetAlbedo,
        bumpMap: this.textures.planetBump,
        bumpScale: 1.1,
        roughness: 0.88,
        metalness: 0.03,
        fog: false,
      }),
    );
    this.planetMesh = new THREE.Mesh(pGeo, pMat);
    this.planetMesh.rotation.z = 0.28;
    planetGroup.add(this.planetMesh);

    // Custom Fresnel atmospheric rim-light shell matching the warm left solar key direction.
    const atmoGeo = this.trackGeo(new THREE.SphereGeometry(123, 36, 24));
    const atmoMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uSunDir: { value: new THREE.Vector3(-0.76, 0.45, 0.47).normalize() },
          uWarmRim: { value: new THREE.Color(0xffb062) },
          uCoolRim: { value: new THREE.Color(0x4b9ee0) },
        },
        vertexShader: `
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;
          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vViewDir = normalize(cameraPosition - worldPos.xyz);
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: `
          uniform vec3 uSunDir;
          uniform vec3 uWarmRim;
          uniform vec3 uCoolRim;
          varying vec3 vWorldNormal;
          varying vec3 vViewDir;
          void main() {
            vec3 n = normalize(vWorldNormal);
            vec3 v = normalize(vViewDir);
            float ndv = clamp(dot(n, v), 0.0, 1.0);
            float fresnel = pow(1.0 - ndv, 3.1);
            float sunSide = smoothstep(-0.32, 0.72, dot(n, uSunDir));
            vec3 col = mix(uCoolRim * 0.48, uWarmRim * 1.45, sunSide);
            float alpha = fresnel * mix(0.24, 0.92, sunSide);
            gl_FragColor = vec4(col * alpha, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    planetGroup.add(atmoMesh);

    // Subtle tilted planetary dust ring.
    const ringGeo = this.trackGeo(buildRingGeometryWithRadialUV(144, 226, 64));
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.textures.planetRing,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      }),
    );
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI * 0.41;
    ringMesh.rotation.y = 0.24;
    planetGroup.add(ringMesh);
  }

  private buildStarfield(): void {
    const count = 3200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0xdbe8ff),
      new THREE.Color(0xfff4e6),
      new THREE.Color(0xffd7ad),
      new THREE.Color(0xa6ddff),
      new THREE.Color(0xf4f7ff),
    ];

    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = 520 + Math.random() * 210;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.45 + Math.random() * 0.55;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = this.trackMat(
      new THREE.PointsMaterial({
        size: 3.1,
        map: this.textures.starSprite,
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        sizeAttenuation: true,
      }),
    );

    this.starPoints = new THREE.Points(geo, mat);
    this.backdropGroup.add(this.starPoints);
  }

  private makeAsteroidPool(opts: {
    kind: AsteroidKind;
    collidable: boolean;
    decorative: boolean;
    capacity: number;
    geo: THREE.BufferGeometry;
    mat: THREE.Material;
    minRadius: number;
    maxRadius: number;
    speedMult: number;
    spreadX: number;
    spreadY: number;
    tintHexes: number[];
    castShadow?: boolean;
  }): AsteroidPool {
    const mesh = new THREE.InstancedMesh(opts.geo, opts.mat, opts.capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = Boolean(opts.castShadow && !this.isSoftwareGl);
    mesh.receiveShadow = !this.isSoftwareGl;

    for (let i = 0; i < opts.capacity; i++) {
      const hex = opts.tintHexes[i % opts.tintHexes.length];
      _color.setHex(hex);
      const jitter = 0.88 + Math.random() * 0.24;
      _color.multiplyScalar(jitter);
      mesh.setColorAt(i, _color);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);

    return {
      kind: opts.kind,
      collidable: opts.collidable,
      decorative: opts.decorative,
      mesh,
      capacity: opts.capacity,
      activeLimit: opts.capacity,
      minRadius: opts.minRadius,
      maxRadius: opts.maxRadius,
      speedMult: opts.speedMult,
      spreadX: opts.spreadX,
      spreadY: opts.spreadY,
      x: new Float32Array(opts.capacity),
      y: new Float32Array(opts.capacity),
      z: new Float32Array(opts.capacity),
      rx: new Float32Array(opts.capacity),
      ry: new Float32Array(opts.capacity),
      rz: new Float32Array(opts.capacity),
      vrx: new Float32Array(opts.capacity),
      vry: new Float32Array(opts.capacity),
      vrz: new Float32Array(opts.capacity),
      radius: new Float32Array(opts.capacity),
      sx: new Float32Array(opts.capacity),
      sy: new Float32Array(opts.capacity),
      sz: new Float32Array(opts.capacity),
      nearMissed: new Uint8Array(opts.capacity),
      hitConsumed: new Uint8Array(opts.capacity),
      active: new Uint8Array(opts.capacity),
    };
  }

  private buildAsteroidPools(): void {
    const pebbleGeo = this.trackGeo(createAsteroidGeometry(0, 1.3, 0.32));
    const medGeo = this.trackGeo(createAsteroidGeometry(1, 3.7, 0.28));
    const largeGeo = this.trackGeo(createAsteroidGeometry(1, 7.1, 0.3));
    const fastGeo = this.trackGeo(createAsteroidGeometry(0, 11.4, 0.34, 2.05));
    const darkGeo = this.trackGeo(createAsteroidGeometry(1, 15.2, 0.25));
    const explosiveGeo = this.trackGeo(createAsteroidGeometry(1, 19.8, 0.27));

    const pebbleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.1,
        envMapIntensity: 0.24,
        flatShading: true,
      }),
    );

    const silicateMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.rockBump,
        bumpScale: 0.22,
        roughnessMap: this.textures.rockRoughness,
        roughness: 0.9,
        metalness: 0.12,
        envMapIntensity: 0.26,
        flatShading: true,
      }),
    );

    const monolithMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.rockBump,
        bumpScale: 0.3,
        roughnessMap: this.textures.rockRoughness,
        roughness: 0.94,
        metalness: 0.16,
        envMapIntensity: 0.24,
        flatShading: true,
      }),
    );

    const fastMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.rockBump,
        bumpScale: 0.12,
        roughness: 0.56,
        metalness: 0.44,
        emissive: 0xc85214,
        emissiveIntensity: 0.42,
        flatShading: true,
      }),
    );

    // Dark carbonaceous metallic hulks stay crisp against the nebula thanks to specular IBL rim catch.
    const darkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.rockBump,
        bumpScale: 0.2,
        roughness: 0.34,
        metalness: 0.82,
        emissive: 0x161d2e,
        emissiveIntensity: 0.35,
        flatShading: true,
      }),
    );

    this.magmaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.rockBump,
        bumpScale: 0.22,
        roughness: 0.78,
        metalness: 0.2,
        emissive: 0xff6e24,
        emissiveMap: this.textures.magmaEmissive,
        emissiveIntensity: 1.9,
        flatShading: true,
      }),
    );

    // 2,280 instanced asteroids across 6 tiers/hazard archetypes (6 total draw calls).
    this.asteroidPools = [
      this.makeAsteroidPool({
        kind: 'standard',
        collidable: false,
        decorative: true,
        capacity: 1180,
        geo: pebbleGeo,
        mat: pebbleMat,
        minRadius: 0.26,
        maxRadius: 0.95,
        speedMult: 1.0,
        spreadX: 112,
        spreadY: 68,
        tintHexes: [0x6e625a, 0x565b68, 0x7f695a, 0x4b4a54, 0x766d64],
      }),
      this.makeAsteroidPool({
        kind: 'standard',
        collidable: true,
        decorative: false,
        capacity: 600,
        geo: medGeo,
        mat: silicateMat,
        minRadius: 1.35,
        maxRadius: 3.05,
        speedMult: 1.0,
        spreadX: 92,
        spreadY: 56,
        tintHexes: [0x76665c, 0x5f5c5b, 0x876c5b, 0x535a68, 0x715e53],
        castShadow: true,
      }),
      this.makeAsteroidPool({
        kind: 'standard',
        collidable: true,
        decorative: false,
        capacity: 250,
        geo: largeGeo,
        mat: monolithMat,
        minRadius: 3.4,
        maxRadius: 8.6,
        speedMult: 0.94,
        spreadX: 138,
        spreadY: 82,
        tintHexes: [0x5d5350, 0x4e5462, 0x6f5a4f, 0x464854],
      }),
      this.makeAsteroidPool({
        kind: 'fast',
        collidable: true,
        decorative: false,
        capacity: 100,
        geo: fastGeo,
        mat: fastMat,
        minRadius: 1.05,
        maxRadius: 1.95,
        speedMult: 1.98,
        spreadX: 46,
        spreadY: 28,
        tintHexes: [0xc68258, 0xd89668, 0xb06c48],
      }),
      this.makeAsteroidPool({
        kind: 'dark',
        collidable: true,
        decorative: false,
        capacity: 85,
        geo: darkGeo,
        mat: darkMat,
        minRadius: 1.85,
        maxRadius: 3.85,
        speedMult: 1.08,
        spreadX: 48,
        spreadY: 30,
        tintHexes: [0x2c3342, 0x252a36, 0x353c4d],
      }),
      this.makeAsteroidPool({
        kind: 'explosive',
        collidable: true,
        decorative: false,
        capacity: 65,
        geo: explosiveGeo,
        mat: this.magmaMat,
        minRadius: 1.9,
        maxRadius: 3.4,
        speedMult: 1.02,
        spreadX: 46,
        spreadY: 28,
        tintHexes: [0x4c3530, 0x593a32, 0x412d2a],
      }),
    ];
  }

  private buildEnergyCells(): void {
    const count = 14;
    const coreGeo = this.trackGeo(new THREE.OctahedronGeometry(0.86, 0));
    const coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8ef9ff,
        emissive: 0x1ee3f5,
        emissiveIntensity: 1.65,
        roughness: 0.14,
        metalness: 0.18,
      }),
    );

    const ringGeo = this.trackGeo(new THREE.TorusGeometry(1.36, 0.11, 8, 22));
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x76b8cc,
        emissive: 0x0d5c6e,
        emissiveIntensity: 0.55,
        roughness: 0.24,
        metalness: 0.85,
      }),
    );

    const haloGeo = this.trackGeo(new THREE.PlaneGeometry(5.6, 5.6));
    const haloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x2ff0ff,
        map: this.textures.starSprite,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, count);
    const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, count);
    const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, count);
    coreMesh.frustumCulled = false;
    ringMesh.frustumCulled = false;
    haloMesh.frustumCulled = false;
    this.scene.add(coreMesh, ringMesh, haloMesh);

    this.cells = {
      count,
      coreMesh,
      ringMesh,
      haloMesh,
      x: new Float32Array(count),
      y: new Float32Array(count),
      z: new Float32Array(count),
      phase: new Float32Array(count),
      active: new Uint8Array(count),
    };
  }

  private buildDustAndStreaks(): void {
    // Drifting ambient space dust motes stretched dynamically along Z by ship speed.
    const dustCount = 400;
    const dustGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.08, 1.35));
    const dustMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdbe6f6,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
    dustMesh.frustumCulled = false;
    this.scene.add(dustMesh);

    const dust: DustPool = {
      count: dustCount,
      mesh: dustMesh,
      x: new Float32Array(dustCount),
      y: new Float32Array(dustCount),
      z: new Float32Array(dustCount),
      speed: new Float32Array(dustCount),
      thick: new Float32Array(dustCount),
    };
    for (let i = 0; i < dustCount; i++) {
      dust.x[i] = (Math.random() - 0.5) * 86;
      dust.y[i] = (Math.random() - 0.5) * 52;
      dust.z[i] = FIELD_NEAR_Z - Math.random() * 250;
      dust.speed[i] = 0.85 + Math.random() * 0.45;
      dust.thick[i] = 0.65 + Math.random() * 0.9;
    }
    this.dust = dust;

    // Peripheral boost & high-speed kinetic motion streaks encircling the viewport outer edge.
    const streakCount = 96;
    const streakGeo = this.trackGeo(new THREE.BoxGeometry(0.075, 0.075, 1.0));
    const streakMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffd2a4,
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const streakMesh = new THREE.InstancedMesh(streakGeo, streakMat, streakCount);
    streakMesh.frustumCulled = false;
    this.scene.add(streakMesh);

    const streaks: StreakPool = {
      count: streakCount,
      mesh: streakMesh,
      angle: new Float32Array(streakCount),
      dist: new Float32Array(streakCount),
      z: new Float32Array(streakCount),
      speed: new Float32Array(streakCount),
      len: new Float32Array(streakCount),
    };
    for (let i = 0; i < streakCount; i++) {
      streaks.angle[i] = Math.random() * Math.PI * 2;
      streaks.dist[i] = 10.5 + Math.random() * 17.5;
      streaks.z[i] = 14 - Math.random() * 145;
      streaks.speed[i] = 1.9 + Math.random() * 1.15;
      streaks.len[i] = 4.5 + Math.random() * 8.5;
    }
    this.streaks = streaks;
  }

  private createParticlePool(capacity: number, geo: THREE.BufferGeometry, opacity: number): ParticlePool {
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    _color.setHex(0xffffff);
    for (let i = 0; i < capacity; i++) {
      _mat4.makeScale(0, 0, 0);
      mesh.setMatrixAt(i, _mat4);
      mesh.setColorAt(i, _color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.scene.add(mesh);

    return {
      capacity,
      cursor: 0,
      mesh,
      x: new Float32Array(capacity),
      y: new Float32Array(capacity),
      z: new Float32Array(capacity),
      vx: new Float32Array(capacity),
      vy: new Float32Array(capacity),
      vz: new Float32Array(capacity),
      life: new Float32Array(capacity),
      maxLife: new Float32Array(capacity),
      size: new Float32Array(capacity),
      cr: new Float32Array(capacity),
      cg: new Float32Array(capacity),
      cb: new Float32Array(capacity),
    };
  }

  private buildParticlePools(): void {
    const trailGeo = this.trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    const burstGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.28, 0));
    this.trailPool = this.createParticlePool(180, trailGeo, 0.62);
    this.burstPool = this.createParticlePool(240, burstGeo, 0.9);

    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.91, 1.0, 36));
    for (let i = 0; i < 3; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff9a44,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockRings.push({ mesh, mat, life: 0, maxLife: 0.45, maxScale: 10 });
    }
  }

  private hideInstance(mesh: THREE.InstancedMesh, index: number): void {
    _mat4.makeScale(0, 0, 0);
    _mat4.setPosition(0, -9999, 0);
    mesh.setMatrixAt(index, _mat4);
  }

  private isHazardSlotEnabled(pool: AsteroidPool, index: number): boolean {
    if (pool.decorative) return true;
    const phaseInfo = getPhaseInfo(this.state === 'title' ? 0 : this.elapsedRunSec);
    const ratio = index / pool.activeLimit;
    if (pool.kind === 'fast') {
      return this.currentPhase >= 2 && ratio <= Math.min(1, 0.48 + (this.currentPhase - 2) * 0.22);
    }
    if (pool.kind === 'dark') {
      return this.currentPhase >= 3 && ratio <= Math.min(1, 0.48 + (this.currentPhase - 3) * 0.22);
    }
    if (pool.kind === 'explosive') {
      return this.currentPhase >= 4 && ratio <= Math.min(1, 0.48 + (this.currentPhase - 4) * 0.22);
    }
    return ratio <= phaseInfo.densityFactor;
  }

  private spawnAsteroid(pool: AsteroidPool, index: number, z: number, safeOpening: boolean): void {
    const enabled = this.isHazardSlotEnabled(pool, index);
    pool.active[index] = enabled ? 1 : 0;
    pool.nearMissed[index] = 0;
    pool.hitConsumed[index] = 0;

    if (!enabled) {
      pool.z[index] = z;
      this.hideInstance(pool.mesh, index);
      return;
    }

    const r = pool.minRadius + Math.pow(Math.random(), pool.maxRadius > 5 ? 1.55 : 1.15) * (pool.maxRadius - pool.minRadius);
    const sx = 0.8 + Math.random() * 0.42;
    const sy = 0.76 + Math.random() * 0.4;
    const sz = 0.8 + Math.random() * 0.42;
    const effectiveRadius = r * Math.max(sx, sy) * 0.86;

    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    const clearRadius = safeOpening && z > PLAY_BOUNDS.safeOpeningZ
      ? PLAY_BOUNDS.safeOpeningRadius + effectiveRadius
      : (pool.maxRadius > 5 ? 9.4 : 6.6) + effectiveRadius;

    let x = 0;
    let y = 0;
    const biasToLane = !pool.decorative && Math.random() < 0.46;
    const spanX = biasToLane ? PLAY_BOUNDS.maxX + 10 : pool.spreadX;
    const spanY = biasToLane ? PLAY_BOUNDS.maxY + 7 : pool.spreadY;

    for (let attempt = 0; attempt < 8; attempt++) {
      x = (Math.random() - 0.5) * 2 * spanX;
      y = (Math.random() - 0.5) * 2 * spanY;
      if (safeOpening && z > PLAY_BOUNDS.safeOpeningZ) {
        const blocksLeftTitle = z > -54 && x < 4 && x > -28 && y > -16 && y < 14;
        if (!blocksLeftTitle && !isInsideCorridor(x, y, 0, 0, clearRadius)) break;
      } else if (pool.collidable) {
        if (!isInsideCorridor(x, y, corridor.x, corridor.y, clearRadius)) break;
      } else {
        if (Math.hypot(x, y) > 5.5 || Math.random() < 0.25) break;
      }
      // Push outward cleanly if attempts collide with tunnel center.
      if (attempt === 7) {
        const ang = Math.random() * Math.PI * 2;
        const cx = safeOpening && z > PLAY_BOUNDS.safeOpeningZ ? 0 : corridor.x;
        const cy = safeOpening && z > PLAY_BOUNDS.safeOpeningZ ? 0 : corridor.y;
        x = cx + Math.cos(ang) * (clearRadius + 3 + Math.random() * 14);
        y = cy + Math.sin(ang) * (clearRadius + 2 + Math.random() * 9);
      }
    }

    pool.x[index] = x;
    pool.y[index] = y;
    pool.z[index] = z;
    pool.radius[index] = effectiveRadius;
    pool.sx[index] = r * sx;
    pool.sy[index] = r * sy;
    pool.sz[index] = r * sz;
    pool.rx[index] = Math.random() * Math.PI * 2;
    pool.ry[index] = Math.random() * Math.PI * 2;
    pool.rz[index] = Math.random() * Math.PI * 2;

    const spinRate = pool.maxRadius > 5 ? 0.34 : pool.kind === 'fast' ? 2.4 : 0.95;
    pool.vrx[index] = (Math.random() - 0.5) * spinRate;
    pool.vry[index] = (Math.random() - 0.5) * spinRate;
    pool.vrz[index] = (Math.random() - 0.5) * spinRate;
  }

  private spawnCell(index: number, z: number): void {
    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    const offsetX = (Math.random() - 0.5) * 14;
    const offsetY = (Math.random() - 0.5) * 8;
    this.cells.x[index] = clamp(corridor.x + offsetX, -PLAY_BOUNDS.maxX + 3.5, PLAY_BOUNDS.maxX - 3.5);
    this.cells.y[index] = clamp(corridor.y + offsetY, -PLAY_BOUNDS.maxY + 2.5, PLAY_BOUNDS.maxY - 2.5);
    this.cells.z[index] = z;
    this.cells.phase[index] = Math.random() * Math.PI * 2;
    this.cells.active[index] = 1;
  }

  private populateInitialField(safeOpening: boolean): void {
    for (const pool of this.asteroidPools) {
      for (let i = 0; i < pool.capacity; i++) {
        const z = FIELD_NEAR_Z - Math.random() * FIELD_DEPTH;
        this.spawnAsteroid(pool, i, z, safeOpening);
      }
      this.syncAsteroidMatrices(pool, 0);
    }

    for (let i = 0; i < this.cells.count; i++) {
      const z = -95 - i * (365 / this.cells.count) - Math.random() * 14;
      this.spawnCell(i, z);
    }
    // Guarantee an inviting visible cyan cell framing the distant open path ahead on start/title.
    this.cells.x[0] = 3.6;
    this.cells.y[0] = 1.1;
    this.cells.z[0] = -84;
    this.cells.active[0] = 1;
    this.syncCellMatrices(0);
    this.spawnOverdriveOrb(-235);
    this.syncOverdriveOrb(0);
  }

  private buildOverdriveOrb(): void {
    const group = new THREE.Group();
    const coreGeo = this.trackGeo(new THREE.OctahedronGeometry(1.12, 0));
    const coreMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffdf6e,
      }),
    );
    const core = new THREE.Mesh(coreGeo, coreMat);
    group.add(core);

    const ringGeoA = this.trackGeo(new THREE.TorusGeometry(1.78, 0.1, 8, 28));
    const ringMatA = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffb830,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const ringA = new THREE.Mesh(ringGeoA, ringMatA);
    group.add(ringA);

    const ringGeoB = this.trackGeo(new THREE.TorusGeometry(2.25, 0.06, 8, 28));
    const ringMatB = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff3ba,
        transparent: true,
        opacity: 0.62,
      }),
    );
    const ringB = new THREE.Mesh(ringGeoB, ringMatB);
    ringB.rotation.x = Math.PI * 0.45;
    group.add(ringB);

    const haloGeo = this.trackGeo(new THREE.SphereGeometry(2.75, 14, 10));
    const haloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffc63d,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    group.add(new THREE.Mesh(haloGeo, haloMat));

    this.overdriveGroup = group;
    this.overdriveRingA = ringA;
    this.overdriveRingB = ringB;
    this.scene.add(group);
  }

  private spawnOverdriveOrb(z: number): void {
    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    this.overdriveOrbX = clamp(corridor.x + (Math.random() - 0.5) * 9, -PLAY_BOUNDS.maxX + 4, PLAY_BOUNDS.maxX - 4);
    this.overdriveOrbY = clamp(corridor.y + (Math.random() - 0.5) * 5.5, -PLAY_BOUNDS.maxY + 3, PLAY_BOUNDS.maxY - 3);
    this.overdriveOrbZ = z;
    this.overdriveOrbActive = true;
    this.overdriveGroup.visible = true;
  }

  private syncOverdriveOrb(simDt: number): void {
    const advance = this.currentSpeed * 0.9 * simDt;
    this.overdriveOrbZ += advance;
    if (this.overdriveOrbZ > FIELD_NEAR_Z + 6) {
      this.spawnOverdriveOrb(FIELD_FAR_Z - 160 - Math.random() * 140);
    }
    if (!this.overdriveOrbActive) {
      this.overdriveGroup.visible = false;
      return;
    }
    const bobY = Math.sin(this.worldTime * 3.4) * 0.42;
    const x = this.overdriveOrbX;
    const y = this.overdriveOrbY + bobY;
    const z = this.overdriveOrbZ;
    this.overdriveGroup.visible = z > FIELD_FAR_Z - 40;
    this.overdriveGroup.position.set(x, y, z);
    this.overdriveRingA.rotation.set(this.worldTime * 2.1, this.worldTime * 1.5, 0.3);
    this.overdriveRingB.rotation.set(-this.worldTime * 1.7, this.worldTime * 2.4, Math.PI * 0.3);
    const pulse = 0.94 + Math.sin(this.worldTime * 5.4) * 0.1;
    this.overdriveGroup.scale.setScalar(pulse);

    if (this.state === 'playing' && !this.crashing && simDt > 0 && z > -14 && z < 8) {
      const dx = this.shipX - x;
      const dy = this.shipY - y;
      const dz = PLAY_BOUNDS.shipZ - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= 9.5 && dist > 0.001) {
        const pull = (1 - dist / 9.5) * 26 * simDt;
        this.overdriveOrbX += (dx / dist) * pull;
        this.overdriveOrbY += (dy / dist) * pull;
      }
      if (dist <= PLAY_BOUNDS.shipRadius + PLAY_BOUNDS.overdrivePickupRadius) {
        this.overdriveOrbActive = false;
        this.overdriveGroup.visible = false;
        this.overdriveTimer = PLAY_BOUNDS.overdriveDurationSec;
        this.overdrivesCollected += 1;
        this.boost = Math.min(100, this.boost + 18);
        this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empOverdriveGain);
        this.pickupFlash = 0.72;
        this.shieldFlashColor = 0xffd24d;
        this.shieldFlashTimer = 0.5;
        this.camTrauma = Math.min(1, this.camTrauma + 0.22);
        this.sound.playOverdrive();
        this.spawnBurst(x, y, z, 28, 10, 25, 0.56, [
          [1.0, 0.86, 0.32],
          [1.0, 0.96, 0.72],
          [0.98, 0.64, 0.16],
        ]);
        this.triggerShockRing(this.shipX, this.shipY, PLAY_BOUNDS.shipZ, 0xffd24d, 9.5, 0.45);
        this.callbacks.onNearMiss({
          id: ++this.toastSeq,
          points: 0,
          chain: 1,
          label: '2× Overdrive · Magnet',
          tone: 'gold',
        });
      }
    }
  }

  private applyPaletteToShip(): void {
    const p = this.palette;
    const parseTriplet = (rgb: string): [number, number, number] => {
      const parts = rgb.split(',').map((s) => clamp(Number(s.trim()) / 255, 0, 1));
      return [parts[0] ?? 0.93, parts[1] ?? 0.49, parts[2] ?? 0.2];
    };
    this.accentRgb = parseTriplet(p.rgb);
    this.accentBrightRgb = parseTriplet(p.brightRgb);
    if (!this.ship) return;
    this.ship.accentMat.color.setHex(p.primaryHex);
    this.ship.accentMat.emissive.setHex(p.emissiveHex);
    this.ship.accentStripMat.color.setHex(p.primaryHex);
    this.ship.portNavMat.color.setHex(p.brightHex);
    this.ship.flameOuterMat.color.setHex(p.primaryHex);
    this.ship.thrusterLight.color.setHex(p.primaryHex);
  }

  setPalette(id: AccentPaletteId): void {
    this.palette = getPaletteById(id);
    this.applyPaletteToShip();
    if (!this.disposed && (this.state === 'paused' || this.state === 'title')) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setSmoothness(id: SmoothnessPresetId): void {
    this.smoothness = getSmoothnessProfile(id);
  }

  triggerEmpPulse(): boolean {
    if (this.state !== 'playing' || this.crashing || this.empCharge < 100) {
      return false;
    }
    this.sound.unlock();
    this.empCharge = 0;
    this.empFlash = 0.88;
    this.shieldFlashColor = this.palette.brightHex;
    this.shieldFlashTimer = 0.52;
    this.camTrauma = Math.min(1, this.camTrauma + 0.44);
    this.sound.playEmpPulse();

    let cleared = 0;
    const shipX = this.shipX;
    const shipY = this.shipY;
    for (const pool of this.asteroidPools) {
      if (!pool.collidable) continue;
      for (let i = 0; i < pool.activeLimit; i++) {
        if (!pool.active[i]) continue;
        const rx = pool.x[i];
        const ry = pool.y[i];
        const rz = pool.z[i];
        if (isWithinEmpEnvelope(rx - shipX, ry - shipY, rz)) {
          pool.active[i] = 0;
          pool.hitConsumed[i] = 1;
          this.hideInstance(pool.mesh, i);
          cleared += 1;
          if (cleared <= 14) {
            this.spawnBurst(rx, ry, rz, 7, 8, 22, 0.42, [this.accentRgb, this.accentBrightRgb, [0.85, 0.94, 1.0]]);
          }
        }
      }
      pool.mesh.instanceMatrix.needsUpdate = true;
    }

    this.triggerShockRing(shipX, shipY, PLAY_BOUNDS.shipZ - 2, this.palette.primaryHex, 24, 0.52);
    this.triggerShockRing(shipX, shipY, PLAY_BOUNDS.shipZ - 6, this.palette.brightHex, 15, 0.36);

    const bonus = calculateEmpClearPoints(cleared, this.overdriveTimer > 0);
    this.asteroidsCleared += cleared;
    this.nearMissBonus += bonus;

    this.callbacks.onNearMiss({
      id: ++this.toastSeq,
      points: bonus,
      chain: 1,
      label: cleared > 0 ? `+${bonus} EMP Clear · ${cleared}` : 'EMP Pulse Fired',
      tone: 'accent',
    });
    this.pushHud(0);
    this.syncBodyDataset(true);
    return true;
  }

  triggerBarrelRoll(direction?: -1 | 1): boolean {
    if (this.state !== 'playing' || this.crashing || this.barrelRollCooldown > 0) {
      return false;
    }
    this.sound.unlock();
    let dir: -1 | 1 = direction ?? this.lastSteerDir;
    if (!direction) {
      const left = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft');
      const right = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight');
      if (left && !right) dir = -1;
      else if (right && !left) dir = 1;
    }
    this.lastSteerDir = dir;
    this.barrelRollDir = dir;
    this.barrelRollTimer = PLAY_BOUNDS.barrelRollDurationSec;
    this.barrelRollCooldown = PLAY_BOUNDS.barrelRollCooldownSec;
    this.invulnTimer = Math.max(this.invulnTimer, PLAY_BOUNDS.barrelRollInvulnSec);
    this.targetX = computeBarrelRollTarget(this.targetX, dir);
    this.touchTargetX = this.targetX;
    this.shieldFlashColor = this.palette.brightHex;
    this.shieldFlashTimer = 0.28;
    this.camTrauma = Math.min(1, this.camTrauma + 0.14);
    this.sound.playBarrelRoll();
    this.spawnBurst(this.shipX, this.shipY, PLAY_BOUNDS.shipZ + 0.6, 10, 5, 14, 0.28, [
      this.accentRgb,
      this.accentBrightRgb,
    ]);
    this.pushHud(0);
    return true;
  }

  private clearParticles(pool: ParticlePool): void {
    pool.life.fill(0);
    for (let i = 0; i < pool.capacity; i++) {
      this.hideInstance(pool.mesh, i);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
  }

  private emitParticle(
    pool: ParticlePool,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const i = pool.cursor;
    pool.cursor = (i + 1) % pool.capacity;
    pool.x[i] = x;
    pool.y[i] = y;
    pool.z[i] = z;
    pool.vx[i] = vx;
    pool.vy[i] = vy;
    pool.vz[i] = vz;
    pool.life[i] = life;
    pool.maxLife[i] = life;
    pool.size[i] = size;
    pool.cr[i] = r;
    pool.cg[i] = g;
    pool.cb[i] = b;
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speedMin: number,
    speedMax: number,
    sizeBase: number,
    palette: ReadonlyArray<readonly [number, number, number]>,
  ): void {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const col = palette[i % palette.length];
      this.emitParticle(
        this.burstPool,
        x + (Math.random() - 0.5) * 0.6,
        y + (Math.random() - 0.5) * 0.6,
        z + (Math.random() - 0.5) * 0.6,
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd,
        Math.sin(phi) * Math.sin(theta) * spd,
        0.34 + Math.random() * 0.48,
        sizeBase * (0.55 + Math.random() * 0.95),
        col[0],
        col[1],
        col[2],
      );
    }
  }

  private triggerShockRing(x: number, y: number, z: number, colorHex: number, maxScale: number, duration: number): void {
    const ring = this.shockRings[this.shockCursor];
    this.shockCursor = (this.shockCursor + 1) % this.shockRings.length;
    ring.mesh.position.set(x, y, z);
    ring.mesh.scale.setScalar(0.6);
    ring.mesh.visible = true;
    ring.mat.color.setHex(colorHex);
    ring.mat.opacity = 0.88;
    ring.life = duration;
    ring.maxLife = duration;
    ring.maxScale = maxScale;
  }

  private applyQualityTier(tier: number): void {
    this.qualityTier = clamp(tier, 0, QUALITY_LEVELS.length - 1);
    const cfg = QUALITY_LEVELS[this.qualityTier];

    // On software WebGL always preserve full scene density at DPR 1 so verification matches GPU output.
    const densityScale = this.isSoftwareGl ? 1.0 : cfg.densityScale;
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);

    for (const pool of this.asteroidPools) {
      const limit = Math.max(24, Math.floor(pool.capacity * (pool.decorative ? densityScale : 0.72 + densityScale * 0.28)));
      pool.activeLimit = limit;
      pool.mesh.count = limit;
    }
    this.dust.mesh.count = Math.max(140, Math.floor(this.dust.count * densityScale));
  }

  // === INPUT HANDLERS ===
  private detectTiltSupport(): void {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.tiltStatus = 'unavailable';
      this.callbacks.onTiltStatusChange(this.tiltStatus);
      return;
    }
    const doe = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    const hasTouchHardware =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    if (typeof doe.requestPermission === 'function' && hasTouchHardware) {
      this.tiltStatus = 'prompt';
      this.callbacks.onTiltStatusChange(this.tiltStatus);
    } else {
      this.attachOrientationListener();
      this.tiltStatus = 'unknown';
      this.callbacks.onTiltStatusChange(this.tiltStatus);
    }
  }

  async requestTiltPermission(): Promise<boolean> {
    this.sound.unlock();
    const doe = (window as unknown as {
      DeviceOrientationEvent?: { requestPermission?: () => Promise<'granted' | 'denied'> };
    }).DeviceOrientationEvent;
    if (!doe) {
      this.tiltStatus = 'unavailable';
      this.callbacks.onTiltStatusChange(this.tiltStatus);
      return false;
    }
    if (typeof doe.requestPermission === 'function') {
      try {
        const res = await doe.requestPermission();
        if (res === 'granted') {
          this.attachOrientationListener();
          this.recalibrateTilt();
          this.tiltStatus = 'active';
          this.callbacks.onTiltStatusChange(this.tiltStatus);
          return true;
        }
        this.tiltStatus = 'denied';
        this.callbacks.onTiltStatusChange(this.tiltStatus);
        this.showControlHint();
        return false;
      } catch {
        this.tiltStatus = 'denied';
        this.callbacks.onTiltStatusChange(this.tiltStatus);
        this.showControlHint();
        return false;
      }
    }
    this.attachOrientationListener();
    this.recalibrateTilt();
    return true;
  }

  recalibrateTilt(): void {
    if (this.tiltReceived) {
      this.tiltBaseGamma = this.tiltRawGamma;
      this.tiltBaseBeta = this.tiltRawBeta;
      this.tiltNeedsCalibration = false;
    } else {
      this.tiltNeedsCalibration = true;
    }
  }

  private attachOrientationListener(): void {
    if (this.tiltListening) return;
    this.tiltListening = true;
    window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
  }

  private onDeviceOrientation = (ev: DeviceOrientationEvent): void => {
    if (typeof ev.gamma !== 'number' || typeof ev.beta !== 'number') return;
    if (!Number.isFinite(ev.gamma) || !Number.isFinite(ev.beta)) return;
    this.tiltRawGamma = ev.gamma;
    this.tiltRawBeta = ev.beta;

    if (!this.tiltReceived) {
      this.tiltReceived = true;
      this.tiltStatus = 'active';
      this.callbacks.onTiltStatusChange('active');
      if (this.controlHintVisible) {
        this.hideControlHint();
      }
    }
    if (this.tiltNeedsCalibration) {
      this.tiltBaseGamma = ev.gamma;
      this.tiltBaseBeta = ev.beta;
      this.tiltNeedsCalibration = false;
    }

    const angle =
      window.screen?.orientation?.angle ??
      (window as unknown as { orientation?: number }).orientation ??
      0;
    const mapped = mapTiltToSteer(
      ev.gamma,
      ev.beta,
      this.tiltBaseGamma,
      this.tiltBaseBeta,
      Number(angle) || 0,
    );
    this.tiltSteerX = mapped.x;
    this.tiltSteerY = mapped.y;
    if (this.state === 'playing' && (Math.abs(mapped.x) > 0.08 || Math.abs(mapped.y) > 0.08)) {
      this.activeControlMode = 'tilt';
    }
  };

  private showControlHint(): void {
    this.controlHintVisible = true;
    this.controlHintAutoHide = 5.2;
    this.callbacks.onControlHintChange(true);
  }

  private hideControlHint(): void {
    if (!this.controlHintVisible) return;
    this.controlHintVisible = false;
    this.controlHintAutoHide = 0;
    this.callbacks.onControlHintChange(false);
  }

  private clearHeldInputs(): void {
    this.keysHeld.clear();
    this.touchBoostHeld = false;
    this.touchId = null;
    this.pointerActive = false;
  }

  private isInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && Boolean(target.closest('button, a, input, [data-ui-control="true"]'));
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    const code = ev.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      ev.preventDefault();
    }

    const isFresh = !ev.repeat && !this.keysHeld.has(code);
    this.keysHeld.add(code);

    if (isFresh) {
      this.sound.unlock();
      if (code === 'KeyM') {
        this.toggleMute();
        return;
      }
      if (this.state === 'title' && (code === 'Space' || code === 'Enter')) {
        this.startRun();
        return;
      }
      if (this.state === 'gameover' && (code === 'Space' || code === 'Enter') && this.retryLockout <= 0) {
        this.startRun();
        return;
      }
      if ((code === 'Escape' || code === 'KeyP') && (this.state === 'playing' || this.state === 'paused')) {
        if (!this.crashing) this.togglePause();
        return;
      }
      if (code === 'KeyR' && (this.state === 'playing' || this.state === 'paused')) {
        this.startRun();
        return;
      }
      if (this.state === 'playing' && (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight')) {
        ev.preventDefault();
        this.triggerEmpPulse();
        return;
      }
      if (this.state === 'playing' && code === 'KeyQ') {
        this.triggerBarrelRoll();
        return;
      }
      if (
        this.state === 'playing' &&
        (code === 'KeyW' ||
          code === 'KeyA' ||
          code === 'KeyS' ||
          code === 'KeyD' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight')
      ) {
        const nowMs = performance.now();
        if (code === 'KeyA' || code === 'ArrowLeft') {
          if (nowMs - this.lastTapLeftMs < 260) {
            this.triggerBarrelRoll(-1);
            this.lastTapLeftMs = 0;
          } else {
            this.lastTapLeftMs = nowMs;
          }
          this.lastSteerDir = -1;
        } else if (code === 'KeyD' || code === 'ArrowRight') {
          if (nowMs - this.lastTapRightMs < 260) {
            this.triggerBarrelRoll(1);
            this.lastTapRightMs = 0;
          } else {
            this.lastTapRightMs = nowMs;
          }
          this.lastSteerDir = 1;
        }
        this.mouseSteerActive = false;
        this.activeControlMode = 'keyboard';
        this.hideControlHint();
      }
    }
  };

  private onKeyUp = (ev: KeyboardEvent): void => {
    this.keysHeld.delete(ev.code);
  };

  private onWindowBlur = (): void => {
    this.clearHeldInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    } else {
      this.lastNowMs = performance.now();
    }
  };

  private onMouseMove = (ev: MouseEvent): void => {
    const moved = Math.hypot(ev.clientX - this.lastMouseClientX, ev.clientY - this.lastMouseClientY);
    this.lastMouseClientX = ev.clientX;
    this.lastMouseClientY = ev.clientY;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.mouseNormX = clamp(((ev.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    this.mouseNormY = clamp(-(((ev.clientY - rect.top) / rect.height) * 2 - 1), -1, 1);
    if (this.state === 'playing' && moved > 5) {
      this.mouseSteerActive = true;
      this.pointerActive = true;
      this.activeControlMode = 'mouse';
      this.hideControlHint();
    }
  };

  private onTouchStart = (ev: TouchEvent): void => {
    if (this.isInteractiveTarget(ev.target)) return;
    this.sound.unlock();
    if (this.state !== 'playing' || this.touchId !== null) return;
    const touch = ev.changedTouches[0];
    if (!touch) return;
    ev.preventDefault();
    this.touchId = touch.identifier;
    this.touchLastX = touch.clientX;
    this.touchLastY = touch.clientY;
    this.touchTargetX = this.targetX;
    this.touchTargetY = this.targetY;
    this.activeControlMode = 'touch';
    this.hideControlHint();
  };

  private onTouchMove = (ev: TouchEvent): void => {
    if (this.touchId === null) return;
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const touch = ev.changedTouches[i];
      if (touch.identifier !== this.touchId) continue;
      ev.preventDefault();
      const rect = this.renderer.domElement.getBoundingClientRect();
      const minSpan = Math.max(260, Math.min(rect.width, rect.height));
      const dx = (touch.clientX - this.touchLastX) / minSpan;
      const dy = -(touch.clientY - this.touchLastY) / minSpan;
      this.touchLastX = touch.clientX;
      this.touchLastY = touch.clientY;
      this.touchTargetX = clamp(this.touchTargetX + dx * 56, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
      this.touchTargetY = clamp(this.touchTargetY + dy * 40, -PLAY_BOUNDS.maxY, PLAY_BOUNDS.maxY);
      this.activeControlMode = 'touch';
      break;
    }
  };

  private onTouchEnd = (ev: TouchEvent): void => {
    if (this.touchId === null) return;
    for (let i = 0; i < ev.changedTouches.length; i++) {
      if (ev.changedTouches[i].identifier === this.touchId) {
        this.touchId = null;
        break;
      }
    }
  };

  private bindInputListeners(): void {
    const el = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    el.addEventListener('mousemove', this.onMouseMove, { passive: true });
    el.addEventListener('touchstart', this.onTouchStart, { passive: false });
    el.addEventListener('touchmove', this.onTouchMove, { passive: false });
    el.addEventListener('touchend', this.onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    const cfg = QUALITY_LEVELS[this.qualityTier];
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
  }

  // === 5. PHYSICS ===
  private stepSteering(dt: number): void {
    const moveLeft = this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0;
    const moveRight = this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0;
    const moveUp = this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') ? 1 : 0;
    const moveDown = this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') ? 1 : 0;
    const keyX = moveRight - moveLeft;
    const keyY = moveUp - moveDown;

    if (keyX !== 0 || keyY !== 0) {
      const mag = Math.hypot(keyX, keyY);
      const nx = keyX / mag;
      const ny = keyY / mag;
      this.targetX = clamp(this.targetX + nx * 34 * dt, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
      this.targetY = clamp(this.targetY + ny * 24 * dt, -PLAY_BOUNDS.maxY, PLAY_BOUNDS.maxY);
      this.activeControlMode = 'keyboard';
    } else if (this.touchId !== null) {
      this.targetX = this.touchTargetX;
      this.targetY = this.touchTargetY;
      this.activeControlMode = 'touch';
    } else if (this.tiltReceived && this.activeControlMode === 'tilt') {
      this.targetX = this.tiltSteerX * PLAY_BOUNDS.maxX;
      this.targetY = this.tiltSteerY * PLAY_BOUNDS.maxY;
    } else if (this.tiltReceived && !this.mouseSteerActive) {
      this.targetX = this.tiltSteerX * PLAY_BOUNDS.maxX;
      this.targetY = this.tiltSteerY * PLAY_BOUNDS.maxY;
    } else if (this.mouseSteerActive && this.pointerActive) {
      this.targetX = this.mouseNormX * PLAY_BOUNDS.maxX * 0.94;
      this.targetY = this.mouseNormY * PLAY_BOUNDS.maxY * 0.9;
    }

    const prevX = this.shipX;
    const prevY = this.shipY;
    const steerLambda = this.barrelRollTimer > 0 ? this.smoothness.shipLambda * 1.45 : this.smoothness.shipLambda;
    this.shipX = damp(this.shipX, this.targetX, steerLambda, dt);
    this.shipY = damp(this.shipY, this.targetY, this.smoothness.shipLambda, dt);
    if (dt > 1e-4) {
      this.shipVx = damp(this.shipVx, (this.shipX - prevX) / dt, 14, dt);
      this.shipVy = damp(this.shipVy, (this.shipY - prevY) / dt, 14, dt);
    }

    const steerNorm = Math.min(1, Math.hypot(this.shipX / PLAY_BOUNDS.maxX, this.shipY / PLAY_BOUNDS.maxY));
    this.steerMagSum += steerNorm;
    this.steerMagSamples += 1;
  }

  private syncAsteroidMatrices(pool: AsteroidPool, simDt: number): void {
    const limit = pool.activeLimit;
    const advance = this.currentSpeed * pool.speedMult * simDt;
    const checkPlayCollision = this.state === 'playing' && !this.crashing && simDt > 0 && pool.collidable;
    const shipX = this.shipX;
    const shipY = this.shipY;
    const shipZ = PLAY_BOUNDS.shipZ;

    for (let i = 0; i < limit; i++) {
      let z = pool.z[i] + advance;
      if (z > FIELD_NEAR_Z) {
        const overflow = z - FIELD_NEAR_Z;
        z = FIELD_FAR_Z + (overflow % 70) - Math.random() * 28;
        this.spawnAsteroid(pool, i, z, false);
        if (!pool.active[i]) continue;
        z = pool.z[i];
      } else {
        pool.z[i] = z;
      }

      if (!pool.active[i]) continue;

      pool.rx[i] += pool.vrx[i] * simDt;
      pool.ry[i] += pool.vry[i] * simDt;
      pool.rz[i] += pool.vrz[i] * simDt;

      const x = pool.x[i];
      const y = pool.y[i];

      let pulseScale = 1;
      if (pool.kind === 'explosive' && z > -115 && z < 8) {
        // Clear telegraph pulse on explosive magma asteroids closing inside danger window.
        const prox = clamp(1 - Math.abs(z) / 115, 0, 1);
        pulseScale = 1 + Math.sin(this.worldTime * (10 + prox * 12) + i) * 0.095 * prox;
      }

      _pos.set(x, y, z);
      _euler.set(pool.rx[i], pool.ry[i], pool.rz[i]);
      _quat.setFromEuler(_euler);
      _scale.set(pool.sx[i] * pulseScale, pool.sy[i] * pulseScale, pool.sz[i] * pulseScale);
      _mat4.compose(_pos, _quat, _scale);
      pool.mesh.setMatrixAt(i, _mat4);

      if (checkPlayCollision && z > -14 && z < 9 && !pool.hitConsumed[i]) {
        const dx = x - shipX;
        const dy = y - shipY;
        const dz = z - shipZ;
        const r = pool.radius[i];
        const blastPad = pool.kind === 'explosive' ? 0.65 : 0;
        const prox = evaluateObstacleProximity(dx, dy, dz, r, blastPad);

        if (prox.hit) {
          pool.hitConsumed[i] = 1;
          this.handleAsteroidCollision(pool, i);
        } else if (!pool.nearMissed[i] && z > shipZ - 0.35 && prox.nearMissEligible) {
          pool.nearMissed[i] = 1;
          this.handleNearMiss(x, y, z);
        }
      }
    }

    pool.mesh.instanceMatrix.needsUpdate = true;
  }

  private syncCellMatrices(simDt: number): void {
    const advance = this.currentSpeed * 0.94 * simDt;
    const isPlaying = this.state === 'playing' && !this.crashing && simDt > 0;

    for (let i = 0; i < this.cells.count; i++) {
      let z = this.cells.z[i] + advance;
      if (z > FIELD_NEAR_Z || !this.cells.active[i]) {
        if (z > FIELD_NEAR_Z) {
          this.spawnCell(i, FIELD_FAR_Z + Math.random() * 48);
          z = this.cells.z[i];
        } else {
          this.hideInstance(this.cells.coreMesh, i);
          this.hideInstance(this.cells.ringMesh, i);
          this.hideInstance(this.cells.haloMesh, i);
          continue;
        }
      } else {
        this.cells.z[i] = z;
      }

      let x = this.cells.x[i];
      let y = this.cells.y[i] + Math.sin(this.worldTime * 2.8 + this.cells.phase[i]) * 0.014;

      const magnetRadius =
        this.overdriveTimer > 0
          ? PLAY_BOUNDS.cellMagnetRadius * PLAY_BOUNDS.overdriveMagnetMult
          : PLAY_BOUNDS.cellMagnetRadius;
      if (isPlaying && z > -Math.max(16, magnetRadius + 6) && z < 8) {
        const dx = this.shipX - x;
        const dy = this.shipY - y;
        const dz = PLAY_BOUNDS.shipZ - z;
        const dist = Math.hypot(dx, dy, dz);

        if (dist < magnetRadius && dist > 0.001) {
          const pullSpeed = this.overdriveTimer > 0 ? 44 : 24;
          const pull = (1 - dist / magnetRadius) * pullSpeed * simDt;
          x += (dx / dist) * pull;
          y += (dy / dist) * pull;
          z += (dz / dist) * pull * 0.5;
          this.cells.x[i] = x;
          this.cells.y[i] = y;
          this.cells.z[i] = z;
        }

        if (dist <= PLAY_BOUNDS.shipRadius + PLAY_BOUNDS.cellPickupRadius) {
          this.cells.active[i] = 0;
          this.hideInstance(this.cells.coreMesh, i);
          this.hideInstance(this.cells.ringMesh, i);
          this.hideInstance(this.cells.haloMesh, i);
          this.handleCellPickup(x, y, z);
          continue;
        }
      }

      const spin = this.worldTime * 2.2 + this.cells.phase[i];
      _pos.set(x, y, z);
      _euler.set(spin * 0.7, spin, 0.25);
      _quat.setFromEuler(_euler);
      const bobScale = 0.94 + Math.sin(spin * 1.9) * 0.1;
      _scale.setScalar(bobScale);
      _mat4.compose(_pos, _quat, _scale);
      this.cells.coreMesh.setMatrixAt(i, _mat4);

      _euler.set(-spin * 0.9, spin * 1.25, Math.PI * 0.25);
      _quat.setFromEuler(_euler);
      _scale.setScalar(1);
      _mat4.compose(_pos, _quat, _scale);
      this.cells.ringMesh.setMatrixAt(i, _mat4);

      _quat.identity();
      _scale.setScalar(0.92 + Math.sin(spin * 2.4) * 0.16);
      _mat4.compose(_pos, _quat, _scale);
      this.cells.haloMesh.setMatrixAt(i, _mat4);
    }

    this.cells.coreMesh.instanceMatrix.needsUpdate = true;
    this.cells.ringMesh.instanceMatrix.needsUpdate = true;
    this.cells.haloMesh.instanceMatrix.needsUpdate = true;
  }

  private handleCellPickup(x: number, y: number, z: number): void {
    this.shield = applyCellRefill(this.shield);
    this.boost = Math.min(100, this.boost + 18);
    this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empCellGain);
    this.cellsCollected += 1;
    this.pickupFlash = 0.75;
    this.shieldFlashColor = 0x3ef0ff;
    this.shieldFlashTimer = 0.42;
    this.sound.playCellPickup();

    this.spawnBurst(x, y, z, 22, 8, 22, 0.48, [
      [0.24, 0.96, 1.0],
      [0.72, 1.0, 1.0],
      [0.08, 0.72, 0.96],
    ]);
    this.triggerShockRing(this.shipX, this.shipY, PLAY_BOUNDS.shipZ, 0x38f2ff, 6.2, 0.36);
  }

  private handleNearMiss(rx: number, ry: number, rz: number): void {
    const reward = calculateNearMissReward(this.nearMissChain, this.timeSinceNearMiss);
    const mult = this.overdriveTimer > 0 ? PLAY_BOUNDS.overdriveScoreMult : 1;
    const pts = reward.points * mult;
    this.nearMissChain = reward.nextChain;
    this.timeSinceNearMiss = 0;
    this.nearMisses += 1;
    this.nearMissBonus += pts;
    this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empNearMissGain);
    this.nearMissFlash = 0.62;
    this.camTrauma = Math.min(1, this.camTrauma + 0.18);
    this.boost = Math.min(100, this.boost + 9);
    this.sound.playNearMiss(reward.nextChain);

    const mx = (rx + this.shipX) * 0.5;
    const my = (ry + this.shipY) * 0.5;
    this.spawnBurst(mx, my, rz, 8, 6, 15, 0.28, [
      this.accentRgb,
      this.accentBrightRgb,
    ]);

    this.callbacks.onNearMiss({
      id: ++this.toastSeq,
      points: pts,
      chain: reward.nextChain,
      tone: mult > 1 ? 'gold' : 'accent',
    });
  }

  private handleAsteroidCollision(pool: AsteroidPool, index: number): void {
    const rx = pool.x[index];
    const ry = pool.y[index];
    const rz = pool.z[index];
    const isExplosive = pool.kind === 'explosive';

    // Shatter the collided rock out of the viewport.
    pool.active[index] = 0;
    this.hideInstance(pool.mesh, index);

    if (this.invulnTimer > 0) {
      this.spawnBurst(rx, ry, rz, 14, 10, 24, 0.55, [
        [0.95, 0.65, 0.38],
        [0.65, 0.62, 0.58],
      ]);
      return;
    }

    const result = applyShieldDamage(this.shield, pool.kind);
    this.shield = result.shield;
    this.hitsTaken += 1;
    this.nearMissChain = 0;
    this.lastCrashCause = pool.kind;
    this.damageFlash = isExplosive ? 1.0 : 0.85;
    this.camTrauma = Math.min(1, this.camTrauma + (result.destroyed ? 1.0 : isExplosive ? 0.76 : 0.6));
    this.hitstopTimer = result.destroyed ? 0.08 : 0.055;

    // Gentle directional knockback impulse away from the struck asteroid.
    const pushX = this.shipX - rx;
    const pushY = this.shipY - ry;
    const pushLen = Math.max(0.01, Math.hypot(pushX, pushY));
    this.targetX = clamp(this.targetX + (pushX / pushLen) * 3.8, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
    this.targetY = clamp(this.targetY + (pushY / pushLen) * 2.6, -PLAY_BOUNDS.maxY, PLAY_BOUNDS.maxY);

    if (result.destroyed) {
      this.beginCrashSequence();
    } else {
      this.invulnTimer = PLAY_BOUNDS.hitInvulnSec;
      this.shieldFlashColor = isExplosive ? 0xff4c24 : 0xff8c36;
      this.shieldFlashTimer = 0.55;
      this.sound.playImpact(isExplosive);
      this.spawnBurst(rx, ry, rz, isExplosive ? 38 : 26, 10, isExplosive ? 38 : 28, isExplosive ? 0.82 : 0.62, [
        [1.0, 0.56, 0.2],
        [1.0, 0.28, 0.14],
        [1.0, 0.9, 0.62],
        [0.58, 0.55, 0.52],
      ]);
      this.triggerShockRing(
        (rx + this.shipX) * 0.5,
        (ry + this.shipY) * 0.5,
        PLAY_BOUNDS.shipZ,
        isExplosive ? 0xff5124 : 0xff943d,
        isExplosive ? 13 : 8.5,
        0.44,
      );
    }
  }

  private beginCrashSequence(): void {
    this.crashing = true;
    this.crashTimer = PLAY_BOUNDS.crashBeatSec;
    this.boosting = false;
    this.ship.root.visible = false;
    this.sound.updateEngine(false, 0, false);
    this.sound.playImpact(true);

    // Multi-layered fiery hull explosion + cyan shield discharge shards.
    this.spawnBurst(this.shipX, this.shipY, PLAY_BOUNDS.shipZ, 78, 8, 44, 0.95, [
      [1.0, 0.94, 0.72],
      [1.0, 0.6, 0.18],
      [0.98, 0.26, 0.12],
      [0.28, 0.92, 1.0],
      [0.55, 0.52, 0.48],
    ]);
    this.triggerShockRing(this.shipX, this.shipY, PLAY_BOUNDS.shipZ, 0xff8a30, 19, 0.62);
    this.triggerShockRing(this.shipX, this.shipY, PLAY_BOUNDS.shipZ, 0x3ef0ff, 13, 0.42);
  }

  private finalizeGameOver(): void {
    this.crashing = false;
    const score = calculateScore(this.distance, this.nearMissBonus);
    const isNewBest = score > this.bestScore;
    if (isNewBest) {
      this.bestScore = score;
      saveBestScore(score);
      this.callbacks.onBestScoreChange(score);
    }

    const phaseInfo = getPhaseInfo(this.elapsedRunSec);
    const summary: RunSummary = {
      score,
      bestScore: this.bestScore,
      isNewBest,
      distance: Math.floor(this.distance),
      nearMisses: this.nearMisses,
      nearMissBonus: Math.floor(this.nearMissBonus),
      asteroidsCleared: this.asteroidsCleared,
      overdrivesCollected: this.overdrivesCollected,
      cellsCollected: this.cellsCollected,
      hitsTaken: this.hitsTaken,
      peakSpeed: Math.round(this.peakSpeed),
      phaseReached: this.currentPhase,
      phaseName: phaseInfo.name,
      durationSec: Math.round(this.elapsedRunSec * 10) / 10,
      boostTimeSec: Math.round(this.boostTimeSec * 10) / 10,
      boostRatio:
        this.elapsedRunSec > 0.1
          ? Math.round((this.boostTimeSec / this.elapsedRunSec) * 1000) / 1000
          : 0,
      controlMode: this.activeControlMode,
      avgSteerMagnitude:
        this.steerMagSamples > 0
          ? Math.round((this.steerMagSum / this.steerMagSamples) * 1000) / 1000
          : 0,
      crashCause: this.lastCrashCause,
    };

    this.state = 'gameover';
    this.retryLockout = PLAY_BOUNDS.retryLockoutSec;
    this.hideControlHint();
    this.clearHeldInputs();
    this.syncBodyDataset(true);
    this.callbacks.onStateChange('gameover');
    this.callbacks.onRunOver(summary);
  }

  // === 6. EFFECTS ===
  private updateDustAndStreaks(dt: number): void {
    const speedT = clamp((this.currentSpeed - 54) / 135, 0, 1);
    const dustCount = this.dust.mesh.count;
    const streakLen = 1.15 + speedT * 3.8 + (this.boosting ? 3.9 : 0);

    for (let i = 0; i < dustCount; i++) {
      let z = this.dust.z[i] + this.currentSpeed * this.dust.speed[i] * dt;
      if (z > FIELD_NEAR_Z) {
        z = FIELD_NEAR_Z - 240 - Math.random() * 20;
        this.dust.x[i] = this.shipX * 0.5 + (Math.random() - 0.5) * 86;
        this.dust.y[i] = this.shipY * 0.5 + (Math.random() - 0.5) * 52;
      }
      this.dust.z[i] = z;
      _pos.set(this.dust.x[i], this.dust.y[i], z);
      _quat.identity();
      const th = this.dust.thick[i];
      _scale.set(th, th, streakLen);
      _mat4.compose(_pos, _quat, _scale);
      this.dust.mesh.setMatrixAt(i, _mat4);
    }
    this.dust.mesh.instanceMatrix.needsUpdate = true;

    const streakIntensity = this.state === 'playing' ? clamp(speedT * 0.6 + (this.boosting ? 0.95 : 0), 0, 1) : 0.12;
    const sMat = this.streaks.mesh.material as THREE.MeshBasicMaterial;
    sMat.opacity = streakIntensity * 0.68;
    sMat.color.setHex(this.boosting ? 0xffe4bd : 0x9fd0ee);

    for (let i = 0; i < this.streaks.count; i++) {
      let z = this.streaks.z[i] + this.currentSpeed * this.streaks.speed[i] * dt * (this.boosting ? 1.55 : 0.95);
      if (z > 18) {
        z = -125 - Math.random() * 28;
        this.streaks.angle[i] = Math.random() * Math.PI * 2;
      }
      this.streaks.z[i] = z;
      if (streakIntensity < 0.08) {
        this.hideInstance(this.streaks.mesh, i);
        continue;
      }
      const rad = this.streaks.dist[i];
      const ang = this.streaks.angle[i];
      _pos.set(this.camera.position.x + Math.cos(ang) * rad, this.camera.position.y + Math.sin(ang) * (rad * 0.66), z);
      _quat.identity();
      _scale.set(1, 1, this.streaks.len[i] * (0.55 + streakIntensity * 1.45));
      _mat4.compose(_pos, _quat, _scale);
      this.streaks.mesh.setMatrixAt(i, _mat4);
    }
    this.streaks.mesh.instanceMatrix.needsUpdate = true;
  }

  private emitExhaust(dt: number): void {
    if (!this.ship.root.visible) return;
    const rate = this.boosting ? 135 : this.state === 'playing' ? 72 : 44;
    this.exhaustAccum += rate * dt;
    while (this.exhaustAccum >= 1) {
      this.exhaustAccum -= 1;
      const isLeft = Math.random() < 0.5;
      _nozzleWorld.copy(isLeft ? this.ship.leftNozzlePos : this.ship.rightNozzlePos);
      this.ship.body.localToWorld(_nozzleWorld);
      const spread = this.boosting ? 0.65 : 0.36;
      const base = this.overdriveTimer > 0 ? [1.0, 0.84, 0.3] : this.boosting ? this.accentBrightRgb : this.accentRgb;
      const colR = clamp(base[0] * (0.9 + Math.random() * 0.14), 0, 1);
      const colG = clamp(base[1] * (0.9 + Math.random() * 0.14), 0, 1);
      const colB = clamp(base[2] * (0.9 + Math.random() * 0.14), 0, 1);
      this.emitParticle(
        this.trailPool,
        _nozzleWorld.x + (Math.random() - 0.5) * 0.09,
        _nozzleWorld.y + (Math.random() - 0.5) * 0.08,
        _nozzleWorld.z + 0.08,
        (Math.random() - 0.5) * spread,
        (Math.random() - 0.5) * spread,
        15 + (this.boosting ? 14 : 0) + Math.random() * 5,
        this.boosting ? 0.17 + Math.random() * 0.08 : 0.14 + Math.random() * 0.08,
        this.boosting ? 0.52 + Math.random() * 0.36 : 0.38 + Math.random() * 0.28,
        colR,
        colG,
        colB,
      );
    }
  }

  private updateParticles(pool: ParticlePool, dt: number, drag: number, stretchZ: boolean): void {
    const dampFactor = Math.exp(-drag * dt);
    const camZ = this.camera.position.z;
    for (let i = 0; i < pool.capacity; i++) {
      const life = pool.life[i];
      if (life <= 0) continue;
      const next = life - dt;
      pool.life[i] = next;
      if (next <= 0) {
        this.hideInstance(pool.mesh, i);
        continue;
      }
      pool.vx[i] *= dampFactor;
      pool.vy[i] *= dampFactor;
      pool.vz[i] *= dampFactor;
      pool.x[i] += pool.vx[i] * dt;
      pool.y[i] += pool.vy[i] * dt;
      pool.z[i] += pool.vz[i] * dt;

      // Smoothly attenuate particles approaching the chase camera lens to prevent oversized near-plane quads.
      const distToCamZ = camZ - pool.z[i];
      if (stretchZ && distToCamZ < 3.4) {
        this.hideInstance(pool.mesh, i);
        continue;
      }
      const nearFade = stretchZ ? clamp((distToCamZ - 3.4) / 2.6, 0, 1) : 1;
      const t = (next / pool.maxLife[i]) * nearFade;
      const s = pool.size[i] * t;
      _pos.set(pool.x[i], pool.y[i], pool.z[i]);
      _quat.identity();
      if (stretchZ) {
        _scale.set(s * 0.56, s * 0.56, s * (2.3 + (this.boosting ? 1.8 : 0)));
        _color.setRGB(pool.cr[i] * t, pool.cg[i] * t * t, pool.cb[i] * t * t * t);
      } else {
        _scale.set(s, s, s);
        _color.setRGB(pool.cr[i] * t, pool.cg[i] * t, pool.cb[i] * t);
      }
      _mat4.compose(_pos, _quat, _scale);
      pool.mesh.setMatrixAt(i, _mat4);
      pool.mesh.setColorAt(i, _color);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }

  private updateShockRings(dt: number): void {
    for (const ring of this.shockRings) {
      if (ring.life <= 0) continue;
      ring.life -= dt;
      if (ring.life <= 0) {
        ring.mesh.visible = false;
        continue;
      }
      const p = 1 - ring.life / ring.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      ring.mesh.scale.setScalar(0.6 + eased * ring.maxScale);
      ring.mat.opacity = (1 - p) * 0.85;
    }
  }

  private updateShipVisuals(dt: number): void {
    if (!this.ship.root.visible) return;
    const hoverY = Math.sin(this.worldTime * 3.1) * 0.14;
    this.ship.root.position.set(this.shipX, this.shipY + hoverY, PLAY_BOUNDS.shipZ);

    let targetRoll = 0;
    let targetPitch = 0;
    let targetYaw = 0;
    if (this.state === 'title') {
      targetRoll = Math.sin(this.worldTime * 0.85) * 0.24 - 0.16;
      targetPitch = Math.cos(this.worldTime * 0.72) * 0.08;
      targetYaw = Math.sin(this.worldTime * 0.5) * 0.06;
    } else {
      targetRoll = clamp(-this.shipVx * 0.032, -0.78, 0.78);
      targetPitch = clamp(this.shipVy * 0.024, -0.44, 0.44);
      targetYaw = clamp(-this.shipVx * 0.008, -0.18, 0.18);
    }

    this.shipBaseRoll = damp(this.shipBaseRoll, targetRoll, this.smoothness.rollLambda, dt);
    let spinOffset = 0;
    if (this.barrelRollTimer > 0) {
      const progress = 1 - this.barrelRollTimer / PLAY_BOUNDS.barrelRollDurationSec;
      const eased = 1 - Math.pow(1 - progress, 3);
      spinOffset = -this.barrelRollDir * eased * Math.PI * 2;
    }
    this.ship.body.rotation.z = this.shipBaseRoll + spinOffset;
    this.ship.body.rotation.x = damp(this.ship.body.rotation.x, targetPitch, this.smoothness.rollLambda, dt);
    this.ship.body.rotation.y = damp(this.ship.body.rotation.y, targetYaw, this.smoothness.rollLambda * 0.88, dt);

    // Subtle aerodynamic stretch on boost ignition.
    const stretchTarget = this.boosting ? 1.12 : 1.0;
    const squashTarget = this.boosting ? 0.94 : 1.0;
    this.ship.body.scale.z = damp(this.ship.body.scale.z, stretchTarget, 10, dt);
    this.ship.body.scale.x = damp(this.ship.body.scale.x, squashTarget, 10, dt);
    this.ship.body.scale.y = damp(this.ship.body.scale.y, squashTarget, 10, dt);

    const speedT = clamp((this.currentSpeed - 54) / 140, 0, 1);
    const flicker = 0.88 + Math.sin(this.worldTime * 54) * 0.08 + Math.random() * 0.08;
    const flameZ = (0.95 + speedT * 0.85 + (this.boosting ? 1.55 : 0)) * flicker;
    const flameXY = (0.92 + (this.boosting ? 0.34 : 0)) * (0.94 + Math.random() * 0.08);
    this.ship.leftFlame.scale.set(flameXY, flameXY, flameZ);
    this.ship.rightFlame.scale.set(flameXY, flameXY, flameZ * (0.95 + Math.random() * 0.1));
    this.ship.leftCore.scale.set(flameXY * 0.9, flameXY * 0.9, flameZ * 0.88);
    this.ship.rightCore.scale.set(flameXY * 0.9, flameXY * 0.9, flameZ * 0.88);
    const activeFlameHex =
      this.overdriveTimer > 0
        ? 0xffd557
        : this.boosting
          ? this.palette.brightHex
          : this.palette.primaryHex;
    this.ship.flameOuterMat.color.setHex(activeFlameHex);
    this.ship.thrusterLight.intensity = (this.boosting ? 26 : 13 + speedT * 8) * flicker;
    this.ship.thrusterLight.color.setHex(activeFlameHex);

    // Post-hit invulnerability hull rim blink pulse + deflector shell flash.
    if (this.invulnTimer > 0) {
      const blink = Math.sin(this.worldTime * 34) > 0 ? 0.65 : 0.12;
      this.ship.accentMat.emissiveIntensity = blink;
    } else {
      this.ship.accentMat.emissiveIntensity = this.boosting ? 0.36 : 0.16;
    }

    if (this.shieldFlashTimer > 0) {
      this.shieldFlashTimer = Math.max(0, this.shieldFlashTimer - dt);
      this.ship.shieldShell.visible = true;
      this.ship.shieldMaterial.color.setHex(this.shieldFlashColor);
      this.ship.shieldMaterial.opacity = (this.shieldFlashTimer / 0.55) * 0.68;
      this.ship.shieldShell.rotation.y += dt * 2.2;
    } else {
      this.ship.shieldShell.visible = false;
    }

    this.ship.root.updateMatrixWorld();
  }

  private updateCamera(dt: number): void {
    let targetFov = computeTargetFov(this.currentSpeed, this.boosting, this.aspect);

    if (this.state === 'title') {
      // Showcase framing: ship framed cleanly right-of-center on widescreen, centered-upper on narrow portrait.
      const portrait = this.aspect < 0.85;
      const swayX = Math.sin(this.worldTime * 0.42) * 0.9;
      const swayY = Math.cos(this.worldTime * 0.35) * 0.48;
      _desiredCam.set(
        portrait ? 1.4 + swayX : -3.65 + swayX,
        portrait ? 2.0 + swayY : 1.9 + swayY,
        portrait ? 11.4 : 8.7,
      );
      _lookTarget.set(portrait ? 0 : -2.1, portrait ? -0.55 : 0.25, -6.5);
      targetFov = portrait ? 68 : 54;
      this.camera.position.set(
        damp(this.camera.position.x, _desiredCam.x, 4.5, dt),
        damp(this.camera.position.y, _desiredCam.y, 4.5, dt),
        damp(this.camera.position.z, _desiredCam.z, 4.5, dt),
      );
    } else if (this.crashing || this.state === 'gameover') {
      _desiredCam.set(this.shipX * 0.68 + Math.sin(this.worldTime * 0.6) * 2.4, this.shipY * 0.62 + 4.4, 14.5);
      _lookTarget.set(this.shipX * 0.85, this.shipY * 0.78, -12);
      this.camera.position.set(
        damp(this.camera.position.x, _desiredCam.x, 3.2, dt),
        damp(this.camera.position.y, _desiredCam.y, 3.2, dt),
        damp(this.camera.position.z, _desiredCam.z, 3.2, dt),
      );
    } else {
      const portrait = this.aspect < 0.85;
      const followZ = this.boosting ? (portrait ? 10.6 : 9.2) : (portrait ? 11.4 : 10.1);
      const trackX = portrait ? 0.92 : 0.86;
      const trackY = portrait ? 0.82 : 0.78;
      _desiredCam.set(this.shipX * trackX, this.shipY * trackY + 2.8, followZ);
      _lookTarget.set(this.shipX * 0.94, this.shipY * 0.88 + 0.32, -38);
      this.camera.position.set(
        damp(this.camera.position.x, _desiredCam.x, this.smoothness.camLambda, dt),
        damp(this.camera.position.y, _desiredCam.y, this.smoothness.camLambda, dt),
        damp(this.camera.position.z, _desiredCam.z, this.smoothness.camLambda * 0.82, dt),
      );
    }

    // Decaying trauma^2 shake scaled with boost rumble & collision weight.
    this.camTrauma = Math.max(0, this.camTrauma - dt * 1.45);
    const boostRumble = this.boosting && !this.crashing ? 0.065 : 0;
    const speedRumble = this.state === 'playing' && !this.crashing ? clamp((this.currentSpeed - 72) / 280, 0, 0.036) : 0;
    const shake = this.camTrauma * this.camTrauma * 1.45 + boostRumble + speedRumble;

    const sx = (Math.random() - 0.5) * 2 * shake;
    const sy = (Math.random() - 0.5) * 2 * shake;
    this.camera.position.x += sx;
    this.camera.position.y += sy;
    this.camera.lookAt(_lookTarget);
    if (this.state === 'playing' && !this.crashing) {
      const targetBank = clamp(-this.shipVx * 0.0042, -this.smoothness.camRollFactor, this.smoothness.camRollFactor);
      this.camBankRoll = damp(this.camBankRoll, targetBank, this.smoothness.camLambda, dt);
      this.camera.rotation.z += this.camBankRoll + (Math.random() - 0.5) * shake * 0.04;
    }

    const nextFov = damp(this.camera.fov, targetFov, 5.4, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  // === 7. HUD BRIDGE ===
  private syncBodyDataset(force: boolean): void {
    const ds = document.body.dataset;
    ds.state = this.state;
    if (force) {
      ds.score = String(calculateScore(this.distance, this.nearMissBonus));
      ds.distance = String(Math.floor(this.distance));
      ds.speed = String(Math.round(this.currentSpeed));
      ds.shield = String(Math.round(this.shield));
      ds.phase = String(this.currentPhase);
    }
  }

  private pushHud(dt: number): void {
    this.shieldGhost = this.shieldGhost > this.shield
      ? Math.max(this.shield, this.shieldGhost - 38 * dt)
      : this.shield;
    this.nearMissFlash = Math.max(0, this.nearMissFlash - dt * 1.9);
    this.pickupFlash = Math.max(0, this.pickupFlash - dt * 1.85);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.75);
    this.empFlash = Math.max(0, this.empFlash - dt * 1.85);

    const phaseInfo = getPhaseInfo(this.elapsedRunSec);
    const snap = this.hudSnapshot;
    snap.score = calculateScore(this.distance, this.nearMissBonus);
    snap.distance = Math.floor(this.distance);
    snap.speed = Math.round(this.currentSpeed);
    snap.shield = Math.round(this.shield);
    snap.shieldGhost = Math.round(this.shieldGhost);
    snap.boost = Math.round(this.boost);
    snap.boosting = this.boosting;
    snap.empCharge = Math.floor(this.empCharge);
    snap.empReady = this.empCharge >= 100;
    snap.overdriveLeft = Math.max(0, this.overdriveTimer);
    snap.rollCooldownRatio = clamp(this.barrelRollCooldown / PLAY_BOUNDS.barrelRollCooldownSec, 0, 1);
    snap.phase = this.currentPhase;
    snap.phaseName = phaseInfo.name;
    snap.nearMissChain = this.timeSinceNearMiss <= PLAY_BOUNDS.nearMissChainWindow ? this.nearMissChain : 0;
    snap.nearMissFlash = this.nearMissFlash;
    snap.pickupFlash = this.pickupFlash;
    snap.damageFlash = this.damageFlash;
    snap.empFlash = this.empFlash;
    snap.lowShield = this.shield > 0 && this.shield <= 34;

    this.callbacks.onHudFrame(snap);
  }

  // === 8. GAME STATE ===
  startRun(fromGesture = true): void {
    if (fromGesture) this.sound.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const coldBoot = this.worldTime < 0.08;
    this.state = 'playing';
    this.crashing = false;
    this.crashTimer = 0;
    this.hitstopTimer = 0;
    this.retryLockout = 0;
    this.invulnTimer = 0;
    this.shieldFlashTimer = 0;

    this.elapsedRunSec = 0;
    this.distance = 0;
    this.depthCursor = 0;
    this.currentSpeed = computeFlightSpeed(0, false);
    this.peakSpeed = this.currentSpeed;
    this.shield = PLAY_BOUNDS.maxShield;
    this.shieldGhost = PLAY_BOUNDS.maxShield;
    this.boost = 100;
    this.boostRegenDelay = 0;
    this.boosting = false;
    this.boostTimeSec = 0;
    this.empCharge = 100;
    this.overdriveTimer = 0;
    this.asteroidsCleared = 0;
    this.overdrivesCollected = 0;
    this.barrelRollTimer = 0;
    this.barrelRollCooldown = 0;
    this.lastTapLeftMs = 0;
    this.lastTapRightMs = 0;
    this.currentPhase = 1;
    this.nearMisses = 0;
    this.nearMissBonus = 0;
    this.nearMissChain = 0;
    this.timeSinceNearMiss = 99;
    this.cellsCollected = 0;
    this.hitsTaken = 0;
    this.lastCrashCause = 'standard';
    this.steerMagSum = 0;
    this.steerMagSamples = 0;

    this.shipX = 0;
    this.shipY = 0;
    this.shipVx = 0;
    this.shipVy = 0;
    this.shipBaseRoll = 0;
    this.camBankRoll = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.touchTargetX = 0;
    this.touchTargetY = 0;
    this.camTrauma = coldBoot ? 0 : 0.16;
    this.nearMissFlash = 0;
    this.pickupFlash = 0;
    this.damageFlash = 0;
    this.empFlash = 0;
    this.ship.root.visible = true;
    this.ship.root.position.set(0, 0, PLAY_BOUNDS.shipZ);
    this.ship.body.rotation.set(0, 0, 0);

    if (coldBoot) {
      const portrait = this.aspect < 0.85;
      this.camera.position.set(0, 2.8, portrait ? 11.4 : 10.1);
      this.camera.fov = computeTargetFov(this.currentSpeed, false, this.aspect);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(0, 0.32, -38);
    }

    this.clearHeldInputs();
    this.mouseSteerActive = false;
    this.recalibrateTilt();
    this.hideControlHint();
    // 1-second tilt-sensor arrival check matching specification.
    this.tiltWatchdogTimer = this.tiltReceived ? 0 : 1.0;

    this.clearParticles(this.trailPool);
    this.clearParticles(this.burstPool);
    for (const ring of this.shockRings) {
      ring.life = 0;
      ring.mesh.visible = false;
    }
    this.populateInitialField(true);
    if (!coldBoot) {
      this.triggerShockRing(0, 0, 2.3, 0xffa64d, 4.4, 0.28);
    }

    this.syncBodyDataset(true);
    this.callbacks.onStateChange('playing');
    this.pushHud(0);
    this.lastNowMs = performance.now();
  }

  togglePause(): void {
    if (this.state === 'playing' && !this.crashing) {
      this.state = 'paused';
      this.clearHeldInputs();
      this.sound.updateEngine(false, 0, false);
      this.syncBodyDataset(true);
      this.callbacks.onStateChange('paused');
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.clearHeldInputs();
      this.lastNowMs = performance.now();
      this.syncBodyDataset(true);
      this.callbacks.onStateChange('playing');
    }
  }

  returnToTitle(): void {
    this.state = 'title';
    this.crashing = false;
    this.boosting = false;
    this.clearHeldInputs();
    this.hideControlHint();
    this.sound.updateEngine(false, 0, false);
    this.shipX = 0;
    this.shipY = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.ship.root.visible = true;
    this.currentPhase = 1;
    this.currentSpeed = 42;
    this.populateInitialField(true);
    this.syncBodyDataset(true);
    this.callbacks.onStateChange('title');
  }

  setTouchBoost(active: boolean): void {
    this.sound.unlock();
    this.touchBoostHeld = active;
  }

  toggleMute(): boolean {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    this.callbacks.onMuteChange(next);
    return next;
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawMs = now - this.lastNowMs;
    this.lastNowMs = now;
    const dt = smoothDelta(this.smoothedDt, rawMs / 1000, this.smoothness.dtAlpha);
    this.smoothedDt = dt > 0 ? dt : this.smoothedDt;

    // Track rolling frame time on GPU devices and scale density down first if > 24ms.
    if (!this.isSoftwareGl && rawMs > 1 && rawMs < 250) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + rawMs * 0.08;
      this.qualityCheckAccum += rawMs / 1000;
      if (this.qualityCheckAccum >= 1.4) {
        this.qualityCheckAccum = 0;
        const nextTier = stepQualityTier(this.qualityTier, this.emaFrameMs);
        if (nextTier !== this.qualityTier) {
          this.applyQualityTier(nextTier);
        }
      }
    }

    if (this.state !== 'paused') {
      this.worldTime += dt;
      this.planetMesh.rotation.y += dt * 0.011;
      this.starPoints.rotation.z += dt * 0.004;
      this.magmaMat.emissiveIntensity = 1.65 + Math.sin(this.worldTime * 5.2) * 0.48;

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        this.updateCamera(dt);
        this.updateParticles(this.burstPool, dt, 1.4, false);
        this.updateShockRings(dt);
        this.pushHud(dt);
      } else if (this.state === 'title') {
        this.currentSpeed = 40;
        this.depthCursor += this.currentSpeed * dt;
        this.shipX = Math.sin(this.worldTime * 0.55) * 1.15;
        this.shipY = Math.cos(this.worldTime * 0.48) * 0.55;
        for (const pool of this.asteroidPools) {
          this.syncAsteroidMatrices(pool, dt);
        }
        this.syncCellMatrices(dt);
        this.syncOverdriveOrb(dt);
        this.updateDustAndStreaks(dt);
        this.emitExhaust(dt);
        this.updateParticles(this.trailPool, dt, 1.1, true);
        this.updateShipVisuals(dt);
        this.updateCamera(dt);
      } else if (this.state === 'playing') {
        if (this.crashing) {
          this.crashTimer -= dt;
          this.currentSpeed = damp(this.currentSpeed, 14, 3.2, dt);
          for (const pool of this.asteroidPools) {
            this.syncAsteroidMatrices(pool, dt * 0.45);
          }
          this.updateDustAndStreaks(dt * 0.45);
          this.updateParticles(this.trailPool, dt, 1.3, true);
          this.updateParticles(this.burstPool, dt, 1.15, false);
          this.updateShockRings(dt);
          this.updateCamera(dt);
          this.pushHud(dt);
          if (this.crashTimer <= 0) {
            this.finalizeGameOver();
          }
        } else {
          // 1-second watchdog alerting the player to touch/mouse/keyboard alternatives when no tilt fires.
          if (this.tiltWatchdogTimer > 0) {
            this.tiltWatchdogTimer -= dt;
            if (this.tiltWatchdogTimer <= 0 && !this.tiltReceived) {
              this.showControlHint();
            }
          }
          if (this.controlHintVisible && this.controlHintAutoHide > 0) {
            this.controlHintAutoHide -= dt;
            if (this.controlHintAutoHide <= 0) {
              this.hideControlHint();
            }
          }

          this.elapsedRunSec += dt;
          this.invulnTimer = Math.max(0, this.invulnTimer - dt);
          this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
          this.barrelRollTimer = Math.max(0, this.barrelRollTimer - dt);
          this.barrelRollCooldown = Math.max(0, this.barrelRollCooldown - dt);
          this.timeSinceNearMiss += dt;

          const phaseInfo = getPhaseInfo(this.elapsedRunSec);
          if (phaseInfo.phase > this.currentPhase) {
            this.currentPhase = phaseInfo.phase;
            this.sound.playPhaseUp();
            this.camTrauma = Math.min(1, this.camTrauma + 0.24);
            this.callbacks.onPhaseBanner({
              id: ++this.bannerSeq,
              phase: phaseInfo.phase,
              name: phaseInfo.name,
              unlockNotice: phaseInfo.unlockNotice,
            });
          }

          const wantsBoost = this.keysHeld.has('Space') || this.touchBoostHeld;
          const boostStep = stepBoostMeter(this.boost, this.boostRegenDelay, wantsBoost, dt);
          this.boost = boostStep.boost;
          this.boostRegenDelay = boostStep.regenDelay;
          this.boosting = boostStep.boosting;
          if (this.boosting) this.boostTimeSec += dt;

          const targetSpeed = computeFlightSpeed(this.elapsedRunSec, this.boosting);
          this.currentSpeed = damp(this.currentSpeed, targetSpeed, this.boosting ? 7.2 : 4.0, dt);
          if (this.currentSpeed > this.peakSpeed) this.peakSpeed = this.currentSpeed;

          const stepDist = this.currentSpeed * dt;
          this.distance += stepDist;
          this.depthCursor += stepDist;
          if (this.overdriveTimer > 0) {
            this.nearMissBonus += stepDist;
          }
          this.empCharge = addEmpCharge(this.empCharge, stepDist * PLAY_BOUNDS.empDistanceRate);

          this.stepSteering(dt);
          this.updateShipVisuals(dt);
          for (const pool of this.asteroidPools) {
            this.syncAsteroidMatrices(pool, dt);
          }
          this.syncCellMatrices(dt);
          this.syncOverdriveOrb(dt);
          this.updateDustAndStreaks(dt);
          this.emitExhaust(dt);
          this.updateParticles(this.trailPool, dt, 1.15, true);
          this.updateParticles(this.burstPool, dt, 1.35, false);
          this.updateShockRings(dt);
          this.updateCamera(dt);
          this.sound.updateEngine(true, this.currentSpeed, this.boosting);
          this.pushHud(dt);

          this.hudDomSyncAccum += dt;
          if (this.hudDomSyncAccum >= 0.25) {
            this.hudDomSyncAccum = 0;
            this.syncBodyDataset(true);
          }
        }
      } else if (this.state === 'gameover') {
        this.retryLockout = Math.max(0, this.retryLockout - dt);
        this.currentSpeed = damp(this.currentSpeed, 18, 2.0, dt);
        for (const pool of this.asteroidPools) {
          this.syncAsteroidMatrices(pool, dt * 0.4);
        }
        this.updateDustAndStreaks(dt * 0.4);
        this.updateParticles(this.trailPool, dt, 1.3, true);
        this.updateParticles(this.burstPool, dt, 1.0, false);
        this.updateShockRings(dt);
        this.updateCamera(dt);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameIsTimeout = false;
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  /** Software-WebGL cooperative frame pacing via WebGL2 fence sync so CPU rendering never starves UI/input. */
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameIsTimeout = true;
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameIsTimeout = true;
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameIsTimeout = true;
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameIsTimeout = true;
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.frameIsTimeout) {
      clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.tiltListening) {
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    }
    const el = this.renderer.domElement;
    el.removeEventListener('mousemove', this.onMouseMove);
    el.removeEventListener('touchstart', this.onTouchStart);
    el.removeEventListener('touchmove', this.onTouchMove);
    el.removeEventListener('touchend', this.onTouchEnd);
    el.removeEventListener('touchcancel', this.onTouchEnd);
    el.removeEventListener('webglcontextlost', this.onWebGLContextLost, false);

    this.sound.dispose();
    this.ship.dispose();
    this.textures.dispose();
    this.envRT.dispose();
    for (const g of this.geometriesToDispose) g.dispose();
    for (const m of this.materialsToDispose) m.dispose();
    this.renderer.dispose();
    if (el.parentElement === this.container) {
      this.container.removeChild(el);
    }
  }

  private onWebGLContextLost = (ev: Event): void => {
    ev.preventDefault();
    if (this.disposed) return;
    this.callbacks.onContextLost?.();
  };
}
