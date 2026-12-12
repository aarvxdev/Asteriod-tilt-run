import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_LEVELS,
  applyCellRefill,
  applyShieldDamage,
  calculateNearMissReward,
  calculateScore,
  clampDelta,
  computeFlightSpeed,
  computeTargetFov,
  evaluateObstacleProximity,
  getPhaseInfo,
  isInsideCorridor,
  loadBestScore,
  mapTiltToSteer,
  saveBestScore,
  stepBoostMeter,
  stepQualityTier,
} from './rules';

test('clampDelta clamps negative, invalid, and oversized frame deltas to <= 0.05s', () => {
  assert.equal(clampDelta(-0.1), 0);
  assert.equal(clampDelta(Number.NaN), 0);
  assert.equal(clampDelta(0.016), 0.016);
  assert.equal(clampDelta(0.25), 0.05);
});

test('getPhaseInfo advances every 30 seconds and unlocks fast, dark, and explosive asteroids', () => {
  const p1 = getPhaseInfo(0);
  assert.equal(p1.phase, 1);
  assert.equal(p1.fastWeight, 0);
  assert.equal(p1.darkWeight, 0);
  assert.equal(p1.explosiveWeight, 0);

  const p2 = getPhaseInfo(30);
  assert.equal(p2.phase, 2);
  assert.ok(p2.fastWeight > 0);
  assert.equal(p2.darkWeight, 0);
  assert.ok(p2.densityFactor > p1.densityFactor);

  const p3 = getPhaseInfo(60);
  assert.equal(p3.phase, 3);
  assert.ok(p3.darkWeight > 0);
  assert.equal(p3.explosiveWeight, 0);

  const p4 = getPhaseInfo(90);
  assert.equal(p4.phase, 4);
  assert.ok(p4.explosiveWeight > 0);
  assert.ok(p4.densityFactor > p3.densityFactor);
});

test('computeFlightSpeed ramps over time and scales strongly during boost', () => {
  const startCruise = computeFlightSpeed(0, false);
  const laterCruise = computeFlightSpeed(65, false);
  const boosted = computeFlightSpeed(65, true);
  assert.ok(laterCruise > startCruise);
  assert.ok(boosted > laterCruise * 1.45);
});

test('computeTargetFov widens with speed, boost, and portrait aspect ratio', () => {
  const slowWide = computeTargetFov(56, false, 1.6);
  const fastWide = computeTargetFov(140, false, 1.6);
  const fastBoost = computeTargetFov(140, true, 1.6);
  const slowPortrait = computeTargetFov(56, false, 0.5);
  assert.ok(fastWide > slowWide);
  assert.ok(fastBoost > fastWide);
  assert.ok(slowPortrait > slowWide);
});

test('stepBoostMeter consumes fuel, enforces delay, then regenerates cleanly', () => {
  const draining = stepBoostMeter(100, 0, true, 1.0);
  assert.equal(draining.boosting, true);
  assert.ok(draining.boost < 100);
  assert.ok(draining.regenDelay > 0);

  const cooling = stepBoostMeter(draining.boost, draining.regenDelay, false, 0.2);
  assert.equal(cooling.boosting, false);
  assert.equal(cooling.boost, draining.boost);

  const refilling = stepBoostMeter(cooling.boost, 0, false, 1.0);
  assert.ok(refilling.boost > cooling.boost);
});

test('evaluateObstacleProximity distinguishes direct collision, near miss, and clear pass', () => {
  const direct = evaluateObstacleProximity(1.0, 0, 0, 2.0);
  assert.equal(direct.hit, true);
  assert.equal(direct.nearMissEligible, false);

  const graze = evaluateObstacleProximity(5.0, 0, 0, 2.0);
  assert.equal(graze.hit, false);
  assert.equal(graze.nearMissEligible, true);

  const far = evaluateObstacleProximity(12.0, 0, 0, 2.0);
  assert.equal(far.hit, false);
  assert.equal(far.nearMissEligible, false);
});

test('near-miss chain builds inside window, caps at max chain, and resets after timeout', () => {
  const first = calculateNearMissReward(0, 10);
  assert.equal(first.nextChain, 1);
  assert.equal(first.points, 75);

  const second = calculateNearMissReward(first.nextChain, 1.1);
  assert.equal(second.nextChain, 2);
  assert.equal(second.points, 150);

  const capped = calculateNearMissReward(5, 0.5);
  assert.equal(capped.nextChain, 5);
  assert.equal(capped.points, 375);

  const expired = calculateNearMissReward(4, 5.0);
  assert.equal(expired.nextChain, 1);
  assert.equal(expired.points, 75);
});

test('shield absorbs multiple standard hits, clamps at zero, and refills cleanly from cells', () => {
  const hit1 = applyShieldDamage(100, 'standard');
  assert.equal(hit1.destroyed, false);
  assert.equal(hit1.shield, 66);

  const healed = applyCellRefill(hit1.shield);
  assert.equal(healed, 94);
  assert.equal(applyCellRefill(96), 100);

  const lethal = applyShieldDamage(25, 'explosive');
  assert.equal(lethal.destroyed, true);
  assert.equal(lethal.shield, 0);
});

test('calculateScore sums integer distance and near-miss bonus', () => {
  assert.equal(calculateScore(412.9, 225), 637);
  assert.equal(calculateScore(-5, 0), 0);
});

test('mapTiltToSteer handles calibration baseline, deadzone, and landscape rotation', () => {
  const neutral = mapTiltToSteer(5, 42, 5.5, 42.2, 0);
  assert.equal(neutral.x, 0);
  assert.equal(neutral.y, 0);

  const portraitRight = mapTiltToSteer(22, 42, 0, 42, 0);
  assert.equal(portraitRight.x, 1);
  assert.equal(portraitRight.y, 0);

  const landscapeRight = mapTiltToSteer(0, 64, 0, 42, 90);
  assert.equal(landscapeRight.x, 1);
});

test('stepQualityTier degrades asteroid density before reducing pixel ratio above 24ms', () => {
  const t1 = stepQualityTier(0, 28);
  assert.equal(t1, 1);
  assert.ok(QUALITY_LEVELS[t1].densityScale < QUALITY_LEVELS[0].densityScale);
  assert.equal(QUALITY_LEVELS[t1].maxPixelRatio, QUALITY_LEVELS[0].maxPixelRatio);

  const recovered = stepQualityTier(t1, 14);
  assert.equal(recovered, 0);
});

test('corridor helper and best score storage work safely', () => {
  assert.equal(isInsideCorridor(2, 1, 0, 0, 5), true);
  assert.equal(isInsideCorridor(8, 0, 0, 0, 5), false);

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  assert.equal(loadBestScore(mockStorage), 0);
  saveBestScore(1842.7, mockStorage);
  assert.equal(loadBestScore(mockStorage), 1842);
});

test('smoothDelta dampens abrupt frame spikes while remaining bounded', async () => {
  const { smoothDelta } = await import('./rules');
  const prev = 0.016;
  const spike = smoothDelta(prev, 0.05, 0.28);
  assert.ok(spike > prev && spike < 0.03);
  assert.equal(smoothDelta(0, 0.02, 0.25), 0.02);
  assert.equal(smoothDelta(prev, -1, 0.25), 0);
});

test('EMP capacitor charging, forward envelope check, and Overdrive shatter scoring behave accurately', async () => {
  const { addEmpCharge, calculateEmpClearPoints, isWithinEmpEnvelope } = await import('./rules');
  assert.equal(addEmpCharge(80, 34), 100);
  assert.equal(addEmpCharge(10, -25), 0);

  assert.equal(isWithinEmpEnvelope(8, -6, -32), true);
  assert.equal(isWithinEmpEnvelope(0, 0, -90), false);
  assert.equal(isWithinEmpEnvelope(35, 0, -20), false);

  assert.equal(calculateEmpClearPoints(4, false), 180);
  assert.equal(calculateEmpClearPoints(4, true), 360);
  assert.equal(calculateEmpClearPoints(-2, true), 0);
});

test('barrel-roll impulse shifts target laterally and clamps inside flight bounds', async () => {
  const { PLAY_BOUNDS, computeBarrelRollTarget } = await import('./rules');
  assert.ok(computeBarrelRollTarget(0, 1) > 8);
  assert.ok(computeBarrelRollTarget(0, -1) < -8);
  assert.equal(computeBarrelRollTarget(PLAY_BOUNDS.maxX - 1, 1), PLAY_BOUNDS.maxX);
  assert.equal(computeBarrelRollTarget(-PLAY_BOUNDS.maxX + 1, -1), -PLAY_BOUNDS.maxX);
});

test('accent palette and smoothness presets cycle and persist safely in storage', async () => {
  const {
    ACCENT_PALETTES,
    getNextPaletteId,
    getNextSmoothnessId,
    loadSavedPaletteId,
    loadSavedSmoothnessId,
    savePaletteId,
    saveSmoothnessId,
  } = await import('./themes');
  assert.ok(ACCENT_PALETTES.length >= 5);
  assert.notEqual(getNextPaletteId('amber'), 'amber');
  assert.equal(getNextSmoothnessId('crisp'), 'smooth');
  assert.equal(getNextSmoothnessId('smooth'), 'silk');
  assert.equal(getNextSmoothnessId('silk'), 'crisp');

  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  assert.equal(loadSavedPaletteId(store), 'amber');
  assert.equal(loadSavedSmoothnessId(store), 'smooth');
  savePaletteId('emerald', store);
  saveSmoothnessId('silk', store);
  assert.equal(loadSavedPaletteId(store), 'emerald');
  assert.equal(loadSavedSmoothnessId(store), 'silk');
});

