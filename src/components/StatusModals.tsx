import { Check, RefreshCw, RotateCcw } from 'lucide-react';
import { ACCENT_PALETTES, SMOOTHNESS_PROFILES } from '../game/themes';
import type {
  AccentPaletteId,
  EvaluationStatus,
  GameState,
  RunSummary,
  SmoothnessPresetId,
} from '../game/types';

interface StatusModalsProps {
  gameState: GameState;
  summary: RunSummary | null;
  evaluation: EvaluationStatus;
  paletteId: AccentPaletteId;
  smoothnessId: SmoothnessPresetId;
  onSelectPalette: (id: AccentPaletteId) => void;
  onSelectSmoothness: (id: SmoothnessPresetId) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onRetryEvaluation: () => void;
}

export function StatusModals({
  gameState,
  summary,
  evaluation,
  paletteId,
  smoothnessId,
  onSelectPalette,
  onSelectSmoothness,
  onResume,
  onRestart,
  onReturnTitle,
  onRetryEvaluation,
}: StatusModalsProps) {
  if (gameState === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#040711]/74 p-4 select-none">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-title"
          className="ui-modal-enter hud-chamfer-card w-full max-w-sm border border-[#f4ede2]/20 bg-[#080e1e]/96 p-7 text-center"
        >
          <h2
            id="pause-title"
            className="font-display text-4xl font-extrabold tracking-[0.14em] text-[#f7f0e6]"
          >
            Paused
          </h2>
          <div className="mx-auto mt-2 h-[2px] w-14 bg-[var(--accent)] transition-colors duration-200" />

          {/* Quick mid-run accent palette & steering smoothness settings */}
          <div className="mt-5 space-y-4 border-y border-[#f4ede2]/12 py-4 text-left">
            <div>
              <div className="text-xs font-medium text-[#e5dccf]/72">Accent Palette</div>
              <div className="mt-2 grid grid-cols-6 gap-2">
                {ACCENT_PALETTES.map((palette) => {
                  const selected = palette.id === paletteId;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      data-ui-control="true"
                      aria-label={`Select ${palette.name} palette`}
                      aria-pressed={selected}
                      onClick={() => onSelectPalette(palette.id)}
                      className={`ui-btn-smooth flex h-8 items-center justify-center border cursor-pointer ${
                        selected ? 'border-white scale-105' : 'border-white/25 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: palette.primary }}
                    >
                      {selected && <Check className="h-3.5 w-3.5" style={{ color: palette.ink }} />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-[#e5dccf]/72">Steering Smoothness</div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 bg-[#050914] p-1 border border-[#f4ede2]/12">
                {SMOOTHNESS_PROFILES.map((profile) => {
                  const active = profile.id === smoothnessId;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      data-ui-control="true"
                      aria-pressed={active}
                      onClick={() => onSelectSmoothness(profile.id)}
                      className={`ui-btn-smooth py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'text-[#e5dccf]/74 hover:text-[#f7f0e6]'
                      }`}
                    >
                      {profile.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              data-ui-control="true"
              onClick={onResume}
              className="ui-btn-smooth hud-chamfer-btn w-full bg-[var(--accent)] py-3 text-sm font-extrabold tracking-[0.12em] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Resume
            </button>
            <button
              type="button"
              data-ui-control="true"
              onClick={onRestart}
              className="ui-btn-smooth hud-chamfer-btn w-full border border-[#f4ede2]/24 bg-[#10182d] py-3 text-sm font-bold tracking-[0.1em] text-[#f4ede2] hover:border-[var(--accent)] cursor-pointer"
            >
              Restart Run
            </button>
            <button
              type="button"
              data-ui-control="true"
              onClick={onReturnTitle}
              className="ui-btn-smooth w-full py-2 text-xs font-semibold tracking-[0.08em] text-[#e5dccf]/70 hover:text-[#f7f0e6] cursor-pointer"
            >
              Return to Title
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gameState !== 'gameover' || !summary) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#040711]/78 p-4 select-none overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onRestart();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gameover-title"
        className="ui-modal-enter hud-chamfer-card w-full max-w-md border bg-[#080d1d]/96 p-5 sm:p-7"
        style={{ borderColor: 'rgba(var(--accent-rgb), 0.48)' }}
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2
            id="gameover-title"
            className="font-display text-3xl sm:text-4xl font-extrabold tracking-[0.1em] text-[#f7f0e6]"
          >
            Hull Breached
          </h2>
          {summary.isNewBest && (
            <span className="text-xs font-extrabold tracking-[0.1em] text-[var(--accent-bright)]">
              New Best
            </span>
          )}
        </div>
        <div className="mt-2 h-[2px] w-16 bg-[var(--accent)]" />

        {/* Primary score readouts */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="border border-[#f4ede2]/12 bg-[#0e1528] px-3.5 py-2.5" style={{ borderTopColor: 'var(--accent)' }}>
            <div className="text-[11px] font-semibold tracking-[0.08em] text-[var(--accent-soft)]">
              Score
            </div>
            <div className="font-display font-hud-num text-3xl sm:text-4xl font-extrabold text-[#f8f1e7]">
              {summary.score.toLocaleString()}
            </div>
          </div>
          <div className="border border-[#f4ede2]/12 bg-[#0e1528] px-3.5 py-2.5" style={{ borderTopColor: '#36ecff' }}>
            <div className="text-[11px] font-semibold tracking-[0.08em] text-[#8ef7ff]">
              Best Score
            </div>
            <div className="font-display font-hud-num text-3xl sm:text-4xl font-extrabold text-[#f8f1e7]">
              {summary.bestScore.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Compact run metrics */}
        <div className="mt-3 grid grid-cols-4 gap-2 text-center">
          <div className="bg-[#0c1223] px-1.5 py-2 border border-[#f4ede2]/10">
            <div className="text-[10px] font-medium text-[#e5dccf]/62">Distance</div>
            <div className="font-display font-hud-num text-lg font-bold text-[#f4ede2]">
              {summary.distance.toLocaleString()}m
            </div>
          </div>
          <div className="bg-[#0c1223] px-1.5 py-2 border border-[#f4ede2]/10">
            <div className="text-[10px] font-medium text-[#e5dccf]/62">Grazes</div>
            <div className="font-display font-hud-num text-lg font-bold text-[var(--accent-bright)]">
              {summary.nearMisses}
            </div>
          </div>
          <div className="bg-[#0c1223] px-1.5 py-2 border border-[#f4ede2]/10">
            <div className="text-[10px] font-medium text-[#e5dccf]/62">Cleared</div>
            <div className="font-display font-hud-num text-lg font-bold text-[#ffdf6e]">
              {summary.asteroidsCleared}
            </div>
          </div>
          <div className="bg-[#0c1223] px-1.5 py-2 border border-[#f4ede2]/10">
            <div className="text-[10px] font-medium text-[#e5dccf]/62">Phase</div>
            <div className="font-display font-hud-num text-lg font-bold text-[#f4ede2]">
              {String(summary.phaseReached).padStart(2, '0')}
            </div>
          </div>
        </div>

        {/* Calibrated post-run classification block */}
        <div className="mt-4 border border-[#f4ede2]/14 bg-[#0b1224] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-[0.06em] text-[#96f4ff]">
              Flight Debrief
            </span>
            {evaluation.state === 'ready' && (
              <span className="font-hud-num text-xs font-bold text-[var(--accent-soft)]">
                {evaluation.data.skillRating.tierLabel} · {evaluation.data.skillRating.normalizedPercent}/100
              </span>
            )}
          </div>

          {evaluation.state === 'loading' && (
            <div className="mt-2.5 text-xs text-[#e5dccf]/68">
              Scoring flight profile…
            </div>
          )}

          {evaluation.state === 'error' && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-xs text-[#e5dccf]/70">{evaluation.message}</span>
              <button
                type="button"
                data-ui-control="true"
                onClick={onRetryEvaluation}
                className="ui-btn-smooth shrink-0 flex items-center gap-1 border border-[#f4ede2]/24 px-2.5 py-1 text-xs font-semibold text-[#f4ede2] hover:border-[#36ecff] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            </div>
          )}

          {evaluation.state === 'ready' && (
            <div className="mt-2.5 space-y-2.5">
              <div className="h-1.5 w-full overflow-hidden bg-[#f4ede2]/12">
                <div
                  className="h-full bg-[#36ecff] transition-transform duration-300 origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0.02, Math.min(1, evaluation.data.skillRating.normalizedPercent / 100))})`,
                  }}
                />
              </div>

              <div className="flex items-baseline justify-between gap-2 text-xs">
                <div>
                  <span className="text-[#e5dccf]/58 mr-1.5">Class:</span>
                  <span className="font-bold text-[#f7f0e6]">
                    {evaluation.data.pilotStyle.label}
                  </span>
                </div>
                <span className="font-hud-num text-[11px] text-[#e5dccf]/65">
                  {Math.round(evaluation.data.pilotStyle.confidence * 100)}% conf
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between bg-[#080d1b] px-2.5 py-1.5 border border-[#f4ede2]/10">
                  <span className="text-[#e5dccf]/72">Boost Control</span>
                  <span
                    className={`font-hud-num font-bold ${
                      evaluation.data.highSpeedControl.passed ? 'text-[#5cf2ff]' : 'text-[#e5dccf]/55'
                    }`}
                  >
                    {Math.round(evaluation.data.highSpeedControl.probability * 100)}%
                  </span>
                </div>
                <div className="flex items-center justify-between bg-[#080d1b] px-2.5 py-1.5 border border-[#f4ede2]/10">
                  <span className="text-[#e5dccf]/72">Clean Evasion</span>
                  <span
                    className={`font-hud-num font-bold ${
                      evaluation.data.cleanEvasion.passed ? 'text-[var(--accent-bright)]' : 'text-[#e5dccf]/55'
                    }`}
                  >
                    {Math.round(evaluation.data.cleanEvasion.probability * 100)}%
                  </span>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 text-xs pt-1 border-t border-[#f4ede2]/10">
                <span className="text-[#e5dccf]/58">Next Focus</span>
                <span className="font-semibold text-[var(--accent-soft)]">
                  {evaluation.data.recommendedFocus.label}
                </span>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          data-start="true"
          data-ui-control="true"
          onClick={onRestart}
          className="ui-btn-smooth hud-chamfer-btn mt-5 flex w-full items-center justify-center gap-2 bg-[var(--accent)] py-3.5 text-sm font-extrabold tracking-[0.1em] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36ecff]"
        >
          <RotateCcw className="h-4 w-4" />
          Tap or press Space to retry
        </button>

        <button
          type="button"
          data-ui-control="true"
          onClick={onReturnTitle}
          className="ui-btn-smooth mt-2 w-full py-1.5 text-xs font-semibold tracking-[0.08em] text-[#e5dccf]/68 hover:text-[#f7f0e6] cursor-pointer"
        >
          Title Screen
        </button>
      </div>
    </div>
  );
}
