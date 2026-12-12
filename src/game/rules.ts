import type { AsteroidKind, PhaseInfo } from './types';

export const BEST_SCORE_STORAGE_KEY = 'asteroid_tilt_run_best_v1';

export const PLAY_BOUNDS = {
  maxX: 25,
  maxY: 14.5,
  shipZ: 0,
  shipRadius: 1.32,
  nearMissMargin: 3.9,
  nearMissChainWindow: 3.2,
  nearMissBasePoints: 75,
  nearMissMaxChain: 5,
  maxShield: 100,
  cellShieldGain: 28,
  cellPickupRadius: 2.35,
  cellMagnetRadius: 6.4,
  hitInvulnSec: 1.15,
  crashBeatSec: 0.68,
  retryLockoutSec: 0.35,
  phaseDurationSec: 30,
  safeOpeningZ: -185,
  safeOpeningRadius: 10.5,
  empRangeZMin: -48,
  empRangeZMax: 10,
  empRadialRadius: 19,
  empPointsPerRock: 45,
  empNearMissGain: 34,
  empCellGain: 24,
  empOverdriveGain: 35,
  empDistanceRate: 0.06,
  overdriveDurationSec: 7.5,
  overdriveMagnetMult: 2.6,
  overdriveScoreMult: 2,
  overdrivePickupRadius: 2.6,
  barrelRollOffset: 10.2,
  barrelRollDurationSec: 0.42,
  barrelRollInvulnSec: 0.36,
  barrelRollCooldownSec: 1.7,
} as const;

export const ASTEROID_DAMAGE: Record<AsteroidKind, number> = {
  standard: 34,
  fast: 28,
  dark: 42,
  explosive: 52,
};

export const QUALITY_LEVELS = [
  { densityScale: 1.0, maxPixelRatio: 2.0 },
  { densityScale: 0.82, maxPixelRatio: 2.0 },
  { densityScale: 0.66, maxPixelRatio: 2.0 },
  { densityScale: 0.54, maxPixelRatio: 1.5 },
  { densityScale: 0.45, maxPixelRatio: 1.25 },
  { densityScale: 0.4, maxPixelRatio: 1.0 },
] as const;

const PHASE_NAMES = [
  'Outer Drift',
  'Comet Shear',
  'Obsidian Belt',
  'Volatile Core',
  'Shatter Abyss',
  'Singularity Wake',
] as const;

/** Clamp frame delta to prevent physics tunneling across tab switches. */
export function clampDelta(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return Math.min(rawDt, 0.05);
}

/** Low-pass filters clamped frame delta to soften transient frame pacing jitter. */
export function smoothDelta(prevDt: number, rawDt: number, alpha: number): number {
  const target = clampDelta(rawDt);
  if (target <= 0) return 0;
  if (!Number.isFinite(prevDt) || prevDt <= 0) return target;
  const k = clamp(alpha, 0.05, 1);
  return clampDelta(prevDt + (target - prevDt) * k);
}

/** Adds charge to the EMP pulse capacitor clamped to [0, 100]. */
export function addEmpCharge(current: number, delta: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(delta)) return clamp(current || 0, 0, 100);
  return clamp(current + delta, 0, 100);
}

/** Tests whether an obstacle falls within the ship's forward EMP shockwave envelope. */
export function isWithinEmpEnvelope(dx: number, dy: number, z: number): boolean {
  if (z < PLAY_BOUNDS.empRangeZMin || z > PLAY_BOUNDS.empRangeZMax) return false;
  return dx * dx + dy * dy <= PLAY_BOUNDS.empRadialRadius * PLAY_BOUNDS.empRadialRadius;
}

/** Calculates bonus score awarded for asteroids shattered by an EMP shockwave. */
export function calculateEmpClearPoints(clearedCount: number, overdriveActive: boolean): number {
  const safeCount = Math.max(0, Math.floor(clearedCount));
  const mult = overdriveActive ? PLAY_BOUNDS.overdriveScoreMult : 1;
  return safeCount * PLAY_BOUNDS.empPointsPerRock * mult;
}

/** Computes clamped target X position after a lateral barrel-roll evasive impulse. */
export function computeBarrelRollTarget(currentTargetX: number, direction: -1 | 1): number {
  return clamp(currentTargetX + direction * PLAY_BOUNDS.barrelRollOffset, -PLAY_BOUNDS.maxX, PLAY_BOUNDS.maxX);
}

/** Frame-rate independent exponential damping. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Phase schedule triggering every 30 seconds of live flight. */
export function getPhaseInfo(elapsedSec: number): PhaseInfo {
  const safeElapsed = Math.max(0, elapsedSec);
  const phase = Math.floor(safeElapsed / PLAY_BOUNDS.phaseDurationSec) + 1;
  const nameIndex = Math.min(phase - 1, PHASE_NAMES.length - 1);
  const extraTier = Math.max(0, phase - 4);

  let unlockNotice: string | null = null;
  if (phase === 2) unlockNotice = 'Fast sliver asteroids detected';
  else if (phase === 3) unlockNotice = 'Dark carbonaceous hulks ahead';
  else if (phase === 4) unlockNotice = 'Explosive magma cores unlocked';
  else if (phase > 4) unlockNotice = 'Density and velocity surging';

  const densityFactor = Math.min(1.0, 0.46 + (phase - 1) * 0.14);
  const speedBonus = (phase - 1) * 9.5 + extraTier * 2.5;

  const fastWeight = phase >= 2 ? Math.min(0.28, 0.14 + (phase - 2) * 0.04) : 0;
  const darkWeight = phase >= 3 ? Math.min(0.24, 0.12 + (phase - 3) * 0.04) : 0;
  const explosiveWeight = phase >= 4 ? Math.min(0.2, 0.1 + (phase - 4) * 0.03) : 0;

  return {
    phase,
    name: PHASE_NAMES[nameIndex],
    unlockNotice,
    speedBonus,
    densityFactor,
    fastWeight,
    darkWeight,
    explosiveWeight,
  };
}

/** Computes forward flight speed (m/s) smoothly climbing with time, phase, and boost. */
export function computeFlightSpeed(elapsedSec: number, boosting: boolean): number {
  const safeElapsed = Math.max(0, elapsedSec);
  const phaseInfo = getPhaseInfo(safeElapsed);
  const cruise = Math.min(138, 56 + safeElapsed * 0.34 + phaseInfo.speedBonus);
  return boosting ? cruise * 1.56 : cruise;
}

/** Updates thruster boost energy reservoir with short regen delay after release. */
export function stepBoostMeter(
  currentBoost: number,
  regenDelay: number,
  wantsBoost: boolean,
  dt: number,
): { boost: number; regenDelay: number; boosting: boolean } {
  const canBoost = wantsBoost && currentBoost > 1.5;
  if (canBoost) {
    const nextBoost = Math.max(0, currentBoost - 35 * dt);
    return {
      boost: nextBoost,
      regenDelay: 0.45,
      boosting: nextBoost > 0,
    };
  }
  const nextDelay = Math.max(0, regenDelay - dt);
  if (nextDelay > 0) {
    return { boost: currentBoost, regenDelay: nextDelay, boosting: false };
  }
  return {
    boost: Math.min(100, currentBoost + 23 * dt),
    regenDelay: 0,
    boosting: false,
  };
}

/** Dynamic vertical camera FOV widening cleanly with speed and boost state. */
export function computeTargetFov(speed: number, boosting: boolean, aspect: number): number {
  const speedT = clamp((speed - 56) / 140, 0, 1);
  const portraitPad = aspect < 0.85 ? 10 : aspect < 1.1 ? 5 : 0;
  return 61 + portraitPad + speedT * 16 + (boosting ? 10 : 0);
}

/** Smoothly shifts the guaranteed navigable lane center ahead of the ship. */
export function getSafeCorridorCenter(depthCursor: number): { x: number; y: number } {
  const x = Math.sin(depthCursor * 0.0062) * 13.5 + Math.cos(depthCursor * 0.0029) * 5.2;
  const y = Math.cos(depthCursor * 0.0074) * 6.8;
  return { x, y };
}

/** Checks whether a candidate asteroid spawn sits inside the guaranteed navigable corridor. */
export function isInsideCorridor(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  clearRadius: number,
): boolean {
  const dx = x - centerX;
  const dy = y - centerY;
  return dx * dx + dy * dy < clearRadius * clearRadius;
}

/** Evaluates sphere distance collision vs near-miss clearance against the player ship. */
export function evaluateObstacleProximity(
  dx: number,
  dy: number,
  dz: number,
  rockRadius: number,
  extraBlastRadius = 0,
): { hit: boolean; nearMissEligible: boolean; clearance: number } {
  const distSq = dx * dx + dy * dy + dz * dz;
  const hitRadius = PLAY_BOUNDS.shipRadius + rockRadius + extraBlastRadius;
  const dist = Math.sqrt(distSq);
  const clearance = dist - hitRadius;
  return {
    hit: clearance <= 0,
    nearMissEligible: clearance > 0 && clearance <= PLAY_BOUNDS.nearMissMargin,
    clearance,
  };
}

/** Calculates points awarded for a near-miss with decaying chain multiplier. */
export function calculateNearMissReward(
  currentChain: number,
  timeSinceLastNearMiss: number,
): { points: number; nextChain: number } {
  const chained =
    currentChain > 0 && timeSinceLastNearMiss <= PLAY_BOUNDS.nearMissChainWindow;
  const nextChain = chained
    ? Math.min(PLAY_BOUNDS.nearMissMaxChain, currentChain + 1)
    : 1;
  return {
    points: PLAY_BOUNDS.nearMissBasePoints * nextChain,
    nextChain,
  };
}

/** Applies asteroid impact damage and returns updated shield + lethal status. */
export function applyShieldDamage(
  shield: number,
  kind: AsteroidKind,
): { shield: number; destroyed: boolean; damage: number } {
  const damage = ASTEROID_DAMAGE[kind];
  const nextShield = Math.max(0, shield - damage);
  return {
    shield: nextShield,
    destroyed: nextShield <= 0,
    damage,
  };
}

/** Refills shield from an energy cell pickup clamped to max shield. */
export function applyCellRefill(shield: number): number {
  return Math.min(PLAY_BOUNDS.maxShield, shield + PLAY_BOUNDS.cellShieldGain);
}

/** Total arcade score = floor(distance) + accumulated near-miss bonuses. */
export function calculateScore(distance: number, nearMissBonus: number): number {
  return Math.max(0, Math.floor(distance) + Math.floor(nearMissBonus));
}

/**
 * Converts calibrated DeviceOrientationEvent gamma/beta angles into normalized
 * screen-space steering vector [-1, 1] accounting for portrait & landscape orientation.
 */
export function mapTiltToSteer(
  gamma: number,
  beta: number,
  baseGamma: number,
  baseBeta: number,
  orientationAngle: number,
  maxTiltDeg = 22,
  deadzone = 0.06,
): { x: number; y: number } {
  const dGamma = gamma - baseGamma;
  const dBeta = beta - baseBeta;
  const normalizedAngle = ((Math.round(orientationAngle / 90) * 90) % 360 + 360) % 360;

  let rawX = dGamma;
  let rawY = -dBeta;
  if (normalizedAngle === 90) {
    rawX = dBeta;
    rawY = dGamma;
  } else if (normalizedAngle === 270) {
    rawX = -dBeta;
    rawY = -dGamma;
  } else if (normalizedAngle === 180) {
    rawX = -dGamma;
    rawY = dBeta;
  }

  const shape = (deg: number) => {
    const norm = clamp(deg / maxTiltDeg, -1, 1);
    const abs = Math.abs(norm);
    if (abs <= deadzone) return 0;
    const rescaled = (abs - deadzone) / (1 - deadzone);
    // Gentle quadratic shoulder gives crisp micro-dodges near center and full authority at edges.
    const curved = rescaled * (0.68 + 0.32 * rescaled);
    return Math.sign(norm) * curved;
  };

  return { x: shape(rawX), y: shape(rawY) };
}

/**
 * Steps the adaptive GPU performance tier index.
 * Degrades asteroid density first before stepping down devicePixelRatio (>24ms budget).
 */
export function stepQualityTier(currentTier: number, emaFrameMs: number): number {
  if (emaFrameMs > 24 && currentTier < QUALITY_LEVELS.length - 1) {
    return currentTier + 1;
  }
  if (emaFrameMs < 15.5 && currentTier > 0) {
    return currentTier - 1;
  }
  return currentTier;
}

export function loadBestScore(storage?: Pick<Storage, 'getItem'>): number {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(BEST_SCORE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(BEST_SCORE_STORAGE_KEY, String(Math.max(0, Math.floor(score))));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
