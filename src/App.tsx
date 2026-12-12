import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud, type GameHudHandle } from './components/GameHud';
import { StatusModals } from './components/StatusModals';
import { TitleOverlay } from './components/TitleOverlay';
import { Canvas2DTiltEngine } from './game/canvas2dEngine';
import {
  AsteroidTiltEngine,
  probeWebGL2,
  type EngineCallbacks,
  type GameEngineHandle,
} from './game/engine';
import {
  applyPaletteToDocument,
  getNextSmoothnessId,
  getPaletteById,
  loadSavedPaletteId,
  loadSavedSmoothnessId,
  savePaletteId,
  saveSmoothnessId,
} from './game/themes';
import type {
  AccentPaletteId,
  EvaluationStatus,
  FlightEvaluation,
  GameState,
  NearMissToast,
  PhaseBanner,
  RunSummary,
  SmoothnessPresetId,
  TiltStatus,
} from './game/types';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngineHandle | null>(null);
  const hudRef = useRef<GameHudHandle>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const nearTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const [gameState, setGameState] = useState<GameState>('title');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [bestScore, setBestScore] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paletteId, setPaletteId] = useState<AccentPaletteId>(() => loadSavedPaletteId());
  const [smoothnessId, setSmoothnessId] = useState<SmoothnessPresetId>(() => loadSavedSmoothnessId());
  const [tiltStatus, setTiltStatus] = useState<TiltStatus>('unknown');
  const [showControlHint, setShowControlHint] = useState(false);
  const [nearMissToast, setNearMissToast] = useState<NearMissToast | null>(null);
  const [phaseBanner, setPhaseBanner] = useState<PhaseBanner | null>(null);
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationStatus>({ state: 'idle' });

  const paletteIdRef = useRef(paletteId);
  paletteIdRef.current = paletteId;
  const smoothnessIdRef = useRef(smoothnessId);
  smoothnessIdRef.current = smoothnessId;

  useEffect(() => {
    applyPaletteToDocument(getPaletteById(paletteId));
    savePaletteId(paletteId);
    engineRef.current?.setPalette(paletteId);
  }, [paletteId]);

  useEffect(() => {
    saveSmoothnessId(smoothnessId);
    engineRef.current?.setSmoothness(smoothnessId);
  }, [smoothnessId]);

  const handleSelectPalette = useCallback((next: AccentPaletteId) => {
    setPaletteId(next);
  }, []);

  const handleSelectSmoothness = useCallback((next: SmoothnessPresetId) => {
    setSmoothnessId(next);
  }, []);

  const handleCycleSmoothness = useCallback(() => {
    setSmoothnessId((prev) => getNextSmoothnessId(prev));
  }, []);

  const evaluateRun = useCallback(async (summary: RunSummary) => {
    evalAbortRef.current?.abort();
    const controller = new AbortController();
    evalAbortRef.current = controller;
    setEvaluation({ state: 'loading' });

    try {
      const response = await fetch('/api/evaluate-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(summary),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as
        | FlightEvaluation
        | { error?: string }
        | null;

      if (controller.signal.aborted) return;

      if (!response.ok || !body || !('pilotStyle' in body)) {
        const msg =
          body && 'error' in body && typeof body.error === 'string'
            ? body.error
            : 'Flight rating unavailable.';
        setEvaluation({ state: 'error', message: msg });
        return;
      }

      setEvaluation({ state: 'ready', data: body });
    } catch {
      if (controller.signal.aborted) return;
      setEvaluation({ state: 'error', message: 'Unable to reach flight evaluation service.' });
    }
  }, []);

  const evaluateRunRef = useRef(evaluateRun);
  evaluateRunRef.current = evaluateRun;

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let unmounted = false;

    const mountFallback = (autoLaunch: boolean) => {
      if (unmounted) return;
      engineRef.current?.dispose();
      engineRef.current = null;
      mountEl.replaceChildren();
      try {
        const fallback = new Canvas2DTiltEngine(mountEl, callbacks);
        fallback.setPalette(paletteIdRef.current);
        fallback.setSmoothness(smoothnessIdRef.current);
        engineRef.current = fallback;
        setRenderError(null);
        if (autoLaunch) fallback.startRun(false);
      } catch {
        setRenderError('Graphics rendering is disabled in this browser context. Enable hardware acceleration or WebGL to play.');
      }
    };

    const callbacks: EngineCallbacks = {
      onStateChange: (next) => {
        setGameState(next);
        if (next === 'playing' || next === 'title') {
          evalAbortRef.current?.abort();
          setEvaluation({ state: 'idle' });
        }
      },
      onHudFrame: (hud) => {
        hudRef.current?.update(hud);
      },
      onBestScoreChange: (best) => setBestScore(best),
      onNearMiss: (toast) => {
        setNearMissToast(toast);
        if (nearTimerRef.current !== null) window.clearTimeout(nearTimerRef.current);
        nearTimerRef.current = window.setTimeout(() => setNearMissToast(null), 1050);
      },
      onPhaseBanner: (banner) => {
        setPhaseBanner(banner);
        if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = window.setTimeout(() => setPhaseBanner(null), 2600);
      },
      onRunOver: (summary) => {
        setRunSummary(summary);
        void evaluateRunRef.current(summary);
      },
      onTiltStatusChange: (status) => setTiltStatus(status),
      onControlHintChange: (visible) => setShowControlHint(visible),
      onMuteChange: (isMuted) => setMuted(isMuted),
      onContextLost: () => {
        const wasPlaying = document.body.dataset.state === 'playing';
        mountFallback(wasPlaying);
      },
    };

    const params = new URLSearchParams(window.location.search);
    const shouldAutostart = params.get('autostart') === '1';

    if (probeWebGL2().available) {
      try {
        const engine = new AsteroidTiltEngine(mountEl, callbacks);
        engine.setPalette(paletteIdRef.current);
        engine.setSmoothness(smoothnessIdRef.current);
        engineRef.current = engine;
        setRenderError(null);
        if (shouldAutostart) {
          engine.startRun(false);
        }
      } catch {
        mountFallback(shouldAutostart);
      }
    } else {
      mountFallback(shouldAutostart);
    }

    return () => {
      unmounted = true;
      evalAbortRef.current?.abort();
      if (nearTimerRef.current !== null) window.clearTimeout(nearTimerRef.current);
      if (bannerTimerRef.current !== null) window.clearTimeout(bannerTimerRef.current);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#050811]">
      {/* Isolated rendering canvas container — never re-rendered by HUD state changes */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {renderError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#050811] p-6 text-center">
          <div
            className="ui-modal-enter hud-chamfer-card max-w-sm border bg-[#080e1e] p-7"
            style={{ borderColor: 'rgba(var(--accent-rgb), 0.45)' }}
          >
            <h1 className="font-display text-3xl font-extrabold tracking-[0.12em] text-[#f7f0e6]">
              Renderer Unavailable
            </h1>
            <p className="mt-3 text-sm text-[#e5dccf]/78">{renderError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ui-btn-smooth hud-chamfer-btn mt-6 bg-[var(--accent)] px-7 py-2.5 text-xs font-extrabold tracking-[0.12em] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Reload
            </button>
          </div>
        </div>
      )}

      {!renderError && gameState === 'title' && (
        <TitleOverlay
          bestScore={bestScore}
          tiltStatus={tiltStatus}
          muted={muted}
          paletteId={paletteId}
          smoothnessId={smoothnessId}
          onStart={() => engineRef.current?.startRun()}
          onRequestTilt={() => {
            void engineRef.current?.requestTiltPermission();
          }}
          onToggleMute={() => {
            engineRef.current?.toggleMute();
          }}
          onSelectPalette={handleSelectPalette}
          onCycleSmoothness={handleCycleSmoothness}
        />
      )}

      <GameHud
        ref={hudRef}
        visible={gameState === 'playing' || gameState === 'paused'}
        isPaused={gameState === 'paused'}
        muted={muted}
        tiltStatus={tiltStatus}
        showControlHint={showControlHint}
        nearMissToast={nearMissToast}
        phaseBanner={phaseBanner}
        onTogglePause={() => engineRef.current?.togglePause()}
        onToggleMute={() => {
          engineRef.current?.toggleMute();
        }}
        onRecalibrateTilt={() => engineRef.current?.recalibrateTilt()}
        onBoostStart={() => engineRef.current?.setTouchBoost(true)}
        onBoostEnd={() => engineRef.current?.setTouchBoost(false)}
        onTriggerEmp={() => {
          engineRef.current?.triggerEmpPulse();
        }}
        onTriggerRoll={() => {
          engineRef.current?.triggerBarrelRoll();
        }}
        onDismissHint={() => setShowControlHint(false)}
      />

      <StatusModals
        gameState={gameState}
        summary={runSummary}
        evaluation={evaluation}
        paletteId={paletteId}
        smoothnessId={smoothnessId}
        onSelectPalette={handleSelectPalette}
        onSelectSmoothness={handleSelectSmoothness}
        onResume={() => engineRef.current?.togglePause()}
        onRestart={() => engineRef.current?.startRun()}
        onReturnTitle={() => engineRef.current?.returnToTitle()}
        onRetryEvaluation={() => {
          if (runSummary) void evaluateRun(runSummary);
        }}
      />
    </main>
  );
}
