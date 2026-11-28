import {
  AmmoStyleId,
  CameraViewMode,
  ErrorLogItem,
  FeedbackItem,
  FighterId,
  QualityMode,
} from './types';

export interface PersistedProfile {
  selectedFighter: FighterId;
  infiniteLives: boolean;
  virtualJoystick: boolean;
  focusMode: boolean;
  darkMode: boolean;
  muted: boolean;
  remindersEnabled: boolean;
  qualityMode: QualityMode;
  cameraView: CameraViewMode;
  ammoStyle: AmmoStyleId;
  highScore: number;
  maxStage: number;
  bossesDefeated: number;
  dailyStreak: number;
  lastPlayDate: string;
  achievements: string[];
  errorLogs: ErrorLogItem[];
  feedback: FeedbackItem[];
  lastCloudSync: string;
}

const STORAGE_KEY = 'air_supremacy_lucas_profile_v1';

const DEFAULT_PROFILE: PersistedProfile = {
  selectedFighter: 'vx99',
  infiniteLives: false,
  virtualJoystick: false,
  focusMode: false,
  darkMode: true,
  muted: false,
  remindersEnabled: false,
  qualityMode: 'HD',
  cameraView: 'tactical',
  ammoStyle: 'ribbon_orange',
  highScore: 0,
  maxStage: 1,
  bossesDefeated: 0,
  dailyStreak: 1,
  lastPlayDate: '',
  achievements: [],
  errorLogs: [],
  feedback: [],
  lastCloudSync: 'Offline Ready',
};

export function loadProfile(): PersistedProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<PersistedProfile>;
    return { ...DEFAULT_PROFILE, ...parsed };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveProfile(profile: PersistedProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function recordDailyActivity(profile: PersistedProfile): PersistedProfile {
  const today = new Date().toISOString().slice(0, 10);
  if (profile.lastPlayDate === today) return profile;

  let nextStreak = 1;
  if (profile.lastPlayDate) {
    const prev = new Date(profile.lastPlayDate);
    const curr = new Date(today);
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24));
    nextStreak = diffDays === 1 ? profile.dailyStreak + 1 : 1;
  }
  const updated = { ...profile, dailyStreak: nextStreak, lastPlayDate: today };
  saveProfile(updated);
  return updated;
}

export function appendErrorLog(
  profile: PersistedProfile,
  source: string,
  message: string
): PersistedProfile {
  const entry: ErrorLogItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString([], { hour12: false }),
    source,
    message,
  };
  const updated: PersistedProfile = {
    ...profile,
    errorLogs: [entry, ...profile.errorLogs].slice(0, 50),
  };
  saveProfile(updated);
  return updated;
}

export function appendFeedback(
  profile: PersistedProfile,
  category: string,
  message: string
): PersistedProfile {
  const entry: FeedbackItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleString(),
    category,
    message,
  };
  const updated: PersistedProfile = {
    ...profile,
    feedback: [entry, ...profile.feedback].slice(0, 30),
  };
  saveProfile(updated);
  return updated;
}
