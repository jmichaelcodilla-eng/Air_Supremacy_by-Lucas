import React, { useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  Heart,
  ShieldCheck,
  Terminal,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ACHIEVEMENTS } from '../game/types';
import { PersistedProfile } from '../game/storage';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({ title, subtitle, onClose, children }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2.5 sm:p-4"
    role="dialog"
    aria-modal="true"
  >
    <div className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
      <div className="flex items-start justify-between gap-4 px-4 py-3 sm:px-6 sm:py-4 [@media(max-height:540px)]:py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-wide text-slate-900 dark:text-white">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="p-4 sm:p-6 [@media(max-height:540px)]:p-3.5 overflow-y-auto overscroll-contain space-y-4 sm:space-y-6">{children}</div>
    </div>
  </div>
);

export const StreaksModal: React.FC<{
  profile: PersistedProfile;
  onImportProfile: (next: PersistedProfile) => void;
  onCloudSync: () => void;
  onClose: () => void;
}> = ({ profile, onImportProfile, onCloudSync, onClose }) => {
  const [importText, setImportText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const handleExport = () => {
    const payload = JSON.stringify(profile, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `air-supremacy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onCloudSync();
    setStatusMsg('Backup downloaded & sync timestamp updated.');
  };

  const handleRestore = () => {
    try {
      const parsed = JSON.parse(importText) as PersistedProfile;
      if (typeof parsed.highScore !== 'number') throw new Error('Invalid backup format');
      onImportProfile(parsed);
      setImportText('');
      setStatusMsg('Cloud backup restored successfully.');
    } catch {
      setStatusMsg('Could not parse backup JSON. Check formatting and try again.');
    }
  };

  return (
    <ModalShell
      title="Streaks, Achievements & Cloud Backup"
      subtitle="Offline-first persistence with portable JSON cloud backup"
      onClose={onClose}
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Daily Streak</div>
          <div className="font-mono-num text-2xl font-bold text-amber-500 mt-1">
            {profile.dailyStreak}d
          </div>
        </div>
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">High Score</div>
          <div className="font-mono-num text-2xl font-bold mt-1">
            {profile.highScore.toLocaleString()}
          </div>
        </div>
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Highest Stage</div>
          <div className="font-mono-num text-2xl font-bold mt-1">{profile.maxStage}</div>
        </div>
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Bosses Cleared</div>
          <div className="font-mono-num text-2xl font-bold mt-1">{profile.bossesDefeated}</div>
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-500" />
          <span>Tactical Achievements ({profile.achievements.length}/{ACHIEVEMENTS.length})</span>
        </h3>
        <div className="grid sm:grid-cols-2 gap-3">
          {ACHIEVEMENTS.map((ach) => {
            const unlocked = profile.achievements.includes(ach.id);
            return (
              <div
                key={ach.id}
                className={`p-3.5 rounded-lg border ${
                  unlocked
                    ? 'border-amber-500/40 bg-amber-500/5'
                    : 'border-slate-200 dark:border-slate-800 opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{ach.title}</span>
                  <span className="text-xs font-mono-num text-amber-500">
                    {unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{ach.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Offline Sync & Cloud Backup</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Last synced: {profile.lastCloudSync}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>Download Backup JSON</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste exported JSON backup to restore..."
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
          <button
            type="button"
            onClick={handleRestore}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Restore Backup</span>
          </button>
        </div>
        {statusMsg && <p className="text-xs text-emerald-500">{statusMsg}</p>}
      </div>
    </ModalShell>
  );
};

export const FeedbackLogsModal: React.FC<{
  profile: PersistedProfile;
  fps: number;
  frameMs: number;
  onSubmitFeedback: (category: string, message: string) => void;
  onLogDiagnostic: () => void;
  onClearLogs: () => void;
  onClose: () => void;
}> = ({
  profile,
  fps,
  frameMs,
  onSubmitFeedback,
  onLogDiagnostic,
  onClearLogs,
  onClose,
}) => {
  const [category, setCategory] = useState('Gameplay');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    onSubmitFeedback(category, message.trim());
    setMessage('');
    setSubmitted(true);
    setTimeout(() => setSubmitted(false), 2500);
  };

  return (
    <ModalShell
      title="Feedback & Error Logs"
      subtitle="JMC Designs · Developer Productivity & Performance Monitoring"
      onClose={onClose}
    >
      <div className="grid grid-cols-3 gap-3">
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Engine Frame Rate</div>
          <div className="font-mono-num text-xl font-bold text-emerald-500 mt-1">{fps} FPS</div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Frame Time</div>
          <div className="font-mono-num text-xl font-bold mt-1">{frameMs} ms</div>
        </div>
        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="text-xs text-slate-500 dark:text-slate-400">Captured Errors</div>
          <div className="font-mono-num text-xl font-bold mt-1">{profile.errorLogs.length}</div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <label className="text-sm font-semibold">Submit User Feedback</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900"
          >
            <option value="Gameplay">Gameplay</option>
            <option value="Performance">Performance</option>
            <option value="LAN Co-op">LAN Co-op</option>
            <option value="Feature Request">Feature Request</option>
          </select>
        </div>
        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe feedback, balance suggestions, or bug reproduction steps..."
          className="w-full p-3 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-emerald-500">
            {submitted ? 'Feedback saved locally to JMC Designs log.' : 'Stored offline and exportable via Cloud Backup.'}
          </span>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap"
          >
            Save Feedback
          </button>
        </div>
      </form>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Terminal className="w-4 h-4 text-amber-500" />
            <span>Runtime Error & Diagnostic Logs</span>
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLogDiagnostic}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Run Health Check
            </button>
            <button
              type="button"
              onClick={onClearLogs}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 font-mono-num text-xs space-y-1.5">
          {profile.errorLogs.length === 0 ? (
            <div className="text-slate-500">No runtime errors recorded. Engine operating normally.</div>
          ) : (
            profile.errorLogs.map((log) => (
              <div key={log.id} className="text-slate-700 dark:text-slate-300">
                <span className="text-slate-400">[{log.timestamp}]</span>{' '}
                <span className="text-amber-500 font-semibold">{log.source}</span>: {log.message}
              </div>
            ))
          )}
        </div>
      </div>
    </ModalShell>
  );
};

export const DonateModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [selectedAmount, setSelectedAmount] = useState<string>('50');
  const [customAmount, setCustomAmount] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const activeAmount = customAmount.trim() !== '' ? customAmount.trim() : selectedAmount;

  const copyGcash = () => {
    navigator.clipboard?.writeText('09272266671').catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <ModalShell
      title="Support Ongoing Development"
      subtitle="Donate via GCash in Philippine Peso (₱)"
      onClose={onClose}
    >
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">GCash Account Name</div>
            <div className="text-base font-semibold">Mary Ann Codilla</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500 dark:text-slate-400">GCash Number</div>
            <div className="font-mono-num text-lg font-bold text-sky-500">09272266671</div>
          </div>
        </div>
        <button
          type="button"
          onClick={copyGcash}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 text-white text-sm font-semibold hover:bg-sky-500 transition-colors"
        >
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'GCash Number Copied (09272266671)' : 'Copy GCash Number: 09272266671'}</span>
        </button>
      </div>

      <div className="space-y-3">
        <div className="text-sm font-semibold">Choose Support Amount (PHP)</div>
        <div className="grid grid-cols-3 gap-3">
          {['20', '50', '100'].map((amt) => (
            <button
              key={amt}
              type="button"
              onClick={() => {
                setSelectedAmount(amt);
                setCustomAmount('');
              }}
              className={`py-3 rounded-lg border font-mono-num text-base font-bold transition-colors ${
                customAmount === '' && selectedAmount === amt
                  ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              ₱{amt}
            </button>
          ))}
        </div>
        <div>
          <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
            Or enter any custom Philippine Peso (₱) value
          </label>
          <input
            type="number"
            min="1"
            value={customAmount}
            onChange={(e) => setCustomAmount(e.target.value)}
            placeholder="Custom amount in ₱ (e.g. 250)"
            className="w-full px-3.5 py-2.5 text-sm font-mono-num rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
      </div>

      <div className="flex items-center gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <Heart className="w-4 h-4 text-rose-500 shrink-0" />
        <span>
          Selected pledge: <strong className="text-slate-900 dark:text-white font-mono-num">₱{activeAmount || '0'}</strong> via GCash to <strong className="text-slate-900 dark:text-white">09272266671 (Mary Ann Codilla)</strong>. Thank you for supporting JMC Designs!
        </span>
      </div>
    </ModalShell>
  );
};

export const SquadAndAndroidModal: React.FC<{
  aiWingmen: number;
  onChangeAiWingmen: (count: number) => void;
  onUploadCustomGlb?: (file: File) => void;
  onClose: () => void;
}> = ({ aiWingmen, onChangeAiWingmen, onUploadCustomGlb, onClose }) => {
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string>('');

  const repoFiles = [
    { path: '.github/workflows/build-apk.yml', desc: 'GitHub Actions JDK 17 + Android SDK + Signed APK CI pipeline' },
    { path: 'app/build.gradle.kts', desc: 'Android Gradle config (compileSdk 34, minSdk 24, targetSdk 34)' },
    { path: 'app/src/main/AndroidManifest.xml', desc: 'Responsive Phone/Tablet layout, Wi-Fi Multicast & Notifications' },
    { path: 'app/src/main/kotlin/com/jmcdesigns/airsupremacy/engine/GameEngine.kt', desc: '60 FPS Kotlin SurfaceView loop with HD/SD scaling' },
    { path: 'app/src/main/kotlin/com/jmcdesigns/airsupremacy/network/LanMultiplayerManager.kt', desc: 'Zero-config NSD + UDP Port 45454 5-Player LAN Co-op' },
    { path: 'public/models/nimitz_carrier.glb', desc: 'Sculpted binary GLB Nimitz Carrier, F-22, F/A-18, Heli & MBT Tank' },
  ];

  const copyCommand = (text: string, id: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedPath(id);
    setTimeout(() => setCopiedPath(null), 1800);
  };

  const handleGlbPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    onUploadCustomGlb?.(f);
    setUploadStatus(`Loaded "${f.name}" into active player jet slot.`);
  };

  return (
    <ModalShell
      title="3D Assets, 5P Squad & Android APK"
      subtitle="Sketchfab GLB Models, Multi-Tab Co-op & Gradle CI Pipeline"
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-500" />
              <span>Active Squad Wingmen (Up to 5P Formation)</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Open multiple tabs to co-op live via BroadcastChannel, or deploy AI Wingmen.
            </p>
          </div>
          <span className="font-mono-num text-sm font-bold text-amber-500">
            {1 + aiWingmen}/5 Jets
          </span>
        </div>

        <div className="flex items-center gap-2">
          {[0, 1, 2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChangeAiWingmen(n)}
              className={`flex-1 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                aiWingmen === n
                  ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {n === 0 ? 'Solo' : `+${n} Wing`}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Sketchfab GLB Loader */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">3D Military GLB Models & Sketchfab Import</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bundled GLB meshes active by default. Load any downloaded Sketchfab .glb file below:
            </p>
          </div>
          <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap">
            <span>Import .GLB File</span>
            <input type="file" accept=".glb,.gltf" onChange={handleGlbPick} className="hidden" />
          </label>
        </div>
        {uploadStatus && <p className="text-xs text-emerald-500">{uploadStatus}</p>}
        <div className="grid sm:grid-cols-2 gap-2 text-xs">
          <a
            href="https://sketchfab.com/3d-models/f-22-raptor-49b28bc2417740e599b4ae1c18151c89"
            target="_blank"
            rel="noreferrer"
            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 transition-colors"
          >
            <div className="font-semibold">F-22 Raptor (Sketchfab Free)</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">Bundled: /models/f22_raptor.glb</div>
          </a>
          <a
            href="https://sketchfab.com/3d-models/uss-nimitz-class-aircraft-carrier-4f8103ee268243be800e470bc5716bf3"
            target="_blank"
            rel="noreferrer"
            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 transition-colors"
          >
            <div className="font-semibold">USS Nimitz Carrier (Sketchfab Free)</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">Bundled: /models/nimitz_carrier.glb</div>
          </a>
          <a
            href="https://sketchfab.com/3d-models/t-90sm-main-battle-tank-c7b94156543b4f988899738f61536b1d"
            target="_blank"
            rel="noreferrer"
            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-500/50 transition-colors"
          >
            <div className="font-semibold">T-90SM Main Battle Tank (Sketchfab Free)</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">Bundled: /models/mbt_tank.glb</div>
          </a>
          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="font-semibold">F/A-18 Hornet & Attack Gunship</div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">Bundled: fa18_hornet.glb · attack_helicopter.glb</div>
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>Included Android Kotlin + GitHub Actions Files</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete zero-TODO Gradle project in this repository ready for push to main.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyCommand('git add . && git commit -m "Air Supremacy 3D by Lucas" && git push origin main', 'git')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copiedPath === 'git' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedPath === 'git' ? 'Copied Git Push' : 'Copy Push Command'}</span>
          </button>
        </div>

        <div className="space-y-2">
          {repoFiles.map((f) => (
            <div
              key={f.path}
              className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50"
            >
              <div className="min-w-0">
                <div className="font-mono-num text-xs font-semibold truncate">{f.path}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{f.desc}</div>
              </div>
              <button
                type="button"
                onClick={() => copyCommand(f.path, f.path)}
                className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs shrink-0 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                {copiedPath === f.path ? 'Copied' : 'Path'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </ModalShell>
  );
};

export const NotificationsModal: React.FC<{
  remindersEnabled: boolean;
  dailyStreak: number;
  onToggleReminders: (enabled: boolean) => void;
  onClose: () => void;
}> = ({ remindersEnabled, dailyStreak, onToggleReminders, onClose }) => {
  const [notifStatus, setNotifStatus] = useState<string>('');

  const triggerTestReminder = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatus('Browser notifications are unavailable in this environment.');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    if (perm === 'granted') {
      new Notification('Air Supremacy by Lucas', {
        body: `Keep your ${dailyStreak}-day pilot streak alive. Launch a 30-second sortie now!`,
      });
      onToggleReminders(true);
      setNotifStatus('Daily reminder notification dispatched.');
    } else {
      setNotifStatus('Notification permission denied by browser settings.');
    }
  };

  return (
    <ModalShell
      title="Push Notifications & Daily Reminders"
      subtitle="Timely sortie reminders for daily streak continuity"
      onClose={onClose}
    >
      <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
        <div>
          <div className="text-sm font-semibold">Daily Sortie Reminders</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Notify when your {dailyStreak}-day streak is ready for today&apos;s mission.
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleReminders(!remindersEnabled)}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            remindersEnabled
              ? 'bg-emerald-500 text-slate-950'
              : 'border border-slate-200 dark:border-slate-700'
          }`}
        >
          {remindersEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      <button
        type="button"
        onClick={triggerTestReminder}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 transition-colors"
      >
        <Bell className="w-4 h-4" />
        <span>Authorize & Send Test Reminder</span>
      </button>

      {notifStatus && <p className="text-xs text-slate-500 dark:text-slate-400">{notifStatus}</p>}
    </ModalShell>
  );
};

export const AboutModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell
    title="About Air Supremacy by Lucas"
    subtitle="JMC Labs · Tactical 3D Aerial Combat"
    onClose={onClose}
  >
    <div className="flex flex-col sm:flex-row items-center gap-5 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70">
      <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden border-2 border-slate-300 dark:border-slate-700 bg-slate-950 shrink-0 shadow-lg">
        <img
          src="/assets/aistudio/LucasAirplane_e6831bdd.jpg"
          alt="Air Supremacy by Lucas App Icon"
          className="w-full h-full object-cover"
        />
      </div>
      <div className="text-center sm:text-left space-y-2">
        <div className="font-display text-2xl font-extrabold tracking-wide text-slate-900 dark:text-white">
          AIR SUPREMACY BY LUCAS
        </div>
        <p className="text-sm font-semibold text-amber-500">
          Made by JMC Labs for Lucas. Enjoy and be bored at the same time :)
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Built with custom 3D Three.js fighter jets, supersonic afterburners, tactical drone wingmen,
          multi-turret boss arenas, and adaptive mobile &amp; desktop controls.
        </p>
      </div>
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
        <div className="text-slate-500 dark:text-slate-400">Created By</div>
        <div className="font-semibold text-slate-900 dark:text-white mt-0.5">JMC Labs</div>
      </div>
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
        <div className="text-slate-500 dark:text-slate-400">Dedicated Pilot</div>
        <div className="font-semibold text-amber-500 mt-0.5">Lucas</div>
      </div>
      <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 col-span-2 sm:col-span-1">
        <div className="text-slate-500 dark:text-slate-400">Combat Engine</div>
        <div className="font-semibold text-slate-900 dark:text-white mt-0.5">3D WebGL &amp; Android</div>
      </div>
    </div>
  </ModalShell>
);

