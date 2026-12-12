export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type AsteroidKind = 'standard' | 'fast' | 'dark' | 'explosive';

export type ControlMode = 'keyboard' | 'mouse' | 'touch' | 'tilt';

export type TiltStatus = 'unknown' | 'prompt' | 'active' | 'denied' | 'unavailable';

export type AccentPaletteId = 'amber' | 'cobalt' | 'emerald' | 'rose' | 'violet' | 'gold';

export type SmoothnessPresetId = 'crisp' | 'smooth' | 'silk';

export interface PhaseInfo {
  phase: number;
  name: string;
  unlockNotice: string | null;
  speedBonus: number;
  densityFactor: number;
  fastWeight: number;
  darkWeight: number;
  explosiveWeight: number;
}

export interface HudSnapshot {
  score: number;
  distance: number;
  speed: number;
  shield: number;
  shieldGhost: number;
  boost: number;
  boosting: boolean;
  empCharge: number;
  empReady: boolean;
  overdriveLeft: number;
  rollCooldownRatio: number;
  phase: number;
  phaseName: string;
  nearMissChain: number;
  nearMissFlash: number;
  pickupFlash: number;
  damageFlash: number;
  empFlash: number;
  lowShield: boolean;
}

export interface NearMissToast {
  id: number;
  points: number;
  chain: number;
  label?: string;
  tone?: 'accent' | 'gold' | 'cyan';
}

export interface PhaseBanner {
  id: number;
  phase: number;
  name: string;
  unlockNotice: string | null;
}

export interface RunSummary {
  score: number;
  bestScore: number;
  isNewBest: boolean;
  distance: number;
  nearMisses: number;
  nearMissBonus: number;
  asteroidsCleared: number;
  overdrivesCollected: number;
  cellsCollected: number;
  hitsTaken: number;
  peakSpeed: number;
  phaseReached: number;
  phaseName: string;
  durationSec: number;
  boostTimeSec: number;
  boostRatio: number;
  controlMode: ControlMode;
  avgSteerMagnitude: number;
  crashCause: AsteroidKind;
}

export interface DecisionChoiceResult {
  choice: string;
  label: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface DecisionScoreResult {
  score: number;
  normalizedPercent: number;
  tierLabel: string;
  confidence: number;
}

export interface DecisionNoulResult {
  probability: number;
  passed: boolean;
  confidence: number;
}

export interface FlightEvaluation {
  pilotStyle: DecisionChoiceResult;
  skillRating: DecisionScoreResult;
  highSpeedControl: DecisionNoulResult;
  cleanEvasion: DecisionNoulResult;
  recommendedFocus: DecisionChoiceResult;
  model: string;
}

export type EvaluationStatus =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; data: FlightEvaluation }
  | { state: 'error'; message: string };
