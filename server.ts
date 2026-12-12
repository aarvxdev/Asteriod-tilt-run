import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const CONTROL_MODES = new Set(['keyboard', 'mouse', 'touch', 'tilt']);
const CRASH_CAUSES = new Set(['standard', 'fast', 'dark', 'explosive']);

const PILOT_STYLE_CRITERIA: Record<string, string> = {
  daredevil_skimmer:
    'Frequently grazes close past asteroids with high near-miss counts relative to distance flown.',
  rookie_drifter:
    'Short early run with low distance, minimal maneuvering, or early crash before establishing rhythm.',
  shield_scavenger:
    'Actively collects multiple glowing energy cells to sustain shields across hits and long flight.',
  speed_runner:
    'Sustains heavy boost usage and achieves high peak velocity across the asteroid belt.',
  steady_navigator:
    'Maintains clean, balanced, consistent traversal across good distance with low hit count.',
};

const PILOT_STYLE_LABELS: Record<string, string> = {
  daredevil_skimmer: 'Daredevil Skimmer',
  rookie_drifter: 'Rookie Drifter',
  shield_scavenger: 'Shield Scavenger',
  speed_runner: 'Afterburn Runner',
  steady_navigator: 'Steady Navigator',
};

const FOCUS_CRITERIA: Record<string, string> = {
  boost_discipline:
    'Reduce reckless boosting into dense belts or increase strategic boost timing during clear lanes.',
  lateral_anticipation:
    'Start banking earlier to dodge high-velocity or dark asteroid threats arriving in later phases.',
  near_miss_threading:
    'Push score higher by skimming closer past asteroids on safe runs with strong survival.',
  obstacle_clearance:
    'Build wider dodging margins early to survive past the opening phase without taking collisions.',
  shield_routing:
    'Prioritize lining up glowing cyan energy cells to keep shield charge topped off between phases.',
};

const FOCUS_LABELS: Record<string, string> = {
  boost_discipline: 'Boost Discipline',
  lateral_anticipation: 'Early Lateral Banking',
  near_miss_threading: 'Near-Miss Threading',
  obstacle_clearance: 'Wider Obstacle Clearance',
  shield_routing: 'Energy Cell Routing',
};

const SKILL_RUBRIC = [
  'Cadet: very short opening run ending quickly with minimal distance and few dodges.',
  'Scout: survives the opening sector with modest distance and basic steering control.',
  'Vanguard: reaches Phase 2 or accumulates solid distance with near-misses or shield pickups.',
  'Interceptor: sustained multi-phase flight combining speed, energy cell routing, and strong avoidance.',
  'Ace: deep Phase 3+ run with exceptional distance, frequent near-miss chains, and commanding velocity.',
];

const SKILL_TIER_LABELS = ['Cadet', 'Scout', 'Vanguard', 'Interceptor', 'Ace'];

interface ValidatedTelemetry {
  score: number;
  distance: number;
  nearMisses: number;
  nearMissBonus: number;
  cellsCollected: number;
  hitsTaken: number;
  peakSpeed: number;
  phaseReached: number;
  durationSec: number;
  boostTimeSec: number;
  boostRatio: number;
  controlMode: string;
  avgSteerMagnitude: number;
  crashCause: string;
}

function readFiniteNumber(obj: Record<string, unknown>, key: string, min: number, max: number): number | null {
  const val = obj[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

function validateTelemetry(raw: unknown): ValidatedTelemetry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const score = readFiniteNumber(obj, 'score', 0, 10_000_000);
  const distance = readFiniteNumber(obj, 'distance', 0, 10_000_000);
  const nearMisses = readFiniteNumber(obj, 'nearMisses', 0, 100_000);
  const nearMissBonus = readFiniteNumber(obj, 'nearMissBonus', 0, 10_000_000);
  const cellsCollected = readFiniteNumber(obj, 'cellsCollected', 0, 100_000);
  const hitsTaken = readFiniteNumber(obj, 'hitsTaken', 0, 10_000);
  const peakSpeed = readFiniteNumber(obj, 'peakSpeed', 0, 1_000);
  const phaseReached = readFiniteNumber(obj, 'phaseReached', 1, 500);
  const durationSec = readFiniteNumber(obj, 'durationSec', 0, 86_400);
  const boostTimeSec = readFiniteNumber(obj, 'boostTimeSec', 0, 86_400);
  const boostRatio = readFiniteNumber(obj, 'boostRatio', 0, 1);
  const avgSteerMagnitude = readFiniteNumber(obj, 'avgSteerMagnitude', 0, 1.5);

  const controlMode = typeof obj.controlMode === 'string' && CONTROL_MODES.has(obj.controlMode)
    ? obj.controlMode
    : null;
  const crashCause = typeof obj.crashCause === 'string' && CRASH_CAUSES.has(obj.crashCause)
    ? obj.crashCause
    : null;

  if (
    score === null ||
    distance === null ||
    nearMisses === null ||
    nearMissBonus === null ||
    cellsCollected === null ||
    hitsTaken === null ||
    peakSpeed === null ||
    phaseReached === null ||
    durationSec === null ||
    boostTimeSec === null ||
    boostRatio === null ||
    avgSteerMagnitude === null ||
    !controlMode ||
    !crashCause
  ) {
    return null;
  }

  return {
    score,
    distance,
    nearMisses,
    nearMissBonus,
    cellsCollected,
    hitsTaken,
    peakSpeed,
    phaseReached,
    durationSec,
    boostTimeSec,
    boostRatio,
    controlMode,
    avgSteerMagnitude,
    crashCause,
  };
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getDecisionsClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

async function handleEvaluateRun(req: Request, res: Response): Promise<void> {
  const telemetry = validateTelemetry(req.body);
  if (!telemetry) {
    res.status(400).json({ error: 'Invalid flight telemetry payload.', code: 'invalid_input' });
    return;
  }

  const decisionsAi = getDecisionsClient();
  if (!decisionsAi) {
    res.status(503).json({
      error: 'Flight classification requires GEMINI_API_KEY on the server.',
      code: 'missing_api_key',
    });
    return;
  }

  try {
    const result = await decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [
        {
          type: 'text',
          text:
            'Completed Asteroid Tilt Run arcade flight telemetry (phases advance every 30s; cruise starts at 56 m/s; boost reaches ~1.56x speed; starting shield is 100 and energy cells restore 28):\n',
        },
        {
          type: 'text',
          text: JSON.stringify(telemetry),
        },
      ],
      questions: {
        pilot_style: {
          type: 'choice',
          instructions: 'Which pilot flying archetype best matches this completed asteroid run telemetry?',
          criteria: PILOT_STYLE_CRITERIA,
        },
        skill_rating: {
          type: 'score',
          instructions: 'Rate overall flight mastery across distance, survival phase, speed, near-misses, and shield management.',
          criteria: SKILL_RUBRIC,
        },
        high_speed_control: {
          type: 'noul',
          instructions: 'Did the pilot demonstrate reliable control at high velocity (sustained boost ratio or peak speed without crashing immediately)?',
          criteria: {
            true_description: 'Strong boost utilization or high peak velocity sustained over meaningful distance.',
            false_description: 'Little boost usage, low peak speed, or crashed quickly after accelerating.',
          },
        },
        clean_evasion: {
          type: 'noul',
          instructions: 'Did the pilot achieve clean asteroid evasion (solid distance and near-misses relative to total hits taken)?',
          criteria: {
            true_description: 'Evaded densely with multiple near-misses or sustained travel per shield hit absorbed.',
            false_description: 'Absorbed rapid hits over a short run with minimal near-miss avoidance.',
          },
        },
        recommended_focus: {
          type: 'choice',
          instructions: 'What single tactical focus will most improve the pilot on their next run?',
          criteria: FOCUS_CRITERIA,
        },
      },
    });

    const answers = result.answers;
    if (!answers) {
      res.status(400).json({
        error: 'Flight telemetry could not be scored.',
        code: 'no_answers',
        feedback: result.prompt_feedback ?? null,
      });
      return;
    }

    const pilotStyle = answers.pilot_style;
    const skillRating = answers.skill_rating;
    const highSpeedControl = answers.high_speed_control;
    const cleanEvasion = answers.clean_evasion;
    const recommendedFocus = answers.recommended_focus;

    if (
      pilotStyle?.type !== 'choice' ||
      skillRating?.type !== 'score' ||
      highSpeedControl?.type !== 'noul' ||
      cleanEvasion?.type !== 'noul' ||
      recommendedFocus?.type !== 'choice'
    ) {
      res.status(502).json({
        error: 'Unexpected response format from decision service.',
        code: 'malformed_answers',
      });
      return;
    }

    const normalizedPercent = Math.round(
      Math.max(0, Math.min(1, skillRating.score / (SKILL_RUBRIC.length - 1))) * 100,
    );
    const roundedIdx = Math.max(0, Math.min(SKILL_TIER_LABELS.length - 1, Math.round(skillRating.score)));

    res.json({
      pilotStyle: {
        choice: pilotStyle.choice,
        label: PILOT_STYLE_LABELS[pilotStyle.choice] ?? pilotStyle.choice,
        confidence: pilotStyle.confidence,
        probabilities: pilotStyle.probabilities,
      },
      skillRating: {
        score: skillRating.score,
        normalizedPercent,
        tierLabel: SKILL_TIER_LABELS[roundedIdx],
        confidence: skillRating.confidence,
      },
      highSpeedControl: {
        probability: highSpeedControl.noul,
        passed: highSpeedControl.noul >= 0.55,
        confidence: highSpeedControl.confidence,
      },
      cleanEvasion: {
        probability: cleanEvasion.noul,
        passed: cleanEvasion.noul >= 0.55,
        confidence: cleanEvasion.confidence,
      },
      recommendedFocus: {
        choice: recommendedFocus.choice,
        label: FOCUS_LABELS[recommendedFocus.choice] ?? recommendedFocus.choice,
        confidence: recommendedFocus.confidence,
        probabilities: recommendedFocus.probabilities,
      },
      model: 'gemini-decision-1',
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 502;
    const httpStatus = status >= 400 && status < 600 ? status : 502;
    const rawMsg = err instanceof Error ? err.message : 'Decision request failed.';
    const safeMsg = httpStatus === 400
      ? 'Flight telemetry request was rejected.'
      : 'Flight classification service is temporarily unavailable.';
    console.error('[evaluate-run] error:', httpStatus, rawMsg);
    res.status(httpStatus).json({ error: safeMsg, code: 'decision_error' });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.post('/api/evaluate-run', (req, res) => {
    void handleEvaluateRun(req, res);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Asteroid Tilt Run server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
