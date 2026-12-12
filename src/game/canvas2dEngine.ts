import { SoundEngine } from './audio';
import {
  PLAY_BOUNDS,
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
} from './rules';
import {
  getPaletteById,
  getSmoothnessProfile,
  loadSavedPaletteId,
  loadSavedSmoothnessId,
  type AccentPalette,
  type SmoothnessProfile,
} from './themes';
import type { EngineCallbacks, GameEngineHandle } from './engine';
import type {
  AccentPaletteId,
  AsteroidKind,
  ControlMode,
  GameState,
  HudSnapshot,
  RunSummary,
  SmoothnessPresetId,
  TiltStatus,
} from './types';

const FAR_Z = -340;
const NEAR_Z = 18;
const DEPTH = NEAR_Z - FAR_Z;
const ASTEROID_COUNT = 260;
const CELL_COUNT = 10;
const STAR_COUNT = 260;
const DUST_COUNT = 90;
const PARTICLE_CAP = 140;

interface Rock2D {
  kind: AsteroidKind;
  collidable: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  speedMult: number;
  rot: number;
  vrot: number;
  verts: number[];
  shade: number;
  warm: number;
  active: boolean;
  nearMissed: boolean;
  hitConsumed: boolean;
}

interface Cell2D {
  x: number;
  y: number;
  z: number;
  phase: number;
  active: boolean;
}

interface Particle2D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Ring2D {
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  maxRadius: number;
  color: string;
}

/**
 * Perspective-projected HTML5 2D Canvas engine fallback used automatically when
 * WebGL2 is unavailable or disabled by the browser/sandbox GPU policy.
 * Shares identical rules, controls, audio, HUD updates, and flight telemetry.
 */
export class Canvas2DTiltEngine implements GameEngineHandle {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bgCanvas: HTMLCanvasElement;
  private cellGlowCanvas: HTMLCanvasElement;
  private flameGlowCanvas: HTMLCanvasElement;
  private goldGlowCanvas: HTMLCanvasElement;
  private sound: SoundEngine;
  private resizeObserver: ResizeObserver;

  private palette: AccentPalette = getPaletteById(loadSavedPaletteId());
  private smoothness: SmoothnessProfile = getSmoothnessProfile(loadSavedSmoothnessId());

  private width = 1280;
  private height = 720;
  private dpr = 1;
  private frameId = 0;
  private frameIsTimeout = false;
  private disposed = false;
  private lastNowMs = 0;
  private smoothedDt = 1 / 60;
  private worldTime = 0;

  private stars: Array<{ x: number; y: number; r: number; color: string }> = [];
  private rocks: Rock2D[] = [];
  private drawOrder: Rock2D[] = [];
  private cells: Cell2D[] = [];
  private overdriveOrb = { x: 0, y: 0, z: -230, active: true };
  private dust: Array<{ x: number; y: number; z: number; speed: number }> = [];
  private particles: Particle2D[] = [];
  private particleCursor = 0;
  private rings: Ring2D[] = [];

  private state: GameState = 'title';
  private crashing = false;
  private crashTimer = 0;
  private hitstopTimer = 0;
  private retryLockout = 0;
  private invulnTimer = 0;
  private shieldFlashTimer = 0;
  private shieldFlashColor = '#36ecff';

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

  private shipX = 0;
  private shipY = 0;
  private shipVx = 0;
  private shipVy = 0;
  private shipRoll = 0;
  private shipPitch = 0;
  private targetX = 0;
  private targetY = 0;
  private camX = 0;
  private camY = 2.4;
  private camFov = 61;
  private camTrauma = 0;
  private nearMissFlash = 0;
  private pickupFlash = 0;
  private damageFlash = 0;
  private empFlash = 0;
  private hudDomSyncAccum = 0;
  private hudSnapshot: HudSnapshot;

  private keysHeld = new Set<string>();
  private touchBoostHeld = false;
  private pointerActive = false;
  private mouseSteerActive = false;
  private mouseNormX = 0;
  private mouseNormY = 0;
  private lastMouseX = -999;
  private lastMouseY = -999;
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

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'block w-full h-full touch-playfield';
    this.canvas.setAttribute('data-testid', 'game-canvas');
    this.canvas.setAttribute('data-renderer', 'canvas2d');
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire a 2D rendering context.');
    }
    this.ctx = ctx;
    this.bgCanvas = document.createElement('canvas');
    this.cellGlowCanvas = this.createGlowSprite('rgba(165, 252, 255, 0.72)', 'rgba(54, 236, 255, 0.24)', 'rgba(12, 160, 200, 0)');
    this.flameGlowCanvas = this.buildAccentFlameGlow();
    this.goldGlowCanvas = this.createGlowSprite('rgba(255, 246, 198, 0.85)', 'rgba(255, 202, 58, 0.34)', 'rgba(240, 148, 22, 0)');
    this.container.appendChild(this.canvas);

    this.sound = new SoundEngine();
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

    this.initPools();
    this.populateField(true);
    this.handleResize();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.bindInput();
    this.detectTiltSupport();

    this.syncBodyDataset();
    this.callbacks.onStateChange(this.state);
    this.callbacks.onHudFrame(this.hudSnapshot);

    this.lastNowMs = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  private initPools(): void {
    const starColors = ['#dbe8ff', '#fff4e6', '#ffd7ad', '#a6ddff', '#f4f7ff'];
    for (let i = 0; i < STAR_COUNT; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random(),
        r: Math.random() < 0.8 ? 0.9 : 1.7,
        color: starColors[i % starColors.length],
      });
    }

    for (let i = 0; i < ASTEROID_COUNT; i++) {
      const sides = 7 + (i % 4);
      const verts: number[] = [];
      for (let s = 0; s < sides; s++) {
        verts.push(0.72 + Math.random() * 0.42);
      }
      this.rocks.push({
        kind: 'standard',
        collidable: i >= 95,
        x: 0,
        y: 0,
        z: FAR_Z,
        radius: 1.5,
        speedMult: 1,
        rot: 0,
        vrot: 0,
        verts,
        shade: 0.78 + Math.random() * 0.35,
        warm: Math.random(),
        active: false,
        nearMissed: false,
        hitConsumed: false,
      });
    }

    for (let i = 0; i < CELL_COUNT; i++) {
      this.cells.push({ x: 0, y: 0, z: FAR_Z, phase: Math.random() * Math.PI * 2, active: true });
    }

    for (let i = 0; i < DUST_COUNT; i++) {
      this.dust.push({
        x: (Math.random() - 0.5) * 76,
        y: (Math.random() - 0.5) * 48,
        z: NEAR_Z - Math.random() * 210,
        speed: 0.9 + Math.random() * 0.5,
      });
    }

    for (let i = 0; i < PARTICLE_CAP; i++) {
      this.particles.push({
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        color: '#ff9b42',
      });
    }
  }

  private pickKind(): AsteroidKind {
    const info = getPhaseInfo(this.state === 'title' ? 0 : this.elapsedRunSec);
    const roll = Math.random();
    if (roll < info.explosiveWeight) return 'explosive';
    if (roll < info.explosiveWeight + info.darkWeight) return 'dark';
    if (roll < info.explosiveWeight + info.darkWeight + info.fastWeight) return 'fast';
    return 'standard';
  }

  private spawnRock(rock: Rock2D, index: number, z: number, safeOpening: boolean): void {
    const info = getPhaseInfo(this.state === 'title' ? 0 : this.elapsedRunSec);
    rock.nearMissed = false;
    rock.hitConsumed = false;
    rock.z = z;

    if (rock.collidable) {
      const ratio = (index - 95) / (ASTEROID_COUNT - 95);
      rock.active = ratio <= info.densityFactor;
      if (!rock.active) return;
      rock.kind = this.pickKind();
      rock.speedMult = rock.kind === 'fast' ? 1.92 : rock.kind === 'dark' ? 1.08 : 1;
      rock.radius =
        rock.kind === 'fast'
          ? 1.1 + Math.random() * 0.85
          : index > 220
            ? 3.4 + Math.random() * 4.2
            : 1.4 + Math.random() * 1.9;
    } else {
      rock.active = true;
      rock.kind = 'standard';
      rock.speedMult = 1;
      rock.radius = 0.35 + Math.random() * 0.65;
    }

    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    const clearRadius =
      safeOpening && z > PLAY_BOUNDS.safeOpeningZ
        ? PLAY_BOUNDS.safeOpeningRadius + rock.radius
        : 6.8 + rock.radius;
    const spanX = rock.collidable ? 54 : 86;
    const spanY = rock.collidable ? 34 : 52;

    let x = 0;
    let y = 0;
    for (let a = 0; a < 8; a++) {
      x = (Math.random() - 0.5) * 2 * spanX;
      y = (Math.random() - 0.5) * 2 * spanY;
      if (safeOpening && z > PLAY_BOUNDS.safeOpeningZ) {
        if (!isInsideCorridor(x, y, 0, 0, clearRadius)) break;
      } else if (rock.collidable) {
        if (!isInsideCorridor(x, y, corridor.x, corridor.y, clearRadius)) break;
      } else {
        break;
      }
      if (a === 7) {
        const ang = Math.random() * Math.PI * 2;
        const cx = safeOpening && z > PLAY_BOUNDS.safeOpeningZ ? 0 : corridor.x;
        const cy = safeOpening && z > PLAY_BOUNDS.safeOpeningZ ? 0 : corridor.y;
        x = cx + Math.cos(ang) * (clearRadius + 5);
        y = cy + Math.sin(ang) * (clearRadius + 3);
      }
    }

    rock.x = x;
    rock.y = y;
    rock.rot = Math.random() * Math.PI * 2;
    rock.vrot = (Math.random() - 0.5) * (rock.kind === 'fast' ? 2.6 : 1.0);
  }

  private spawnCell(cell: Cell2D, z: number): void {
    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    cell.x = clamp(corridor.x + (Math.random() - 0.5) * 14, -PLAY_BOUNDS.maxX + 3, PLAY_BOUNDS.maxX - 3);
    cell.y = clamp(corridor.y + (Math.random() - 0.5) * 8, -PLAY_BOUNDS.maxY + 2.5, PLAY_BOUNDS.maxY - 2.5);
    cell.z = z;
    cell.active = true;
  }

  private populateField(safeOpening: boolean): void {
    for (let i = 0; i < this.rocks.length; i++) {
      this.spawnRock(this.rocks[i], i, NEAR_Z - Math.random() * DEPTH, safeOpening);
    }
    for (let i = 0; i < this.cells.length; i++) {
      this.spawnCell(this.cells[i], -78 - i * (280 / this.cells.length));
    }
    this.cells[0].x = 3.2;
    this.cells[0].y = 1.0;
    this.cells[0].z = -72;
    this.cells[0].active = true;
    this.spawnOverdriveOrb(-220);
  }

  private spawnOverdriveOrb(z: number): void {
    const corridor = getSafeCorridorCenter(this.depthCursor - z);
    this.overdriveOrb.x = clamp(corridor.x + (Math.random() - 0.5) * 9, -PLAY_BOUNDS.maxX + 4, PLAY_BOUNDS.maxX - 4);
    this.overdriveOrb.y = clamp(corridor.y + (Math.random() - 0.5) * 5.5, -PLAY_BOUNDS.maxY + 3, PLAY_BOUNDS.maxY - 3);
    this.overdriveOrb.z = z;
    this.overdriveOrb.active = true;
  }

  private buildAccentFlameGlow(): HTMLCanvasElement {
    return this.createGlowSprite(
      `rgba(${this.palette.brightRgb}, 0.82)`,
      `rgba(${this.palette.rgb}, 0.34)`,
      `rgba(${this.palette.rgb}, 0)`,
    );
  }

  setPalette(id: AccentPaletteId): void {
    this.palette = getPaletteById(id);
    this.flameGlowCanvas = this.buildAccentFlameGlow();
    if (!this.disposed && (this.state === 'paused' || this.state === 'title')) {
      this.render();
    }
  }

  setSmoothness(id: SmoothnessPresetId): void {
    this.smoothness = getSmoothnessProfile(id);
  }

  triggerEmpPulse(): boolean {
    if (this.state !== 'playing' || this.crashing || this.empCharge < 100) return false;
    this.sound.unlock();
    this.empCharge = 0;
    this.empFlash = 0.88;
    this.shieldFlashColor = this.palette.bright;
    this.shieldFlashTimer = 0.52;
    this.camTrauma = Math.min(1, this.camTrauma + 0.44);
    this.sound.playEmpPulse();

    let cleared = 0;
    for (const r of this.rocks) {
      if (!r.active || !r.collidable) continue;
      if (isWithinEmpEnvelope(r.x - this.shipX, r.y - this.shipY, r.z)) {
        r.active = false;
        r.hitConsumed = true;
        cleared += 1;
        if (cleared <= 12) {
          this.emitBurst(r.x, r.y, r.z, 6, [this.palette.primary, this.palette.bright, '#ffffff'], 18);
        }
      }
    }
    this.rings.push({ x: this.shipX, y: this.shipY, z: -2, life: 0.52, maxLife: 0.52, maxRadius: 22, color: this.palette.primary });
    this.rings.push({ x: this.shipX, y: this.shipY, z: -5, life: 0.36, maxLife: 0.36, maxRadius: 14, color: this.palette.bright });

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
    this.syncBodyDataset();
    return true;
  }

  triggerBarrelRoll(direction?: -1 | 1): boolean {
    if (this.state !== 'playing' || this.crashing || this.barrelRollCooldown > 0) return false;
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
    this.shieldFlashColor = this.palette.bright;
    this.shieldFlashTimer = 0.28;
    this.camTrauma = Math.min(1, this.camTrauma + 0.14);
    this.sound.playBarrelRoll();
    this.emitBurst(this.shipX, this.shipY, 0.4, 9, [this.palette.primary, this.palette.bright], 12);
    this.pushHud(0);
    return true;
  }

  private emitBurst(x: number, y: number, z: number, count: number, colors: string[], speedMax: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_CAP;
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * speedMax;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * spd;
      p.vy = Math.sin(a) * spd;
      p.vz = (Math.random() - 0.3) * spd * 0.6;
      p.life = 0.35 + Math.random() * 0.45;
      p.maxLife = p.life;
      p.size = 0.25 + Math.random() * 0.45;
      p.color = colors[i % colors.length];
    }
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width || window.innerWidth));
    this.height = Math.max(1, Math.round(rect.height || window.innerHeight));
    this.dpr = this.width >= 900 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.rebuildBackdropCache();
  }

  private rebuildBackdropCache(): void {
    const w = this.width;
    const h = this.height;
    this.bgCanvas.width = w;
    this.bgCanvas.height = h;
    const bctx = this.bgCanvas.getContext('2d');
    if (!bctx) return;

    const bg = bctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#040712');
    bg.addColorStop(0.48, '#0a1021');
    bg.addColorStop(1, '#050811');
    bctx.fillStyle = bg;
    bctx.fillRect(0, 0, w, h);

    const warmNeb = bctx.createRadialGradient(w * 0.66, h * 0.34, 12, w * 0.66, h * 0.34, Math.max(w, h) * 0.48);
    warmNeb.addColorStop(0, 'rgba(196, 102, 46, 0.24)');
    warmNeb.addColorStop(0.55, 'rgba(34, 88, 124, 0.13)');
    warmNeb.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = warmNeb;
    bctx.fillRect(0, 0, w, h);

    bctx.globalAlpha = 0.68;
    for (const s of this.stars) {
      bctx.fillStyle = s.color;
      bctx.fillRect(s.x * w, s.y * h, s.r, s.r);
    }
    bctx.globalAlpha = 1;

    // Bake distant ringed banded exoplanet with soft atmospheric rim light.
    const px = w * (w < h ? 0.78 : 0.66);
    const py = h * 0.31;
    const pr = Math.min(w, h) * (w < h ? 0.32 : 0.25);

    // Subtle atmospheric scatter behind the sunlit limb.
    const atmo = bctx.createRadialGradient(px - pr * 0.22, py - pr * 0.16, pr * 0.78, px - pr * 0.1, py - pr * 0.08, pr * 1.32);
    atmo.addColorStop(0, 'rgba(255, 174, 96, 0.32)');
    atmo.addColorStop(0.42, 'rgba(224, 128, 68, 0.12)');
    atmo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = atmo;
    bctx.beginPath();
    bctx.arc(px, py, pr * 1.38, 0, Math.PI * 2);
    bctx.fill();

    bctx.save();
    bctx.translate(px, py);
    bctx.rotate(-0.24);

    // Far half of concentric ring system.
    const drawRingHalf = (startAngle: number, endAngle: number, alphaScale: number) => {
      const bands: Array<[number, number, string]> = [
        [1.86, 0.08, `rgba(196, 158, 124, ${(0.2 * alphaScale).toFixed(2)})`],
        [1.68, 0.12, `rgba(222, 182, 144, ${(0.32 * alphaScale).toFixed(2)})`],
        [1.46, 0.06, `rgba(176, 146, 122, ${(0.22 * alphaScale).toFixed(2)})`],
      ];
      for (const [rxMult, wMult, color] of bands) {
        bctx.strokeStyle = color;
        bctx.lineWidth = pr * wMult;
        bctx.beginPath();
        bctx.ellipse(0, 0, pr * rxMult, pr * rxMult * 0.205, 0, startAngle, endAngle);
        bctx.stroke();
      }
    };
    drawRingHalf(Math.PI, Math.PI * 2, 0.85);

    // Clipped banded gas-giant sphere with soft curved rim crescent.
    bctx.save();
    bctx.beginPath();
    bctx.arc(0, 0, pr, 0, Math.PI * 2);
    bctx.clip();

    const pGrad = bctx.createRadialGradient(-pr * 0.42, -pr * 0.32, pr * 0.08, pr * 0.1, pr * 0.1, pr * 1.18);
    pGrad.addColorStop(0, '#e8ad76');
    pGrad.addColorStop(0.38, '#a66542');
    pGrad.addColorStop(0.72, '#432d34');
    pGrad.addColorStop(1, '#0e1320');
    bctx.fillStyle = pGrad;
    bctx.fillRect(-pr, -pr, pr * 2, pr * 2);

    const cloudBands = [-0.58, -0.34, -0.1, 0.14, 0.38, 0.62];
    for (let i = 0; i < cloudBands.length; i++) {
      bctx.fillStyle = i % 2 === 0 ? 'rgba(255, 214, 174, 0.08)' : 'rgba(26, 18, 28, 0.14)';
      bctx.fillRect(-pr * 1.1, cloudBands[i] * pr, pr * 2.2, pr * (0.1 + (i % 2) * 0.05));
    }

    // Natural tapered atmospheric rim highlight via offset radial gradient.
    const rimGrad = bctx.createRadialGradient(pr * 0.08, pr * 0.07, pr * 0.82, 0, 0, pr * 1.02);
    rimGrad.addColorStop(0, 'rgba(255, 198, 128, 0)');
    rimGrad.addColorStop(0.72, 'rgba(255, 182, 102, 0.06)');
    rimGrad.addColorStop(0.94, 'rgba(255, 198, 130, 0.56)');
    rimGrad.addColorStop(1, 'rgba(255, 232, 186, 0.82)');
    bctx.fillStyle = rimGrad;
    bctx.fillRect(-pr, -pr, pr * 2, pr * 2);

    // Subtle night-side terminator veil so the right edge fades cleanly into space.
    const nightGrad = bctx.createLinearGradient(-pr * 0.45, -pr * 0.3, pr * 0.92, pr * 0.48);
    nightGrad.addColorStop(0, 'rgba(6, 10, 20, 0)');
    nightGrad.addColorStop(0.55, 'rgba(6, 10, 20, 0.25)');
    nightGrad.addColorStop(1, 'rgba(6, 10, 20, 0.84)');
    bctx.fillStyle = nightGrad;
    bctx.fillRect(-pr, -pr, pr * 2, pr * 2);
    bctx.restore();

    // Near half of concentric rings crossing in front of the planet.
    drawRingHalf(0, Math.PI, 1.05);
    bctx.restore();
  }

  private createGlowSprite(inner: string, mid: string, outer: string): HTMLCanvasElement {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const gctx = c.getContext('2d');
    if (gctx) {
      const half = size * 0.5;
      const g = gctx.createRadialGradient(half, half, 1, half, half, half);
      g.addColorStop(0, inner);
      g.addColorStop(0.38, mid);
      g.addColorStop(1, outer);
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, size, size);
    }
    return c;
  }

  private detectTiltSupport(): void {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.tiltStatus = 'unavailable';
      this.callbacks.onTiltStatusChange('unavailable');
      return;
    }
    const doe = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    const hasTouch =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    if (typeof doe.requestPermission === 'function' && hasTouch) {
      this.tiltStatus = 'prompt';
      this.callbacks.onTiltStatusChange('prompt');
    } else {
      this.attachOrientation();
      this.tiltStatus = 'unknown';
      this.callbacks.onTiltStatusChange('unknown');
    }
  }

  private attachOrientation(): void {
    if (this.tiltListening) return;
    this.tiltListening = true;
    window.addEventListener('deviceorientation', this.onOrientation, { passive: true });
  }

  private onOrientation = (ev: DeviceOrientationEvent): void => {
    if (typeof ev.gamma !== 'number' || typeof ev.beta !== 'number') return;
    if (!Number.isFinite(ev.gamma) || !Number.isFinite(ev.beta)) return;
    this.tiltRawGamma = ev.gamma;
    this.tiltRawBeta = ev.beta;
    if (!this.tiltReceived) {
      this.tiltReceived = true;
      this.tiltStatus = 'active';
      this.callbacks.onTiltStatusChange('active');
      this.hideControlHint();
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
    const mapped = mapTiltToSteer(ev.gamma, ev.beta, this.tiltBaseGamma, this.tiltBaseBeta, Number(angle) || 0);
    this.tiltSteerX = mapped.x;
    this.tiltSteerY = mapped.y;
    if (this.state === 'playing' && (Math.abs(mapped.x) > 0.08 || Math.abs(mapped.y) > 0.08)) {
      this.activeControlMode = 'tilt';
    }
  };

  async requestTiltPermission(): Promise<boolean> {
    this.sound.unlock();
    const doe = (window as unknown as {
      DeviceOrientationEvent?: { requestPermission?: () => Promise<'granted' | 'denied'> };
    }).DeviceOrientationEvent;
    if (!doe) {
      this.callbacks.onTiltStatusChange('unavailable');
      return false;
    }
    if (typeof doe.requestPermission === 'function') {
      try {
        const res = await doe.requestPermission();
        if (res === 'granted') {
          this.attachOrientation();
          this.recalibrateTilt();
          this.callbacks.onTiltStatusChange('active');
          return true;
        }
        this.callbacks.onTiltStatusChange('denied');
        this.showControlHint();
        return false;
      } catch {
        this.callbacks.onTiltStatusChange('denied');
        this.showControlHint();
        return false;
      }
    }
    this.attachOrientation();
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

  private clearHeld(): void {
    this.keysHeld.clear();
    this.touchBoostHeld = false;
    this.touchId = null;
    this.pointerActive = false;
  }

  private isUiTarget(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && Boolean(target.closest('button, a, input, [data-ui-control="true"]'));
  }

  private onKeyDown = (ev: KeyboardEvent): void => {
    const code = ev.code;
    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Space') {
      ev.preventDefault();
    }
    const fresh = !ev.repeat && !this.keysHeld.has(code);
    this.keysHeld.add(code);
    if (!fresh) return;
    this.sound.unlock();
    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (this.state === 'title' && (code === 'Space' || code === 'Enter')) {
      this.startRun(true);
      return;
    }
    if (this.state === 'gameover' && (code === 'Space' || code === 'Enter') && this.retryLockout <= 0) {
      this.startRun(true);
      return;
    }
    if ((code === 'Escape' || code === 'KeyP') && (this.state === 'playing' || this.state === 'paused') && !this.crashing) {
      this.togglePause();
      return;
    }
    if (code === 'KeyR' && (this.state === 'playing' || this.state === 'paused')) {
      this.startRun(true);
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
    if (this.state === 'playing') {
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
  };

  private onKeyUp = (ev: KeyboardEvent): void => {
    this.keysHeld.delete(ev.code);
  };

  private onBlur = (): void => this.clearHeld();

  private onVisibility = (): void => {
    if (document.hidden) this.clearHeld();
    else this.lastNowMs = performance.now();
  };

  private onMouseMove = (ev: MouseEvent): void => {
    const moved = Math.hypot(ev.clientX - this.lastMouseX, ev.clientY - this.lastMouseY);
    this.lastMouseX = ev.clientX;
    this.lastMouseY = ev.clientY;
    const rect = this.canvas.getBoundingClientRect();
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
    if (this.isUiTarget(ev.target)) return;
    this.sound.unlock();
    if (this.state !== 'playing' || this.touchId !== null) return;
    const t = ev.changedTouches[0];
    if (!t) return;
    ev.preventDefault();
    this.touchId = t.identifier;
    this.touchLastX = t.clientX;
    this.touchLastY = t.clientY;
    this.touchTargetX = this.targetX;
    this.touchTargetY = this.targetY;
    this.activeControlMode = 'touch';
    this.hideControlHint();
  };

  private onTouchMove = (ev: TouchEvent): void => {
    if (this.touchId === null) return;
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const t = ev.changedTouches[i];
      if (t.identifier !== this.touchId) continue;
      ev.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const span = Math.max(260, Math.min(rect.width, rect.height));
      this.touchTargetX = clamp(this.touchTargetX + ((t.clientX - this.touchLastX) / span) * 56, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
      this.touchTargetY = clamp(this.touchTargetY - ((t.clientY - this.touchLastY) / span) * 40, -PLAY_BOUNDS.maxY, PLAY_BOUNDS.maxY);
      this.touchLastX = t.clientX;
      this.touchLastY = t.clientY;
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

  private bindInput(): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('mousemove', this.onMouseMove, { passive: true });
    this.canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this.onTouchEnd, { passive: true });
    this.canvas.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
  }

  private syncBodyDataset(): void {
    const ds = document.body.dataset;
    ds.state = this.state;
    ds.score = String(calculateScore(this.distance, this.nearMissBonus));
    ds.distance = String(Math.floor(this.distance));
    ds.speed = String(Math.round(this.currentSpeed));
    ds.shield = String(Math.round(this.shield));
    ds.phase = String(this.currentPhase);
  }

  startRun(fromGesture = true): void {
    if (fromGesture) this.sound.unlock();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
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
    this.shipRoll = 0;
    this.shipPitch = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.touchTargetX = 0;
    this.touchTargetY = 0;
    this.camX = 0;
    this.camY = 2.4;
    this.camTrauma = 0;
    this.nearMissFlash = 0;
    this.pickupFlash = 0;
    this.damageFlash = 0;
    this.empFlash = 0;
    this.rings.length = 0;
    for (const p of this.particles) p.life = 0;
    this.clearHeld();
    this.mouseSteerActive = false;
    this.recalibrateTilt();
    this.hideControlHint();
    this.tiltWatchdogTimer = this.tiltReceived ? 0 : 1.0;
    this.populateField(true);
    this.syncBodyDataset();
    this.callbacks.onStateChange('playing');
    this.pushHud(0);
    this.lastNowMs = performance.now();
  }

  togglePause(): void {
    if (this.state === 'playing' && !this.crashing) {
      this.state = 'paused';
      this.clearHeld();
      this.sound.updateEngine(false, 0, false);
      this.syncBodyDataset();
      this.callbacks.onStateChange('paused');
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.clearHeld();
      this.lastNowMs = performance.now();
      this.syncBodyDataset();
      this.callbacks.onStateChange('playing');
    }
  }

  returnToTitle(): void {
    this.state = 'title';
    this.crashing = false;
    this.boosting = false;
    this.clearHeld();
    this.hideControlHint();
    this.sound.updateEngine(false, 0, false);
    this.currentPhase = 1;
    this.currentSpeed = 42;
    this.populateField(true);
    this.syncBodyDataset();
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

  private pushHud(dt: number): void {
    this.shieldGhost =
      this.shieldGhost > this.shield ? Math.max(this.shield, this.shieldGhost - 38 * dt) : this.shield;
    this.nearMissFlash = Math.max(0, this.nearMissFlash - dt * 1.9);
    this.pickupFlash = Math.max(0, this.pickupFlash - dt * 1.85);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.75);
    this.empFlash = Math.max(0, this.empFlash - dt * 1.85);

    const info = getPhaseInfo(this.elapsedRunSec);
    const s = this.hudSnapshot;
    s.score = calculateScore(this.distance, this.nearMissBonus);
    s.distance = Math.floor(this.distance);
    s.speed = Math.round(this.currentSpeed);
    s.shield = Math.round(this.shield);
    s.shieldGhost = Math.round(this.shieldGhost);
    s.boost = Math.round(this.boost);
    s.boosting = this.boosting;
    s.empCharge = Math.floor(this.empCharge);
    s.empReady = this.empCharge >= 100;
    s.overdriveLeft = Math.max(0, this.overdriveTimer);
    s.rollCooldownRatio = clamp(this.barrelRollCooldown / PLAY_BOUNDS.barrelRollCooldownSec, 0, 1);
    s.phase = this.currentPhase;
    s.phaseName = info.name;
    s.nearMissChain = this.timeSinceNearMiss <= PLAY_BOUNDS.nearMissChainWindow ? this.nearMissChain : 0;
    s.nearMissFlash = this.nearMissFlash;
    s.pickupFlash = this.pickupFlash;
    s.damageFlash = this.damageFlash;
    s.empFlash = this.empFlash;
    s.lowShield = this.shield > 0 && this.shield <= 34;
    this.callbacks.onHudFrame(s);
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
    const info = getPhaseInfo(this.elapsedRunSec);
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
      phaseName: info.name,
      durationSec: Math.round(this.elapsedRunSec * 10) / 10,
      boostTimeSec: Math.round(this.boostTimeSec * 10) / 10,
      boostRatio: this.elapsedRunSec > 0.1 ? Math.round((this.boostTimeSec / this.elapsedRunSec) * 1000) / 1000 : 0,
      controlMode: this.activeControlMode,
      avgSteerMagnitude: this.steerMagSamples > 0 ? Math.round((this.steerMagSum / this.steerMagSamples) * 1000) / 1000 : 0,
      crashCause: this.lastCrashCause,
    };
    this.state = 'gameover';
    this.retryLockout = PLAY_BOUNDS.retryLockoutSec;
    this.hideControlHint();
    this.clearHeld();
    this.syncBodyDataset();
    this.callbacks.onStateChange('gameover');
    this.callbacks.onRunOver(summary);
  }

  private step(dt: number): void {
    if (this.state === 'paused') return;
    this.worldTime += dt;
    this.camTrauma = Math.max(0, this.camTrauma - dt * 1.45);
    this.shieldFlashTimer = Math.max(0, this.shieldFlashTimer - dt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.pushHud(dt);
      return;
    }

    if (this.state === 'title') {
      this.currentSpeed = 42;
      this.depthCursor += this.currentSpeed * dt;
      this.shipX = (this.width / this.height < 0.85 ? 0 : 4.2) + Math.sin(this.worldTime * 0.6) * 0.9;
      this.shipY = Math.cos(this.worldTime * 0.5) * 0.55;
      this.shipRoll = damp(this.shipRoll, Math.sin(this.worldTime * 0.8) * 0.22 - 0.14, 6, dt);
      this.camX = damp(this.camX, 0, 5, dt);
      this.camY = damp(this.camY, 1.8, 5, dt);
    } else if (this.state === 'playing') {
      if (this.crashing) {
        this.crashTimer -= dt;
        this.currentSpeed = damp(this.currentSpeed, 14, 3, dt);
        this.pushHud(dt);
        if (this.crashTimer <= 0) this.finalizeGameOver();
      } else {
        if (this.tiltWatchdogTimer > 0) {
          this.tiltWatchdogTimer -= dt;
          if (this.tiltWatchdogTimer <= 0 && !this.tiltReceived) this.showControlHint();
        }
        if (this.controlHintVisible && this.controlHintAutoHide > 0) {
          this.controlHintAutoHide -= dt;
          if (this.controlHintAutoHide <= 0) this.hideControlHint();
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
          this.camTrauma = Math.min(1, this.camTrauma + 0.22);
          this.callbacks.onPhaseBanner({
            id: ++this.bannerSeq,
            phase: phaseInfo.phase,
            name: phaseInfo.name,
            unlockNotice: phaseInfo.unlockNotice,
          });
        }

        const wantsBoost = this.keysHeld.has('Space') || this.touchBoostHeld;
        const bs = stepBoostMeter(this.boost, this.boostRegenDelay, wantsBoost, dt);
        this.boost = bs.boost;
        this.boostRegenDelay = bs.regenDelay;
        this.boosting = bs.boosting;
        if (this.boosting) this.boostTimeSec += dt;

        const targetSpeed = computeFlightSpeed(this.elapsedRunSec, this.boosting);
        this.currentSpeed = damp(this.currentSpeed, targetSpeed, this.boosting ? 7.2 : 4.0, dt);
        if (this.currentSpeed > this.peakSpeed) this.peakSpeed = this.currentSpeed;
        const stepDist = this.currentSpeed * dt;
        this.distance += stepDist;
        this.depthCursor += stepDist;
        if (this.overdriveTimer > 0) this.nearMissBonus += stepDist;
        this.empCharge = addEmpCharge(this.empCharge, stepDist * PLAY_BOUNDS.empDistanceRate);

        const kx = (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0) -
          (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0);
        const ky = (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp') ? 1 : 0) -
          (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown') ? 1 : 0);
        if (kx !== 0 || ky !== 0) {
          const m = Math.hypot(kx, ky);
          this.targetX = clamp(this.targetX + (kx / m) * 34 * dt, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
          this.targetY = clamp(this.targetY + (ky / m) * 24 * dt, -PLAY_BOUNDS.maxY, PLAY_BOUNDS.maxY);
        } else if (this.touchId !== null) {
          this.targetX = this.touchTargetX;
          this.targetY = this.touchTargetY;
        } else if (this.tiltReceived && !this.mouseSteerActive) {
          this.targetX = this.tiltSteerX * PLAY_BOUNDS.maxX;
          this.targetY = this.tiltSteerY * PLAY_BOUNDS.maxY;
        } else if (this.mouseSteerActive && this.pointerActive) {
          this.targetX = this.mouseNormX * PLAY_BOUNDS.maxX * 0.94;
          this.targetY = this.mouseNormY * PLAY_BOUNDS.maxY * 0.9;
        }

        const px = this.shipX;
        const py = this.shipY;
        const steerLambda = this.barrelRollTimer > 0 ? this.smoothness.shipLambda * 1.45 : this.smoothness.shipLambda;
        this.shipX = damp(this.shipX, this.targetX, steerLambda, dt);
        this.shipY = damp(this.shipY, this.targetY, this.smoothness.shipLambda, dt);
        if (dt > 1e-4) {
          this.shipVx = damp(this.shipVx, (this.shipX - px) / dt, 14, dt);
          this.shipVy = damp(this.shipVy, (this.shipY - py) / dt, 14, dt);
        }
        this.shipRoll = damp(this.shipRoll, clamp(this.shipVx * 0.026, -0.62, 0.62), this.smoothness.rollLambda, dt);
        this.shipPitch = damp(this.shipPitch, clamp(this.shipVy * 0.018, -0.35, 0.35), this.smoothness.rollLambda, dt);
        this.camX = damp(this.camX, this.shipX * 0.85, this.smoothness.camLambda, dt);
        this.camY = damp(this.camY, this.shipY * 0.78 + 2.4, this.smoothness.camLambda, dt);

        this.steerMagSum += Math.min(1, Math.hypot(this.shipX / PLAY_BOUNDS.maxX, this.shipY / PLAY_BOUNDS.maxY));
        this.steerMagSamples += 1;

        this.sound.updateEngine(true, this.currentSpeed, this.boosting);
        this.pushHud(dt);
        this.hudDomSyncAccum += dt;
        if (this.hudDomSyncAccum >= 0.25) {
          this.hudDomSyncAccum = 0;
          this.syncBodyDataset();
        }
      }
    } else if (this.state === 'gameover') {
      this.retryLockout = Math.max(0, this.retryLockout - dt);
      this.currentSpeed = damp(this.currentSpeed, 18, 2, dt);
    }

    const targetFov = computeTargetFov(this.currentSpeed, this.boosting, this.width / this.height);
    this.camFov = damp(this.camFov, targetFov, 6, dt);

    const simScale = this.crashing || this.state === 'gameover' ? 0.42 : 1;
    const checkCol = this.state === 'playing' && !this.crashing;

    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i];
      r.z += this.currentSpeed * r.speedMult * dt * simScale;
      if (r.z > NEAR_Z) {
        this.spawnRock(r, i, FAR_Z - Math.random() * 24, false);
        continue;
      }
      if (!r.active) continue;
      r.rot += r.vrot * dt * simScale;

      if (checkCol && r.collidable && r.z > -12 && r.z < 7 && !r.hitConsumed) {
        const prox = evaluateObstacleProximity(r.x - this.shipX, r.y - this.shipY, r.z, r.radius, r.kind === 'explosive' ? 0.6 : 0);
        if (prox.hit) {
          r.hitConsumed = true;
          r.active = false;
          if (this.invulnTimer <= 0) {
            const dmg = applyShieldDamage(this.shield, r.kind);
            this.shield = dmg.shield;
            this.hitsTaken += 1;
            this.nearMissChain = 0;
            this.lastCrashCause = r.kind;
            this.damageFlash = 0.9;
            this.camTrauma = Math.min(1, this.camTrauma + (dmg.destroyed ? 1 : 0.65));
            this.hitstopTimer = dmg.destroyed ? 0.08 : 0.055;
            if (dmg.destroyed) {
              this.crashing = true;
              this.crashTimer = PLAY_BOUNDS.crashBeatSec;
              this.boosting = false;
              this.sound.updateEngine(false, 0, false);
              this.sound.playImpact(true);
              this.emitBurst(this.shipX, this.shipY, 0, 56, ['#fff2c2', '#ff9234', '#ff4726', '#36ecff'], 28);
              this.rings.push({ x: this.shipX, y: this.shipY, z: 0, life: 0.6, maxLife: 0.6, maxRadius: 16, color: '#ff8a30' });
            } else {
              this.invulnTimer = PLAY_BOUNDS.hitInvulnSec;
              this.shieldFlashColor = r.kind === 'explosive' ? '#ff4c24' : '#ff8c36';
              this.shieldFlashTimer = 0.5;
              this.sound.playImpact(r.kind === 'explosive');
              this.emitBurst(r.x, r.y, 0, 22, ['#ff9a3d', '#ff4a24', '#ffe9b2'], 18);
              this.rings.push({ x: this.shipX, y: this.shipY, z: 0, life: 0.4, maxLife: 0.4, maxRadius: 8, color: '#ff943d' });
            }
          }
        } else if (!r.nearMissed && r.z > -0.35 && prox.nearMissEligible) {
          r.nearMissed = true;
          const rew = calculateNearMissReward(this.nearMissChain, this.timeSinceNearMiss);
          const mult = this.overdriveTimer > 0 ? PLAY_BOUNDS.overdriveScoreMult : 1;
          const pts = rew.points * mult;
          this.nearMissChain = rew.nextChain;
          this.timeSinceNearMiss = 0;
          this.nearMisses += 1;
          this.nearMissBonus += pts;
          this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empNearMissGain);
          this.nearMissFlash = 0.62;
          this.camTrauma = Math.min(1, this.camTrauma + 0.16);
          this.boost = Math.min(100, this.boost + 9);
          this.sound.playNearMiss(rew.nextChain);
          this.emitBurst((r.x + this.shipX) * 0.5, (r.y + this.shipY) * 0.5, 0, 8, [this.palette.primary, this.palette.bright], 11);
          this.callbacks.onNearMiss({
            id: ++this.toastSeq,
            points: pts,
            chain: rew.nextChain,
            tone: mult > 1 ? 'gold' : 'accent',
          });
        }
      }
    }

    const magnetRadius =
      this.overdriveTimer > 0
        ? PLAY_BOUNDS.cellMagnetRadius * PLAY_BOUNDS.overdriveMagnetMult
        : PLAY_BOUNDS.cellMagnetRadius;
    for (const c of this.cells) {
      c.z += this.currentSpeed * 0.94 * dt * simScale;
      if (c.z > NEAR_Z) {
        this.spawnCell(c, FAR_Z - Math.random() * 20);
        continue;
      }
      if (!c.active || !checkCol || c.z < -Math.max(14, magnetRadius + 6) || c.z > 7) continue;
      const dx = this.shipX - c.x;
      const dy = this.shipY - c.y;
      const dist = Math.hypot(dx, dy, -c.z);
      if (dist < magnetRadius && dist > 0.01) {
        const pullSpeed = this.overdriveTimer > 0 ? 44 : 22;
        const pull = (1 - dist / magnetRadius) * pullSpeed * dt;
        c.x += (dx / dist) * pull;
        c.y += (dy / dist) * pull;
      }
      if (dist <= PLAY_BOUNDS.shipRadius + PLAY_BOUNDS.cellPickupRadius) {
        c.active = false;
        this.shield = applyCellRefill(this.shield);
        this.boost = Math.min(100, this.boost + 18);
        this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empCellGain);
        this.cellsCollected += 1;
        this.pickupFlash = 0.72;
        this.shieldFlashColor = '#36ecff';
        this.shieldFlashTimer = 0.42;
        this.sound.playCellPickup();
        this.emitBurst(c.x, c.y, 0, 18, ['#36ecff', '#c9fdff', '#0fb8d9'], 15);
        this.rings.push({ x: this.shipX, y: this.shipY, z: 0, life: 0.36, maxLife: 0.36, maxRadius: 6, color: '#36ecff' });
      }
    }

    // Golden Overdrive orb pickup (2x score + expanded energy-cell magnet).
    const orb = this.overdriveOrb;
    orb.z += this.currentSpeed * 0.9 * dt * simScale;
    if (orb.z > NEAR_Z + 6) {
      this.spawnOverdriveOrb(FAR_Z - 140 - Math.random() * 120);
    } else if (orb.active && checkCol && orb.z > -14 && orb.z < 8) {
      const dx = this.shipX - orb.x;
      const dy = this.shipY - orb.y;
      const dist = Math.hypot(dx, dy, -orb.z);
      if (dist < 9.5 && dist > 0.01) {
        const pull = (1 - dist / 9.5) * 26 * dt;
        orb.x += (dx / dist) * pull;
        orb.y += (dy / dist) * pull;
      }
      if (dist <= PLAY_BOUNDS.shipRadius + PLAY_BOUNDS.overdrivePickupRadius) {
        orb.active = false;
        this.overdriveTimer = PLAY_BOUNDS.overdriveDurationSec;
        this.overdrivesCollected += 1;
        this.boost = Math.min(100, this.boost + 18);
        this.empCharge = addEmpCharge(this.empCharge, PLAY_BOUNDS.empOverdriveGain);
        this.pickupFlash = 0.72;
        this.shieldFlashColor = '#ffd24d';
        this.shieldFlashTimer = 0.5;
        this.camTrauma = Math.min(1, this.camTrauma + 0.22);
        this.sound.playOverdrive();
        this.emitBurst(orb.x, orb.y, 0, 24, ['#ffd24d', '#fff4c2', '#f79f24'], 19);
        this.rings.push({ x: this.shipX, y: this.shipY, z: 0, life: 0.45, maxLife: 0.45, maxRadius: 9.5, color: '#ffd24d' });
        this.callbacks.onNearMiss({
          id: ++this.toastSeq,
          points: 0,
          chain: 1,
          label: '2× Overdrive · Magnet',
          tone: 'gold',
        });
      }
    }

    for (const d of this.dust) {
      d.z += this.currentSpeed * d.speed * dt * simScale;
      if (d.z > 8) {
        d.z = -195 - Math.random() * 25;
        d.x = this.camX + (Math.random() - 0.5) * 76;
        d.y = this.camY + (Math.random() - 0.5) * 48;
      }
    }

    const drag = Math.exp(-1.3 * dt);
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life -= dt;
      if (this.rings[i].life <= 0) this.rings.splice(i, 1);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.bgCanvas, 0, 0, w, h);

    const shake = this.camTrauma * this.camTrauma * 14 + (this.boosting && !this.crashing ? 2.2 : 0);
    const ox = w * 0.5 + (Math.random() - 0.5) * shake;
    const oy = h * 0.5 + (Math.random() - 0.5) * shake;
    const camZ = 10.2;
    const focal = (h * 0.5) / Math.tan(((this.camFov * Math.PI) / 180) * 0.5);

    const project = (x: number, y: number, z: number) => {
      const dz = camZ - z;
      if (dz <= 0.4) return null;
      const s = focal / dz;
      return { sx: ox + (x - this.camX) * s, sy: oy - (y - this.camY) * s, scale: s, dz };
    };

    // Speed dust & boost streaks in one batched stroke.
    const streakFactor = clamp((this.currentSpeed - 52) / 110 + (this.boosting ? 0.85 : 0), 0.1, 1.8);
    ctx.strokeStyle = this.boosting ? 'rgba(255, 226, 182, 0.56)' : 'rgba(182, 214, 240, 0.3)';
    ctx.lineWidth = this.boosting ? 1.5 : 1;
    ctx.beginPath();
    for (const d of this.dust) {
      const p1 = project(d.x, d.y, d.z);
      const p2 = project(d.x, d.y, d.z - 5.5 * streakFactor);
      if (!p1 || !p2) continue;
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
    }
    ctx.stroke();

    // Sort active asteroids far-to-near and draw without save/restore overhead.
    this.drawOrder.length = 0;
    for (const r of this.rocks) {
      if (r.active && r.z < camZ - 1.2) this.drawOrder.push(r);
    }
    this.drawOrder.sort((a, b) => a.z - b.z);

    for (const r of this.drawOrder) {
      const p = project(r.x, r.y, r.z);
      if (!p) continue;
      const sr = r.radius * p.scale;
      if (sr < 0.8 || p.sx + sr < -20 || p.sx - sr > w + 20 || p.sy + sr < -20 || p.sy - sr > h + 20) continue;
      const fogT = clamp(1 - Math.exp(-0.0046 * p.dz), 0, 0.9);
      ctx.globalAlpha = 1 - fogT * 0.82;
      const cosR = Math.cos(r.rot);
      const sinR = Math.sin(r.rot);
      const scaleX = r.kind === 'fast' ? 0.65 : 1;
      const scaleY = r.kind === 'fast' ? 1.45 : 0.92;
      ctx.beginPath();
      const n = r.verts.length;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const vr = sr * r.verts[i];
        const lx = Math.cos(a) * vr * scaleX;
        const ly = Math.sin(a) * vr * scaleY;
        const vx = p.sx + lx * cosR - ly * sinR;
        const vy = p.sy + lx * sinR + ly * cosR;
        if (i === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();

      if (r.kind === 'fast') {
        ctx.fillStyle = '#c4794b';
        ctx.strokeStyle = '#ffae66';
      } else if (r.kind === 'dark') {
        ctx.fillStyle = '#252c3c';
        ctx.strokeStyle = '#6480a8';
      } else if (r.kind === 'explosive') {
        const pulse = 0.55 + Math.sin(this.worldTime * 11 + r.x) * 0.45;
        ctx.fillStyle = '#4c322c';
        ctx.strokeStyle = `rgba(255, 114, 38, ${pulse.toFixed(2)})`;
      } else {
        const baseR = Math.round((r.warm > 0.5 ? 126 : 94) * r.shade);
        const baseG = Math.round((r.warm > 0.5 ? 106 : 98) * r.shade);
        const baseB = Math.round((r.warm > 0.5 ? 94 : 112) * r.shade);
        ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
        ctx.strokeStyle = 'rgba(220, 198, 178, 0.22)';
      }
      ctx.fill();
      if (sr > 5) {
        // Directional shadow facet opposite the upper-right star light for stronger 3D readability.
        ctx.fillStyle = r.kind === 'explosive' ? 'rgba(255, 108, 36, 0.22)' : 'rgba(8, 12, 24, 0.34)';
        ctx.beginPath();
        const half = Math.ceil(n * 0.5);
        for (let i = 0; i <= half; i++) {
          const idx = (i + Math.floor(n * 0.18)) % n;
          const a = (idx / n) * Math.PI * 2;
          const vr = sr * r.verts[idx];
          const lx = Math.cos(a) * vr * scaleX;
          const ly = Math.sin(a) * vr * scaleY;
          const vx = p.sx + lx * cosR - ly * sinR;
          const vy = p.sy + lx * sinR + ly * cosR;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = r.kind === 'explosive' ? 2 : 1;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Glowing cyan ringed energy cells using pre-baked soft radial bloom.
    for (const c of this.cells) {
      if (!c.active) continue;
      const p = project(c.x, c.y + Math.sin(this.worldTime * 2.8 + c.phase) * 0.35, c.z);
      if (!p) continue;
      const sr = 1.2 * p.scale;
      if (sr < 1) continue;
      const fogT = clamp(1 - Math.exp(-0.0042 * p.dz), 0, 0.85);
      ctx.globalAlpha = 1 - fogT * 0.72;
      const glowR = sr * 3.1;
      ctx.drawImage(this.cellGlowCanvas, p.sx - glowR, p.sy - glowR, glowR * 2, glowR * 2);

      ctx.strokeStyle = '#9cfaff';
      ctx.lineWidth = Math.max(1.2, sr * 0.16);
      ctx.beginPath();
      ctx.ellipse(p.sx, p.sy, sr * 1.42, sr * 0.54, this.worldTime * 1.6 + c.phase, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#36ecff';
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - sr);
      ctx.lineTo(p.sx + sr * 0.64, p.sy);
      ctx.lineTo(p.sx, p.sy + sr);
      ctx.lineTo(p.sx - sr * 0.64, p.sy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#d9feff';
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - sr * 0.56);
      ctx.lineTo(p.sx + sr * 0.3, p.sy);
      ctx.lineTo(p.sx, p.sy + sr * 0.56);
      ctx.lineTo(p.sx - sr * 0.3, p.sy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Golden Overdrive beacon orb.
    if (this.overdriveOrb.active && this.overdriveOrb.z > FAR_Z) {
      const op = project(
        this.overdriveOrb.x,
        this.overdriveOrb.y + Math.sin(this.worldTime * 3.4) * 0.42,
        this.overdriveOrb.z,
      );
      if (op) {
        const sr = 1.55 * op.scale;
        if (sr >= 1.2) {
          const glowR = sr * 3.2;
          ctx.drawImage(this.goldGlowCanvas, op.sx - glowR, op.sy - glowR, glowR * 2, glowR * 2);
          ctx.strokeStyle = '#ffd24d';
          ctx.lineWidth = Math.max(1.4, sr * 0.16);
          ctx.beginPath();
          ctx.ellipse(op.sx, op.sy, sr * 1.55, sr * 0.62, this.worldTime * 2.1, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255, 243, 186, 0.72)';
          ctx.beginPath();
          ctx.ellipse(op.sx, op.sy, sr * 1.88, sr * 0.52, -this.worldTime * 1.6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#ffdf6e';
          ctx.beginPath();
          ctx.moveTo(op.sx, op.sy - sr * 1.1);
          ctx.lineTo(op.sx + sr * 0.76, op.sy);
          ctx.lineTo(op.sx, op.sy + sr * 1.1);
          ctx.lineTo(op.sx - sr * 0.76, op.sy);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Player interceptor spacecraft.
    if (!this.crashing && this.state !== 'gameover') {
      const sp = project(this.shipX, this.shipY, 0);
      if (sp) {
        const u = sp.scale * 0.95;
        let spinOffset = 0;
        if (this.barrelRollTimer > 0) {
          const prog = 1 - this.barrelRollTimer / PLAY_BOUNDS.barrelRollDurationSec;
          const eased = 1 - Math.pow(1 - prog, 3);
          spinOffset = this.barrelRollDir * eased * Math.PI * 2;
        }
        ctx.save();
        ctx.translate(sp.sx, sp.sy);
        ctx.rotate(this.shipRoll + spinOffset);
        ctx.scale(1, 1 - Math.abs(this.shipPitch) * 0.16);

        // Twin swept delta wings.
        ctx.fillStyle = '#2d3546';
        ctx.beginPath();
        ctx.moveTo(-2.55 * u, 0.25 * u);
        ctx.lineTo(-0.48 * u, -0.35 * u);
        ctx.lineTo(0.48 * u, -0.35 * u);
        ctx.lineTo(2.55 * u, 0.25 * u);
        ctx.lineTo(2.45 * u, 0.56 * u);
        ctx.lineTo(-2.45 * u, 0.56 * u);
        ctx.closePath();
        ctx.fill();

        // Palette-tinted canted wingtip fins.
        ctx.fillStyle = this.palette.primary;
        ctx.fillRect(-2.62 * u, -0.34 * u, 0.2 * u, 0.88 * u);
        ctx.fillRect(2.42 * u, -0.34 * u, 0.2 * u, 0.88 * u);

        // Central ceramic ivory fuselage & dorsal stabilizers.
        ctx.fillStyle = '#e5dac9';
        ctx.beginPath();
        ctx.moveTo(-0.64 * u, 0.48 * u);
        ctx.lineTo(-0.44 * u, -0.45 * u);
        ctx.lineTo(0.44 * u, -0.45 * u);
        ctx.lineTo(0.64 * u, 0.48 * u);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-0.56 * u, -0.25 * u);
        ctx.lineTo(-0.92 * u, -1.16 * u);
        ctx.lineTo(-0.68 * u, -1.18 * u);
        ctx.lineTo(-0.34 * u, -0.25 * u);
        ctx.moveTo(0.56 * u, -0.25 * u);
        ctx.lineTo(0.92 * u, -1.16 * u);
        ctx.lineTo(0.68 * u, -1.18 * u);
        ctx.lineTo(0.34 * u, -0.25 * u);
        ctx.fill();

        // Glossy cockpit bubble + transom louvers.
        ctx.fillStyle = '#142438';
        ctx.beginPath();
        ctx.ellipse(0, -0.48 * u, 0.34 * u, 0.24 * u, 0, Math.PI, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1f2532';
        ctx.fillRect(-0.54 * u, 0.04 * u, 1.08 * u, 0.42 * u);
        ctx.fillStyle = '#36ecff';
        ctx.fillRect(-0.28 * u, 0.14 * u, 0.56 * u, 0.06 * u);
        ctx.fillStyle = this.palette.primary;
        ctx.fillRect(-0.2 * u, 0.28 * u, 0.4 * u, 0.05 * u);

        // Twin thruster bells & animated plasma plumes.
        const flameLen = (this.boosting ? 2.45 : 1.18) * (0.9 + Math.random() * 0.2) * u;
        const glowSprite = this.overdriveTimer > 0 ? this.goldGlowCanvas : this.flameGlowCanvas;
        const flameFill = this.overdriveTimer > 0 ? '#ffd557' : this.boosting ? this.palette.bright : this.palette.primary;
        for (const side of [-0.66, 0.66]) {
          const nx = side * u;
          const ny = 0.28 * u;
          const glow = (this.boosting ? 1.55 : 1.05) * u;
          ctx.drawImage(glowSprite, nx - glow, ny - glow * 0.6, glow * 2, glow * 2.2);
          ctx.fillStyle = '#4e586a';
          ctx.beginPath();
          ctx.arc(nx, ny, 0.32 * u, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = flameFill;
          ctx.beginPath();
          ctx.moveTo(nx - 0.22 * u, ny);
          ctx.lineTo(nx + 0.22 * u, ny);
          ctx.lineTo(nx, ny + flameLen);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fff5d4';
          ctx.beginPath();
          ctx.arc(nx, ny, 0.18 * u, 0, Math.PI * 2);
          ctx.fill();
        }

        if (this.shieldFlashTimer > 0) {
          ctx.strokeStyle = this.shieldFlashColor;
          ctx.globalAlpha = (this.shieldFlashTimer / 0.5) * 0.78;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(0, 0, 2.9 * u, 1.45 * u, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Burst particles and expanding shockwave rings.
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      const sp = project(p.x, p.y, p.z);
      if (!sp) continue;
      const t = p.life / p.maxLife;
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;
      const rad = Math.max(1.2, p.size * sp.scale * t);
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const ring of this.rings) {
      const sp = project(ring.x, ring.y, ring.z);
      if (!sp) continue;
      const p = 1 - ring.life / ring.maxLife;
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = (1 - p) * 0.8;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sp.sx, sp.sy, (0.8 + p * ring.maxRadius) * sp.scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private tick = (): void => {
    if (this.disposed) return;
    const start = performance.now();
    const dt = smoothDelta(this.smoothedDt, (start - this.lastNowMs) / 1000, this.smoothness.dtAlpha);
    this.smoothedDt = dt > 0 ? dt : this.smoothedDt;
    this.lastNowMs = start;
    this.step(dt);
    this.render();
    const workMs = performance.now() - start;
    if (workMs > 18) {
      this.frameIsTimeout = true;
      this.frameId = window.setTimeout(this.tick, 24);
    } else {
      this.frameIsTimeout = false;
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  dispose(): void {
    this.disposed = true;
    if (this.frameIsTimeout) clearTimeout(this.frameId);
    else cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.tiltListening) window.removeEventListener('deviceorientation', this.onOrientation);
    this.canvas.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('touchstart', this.onTouchStart);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    this.canvas.removeEventListener('touchend', this.onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.onTouchEnd);
    this.sound.dispose();
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
