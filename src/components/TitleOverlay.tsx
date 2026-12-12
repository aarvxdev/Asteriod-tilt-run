import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Compass, Palette, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import {
  ACCENT_PALETTES,
  getPaletteById,
  getSmoothnessProfile,
} from '../game/themes';
import type { AccentPaletteId, SmoothnessPresetId, TiltStatus } from '../game/types';

const PROFILE_URL = 'https://aarvx-visionary-lab.lovable.app/';

interface TitleOverlayProps {
  bestScore: number;
  tiltStatus: TiltStatus;
  muted: boolean;
  paletteId: AccentPaletteId;
  smoothnessId: SmoothnessPresetId;
  onStart: () => void;
  onRequestTilt: () => void;
  onToggleMute: () => void;
  onSelectPalette: (id: AccentPaletteId) => void;
  onCycleSmoothness: () => void;
}

export function TitleOverlay({
  bestScore,
  tiltStatus,
  muted,
  paletteId,
  smoothnessId,
  onStart,
  onRequestTilt,
  onToggleMute,
  onSelectPalette,
  onCycleSmoothness,
}: TitleOverlayProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const activePalette = getPaletteById(paletteId);
  const activeSmoothness = getSmoothnessProfile(smoothnessId);

  useEffect(() => {
    if (!paletteOpen) return;
    const handlePointerDown = (ev: MouseEvent | TouchEvent) => {
      if (pickerRef.current && ev.target instanceof Node && !pickerRef.current.contains(ev.target)) {
        setPaletteOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [paletteOpen]);

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none select-none"
      style={{
        background:
          'linear-gradient(100deg, rgba(4, 7, 16, 0.82) 0%, rgba(4, 7, 16, 0.46) 42%, rgba(4, 7, 16, 0.04) 74%), linear-gradient(0deg, rgba(4, 7, 16, 0.72) 0%, rgba(4, 7, 16, 0) 22%)',
      }}
    >
      {/* Top quiet utility strip: Palette selector, Steering smoothness cycle, Mute */}
      <div className="flex items-start justify-end gap-2 p-4 sm:p-6">
        <div ref={pickerRef} className="relative pointer-events-auto">
          <button
            type="button"
            data-ui-control="true"
            data-palette-toggle="true"
            aria-expanded={paletteOpen}
            aria-haspopup="menu"
            aria-label={`Change accent palette, current ${activePalette.name}`}
            onClick={(e) => {
              e.currentTarget.blur();
              setPaletteOpen((prev) => !prev);
            }}
            className="ui-btn-smooth flex h-10 items-center gap-2 border border-[#f4ede2]/22 bg-[#080d1b]/86 px-3 text-xs font-semibold tracking-[0.06em] text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Palette className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
            <span
              className="h-2.5 w-2.5 shrink-0 border border-white/40"
              style={{ backgroundColor: activePalette.primary }}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{activePalette.name}</span>
          </button>

          {paletteOpen && (
            <div
              role="menu"
              aria-label="Accent color palettes"
              data-ui-control="true"
              className="ui-pop-enter absolute right-0 mt-2 w-48 border border-[#f4ede2]/22 bg-[#070c1a]/96 p-1.5 shadow-2xl"
            >
              {ACCENT_PALETTES.map((palette) => {
                const selected = palette.id === paletteId;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    data-ui-control="true"
                    data-palette-option={palette.id}
                    onClick={() => {
                      onSelectPalette(palette.id);
                      setPaletteOpen(false);
                    }}
                    className={`ui-btn-smooth flex w-full items-center justify-between px-2.5 py-2 text-left text-xs font-medium tracking-[0.03em] cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-[#f4ede2]/12 text-[#fffaf2]'
                        : 'text-[#e5dccf]/82 hover:bg-[#f4ede2]/8 hover:text-[#fffaf2]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className="h-3.5 w-3.5 shrink-0 border border-white/35"
                        style={{ backgroundColor: palette.primary }}
                        aria-hidden="true"
                      />
                      <span>{palette.name}</span>
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 text-[var(--accent-bright)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          data-ui-control="true"
          data-smoothness-toggle="true"
          aria-label={`Steering smoothness: ${activeSmoothness.label}. Click to cycle.`}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleSmoothness();
          }}
          className="pointer-events-auto ui-btn-smooth flex h-10 items-center gap-2 border border-[#f4ede2]/22 bg-[#080d1b]/86 px-3 text-xs font-semibold tracking-[0.06em] text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-soft)] shrink-0" />
          <span className="text-[#e5dccf]/68 hidden md:inline">Glide:</span>
          <span>{activeSmoothness.label}</span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          data-ui-control="true"
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="pointer-events-auto ui-btn-smooth flex h-10 w-10 items-center justify-center border border-[#f4ede2]/22 bg-[#080d1b]/86 text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>

      {/* Main title lockup anchored in left/lower-left negative space */}
      <div className="flex flex-1 items-end md:items-center px-6 pb-8 sm:px-12 md:px-16 md:pb-6">
        <div className="ui-enter w-full max-w-[440px]">
          <h1 className="sr-only">Asteroid Tilt Run</h1>
          <svg
            viewBox="0 0 430 176"
            className="w-full max-w-[340px] sm:max-w-[420px] h-auto overflow-visible"
            role="img"
            aria-label="Asteroid Tilt Run"
          >
            {/* Geometric aerospace horizon emblem */}
            <path
              d="M2 24 L26 6 L112 6"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.5"
              className="ui-accent-svg"
            />
            <polygon points="122,6 128,1 134,6 128,11" fill="#36ecff" />
            <line
              x1="144"
              y1="6"
              x2="238"
              y2="6"
              stroke="#f4ede2"
              strokeOpacity="0.28"
              strokeWidth="1.25"
            />

            {/* Primary title wordmark */}
            <text
              x="0"
              y="84"
              fill="#f7f0e6"
              stroke="#050811"
              strokeWidth="8"
              paintOrder="stroke fill"
              fontFamily="'DIN Condensed','Bahnschrift','Arial Narrow','Trebuchet MS',sans-serif"
              fontSize="74"
              fontWeight="800"
              letterSpacing="4"
            >
              ASTEROID
            </text>

            {/* Secondary lockup row */}
            <text
              x="2"
              y="148"
              fill="var(--accent)"
              stroke="#050811"
              strokeWidth="7"
              paintOrder="stroke fill"
              fontFamily="'DIN Condensed','Bahnschrift','Arial Narrow','Trebuchet MS',sans-serif"
              fontSize="60"
              fontWeight="800"
              letterSpacing="7"
              className="ui-accent-svg"
            >
              TILT
            </text>
            <polygon
              points="154,126 164,116 174,126 164,136"
              fill="none"
              stroke="#36ecff"
              strokeWidth="2.5"
            />
            <polygon points="160,126 164,122 168,126 164,130" fill="#36ecff" />
            <text
              x="188"
              y="148"
              fill="#f7f0e6"
              stroke="#050811"
              strokeWidth="7"
              paintOrder="stroke fill"
              fontFamily="'DIN Condensed','Bahnschrift','Arial Narrow','Trebuchet MS',sans-serif"
              fontSize="60"
              fontWeight="800"
              letterSpacing="7"
            >
              RUN
            </text>

            {/* Subtle structural baseline rule */}
            <rect x="2" y="164" width="84" height="3" fill="var(--accent)" className="ui-accent-svg" />
            <rect x="92" y="164" width="218" height="1.5" fill="#f4ede2" fillOpacity="0.26" />
          </svg>

          {/* Creator attribution directly beneath wordmark */}
          <p className="mt-2.5 text-sm font-medium tracking-[0.04em] text-[#efe7db]/86 font-hud-num">
            by{' '}
            <a
              href={PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-ui-control="true"
              className="pointer-events-auto inline-flex items-center gap-1 font-semibold text-[var(--accent-bright)] underline decoration-[var(--accent)]/60 underline-offset-4 transition-colors duration-200 hover:text-white hover:decoration-[var(--accent-bright)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Aarav Sureka
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </p>

          {bestScore > 0 && (
            <div className="mt-4 flex items-baseline gap-2.5 text-[#f4ede2]/82">
              <span className="text-xs font-semibold tracking-[0.12em] text-[var(--accent-soft)]">
                Best Score
              </span>
              <span className="font-display font-hud-num text-2xl font-bold text-[#f7f0e6]">
                {bestScore.toLocaleString()}
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-start="true"
              data-ui-control="true"
              onClick={onStart}
              className="pointer-events-auto ui-btn-smooth hud-chamfer-btn bg-[var(--accent)] px-9 py-3.5 text-sm sm:text-base font-extrabold tracking-[0.12em] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36ecff]"
              style={{
                boxShadow: '0 8px 28px rgba(var(--accent-rgb), 0.34)',
              }}
            >
              Launch Run
            </button>

            {tiltStatus === 'prompt' && (
              <button
                type="button"
                data-ui-control="true"
                onClick={onRequestTilt}
                className="pointer-events-auto ui-btn-smooth hud-chamfer-btn flex items-center gap-2 border border-[#36ecff]/60 bg-[#071322]/90 px-5 py-3.5 text-xs sm:text-sm font-bold tracking-[0.08em] text-[#9bf6ff] hover:bg-[#0d2238] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Compass className="h-4 w-4 text-[#36ecff]" />
                Enable Tilt
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom safe-margin strip: concise controls left, credits & profile link right */}
      <footer className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between px-6 pb-4 sm:px-12 md:px-16 sm:pb-5 text-xs tracking-[0.03em] text-[#e9e0d2]/76 font-hud-num">
        <div className="truncate">
          <span className="hidden md:inline">
            WASD / Arrows / Mouse steer · Space boost · E EMP pulse · Q / double-tap roll · Esc pause
          </span>
          <span className="hidden sm:inline md:hidden">
            WASD / Mouse steer · Space boost · E EMP · Q roll
          </span>
          <span className="sm:hidden">
            Tilt or drag to steer · Hold Boost · Tap EMP &amp; Roll
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#efe7db]/82 shrink-0">
          <span className="text-[#e5dccf]/60">Credits:</span>
          <span>Google AI Studio</span>
          <span aria-hidden="true" className="text-[#e5dccf]/38">·</span>
          <span>Aarav Sureka</span>
          <span aria-hidden="true" className="text-[#e5dccf]/38">·</span>
          <a
            href={PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-ui-control="true"
            className="pointer-events-auto inline-flex items-center gap-0.5 font-semibold text-[var(--accent-soft)] hover:text-[var(--accent-bright)] underline decoration-[var(--accent)]/45 underline-offset-4 transition-colors duration-200 whitespace-nowrap"
          >
            Profile
            <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </div>
  );
}
