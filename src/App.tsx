import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  ChevronDown,
  ChevronUp,
  Heart,
  Info,
  LogOut,
  Moon,
  Pause,
  Play,
  Power,
  RotateCcw,
  Shield,
  Sun,
  Terminal,
  Trophy,
  Users,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { JetIcon, TitleLockupSvg } from './components/JetIcon';
import {
  AboutModal,
  DonateModal,
  FeedbackLogsModal,
  NotificationsModal,
  SquadAndAndroidModal,
  StreaksModal,
} from './components/Modals';
import { SoundEngine } from './game/audio';
import { AirSupremacy3DEngine } from './game/engine3d';
import { parseCustomGlbFile } from './game/models3d';
import {
  appendErrorLog,
  appendFeedback,
  loadProfile,
  PersistedProfile,
  recordDailyActivity,
  saveProfile,
} from './game/storage';
import {
  AMMO_STYLES,
  AmmoStyleId,
  FIGHTERS,
  FighterId,
  HudSnapshot,
  ZoneVictorySummary,
} from './game/types';

type AppState =
  | 'LOADING'
  | 'TITLE_MENU'
  | 'PLAYING'
  | 'PAUSED'
  | 'ZONE_VICTORY'
  | 'GAME_OVER'
  | 'SHUTDOWN';
type ActiveModal = 'none' | 'streaks' | 'feedback' | 'donate' | 'squad' | 'notifications' | 'about';

const INITIAL_HUD: HudSnapshot = {
  score: 0,
  stage: 1,
  stageTimer: 30,
  tierLabel: 'Recruit',
  biomeName: 'Scene 1 · Ocean & Coastal Strike',
  zoneIndex: 0,
  zoneProgress: 0,
  lives: 10,
  infiniteLives: false,
  weaponLevel: 1,
  overdriveRemaining: 0,
  bombs: 3,
  dronesCount: 0,
  droneOverclockRemaining: 0,
  bossName: null,
  upcomingBossName: null,
  bossHpRatio: 0,
  warningActive: false,
  fps: 60,
  frameMs: 16.6,
  squadCount: 1,
  quality: 'HD',
  ammoStyle: 'ribbon_orange',
  modelsLoaded: 0,
  modelsTotal: 23,
};

export default function App() {
  const [profile, setProfile] = useState<PersistedProfile>(() =>
    recordDailyActivity(loadProfile())
  );
  const [appState, setAppState] = useState<AppState>('LOADING');
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [zoneVictorySummary, setZoneVictorySummary] = useState<ZoneVictorySummary | null>(null);
  const [runSummary, setRunSummary] = useState<{
    score: number;
    stage: number;
    bosses: number;
  } | null>(null);
  const [aiWingmen, setAiWingmen] = useState<number>(0);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(0);
  const [modelsTotal, setModelsTotal] = useState(23);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AirSupremacy3DEngine | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);

  if (!soundRef.current) {
    soundRef.current = new SoundEngine();
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', profile.darkMode);
  }, [profile.darkMode]);

  useEffect(() => {
    soundRef.current?.setMuted(profile.muted);
    soundRef.current?.setAmbient(profile.focusMode);
  }, [profile.muted, profile.focusMode]);

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      setProfile((prev) => appendErrorLog(prev, 'RUNTIME', ev.message || 'Unknown error'));
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      setProfile((prev) => appendErrorLog(prev, 'PROMISE', String(ev.reason)));
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);

  const updateProfile = useCallback((updater: (prev: PersistedProfile) => PersistedProfile) => {
    setProfile((prev) => {
      const next = updater(prev);
      saveProfile(next);
      return next;
    });
  }, []);

  const handleAchievement = useCallback(
    (id: string) => {
      updateProfile((prev) => {
        if (prev.achievements.includes(id)) return prev;
        return { ...prev, achievements: [...prev.achievements, id] };
      });
    },
    [updateProfile]
  );

  const handleGameOver = useCallback(
    (finalScore: number, stageReached: number, bossesDefeated: number) => {
      setRunSummary({ score: finalScore, stage: stageReached, bosses: bossesDefeated });
      updateProfile((prev) => ({
        ...prev,
        highScore: Math.max(prev.highScore, finalScore),
        maxStage: Math.max(prev.maxStage, stageReached),
        bossesDefeated: prev.bossesDefeated + bossesDefeated,
      }));
      setAppState('GAME_OVER');
    },
    [updateProfile]
  );

  // Initialize persistent Three.js 3D WebGL viewport once (survives UI state transitions)
  useEffect(() => {
    if (appState === 'SHUTDOWN') {
      engineRef.current?.destroy();
      engineRef.current = null;
      return;
    }
    if (!canvasMountRef.current || engineRef.current || !soundRef.current) return;

    const engine = new AirSupremacy3DEngine(
      canvasMountRef.current,
      soundRef.current,
      profile.qualityMode,
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onModelsProgress: (loaded, total) => {
          setModelsLoaded(loaded);
          setModelsTotal(total);
        },
        onZoneCleared: (summary) => {
          setZoneVictorySummary(summary);
          setAppState('ZONE_VICTORY');
        },
        onGameOver: handleGameOver,
        onAchievement: handleAchievement,
        onError: (src, msg) => setProfile((prev) => appendErrorLog(prev, src, msg)),
      }
    );

    engine.configure({
      fighterId: profile.selectedFighter,
      infiniteLives: profile.infiniteLives,
      virtualJoystick: profile.virtualJoystick,
      qualityMode: profile.qualityMode,
      cameraView: profile.cameraView,
      ammoStyle: profile.ammoStyle,
    });
    engine.setAiWingmen(aiWingmen);
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appState === 'SHUTDOWN']);

  // Keep engine synced with Hangar settings without tearing down WebGL context
  useEffect(() => {
    if (!engineRef.current) return;
    engineRef.current.configure({
      fighterId: profile.selectedFighter,
      infiniteLives: profile.infiniteLives,
      virtualJoystick: profile.virtualJoystick,
      qualityMode: profile.qualityMode,
      cameraView: profile.cameraView,
      ammoStyle: profile.ammoStyle,
    });
    engineRef.current.setAiWingmen(aiWingmen);
  }, [
    profile.selectedFighter,
    profile.infiniteLives,
    profile.virtualJoystick,
    profile.qualityMode,
    profile.cameraView,
    profile.ammoStyle,
    aiWingmen,
  ]);

  // Smooth loading splash transition once GLB assets finish (or after 1.4s fallback)
  useEffect(() => {
    if (appState !== 'LOADING') return;
    const minDelay = window.setTimeout(() => {
      setAppState('TITLE_MENU');
    }, modelsLoaded >= modelsTotal ? 750 : 1500);
    return () => window.clearTimeout(minDelay);
  }, [appState, modelsLoaded, modelsTotal]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeModal !== 'none') {
        if (e.code === 'Escape') setActiveModal('none');
        return;
      }
      if (appState === 'TITLE_MENU' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        launchGame();
      } else if (appState === 'TITLE_MENU' && e.code === 'KeyH') {
        setDockCollapsed((v) => !v);
      } else if (appState === 'PLAYING' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        engineRef.current?.setPaused(true);
        setAppState('PAUSED');
      } else if (appState === 'PAUSED' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        engineRef.current?.setPaused(false);
        setAppState('PLAYING');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const launchGame = () => {
    setActiveModal('none');
    setRunSummary(null);
    setZoneVictorySummary(null);
    engineRef.current?.startNewRun();
    setAppState('PLAYING');
  };

  const restartGame = () => {
    setRunSummary(null);
    setZoneVictorySummary(null);
    engineRef.current?.startNewRun();
    setAppState('PLAYING');
  };

  const returnToHangar = () => {
    setZoneVictorySummary(null);
    engineRef.current?.enterPreviewMode();
    setAppState('TITLE_MENU');
  };

  const shutdownAppCompletely = () => {
    engineRef.current?.destroy();
    engineRef.current = null;
    soundRef.current?.shutdown();
    setActiveModal('none');
    setAppState('SHUTDOWN');
  };

  const wakeFromShutdown = () => {
    soundRef.current = new SoundEngine();
    soundRef.current.setMuted(profile.muted);
    soundRef.current.setAmbient(profile.focusMode);
    setAppState('LOADING');
  };

  const handleUploadCustomGlb = async (file: File) => {
    try {
      const customGroup = await parseCustomGlbFile(file, 3.6);
      engineRef.current?.applyCustomPlayerModel(customGroup);
    } catch (err) {
      setProfile((prev) => appendErrorLog(prev, 'GLB_IMPORT', String(err)));
    }
  };

  const selectedFighter =
    FIGHTERS.find((f) => f.id === profile.selectedFighter) ?? FIGHTERS[0];

  if (appState === 'SHUTDOWN') {
    return (
      <main className="h-[100dvh] w-full flex items-center justify-center bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 p-6">
        <div className="max-w-md w-full text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center">
            <Power className="w-6 h-6 text-slate-400" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl font-bold tracking-wide">
              Air Supremacy 3D Closed
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              3D WebGL renderer, PBR resources, Web Audio synthesizer, and squad channels have been completely released.
            </p>
          </div>
          <button
            type="button"
            onClick={wakeFromShutdown}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
          >
            <Play className="w-4 h-4" />
            <span>Relaunch 3D Hangar</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="relative h-[100dvh] w-full overflow-hidden bg-[#060E1B] text-white select-none">
      {/* Isolated Full-Viewport 3D WebGL Canvas Mount (Adapts to ANY Android Phone or Tablet) */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* 1. LOADING OVERLAY (Transparent Game Info + GLB Asset Stream Progress) */}
      {appState === 'LOADING' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#070B14]/95 p-6">
          <div className="max-w-lg w-full space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl overflow-hidden border border-slate-800 bg-slate-900 shrink-0 flex items-center justify-center">
                {!emblemFailed ? (
                  <img
                    src="/assets/aistudio/LucasAirplane_e6831bdd.jpg"
                    alt="Air Supremacy by Lucas App Icon"
                    referrerPolicy="no-referrer"
                    onError={() => setEmblemFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Shield className="w-8 h-8 text-amber-500" />
                )}
              </div>
              <div>
                <h1 className="font-display text-3xl font-extrabold tracking-wide">
                  AIR SUPREMACY BY LUCAS · 3D
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  JMC Designs · PBR Three.js Combat Engine · Mobile & Tablet HD/SD
                </p>
              </div>
            </div>

            <div className="p-5 rounded-xl border border-slate-800 bg-[#0D1322] space-y-3 text-sm">
              <div className="font-semibold text-amber-400">Game Info & 3D Asset Pipeline</div>
              <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                <li>3D Meshes: 23 Binary .GLB assets — F-22, F/A-18, Gunship, ERA Tank, USS Nimitz, Stealth Drones, 3D Flight Stick & Tactical Bomb Trigger</li>
                <li>Rotating 3D Theaters: Ocean, Scorched Desert Dunes, Alpine Mountains, Animated Military Base & City Skyline</li>
                <li>Adaptive Viewport: Scales automatically across Android phones & tablets in HD (SSAO + Bloom) or SD quality</li>
                <li>Privacy & Battery: Zero external trackers · Offline storage · Full shutdown on Exit</li>
              </ul>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="h-2 flex-1 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-200"
                  style={{ width: `${Math.round((modelsLoaded / Math.max(1, modelsTotal)) * 100)}%` }}
                />
              </div>
              <span className="font-mono-num text-xs text-slate-300">
                {modelsLoaded}/{modelsTotal} GLB
              </span>
              <button
                type="button"
                onClick={() => setAppState('TITLE_MENU')}
                className="text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
              >
                Enter Hangar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. TITLE / HANGAR SHELL (Unobstructed 3D Live World Center + Collapsible Bottom Dock) */}
      {appState === 'TITLE_MENU' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-4 sm:p-6">
          {/* Top-Left Title & Top-Right Compact Utility Row */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="pointer-events-auto flex items-center gap-3 max-w-md">
              <button
                type="button"
                onClick={() => setActiveModal('about')}
                aria-label="About Air Supremacy by Lucas"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl overflow-hidden border border-slate-700/90 bg-slate-950 shrink-0 shadow-lg hover:border-amber-400 transition-colors"
              >
                <img
                  src="/assets/aistudio/LucasAirplane_e6831bdd.jpg"
                  alt="Air Supremacy by Lucas App Icon"
                  className="w-full h-full object-cover"
                />
              </button>
              <div className="min-w-0">
                <TitleLockupSvg />
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-200 font-mono-num">
                  <span>High {profile.highScore.toLocaleString()}</span>
                  <span aria-hidden="true">·</span>
                  <span>Streak {profile.dailyStreak}d</span>
                  <span aria-hidden="true">·</span>
                  <span>{profile.qualityMode} 3D</span>
                </div>
              </div>
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setActiveModal('squad')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 text-xs font-medium hover:border-amber-500/70 transition-colors whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-cyan-400" />
                <span>3D Assets & Squad</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('streaks')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 text-xs font-medium hover:border-amber-500/70 transition-colors whitespace-nowrap"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>Streaks</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('feedback')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 text-xs font-medium hover:border-amber-500/70 transition-colors whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Logs</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('donate')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 text-xs font-medium hover:border-rose-500/70 transition-colors whitespace-nowrap"
              >
                <Heart className="w-3.5 h-3.5 text-rose-400" />
                <span>GCash</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('about')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 text-xs font-medium hover:border-amber-500/70 transition-colors whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5 text-amber-400" />
                <span>About</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModal('notifications')}
                className="p-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 hover:border-amber-500/70 transition-colors"
                aria-label="Reminders"
              >
                <Bell className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => updateProfile((p) => ({ ...p, darkMode: !p.darkMode }))}
                className="p-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 hover:border-amber-500/70 transition-colors"
                aria-label="Toggle theme"
              >
                {profile.darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => updateProfile((p) => ({ ...p, muted: !p.muted }))}
                className="p-2 rounded-lg border border-slate-700/90 bg-[#0B1220]/90 hover:border-amber-500/70 transition-colors"
                aria-label="Toggle sound"
              >
                {profile.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
              </button>
              <button
                type="button"
                onClick={shutdownAppCompletely}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-950/80 text-rose-300 text-xs font-semibold hover:bg-rose-900/80 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            </div>
          </div>

          {/* Collapsible Bottom Hangar Control Dock (Keeps Center 3D Scene Unobstructed) */}
          <div className="pointer-events-auto mx-auto w-full max-w-[960px] flex flex-col items-center">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              className="mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg border border-b-0 border-slate-700/90 bg-[#0B1220]/95 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
            >
              {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{dockCollapsed ? 'Show Flight Hangar (H)' : 'Hide Controls (H)'}</span>
            </button>

            {!dockCollapsed && (
              <div className="w-full rounded-xl border border-slate-700/90 bg-[#0B1220]/92 p-4 shadow-2xl space-y-3.5">
                {/* 6-Jet Horizontal Selector */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {FIGHTERS.map((jet) => {
                    const active = jet.id === selectedFighter.id;
                    return (
                      <button
                        key={jet.id}
                        type="button"
                        onClick={() =>
                          updateProfile((p) => ({ ...p, selectedFighter: jet.id as FighterId }))
                        }
                        className={`p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500/12'
                            : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <JetIcon fighter={jet} className="w-7 h-7" />
                          <span
                            className="text-[10px] font-mono-num font-semibold"
                            style={{ color: jet.primaryColor }}
                          >
                            {jet.callsign}
                          </span>
                        </div>
                        <div className="font-display text-sm font-bold tracking-wide mt-1 truncate">
                          {jet.name}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {jet.airframeModel}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Settings Strip + Primary Launch CTA */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateProfile((p) => ({
                          ...p,
                          qualityMode: p.qualityMode === 'HD' ? 'SD' : 'HD',
                        }))
                      }
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                        profile.qualityMode === 'HD'
                          ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      Quality: {profile.qualityMode}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateProfile((p) => ({
                          ...p,
                          cameraView: p.cameraView === 'tactical' ? 'chase' : 'tactical',
                        }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium hover:border-slate-500 transition-colors whitespace-nowrap"
                    >
                      <Video className="w-3.5 h-3.5 text-amber-400" />
                      <span>Cam: {profile.cameraView === 'tactical' ? 'Tactical' : 'Chase'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateProfile((p) => ({ ...p, infiniteLives: !p.infiniteLives }))
                      }
                      className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        profile.infiniteLives
                          ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      Lives: {profile.infiniteLives ? 'Infinite' : '10 Standard'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateProfile((p) => ({ ...p, virtualJoystick: !p.virtualJoystick }))
                      }
                      className="px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium hover:border-slate-500 transition-colors whitespace-nowrap"
                    >
                      Input: {profile.virtualJoystick ? 'Joystick' : '1:1 Drag'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateProfile((p) => ({ ...p, focusMode: !p.focusMode }))
                      }
                      className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                        profile.focusMode
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-300'
                      }`}
                    >
                      Focus: {profile.focusMode ? 'Ambient On' : 'Off'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-3">
                    <span className="hidden xl:inline text-[11px] font-mono-num text-slate-400">
                      Drag / WASD Move · Auto-Fire · Space Bomb · Esc Pause
                    </span>
                    <button
                      type="button"
                      onClick={launchGame}
                      className="inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-xl bg-amber-500 text-slate-950 font-display text-lg font-extrabold tracking-wider hover:bg-amber-400 active:scale-[0.99] transition-transform whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>LAUNCH SORTIE</span>
                    </button>
                  </div>
                </div>

                {/* Ammunition Streak Visual Style Selector */}
                <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-[11px] font-mono-num uppercase tracking-wider text-slate-400 whitespace-nowrap">
                    Ammo Streak Style
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 flex-1 max-w-2xl">
                    {AMMO_STYLES.map((st) => {
                      const active = profile.ammoStyle === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          title={st.description}
                          onClick={() =>
                            updateProfile((p) => ({ ...p, ammoStyle: st.id as AmmoStyleId }))
                          }
                          className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors text-left ${
                            active
                              ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                              : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          <span className="inline-flex items-center shrink-0 gap-0.5">
                            <span
                              className="w-2.5 h-2.5 rounded-sm"
                              style={{ backgroundColor: st.swatchColors[0] }}
                            />
                            <span
                              className="w-2.5 h-2.5 rounded-sm"
                              style={{ backgroundColor: st.swatchColors[1] }}
                            />
                          </span>
                          <span className="truncate">{st.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. ACTIVE 3D COMBAT HUD (Zero backdrop-filter, >= 85% unobstructed, clear bottom-left 3D joystick) */}
      {(appState === 'PLAYING' ||
        appState === 'PAUSED' ||
        appState === 'ZONE_VICTORY' ||
        appState === 'GAME_OVER') && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3.5 sm:p-5">
          {/* Top Perimeter */}
          <div className="space-y-2 max-w-4xl w-full mx-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="px-3 py-2 rounded-lg bg-[#070B14]/80 border border-slate-800/80">
                <div className="font-mono-num text-xl font-bold leading-none tracking-tight">
                  {hud.score.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-300 mt-1 flex items-center gap-1.5">
                  <span>Stage {hud.stage}</span>
                  <span aria-hidden="true">·</span>
                  <span>{hud.tierLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {hud.infiniteLives ? 'INF' : `${hud.lives}UP`}
                  </span>
                </div>
              </div>

              {!profile.focusMode && (
                <div className="px-3.5 py-2 rounded-lg bg-[#070B14]/80 border border-slate-800/80 text-center">
                  <div
                    className={`font-mono-num text-2xl font-bold leading-none ${
                      hud.bossName ? 'text-rose-400' : 'text-amber-400'
                    }`}
                  >
                    {hud.bossName ? 'COMMAND' : `${hud.stageTimer.toFixed(1)}s`}
                  </div>
                  <div className="text-[10px] text-slate-300 mt-1 truncate max-w-[180px]">
                    {hud.biomeName} · {hud.zoneProgress}/5
                  </div>
                </div>
              )}

              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateProfile((p) => ({
                      ...p,
                      qualityMode: p.qualityMode === 'HD' ? 'SD' : 'HD',
                    }))
                  }
                  className="h-10 px-2.5 rounded-lg bg-[#070B14]/85 border border-slate-700/80 text-xs font-mono-num font-bold text-cyan-300 hover:bg-slate-800 transition-colors"
                  aria-label="Toggle HD or SD quality"
                >
                  {profile.qualityMode}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateProfile((p) => ({
                      ...p,
                      cameraView: p.cameraView === 'tactical' ? 'chase' : 'tactical',
                    }))
                  }
                  className="w-10 h-10 rounded-lg bg-[#070B14]/85 border border-slate-700/80 flex items-center justify-center hover:bg-slate-800 transition-colors"
                  aria-label="Switch 3D camera angle"
                >
                  <Video className="w-4 h-4 text-amber-400" />
                </button>
                <button
                  type="button"
                  onClick={() => updateProfile((p) => ({ ...p, muted: !p.muted }))}
                  className="w-10 h-10 rounded-lg bg-[#070B14]/85 border border-slate-700/80 flex items-center justify-center hover:bg-slate-800 transition-colors"
                  aria-label={profile.muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {profile.muted ? (
                    <VolumeX className="w-4 h-4 text-slate-300" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-amber-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    engineRef.current?.setPaused(true);
                    setAppState('PAUSED');
                  }}
                  className="w-10 h-10 rounded-lg bg-[#070B14]/85 border border-slate-700/80 flex items-center justify-center hover:bg-slate-800 transition-colors"
                  aria-label="Pause game"
                >
                  <Pause className="w-4 h-4" />
                </button>
              </div>
            </div>

            {hud.bossName && (
              <div className="px-3 py-2 rounded-lg bg-[#070B14]/85 border border-rose-500/40 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-rose-300">
                  <span>{hud.bossName}</span>
                  <span className="font-mono-num">{Math.ceil(hud.bossHpRatio * 100)}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-[width] duration-75"
                    style={{ width: `${hud.bossHpRatio * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {hud.warningActive && (
            <div className="self-center px-5 py-3 rounded-lg bg-rose-950/90 border border-rose-500 text-center">
              <div className="font-display text-2xl font-bold tracking-wider text-rose-300">
                WARNING! {(hud.upcomingBossName ?? 'SUPREME WARLORD').toUpperCase()} APPROACHING
              </div>
            </div>
          )}

          {/* Bottom Perimeter (Left & Right margins keep 3D Flight Stick & 3D Bomb Trigger 100% unobstructed) */}
          <div className="flex items-end justify-between gap-3 w-full">
            <div className="ml-[142px] sm:ml-[180px] mr-[126px] sm:mr-[156px] px-3 py-2 rounded-lg bg-[#070B14]/82 border border-slate-800/80 text-[11px] font-mono-num text-slate-300 space-y-0.5">
              <div>
                {hud.overdriveRemaining > 0
                  ? `MAX OVERDRIVE LV.${Math.min(9, hud.weaponLevel + 3)} (${hud.overdriveRemaining.toFixed(1)}s)`
                  : `WEAPON LV.${hud.weaponLevel}/8`}
                <span className="mx-1.5 text-slate-600">·</span>
                <span className={hud.droneOverclockRemaining > 0 ? 'text-cyan-300 font-bold' : 'text-amber-300'}>
                  DRONES {hud.dronesCount}/4
                  {hud.droneOverclockRemaining > 0 ? ` BOOST ${hud.droneOverclockRemaining.toFixed(0)}s` : ''}
                </span>
              </div>
              <div className="text-slate-400">
                {hud.fps} FPS · {hud.quality}
                {hud.squadCount > 1 ? ` · Squad ${hud.squadCount}/5` : ''}
              </div>
            </div>

            {/* Compact Tactical Count Indicator right below bottom-right 3D Bomb Trigger */}
            <button
              type="button"
              onClick={() => engineRef.current?.triggerSmartBomb()}
              disabled={hud.bombs <= 0}
              aria-label={`Activate Tactical Bomb (${hud.bombs} remaining)`}
              className="pointer-events-auto fixed bottom-1.5 right-4 w-[108px] sm:w-[132px] py-0.5 rounded bg-[#070B14]/90 border border-amber-500/50 text-center font-mono-num text-[11px] font-extrabold tracking-wider text-amber-300 hover:border-amber-400 disabled:opacity-40 transition-opacity"
            >
              BOMB ×{hud.bombs}
            </button>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {appState === 'PAUSED' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/80 p-6">
          <div className="w-full max-w-xs rounded-xl border border-slate-800 bg-[#0D1322] p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold tracking-wide text-center">
              3D Sortie Paused
            </h2>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.setPaused(false);
                  setAppState('PLAYING');
                }}
                className="w-full py-2.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
              >
                Resume Sortie
              </button>
              <button
                type="button"
                onClick={restartGame}
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Restart Stage 1
              </button>
              <button
                type="button"
                onClick={() =>
                  updateProfile((p) => ({
                    ...p,
                    qualityMode: p.qualityMode === 'HD' ? 'SD' : 'HD',
                  }))
                }
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Render Quality: {profile.qualityMode}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateProfile((p) => {
                    const idx = AMMO_STYLES.findIndex((s) => s.id === p.ammoStyle);
                    const next = AMMO_STYLES[(idx + 1) % AMMO_STYLES.length];
                    return { ...p, ammoStyle: next.id };
                  })
                }
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Ammo Style:{' '}
                {(AMMO_STYLES.find((s) => s.id === profile.ammoStyle) ?? AMMO_STYLES[0]).shortLabel}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateProfile((p) => ({ ...p, focusMode: !p.focusMode }))
                }
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Focus Mode & Ambient: {profile.focusMode ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                onClick={returnToHangar}
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Return to 3D Hangar
              </button>
              <button
                type="button"
                onClick={shutdownAppCompletely}
                className="w-full py-2.5 rounded-lg border border-rose-500/40 text-rose-400 text-sm font-medium hover:bg-rose-950/50 transition-colors"
              >
                Exit & Shutdown App
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5-WARLORD THEATER VICTORY BRIEFING MODAL */}
      {appState === 'ZONE_VICTORY' && zoneVictorySummary && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/88 p-6">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-[#0D1322] p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                <Award className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <div className="text-[11px] font-mono-num uppercase tracking-widest text-amber-400">
                  Theater Secured · {zoneVictorySummary.totalCommandersDefeated} Warlords Neutralized
                </div>
                <h2 className="font-display text-2xl font-extrabold tracking-wide text-white">
                  VICTORY! NEXT SECTOR READY
                </h2>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-300">
                Cleared: {zoneVictorySummary.clearedZone.name}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {zoneVictorySummary.defeatedCommanders.map((cmd, idx) => (
                  <span
                    key={`${cmd}-${idx}`}
                    className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-mono-num text-cyan-300"
                  >
                    {cmd}
                  </span>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#091220] border border-cyan-500/30 space-y-1.5">
              <div className="text-[11px] font-mono-num uppercase tracking-wider text-cyan-400">
                Deploying Next 3D Environment
              </div>
              <div className="font-display text-xl font-bold text-white">
                {zoneVictorySummary.nextZone.name}
              </div>
              <div className="text-xs font-medium text-amber-300">
                {zoneVictorySummary.nextZone.subtitle}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed pt-1">
                {zoneVictorySummary.nextZone.previewBrief}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                engineRef.current?.advanceToNextZoneAndResume();
                setZoneVictorySummary(null);
                setAppState('PLAYING');
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl bg-amber-500 text-slate-950 font-display text-lg font-extrabold tracking-wider hover:bg-amber-400 transition-colors"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Continue to Next Combat Zone</span>
            </button>
          </div>
        </div>
      )}

      {/* GAME OVER MODAL */}
      {appState === 'GAME_OVER' && runSummary && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/85 p-6">
          <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-[#0D1322] p-6 space-y-5">
            <div className="text-center space-y-1">
              <h2 className="font-display text-3xl font-extrabold tracking-wide text-rose-400">
                SORTIE ENDED
              </h2>
              <p className="text-xs text-slate-400">
                Reached Stage {runSummary.stage} · {runSummary.bosses} Supreme Warlord(s) Cleared
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">Final Score</div>
                <div className="font-mono-num text-xl font-bold text-amber-400 mt-0.5">
                  {runSummary.score.toLocaleString()}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                <div className="text-xs text-slate-400">High Score</div>
                <div className="font-mono-num text-xl font-bold mt-0.5">
                  {profile.highScore.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={restartGame}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                onClick={returnToHangar}
                className="w-full py-2.5 rounded-lg border border-slate-700 text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Return to 3D Hangar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Companion Modals */}
      {activeModal === 'streaks' && (
        <StreaksModal
          profile={profile}
          onImportProfile={(next) => {
            saveProfile(next);
            setProfile(next);
          }}
          onCloudSync={() =>
            updateProfile((p) => ({
              ...p,
              lastCloudSync: new Date().toLocaleString(),
            }))
          }
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'feedback' && (
        <FeedbackLogsModal
          profile={profile}
          fps={hud.fps}
          frameMs={hud.frameMs}
          onSubmitFeedback={(cat, msg) =>
            updateProfile((p) => appendFeedback(p, cat, msg))
          }
          onLogDiagnostic={() =>
            updateProfile((p) =>
              appendErrorLog(
                p,
                '3D_HEALTH_CHECK',
                `WebGL ${hud.quality} (${hud.fps} FPS) · GLB ${modelsLoaded}/${modelsTotal} · Audio ${soundRef.current?.isMuted() ? 'Muted' : 'Ready'}`
              )
            )
          }
          onClearLogs={() => updateProfile((p) => ({ ...p, errorLogs: [] }))}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'donate' && <DonateModal onClose={() => setActiveModal('none')} />}

      {activeModal === 'squad' && (
        <SquadAndAndroidModal
          aiWingmen={aiWingmen}
          onChangeAiWingmen={setAiWingmen}
          onUploadCustomGlb={handleUploadCustomGlb}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'notifications' && (
        <NotificationsModal
          remindersEnabled={profile.remindersEnabled}
          dailyStreak={profile.dailyStreak}
          onToggleReminders={(enabled) =>
            updateProfile((p) => ({ ...p, remindersEnabled: enabled }))
          }
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'about' && <AboutModal onClose={() => setActiveModal('none')} />}
    </main>
  );
}
