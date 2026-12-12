import type { AccentPaletteId, SmoothnessPresetId } from './types';

export interface AccentPalette {
  id: AccentPaletteId;
  name: string;
  primary: string;
  hover: string;
  soft: string;
  bright: string;
  ink: string;
  rgb: string;
  brightRgb: string;
  primaryHex: number;
  brightHex: number;
  emissiveHex: number;
}

export interface SmoothnessProfile {
  id: SmoothnessPresetId;
  label: string;
  shipLambda: number;
  camLambda: number;
  rollLambda: number;
  camRollFactor: number;
  dtAlpha: number;
}

export const PALETTE_STORAGE_KEY = 'asteroid_tilt_run_palette_v1';
export const SMOOTHNESS_STORAGE_KEY = 'asteroid_tilt_run_smoothness_v1';

export const ACCENT_PALETTES: readonly AccentPalette[] = [
  {
    id: 'amber',
    name: 'Solar Amber',
    primary: '#ee7c34',
    hover: '#f79554',
    soft: '#f4ae74',
    bright: '#ffd78c',
    ink: '#090d16',
    rgb: '238, 124, 52',
    brightRgb: '255, 215, 140',
    primaryHex: 0xee7c34,
    brightHex: 0xffc670,
    emissiveHex: 0x3b1200,
  },
  {
    id: 'cobalt',
    name: 'Ion Cobalt',
    primary: '#4da3ff',
    hover: '#73b8ff',
    soft: '#94c9ff',
    bright: '#d2e8ff',
    ink: '#060c18',
    rgb: '77, 163, 255',
    brightRgb: '210, 232, 255',
    primaryHex: 0x4da3ff,
    brightHex: 0xa2d2ff,
    emissiveHex: 0x092447,
  },
  {
    id: 'emerald',
    name: 'Emerald Pulse',
    primary: '#2fe09a',
    hover: '#59ebb1',
    soft: '#82f2c5',
    bright: '#c8fce7',
    ink: '#04130e',
    rgb: '47, 224, 154',
    brightRgb: '200, 252, 231',
    primaryHex: 0x2fe09a,
    brightHex: 0x90f7cf,
    emissiveHex: 0x073826,
  },
  {
    id: 'rose',
    name: 'Nova Rose',
    primary: '#ff5c93',
    hover: '#ff7fa9',
    soft: '#ffa1c0',
    bright: '#ffd6e4',
    ink: '#13050b',
    rgb: '255, 92, 147',
    brightRgb: '255, 214, 228',
    primaryHex: 0xff5c93,
    brightHex: 0xffa3c3,
    emissiveHex: 0x470b22,
  },
  {
    id: 'violet',
    name: 'Astral Violet',
    primary: '#b07cff',
    hover: '#c49cff',
    soft: '#d3b6ff',
    bright: '#ece0ff',
    ink: '#0b0616',
    rgb: '176, 124, 255',
    brightRgb: '236, 224, 255',
    primaryHex: 0xb07cff,
    brightHex: 0xdac4ff,
    emissiveHex: 0x2a104f,
  },
  {
    id: 'gold',
    name: 'Helios Gold',
    primary: '#f2c138',
    hover: '#f7d162',
    soft: '#f9de8a',
    bright: '#fff1c2',
    ink: '#110d04',
    rgb: '242, 193, 56',
    brightRgb: '255, 241, 194',
    primaryHex: 0xf2c138,
    brightHex: 0xffe48f,
    emissiveHex: 0x422d04,
  },
] as const;

export const SMOOTHNESS_PROFILES: readonly SmoothnessProfile[] = [
  {
    id: 'crisp',
    label: 'Crisp',
    shipLambda: 11.4,
    camLambda: 9.8,
    rollLambda: 12.2,
    camRollFactor: 0.08,
    dtAlpha: 0.48,
  },
  {
    id: 'smooth',
    label: 'Smooth',
    shipLambda: 7.4,
    camLambda: 6.2,
    rollLambda: 8.6,
    camRollFactor: 0.13,
    dtAlpha: 0.28,
  },
  {
    id: 'silk',
    label: 'Silk',
    shipLambda: 5.0,
    camLambda: 4.5,
    rollLambda: 6.2,
    camRollFactor: 0.17,
    dtAlpha: 0.19,
  },
] as const;

export function getPaletteById(id: AccentPaletteId): AccentPalette {
  return ACCENT_PALETTES.find((p) => p.id === id) ?? ACCENT_PALETTES[0];
}

export function getNextPaletteId(current: AccentPaletteId): AccentPaletteId {
  const idx = ACCENT_PALETTES.findIndex((p) => p.id === current);
  return ACCENT_PALETTES[(idx + 1) % ACCENT_PALETTES.length].id;
}

export function getSmoothnessProfile(id: SmoothnessPresetId): SmoothnessProfile {
  return SMOOTHNESS_PROFILES.find((s) => s.id === id) ?? SMOOTHNESS_PROFILES[1];
}

export function getNextSmoothnessId(current: SmoothnessPresetId): SmoothnessPresetId {
  const idx = SMOOTHNESS_PROFILES.findIndex((s) => s.id === current);
  return SMOOTHNESS_PROFILES[(idx + 1) % SMOOTHNESS_PROFILES.length].id;
}

export function applyPaletteToDocument(palette: AccentPalette): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--accent', palette.primary);
  root.style.setProperty('--accent-hover', palette.hover);
  root.style.setProperty('--accent-soft', palette.soft);
  root.style.setProperty('--accent-bright', palette.bright);
  root.style.setProperty('--accent-ink', palette.ink);
  root.style.setProperty('--accent-rgb', palette.rgb);
  root.style.setProperty('--accent-bright-rgb', palette.brightRgb);
  root.dataset.palette = palette.id;
}

export function loadSavedPaletteId(storage?: Pick<Storage, 'getItem'>): AccentPaletteId {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(PALETTE_STORAGE_KEY);
    const match = ACCENT_PALETTES.find((p) => p.id === raw);
    return match ? match.id : 'amber';
  } catch {
    return 'amber';
  }
}

export function savePaletteId(id: AccentPaletteId, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(PALETTE_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function loadSavedSmoothnessId(storage?: Pick<Storage, 'getItem'>): SmoothnessPresetId {
  try {
    const store = storage ?? window.localStorage;
    const raw = store.getItem(SMOOTHNESS_STORAGE_KEY);
    const match = SMOOTHNESS_PROFILES.find((s) => s.id === raw);
    return match ? match.id : 'smooth';
  } catch {
    return 'smooth';
  }
}

export function saveSmoothnessId(id: SmoothnessPresetId, storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? window.localStorage;
    store.setItem(SMOOTHNESS_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
