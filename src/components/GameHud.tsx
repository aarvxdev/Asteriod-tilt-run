import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Compass, Pause, Repeat2, Volume2, VolumeX, Zap } from 'lucide-react';
import type { HudSnapshot, NearMissToast, PhaseBanner, TiltStatus } from '../game/types';

export interface GameHudHandle {
  update: (hud: HudSnapshot) => void;
}

interface GameHudProps {
  visible: boolean;
  isPaused: boolean;
  muted: boolean;
  tiltStatus: TiltStatus;
  showControlHint: boolean;
  nearMissToast: NearMissToast | null;
  phaseBanner: PhaseBanner | null;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onRecalibrateTilt: () => void;
  onBoostStart: () => void;
  onBoostEnd: () => void;
  onTriggerEmp: () => void;
  onTriggerRoll: () => void;
  onDismissHint: () => void;
}

export const GameHud = forwardRef<GameHudHandle, GameHudProps>(function GameHud(
  {
    visible,
    isPaused,
    muted,
    tiltStatus,
    showControlHint,
    nearMissToast,
    phaseBanner,
    onTogglePause,
    onToggleMute,
    onRecalibrateTilt,
    onBoostStart,
    onBoostEnd,
    onTriggerEmp,
    onTriggerRoll,
    onDismissHint,
  },
  ref,
) {
  const scoreEl = useRef<HTMLDivElement>(null);
  const distEl = useRef<HTMLSpanElement>(null);
  const phaseEl = useRef<HTMLSpanElement>(null);
  const chainEl = useRef<HTMLSpanElement>(null);
  const overdriveEl = useRef<HTMLDivElement>(null);
  const speedEl = useRef<HTMLDivElement>(null);
  const shieldValEl = useRef<HTMLSpanElement>(null);
  const shieldFillEl = useRef<HTMLDivElement>(null);
  const shieldGhostEl = useRef<HTMLDivElement>(null);
  const boostFillEl = useRef<HTMLDivElement>(null);
  const empFillEl = useRef<HTMLDivElement>(null);
  const empLabelEl = useRef<HTMLSpanElement>(null);
  const empBtnEl = useRef<HTMLButtonElement>(null);
  const rollBtnEl = useRef<HTMLButtonElement>(null);
  const nearFlashEl = useRef<HTMLDivElement>(null);
  const pickupFlashEl = useRef<HTMLDivElement>(null);
  const damageFlashEl = useRef<HTMLDivElement>(null);
  const empFlashEl = useRef<HTMLDivElement>(null);
  const lowShieldEl = useRef<HTMLDivElement>(null);

  const lastScore = useRef(-1);
  const lastDist = useRef(-1);
  const lastSpeed = useRef(-1);
  const lastShield = useRef(-1);
  const lastPhase = useRef(-1);
  const lastChain = useRef(-1);
  const lastEmpReady = useRef<boolean | null>(null);
  const lastEmpPct = useRef(-1);
  const lastOverdriveTenth = useRef(-1);
  const lastRollReady = useRef<boolean | null>(null);

  if (!visible) {
    lastScore.current = -1;
    lastDist.current = -1;
    lastSpeed.current = -1;
    lastShield.current = -1;
    lastPhase.current = -1;
    lastChain.current = -1;
    lastEmpReady.current = null;
    lastEmpPct.current = -1;
    lastOverdriveTenth.current = -1;
    lastRollReady.current = null;
  }

  useImperativeHandle(ref, () => ({
    update(hud: HudSnapshot) {
      if (scoreEl.current && hud.score !== lastScore.current) {
        lastScore.current = hud.score;
        scoreEl.current.textContent = hud.score.toLocaleString();
      }
      if (distEl.current && hud.distance !== lastDist.current) {
        lastDist.current = hud.distance;
        distEl.current.textContent = `${hud.distance.toLocaleString()}m`;
      }
      if (phaseEl.current && hud.phase !== lastPhase.current) {
        lastPhase.current = hud.phase;
        phaseEl.current.textContent = `Phase ${hud.phase} · ${hud.phaseName}`;
      }
      if (chainEl.current && hud.nearMissChain !== lastChain.current) {
        lastChain.current = hud.nearMissChain;
        if (hud.nearMissChain > 1) {
          chainEl.current.textContent = `×${hud.nearMissChain}`;
          chainEl.current.style.opacity = '1';
        } else {
          chainEl.current.style.opacity = '0';
        }
      }
      const odTenth = Math.ceil(hud.overdriveLeft * 10);
      if (overdriveEl.current && odTenth !== lastOverdriveTenth.current) {
        lastOverdriveTenth.current = odTenth;
        if (odTenth > 0) {
          overdriveEl.current.textContent = `2× Overdrive · Magnet · ${(odTenth / 10).toFixed(1)}s`;
          overdriveEl.current.style.opacity = '1';
          overdriveEl.current.style.transform = 'translate3d(0, 0, 0)';
        } else {
          overdriveEl.current.style.opacity = '0';
          overdriveEl.current.style.transform = 'translate3d(0, -4px, 0)';
        }
      }
      if (speedEl.current && hud.speed !== lastSpeed.current) {
        lastSpeed.current = hud.speed;
        speedEl.current.textContent = String(hud.speed);
      }
      if (shieldValEl.current && hud.shield !== lastShield.current) {
        lastShield.current = hud.shield;
        shieldValEl.current.textContent = `${hud.shield}%`;
      }
      if (shieldFillEl.current) {
        shieldFillEl.current.style.transform = `scaleX(${Math.max(0, Math.min(1, hud.shield / 100))})`;
        shieldFillEl.current.style.backgroundColor = hud.lowShield ? '#ff5c38' : '#2fedff';
      }
      if (shieldGhostEl.current) {
        shieldGhostEl.current.style.transform = `scaleX(${Math.max(0, Math.min(1, hud.shieldGhost / 100))})`;
      }
      if (boostFillEl.current) {
        boostFillEl.current.style.transform = `scaleX(${Math.max(0, Math.min(1, hud.boost / 100))})`;
        boostFillEl.current.style.backgroundColor = hud.boosting ? 'var(--accent-bright)' : 'var(--accent)';
      }
      if (empFillEl.current) {
        empFillEl.current.style.transform = `scaleX(${Math.max(0, Math.min(1, hud.empCharge / 100))})`;
        empFillEl.current.style.backgroundColor = hud.empReady ? 'var(--accent-bright)' : 'var(--accent-soft)';
      }
      if (empLabelEl.current && (hud.empReady !== lastEmpReady.current || hud.empCharge !== lastEmpPct.current)) {
        lastEmpPct.current = hud.empCharge;
        empLabelEl.current.textContent = hud.empReady ? 'EMP · Ready' : `EMP · ${hud.empCharge}%`;
        empLabelEl.current.style.color = hud.empReady ? 'var(--accent-bright)' : 'rgba(229, 220, 207, 0.72)';
      }
      if (empBtnEl.current && hud.empReady !== lastEmpReady.current) {
        lastEmpReady.current = hud.empReady;
        empBtnEl.current.disabled = !hud.empReady;
        empBtnEl.current.style.opacity = hud.empReady ? '1' : '0.42';
        empBtnEl.current.style.backgroundColor = hud.empReady ? 'var(--accent)' : 'rgba(8, 13, 27, 0.8)';
        empBtnEl.current.style.color = hud.empReady ? 'var(--accent-ink)' : '#e5dccf';
        empBtnEl.current.style.borderColor = hud.empReady ? 'var(--accent-bright)' : 'rgba(244, 237, 226, 0.2)';
        empBtnEl.current.style.boxShadow = hud.empReady ? '0 4px 18px rgba(var(--accent-rgb), 0.42)' : 'none';
      }
      const rollReady = hud.rollCooldownRatio <= 0.01;
      if (rollBtnEl.current && rollReady !== lastRollReady.current) {
        lastRollReady.current = rollReady;
        rollBtnEl.current.disabled = !rollReady;
        rollBtnEl.current.style.opacity = rollReady ? '1' : '0.45';
      }
      if (nearFlashEl.current) {
        nearFlashEl.current.style.opacity = hud.nearMissFlash > 0.01 ? String(hud.nearMissFlash * 0.42) : '0';
      }
      if (pickupFlashEl.current) {
        pickupFlashEl.current.style.opacity = hud.pickupFlash > 0.01 ? String(hud.pickupFlash * 0.36) : '0';
      }
      if (damageFlashEl.current) {
        damageFlashEl.current.style.opacity = hud.damageFlash > 0.01 ? String(hud.damageFlash * 0.58) : '0';
      }
      if (empFlashEl.current) {
        empFlashEl.current.style.opacity = hud.empFlash > 0.01 ? String(hud.empFlash * 0.52) : '0';
      }
      if (lowShieldEl.current) {
        lowShieldEl.current.style.opacity = hud.lowShield ? '0.34' : '0';
      }
    },
  }));

  if (!visible) return null;

  const toastColor =
    nearMissToast?.tone === 'gold'
      ? '#ffdf6e'
      : nearMissToast?.tone === 'cyan'
        ? '#7ff4ff'
        : 'var(--accent-bright)';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Peripheral impact / pickup / near-miss / EMP flashes (never obscure center sightline) */}
      <div
        ref={nearFlashEl}
        className="absolute inset-0 opacity-0"
        style={{ boxShadow: 'inset 0 0 85px 18px rgba(var(--accent-rgb), 0.88)' }}
      />
      <div
        ref={empFlashEl}
        className="absolute inset-0 opacity-0"
        style={{ boxShadow: 'inset 0 0 130px 28px rgba(var(--accent-bright-rgb), 0.92)' }}
      />
      <div
        ref={pickupFlashEl}
        className="absolute inset-0 opacity-0"
        style={{ boxShadow: 'inset 0 0 90px 18px rgba(47, 237, 255, 0.85)' }}
      />
      <div
        ref={damageFlashEl}
        className="absolute inset-0 opacity-0"
        style={{ boxShadow: 'inset 0 0 120px 30px rgba(255, 68, 36, 0.96)' }}
      />
      <div
        ref={lowShieldEl}
        className="absolute inset-0 opacity-0 transition-opacity duration-200"
        style={{ boxShadow: 'inset 0 0 95px 16px rgba(196, 36, 22, 0.88)' }}
      />

      {/* Top row: Score cluster (left) + compact icon utility actions (right) */}
      <div className="absolute top-0 inset-x-0 flex items-start justify-between p-3.5 sm:p-5">
        <div>
          <div
            className="hud-chamfer-tl border border-[#f4ede2]/14 bg-[#060b18]/78 pl-3.5 pr-6 py-2 sm:pl-4 sm:pr-8 sm:py-2.5"
            style={{ borderTopColor: 'var(--accent)' }}
            aria-label="Flight score"
          >
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold tracking-[0.12em] text-[var(--accent-soft)]">
                Score
              </span>
              <span
                ref={chainEl}
                className="text-xs font-extrabold tracking-[0.06em] text-[var(--accent-bright)] opacity-0 transition-opacity duration-150"
              />
            </div>
            <div
              ref={scoreEl}
              className="font-display font-hud-num text-3xl sm:text-5xl font-extrabold leading-none text-[#f8f1e7]"
            >
              0
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] font-medium tracking-[0.04em] text-[#e5dccf]/80 font-hud-num whitespace-nowrap">
              <span ref={distEl}>0m</span>
              <span className="text-[#f4ede2]/30">/</span>
              <span ref={phaseEl} className="text-[var(--accent-soft)]">
                Phase 1 · Outer Drift
              </span>
            </div>
          </div>
          <div
            ref={overdriveEl}
            className="mt-1.5 pl-1 text-xs font-bold tracking-[0.06em] text-[#ffdf6e] font-hud-num opacity-0 transition-all duration-200 whitespace-nowrap"
          />
        </div>

        <div className="flex items-center gap-2">
          {tiltStatus === 'active' && (
            <button
              type="button"
              tabIndex={-1}
              data-ui-control="true"
              aria-label="Recalibrate tilt center"
              onClick={(e) => {
                e.currentTarget.blur();
                onRecalibrateTilt();
              }}
              className="pointer-events-auto ui-btn-smooth flex h-10 w-10 items-center justify-center border border-[#36ecff]/45 bg-[#060b18]/82 text-[#7ff4ff] hover:border-[#36ecff] cursor-pointer"
            >
              <Compass className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            data-ui-control="true"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="pointer-events-auto ui-btn-smooth flex h-10 w-10 items-center justify-center border border-[#f4ede2]/20 bg-[#060b18]/82 text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-ui-control="true"
            aria-label="Pause game"
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            className="pointer-events-auto ui-btn-smooth flex h-10 w-10 items-center justify-center border border-[#f4ede2]/20 bg-[#060b18]/82 text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Transient phase escalation banner near upper edge */}
      {phaseBanner && (
        <div
          key={phaseBanner.id}
          className="ui-toast-enter absolute top-16 sm:top-6 left-1/2 text-center px-5 py-2 border-y bg-[#070c1a]/88 whitespace-nowrap"
          style={{ borderColor: 'rgba(var(--accent-rgb), 0.78)' }}
        >
          <div className="font-display font-hud-num text-lg sm:text-xl font-extrabold tracking-[0.14em] text-[#f9f2e8]">
            Phase {String(phaseBanner.phase).padStart(2, '0')} · {phaseBanner.name}
          </div>
          {phaseBanner.unlockNotice && (
            <div className="text-[11px] font-medium tracking-[0.04em] text-[var(--accent-soft)]">
              {phaseBanner.unlockNotice}
            </div>
          )}
        </div>
      )}

      {/* Transient near-miss / EMP clear / Overdrive cue above center lane */}
      {nearMissToast && (
        <div
          key={nearMissToast.id}
          className="ui-toast-enter absolute top-[23%] left-1/2 text-center whitespace-nowrap"
        >
          <div
            className="font-display font-hud-num text-2xl sm:text-3xl font-extrabold tracking-[0.1em]"
            style={{ color: toastColor }}
          >
            {nearMissToast.label
              ? nearMissToast.label
              : `+${nearMissToast.points} Near Miss${nearMissToast.chain > 1 ? ` ×${nearMissToast.chain}` : ''}`}
          </div>
        </div>
      )}

      {/* Bottom row: Shield + Boost + EMP meters (left) and Ability triggers + Speed readout (right) */}
      <div className="absolute bottom-0 inset-x-0 flex items-end justify-between p-3.5 sm:p-5">
        <div
          className="hud-chamfer-bl border border-[#f4ede2]/14 bg-[#060b18]/78 pl-3 pr-5 py-2.5 sm:pl-4 sm:pr-7 w-[184px] sm:w-[254px]"
          style={{ borderTopColor: 'rgba(54, 236, 255, 0.78)' }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                <polygon
                  points="12,1.5 21,6.8 21,17.2 12,22.5 3,17.2 3,6.8"
                  fill="#061822"
                  stroke="#040812"
                  strokeWidth="2"
                />
                <polygon
                  points="12,2.5 20,7.2 20,16.8 12,21.5 4,16.8 4,7.2"
                  fill="none"
                  stroke="#36ecff"
                  strokeWidth="1.5"
                />
                <polygon points="12,5.6 16.6,12 12,18.4 7.4,12" fill="#2fedff" />
                <polygon points="12,5.6 14.3,12 12,11 9.7,12" fill="#c7fdff" />
              </svg>
              <span className="text-[11px] font-semibold tracking-[0.1em] text-[#8ef7ff]">
                Shield
              </span>
            </div>
            <span
              ref={shieldValEl}
              className="font-display font-hud-num text-base sm:text-lg font-bold text-[#f4ede2]"
            >
              100%
            </span>
          </div>

          <div className="relative mt-1.5 h-2.5 w-full overflow-hidden bg-[#f4ede2]/12">
            <div
              ref={shieldGhostEl}
              className="ui-meter-smooth absolute inset-0 origin-left opacity-75"
              style={{ transform: 'scaleX(1)', backgroundColor: 'var(--accent-soft)' }}
            />
            <div
              ref={shieldFillEl}
              className="ui-meter-smooth absolute inset-0 origin-left bg-[#2fedff]"
              style={{ transform: 'scaleX(1)' }}
            />
          </div>

          <div className="mt-2 flex items-center gap-2">
            <span className="w-11 text-[10px] font-semibold tracking-[0.06em] text-[var(--accent-soft)]">
              Boost
            </span>
            <div className="relative h-1.5 flex-1 overflow-hidden bg-[#f4ede2]/12">
              <div
                ref={boostFillEl}
                className="ui-meter-smooth absolute inset-0 origin-left"
                style={{ transform: 'scaleX(1)', backgroundColor: 'var(--accent)' }}
              />
            </div>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span
              ref={empLabelEl}
              className="text-[10px] font-semibold tracking-[0.04em] text-[var(--accent-bright)] font-hud-num whitespace-nowrap"
            >
              EMP · Ready
            </span>
            <div className="relative h-1.5 w-20 sm:w-28 overflow-hidden bg-[#f4ede2]/12">
              <div
                ref={empFillEl}
                className="ui-meter-smooth absolute inset-0 origin-left"
                style={{ transform: 'scaleX(1)', backgroundColor: 'var(--accent-bright)' }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            <button
              ref={rollBtnEl}
              type="button"
              tabIndex={-1}
              data-ui-control="true"
              data-ability-roll="true"
              aria-label="Barrel roll dodge (Q)"
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.blur();
                onTriggerRoll();
              }}
              className="pointer-events-auto ui-btn-smooth flex h-9 items-center gap-1.5 border border-[#f4ede2]/24 bg-[#080d1b]/84 px-2.5 text-[11px] font-bold tracking-[0.06em] text-[#f4ede2] hover:border-[var(--accent)] hover:text-[var(--accent-bright)] cursor-pointer disabled:cursor-default whitespace-nowrap shrink-0"
            >
              <Repeat2 className="h-3.5 w-3.5 text-[var(--accent-soft)]" />
              <span>Roll</span>
              <span className="hidden sm:inline text-[10px] opacity-60">Q</span>
            </button>

            <button
              ref={empBtnEl}
              type="button"
              tabIndex={-1}
              data-ui-control="true"
              data-ability-emp="true"
              aria-label="Fire EMP shockwave pulse (E)"
              onClick={(e) => {
                e.stopPropagation();
                e.currentTarget.blur();
                onTriggerEmp();
              }}
              className="pointer-events-auto ui-btn-smooth hud-chamfer-btn flex h-9 items-center gap-1 border px-3.5 text-[11px] font-extrabold tracking-[0.08em] cursor-pointer disabled:cursor-default whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-ink)',
                borderColor: 'var(--accent-bright)',
                boxShadow: '0 4px 18px rgba(var(--accent-rgb), 0.42)',
              }}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>EMP</span>
              <span className="hidden sm:inline text-[10px] opacity-75">E</span>
            </button>
          </div>

          <button
            type="button"
            tabIndex={-1}
            data-ui-control="true"
            aria-label="Hold to boost"
            onTouchStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onBoostStart();
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onBoostEnd();
            }}
            onTouchCancel={onBoostEnd}
            onMouseDown={(e) => {
              e.stopPropagation();
              onBoostStart();
            }}
            onMouseUp={onBoostEnd}
            onMouseLeave={onBoostEnd}
            className="pointer-events-auto sm:hidden ui-btn-smooth hud-chamfer-btn border border-[var(--accent-bright)] bg-[var(--accent)] px-5 py-2.5 text-xs font-extrabold tracking-[0.12em] text-[var(--accent-ink)]"
          >
            Boost
          </button>

          <div
            className="hud-chamfer-br border border-[#f4ede2]/14 bg-[#060b18]/78 pl-6 pr-3.5 py-2 sm:pl-8 sm:pr-4 sm:py-2.5 text-right"
            style={{ borderTopColor: 'var(--accent)' }}
          >
            <div className="text-[11px] font-semibold tracking-[0.12em] text-[var(--accent-soft)]">
              Speed
            </div>
            <div className="flex items-baseline justify-end gap-1">
              <div
                ref={speedEl}
                className="font-display font-hud-num text-3xl sm:text-5xl font-extrabold leading-none text-[#f8f1e7]"
              >
                56
              </div>
              <span className="text-xs font-medium tracking-[0.04em] text-[#e5dccf]/72">
                m/s
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 1-second fallback hint shown when no orientation events arrive */}
      {showControlHint && !isPaused && (
        <button
          type="button"
          data-ui-control="true"
          onClick={onDismissHint}
          className="pointer-events-auto ui-btn-smooth absolute bottom-28 sm:bottom-5 left-1/2 -translate-x-1/2 max-w-[90vw] border border-[#f4ede2]/22 bg-[#060b18]/90 px-4 py-1.5 text-center text-[11px] font-medium tracking-[0.03em] text-[#efe7db]/88 cursor-pointer"
        >
          No tilt signal detected — drag screen, move mouse, or use WASD / Arrows to steer.
        </button>
      )}
    </div>
  );
});
