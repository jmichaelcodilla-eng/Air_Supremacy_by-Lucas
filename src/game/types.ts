export type FighterId = 'vx99' | 'a24' | 'xf04' | 'su57x' | 'fa38' | 'sr91';
export type QualityMode = 'HD' | 'SD';
export type CameraViewMode = 'tactical' | 'chase';
export type AmmoStyleId =
  | 'ribbon_orange'
  | 'tracer_lances'
  | 'dual_orange_blue'
  | 'ember_flame';

export interface AmmoStyleOption {
  id: AmmoStyleId;
  label: string;
  shortLabel: string;
  description: string;
  swatchColors: [string, string];
}

export const AMMO_STYLES: AmmoStyleOption[] = [
  {
    id: 'ribbon_orange',
    label: 'Continuous Orange Ribbon Streaks',
    shortLabel: 'Orange Ribbons',
    description: 'Smooth continuous glowing orange-amber ribbons streaming seamlessly without gaps.',
    swatchColors: ['#FF6E00', '#FF9A1F'],
  },
  {
    id: 'tracer_lances',
    label: 'Segmented Tracer Lances',
    shortLabel: 'Tracer Lances',
    description: 'Elongated aerodynamic glowing orange lance streaks with copper-amber tips.',
    swatchColors: ['#FF5500', '#D97706'],
  },
  {
    id: 'dual_orange_blue',
    label: 'Dual-Tone Orange & Electric Blue',
    shortLabel: 'Orange + Blue',
    description: 'Glowing orange core ribbons paired with constantly glowing electric-blue wing ribbons.',
    swatchColors: ['#FF6E00', '#00D8FF'],
  },
  {
    id: 'ember_flame',
    label: 'Ember-Core Flame Streams',
    shortLabel: 'Ember Flame',
    description: 'Dense undulating amber-orange flame ribbons shedding glowing embers and smoke wisps.',
    swatchColors: ['#FF4500', '#FF8C1A'],
  },
];

export interface FighterSpec {
  id: FighterId;
  name: string;
  airframeModel: string;
  glbPath: string;
  callsign: string;
  primaryColor: string;
  secondaryColor: string;
  cockpitColor: string;
  camoPalette: [string, string, string];
  primaryWeapon: string;
  subWeapon: string;
  bombName: string;
  bombDesc: string;
  speed: number;
  silhouette: 'delta' | 'heavy' | 'stealth' | 'forward' | 'harrier' | 'archon';
}

export const FIGHTERS: FighterSpec[] = [
  {
    id: 'vx99',
    name: 'VX-99 Aegis Raptor (F-22)',
    airframeModel: 'F-22 Raptor Stealth',
    glbPath: '/models/f22_raptor.glb',
    callsign: 'RAPTOR-1',
    primaryColor: '#22D3EE',
    secondaryColor: '#0E7490',
    cockpitColor: '#E0F2FE',
    camoPalette: ['#475569', '#64748B', '#334155'],
    primaryWeapon: 'Twin Railguns',
    subWeapon: 'Homing Micro-Missiles',
    bombName: 'Vertical Orbital Ion Lance',
    bombDesc: 'Fires an orbital ion beam vaporizing hostile ordnance and armor.',
    speed: 24,
    silhouette: 'delta',
  },
  {
    id: 'a24',
    name: 'A-24 Titan Devastator',
    airframeModel: 'F/A-18 Strike Airframe',
    glbPath: '/models/fa18_hornet.glb',
    callsign: 'TITAN-2',
    primaryColor: '#EF4444',
    secondaryColor: '#F59E0B',
    cockpitColor: '#FEF3C7',
    camoPalette: ['#4B5320', '#6B705C', '#3A3F2B'],
    primaryWeapon: 'Heavy Spread Autocannons',
    subWeapon: 'Napalm Ground Bombs',
    bombName: 'Full-Screen Carpet Barrage',
    bombDesc: 'Cascading incendiary detonations blanket the combat corridor.',
    speed: 20,
    silhouette: 'heavy',
  },
  {
    id: 'xf04',
    name: 'XF-04 Phantom Wraith',
    airframeModel: 'Forward-Swept Stealth',
    glbPath: '/models/stealth_interceptor.glb',
    callsign: 'WRAITH-3',
    primaryColor: '#A855F7',
    secondaryColor: '#F8FAFC',
    cockpitColor: '#F3E8FF',
    camoPalette: ['#1E293B', '#334155', '#0F172A'],
    primaryWeapon: 'Piercing Laser Beams',
    subWeapon: 'Orbiting Laser Drones',
    bombName: 'Chrono-Stasis Time Freeze',
    bombDesc: 'Halts enemy squadrons and slows hostile shells for 4.5 seconds.',
    speed: 23,
    silhouette: 'stealth',
  },
  {
    id: 'su57x',
    name: 'SU-57X Kodiak Berserker',
    airframeModel: 'Arctic Stealth Interceptor',
    glbPath: '/models/stealth_interceptor.glb',
    callsign: 'KODIAK-4',
    primaryColor: '#38BDF8',
    secondaryColor: '#1D4ED8',
    cockpitColor: '#E0F2FE',
    camoPalette: ['#94A3B8', '#CBD5E1', '#475569'],
    primaryWeapon: '7-Way Plasma Spread',
    subWeapon: 'Chain-Lightning Bolts',
    bombName: 'EMP Shockwave Ring',
    bombDesc: 'Expanding electromagnetic pulse clears all shells and shocks enemies.',
    speed: 22,
    silhouette: 'forward',
  },
  {
    id: 'fa38',
    name: 'F/A-38 Valkyrie (F/A-18)',
    airframeModel: 'F/A-18 Naval Multirole',
    glbPath: '/models/fa18_hornet.glb',
    callsign: 'VALKYRIE-5',
    primaryColor: '#10B981',
    secondaryColor: '#1E3A8A',
    cockpitColor: '#D1FAE5',
    camoPalette: ['#64748B', '#94A3B8', '#475569'],
    primaryWeapon: 'High-Speed Pulse Bolts',
    subWeapon: 'Splitting Heavy Torpedoes',
    bombName: 'Team Shield & Laser Sweep',
    bombDesc: 'Deploys an emerald energy barrier while sweeping the deck.',
    speed: 23.5,
    silhouette: 'harrier',
  },
  {
    id: 'sr91',
    name: 'SR-91 Aurora Archon',
    airframeModel: 'F-22 Obsidian Variant',
    glbPath: '/models/f22_raptor.glb',
    callsign: 'ARCHON-6',
    primaryColor: '#FBBF24',
    secondaryColor: '#1E293B',
    cockpitColor: '#FEF9C3',
    camoPalette: ['#111827', '#1F2937', '#374151'],
    primaryWeapon: 'Harmonic Wave Beams',
    subWeapon: 'Lingering Plasma Orbs',
    bombName: 'Singularity Black Hole',
    bombDesc: 'Pulls hostile aircraft and shells into a crushing vortex.',
    speed: 22.5,
    silhouette: 'archon',
  },
];

export interface SketchfabModelRef {
  slot: 'player' | 'tank' | 'carrier' | 'helicopter';
  title: string;
  author: string;
  license: string;
  url: string;
  localGlb: string;
}

export const SKETCHFAB_REFERENCES: SketchfabModelRef[] = [
  {
    slot: 'player',
    title: 'F-22 Raptor',
    author: 'Laxity',
    license: 'CC BY (Sketchfab Free Download)',
    url: 'https://sketchfab.com/3d-models/f-22-raptor-49b28bc2417740e599b4ae1c18151c89',
    localGlb: '/models/f22_raptor.glb',
  },
  {
    slot: 'carrier',
    title: 'USS Nimitz-class Aircraft Carrier',
    author: 'GrantLarcenie',
    license: 'CC BY (Sketchfab Free Download)',
    url: 'https://sketchfab.com/3d-models/uss-nimitz-class-aircraft-carrier-4f8103ee268243be800e470bc5716bf3',
    localGlb: '/models/nimitz_carrier.glb',
  },
  {
    slot: 'tank',
    title: 'T-90SM Main Battle Tank (Reactive Armor)',
    author: 'MirzaArrafiERV_45',
    license: 'CC BY (Sketchfab Free Download)',
    url: 'https://sketchfab.com/3d-models/t-90sm-main-battle-tank-c7b94156543b4f988899738f61536b1d',
    localGlb: '/models/mbt_tank.glb',
  },
  {
    slot: 'helicopter',
    title: 'Modern Attack Gunship Rotorcraft',
    author: 'JMC Designs Asset Pack',
    license: 'Bundled GLB',
    url: 'https://sketchfab.com/search?q=attack+helicopter&type=models&features=downloadable',
    localGlb: '/models/attack_helicopter.glb',
  },
];

export interface DifficultyTier {
  label: string;
  bulletSpeedMult: number;
  densityMult: number;
  hpMult: number;
}

export function getDifficultyTier(stage: number): DifficultyTier {
  if (stage <= 5) return { label: 'Recruit', bulletSpeedMult: 1.0, densityMult: 1.0, hpMult: 1.0 };
  if (stage <= 10) return { label: 'Veteran', bulletSpeedMult: 1.2, densityMult: 1.25, hpMult: 1.4 };
  if (stage <= 15) return { label: 'Ace', bulletSpeedMult: 1.42, densityMult: 1.5, hpMult: 1.9 };
  if (stage <= 20) return { label: 'Nightmare', bulletSpeedMult: 1.65, densityMult: 1.8, hpMult: 2.5 };
  return { label: 'Supreme Chaos', bulletSpeedMult: 1.95, densityMult: 2.15, hpMult: 3.2 };
}

export type TheaterZoneId = 'ocean' | 'desert' | 'mountains' | 'military_camp' | 'city_view';

export interface TheaterZoneSpec {
  index: number;
  id: TheaterZoneId;
  name: string;
  subtitle: string;
  previewBrief: string;
  skyTop: string;
  fogColor: string;
  surfaceColor: string;
  sunColor: string;
  hemiSky: string;
  hemiGround: string;
  sunIntensity: number;
}

export const THEATER_ZONES: TheaterZoneSpec[] = [
  {
    index: 0,
    id: 'ocean',
    name: 'Scene 1 · Ocean & Coastal Strike',
    subtitle: 'Deep Moving Ocean · Seafoam Reefs · Nimitz Carrier Group',
    previewBrief:
      'Open maritime strike corridor across deep rolling ocean swells, sunlit seafoam coastlines, jagged coastal ridges, and patrolling aircraft carriers.',
    skyTop: '#071324',
    fogColor: '#0E223A',
    surfaceColor: '#051A2E',
    sunColor: '#FFDFB0',
    hemiSky: '#4B6B8F',
    hemiGround: '#090F1A',
    sunIntensity: 2.15,
  },
  {
    index: 1,
    id: 'desert',
    name: 'Scene 2 · Scorched Dune Dunes & Mesas',
    subtitle: 'Wind-Swept Sand Dunes · Eroded Sandstone Mesas · Heat Haze',
    previewBrief:
      'Low-altitude supersonic sweeps over sculpted rolling sand dunes, wind-rippled canyon corridors, sandstone plateaus, and warm golden-hour desert haze.',
    skyTop: '#1F130C',
    fogColor: '#3B2416',
    surfaceColor: '#8B623B',
    sunColor: '#FFD19A',
    hemiSky: '#8F6A4A',
    hemiGround: '#1F140C',
    sunIntensity: 2.25,
  },
  {
    index: 2,
    id: 'mountains',
    name: 'Scene 3 · High Alpine Mountain Ranges',
    subtitle: 'Jagged Snow-Capped Peaks · Glacial Valleys · Deep Shadows',
    previewBrief:
      'Thread the needle between towering jagged alpine peaks, snow-dusted granite ridges, and deep shadowed mountain valleys.',
    skyTop: '#0B1624',
    fogColor: '#16283D',
    surfaceColor: '#3D4856',
    sunColor: '#E8F1FF',
    hemiSky: '#6885A8',
    hemiGround: '#0F1722',
    sunIntensity: 2.1,
  },
  {
    index: 3,
    id: 'military_camp',
    name: 'Scene 4 · Fortified Military Forward Base',
    subtitle: 'Animated Radar Dishes · Dual AA Turrets · Bunkers & Convoys',
    previewBrief:
      'Strike a heavily fortified forward operating base featuring sweeping rotating radar arrays, active anti-aircraft batteries, concrete bunkers, and armored 6x6 convoys.',
    skyTop: '#111816',
    fogColor: '#1E2923',
    surfaceColor: '#353C2E',
    sunColor: '#FFE2B5',
    hemiSky: '#607063',
    hemiGround: '#131712',
    sunIntensity: 2.1,
  },
  {
    index: 4,
    id: 'city_view',
    name: 'Scene 5 · Metropolitan Skyline Corridor',
    subtitle: 'Sculpted Glass Skyscrapers · Stayed Bridges · Paved Avenues',
    previewBrief:
      'Urban aerial supremacy above dense multi-tier glass skyscrapers, cable-stayed highway bridges, and illuminated metropolitan avenues.',
    skyTop: '#08101E',
    fogColor: '#122036',
    surfaceColor: '#1E2530',
    sunColor: '#FFD5A6',
    hemiSky: '#526D8F',
    hemiGround: '#0B1018',
    sunIntensity: 2.15,
  },
];

export type EnemyTierLevel = 1 | 2 | 3 | 4 | 5;

export interface EnemyUpgradeTier {
  tier: EnemyTierLevel;
  title: string;
  camoPalette: [string, string, string];
  accentHex: string;
  hpMult: number;
  fireRateMult: number;
}

export function getEnemyUpgradeTier(stage: number): EnemyUpgradeTier {
  const tier = Math.min(5, Math.floor(Math.max(1, stage - 1) / 5) + 1) as EnemyTierLevel;
  if (tier === 1) {
    return {
      tier: 1,
      title: 'Standard Vanguard',
      camoPalette: ['#4A553B', '#353F2B', '#626E4E'],
      accentHex: '#D97706',
      hpMult: 1.0,
      fireRateMult: 1.0,
    };
  }
  if (tier === 2) {
    return {
      tier: 2,
      title: 'Heavy Assault Retrofit',
      camoPalette: ['#5A4A38', '#3B3530', '#70604A'],
      accentHex: '#EA580C',
      hpMult: 1.25,
      fireRateMult: 1.12,
    };
  }
  if (tier === 3) {
    return {
      tier: 3,
      title: 'Siege & Electronic Warfare',
      camoPalette: ['#334155', '#1E293B', '#475569'],
      accentHex: '#0284C7',
      hpMult: 1.55,
      fireRateMult: 1.24,
    };
  }
  if (tier === 4) {
    return {
      tier: 4,
      title: 'Experimental Prototype Division',
      camoPalette: ['#111827', '#1F2937', '#0B0F17'],
      accentHex: '#0EA5E9',
      hpMult: 1.9,
      fireRateMult: 1.36,
    };
  }
  return {
    tier: 5,
    title: 'Apex Dreadnought Arsenal',
    camoPalette: ['#1F242D', '#581C1C', '#11151C'],
    accentHex: '#DC2626',
    hpMult: 2.35,
    fireRateMult: 1.5,
  };
}

export type BossArchetype = 'carrier' | 'dreadnought' | 'tank_column' | 'satellite';

export const BOSS_ARCHETYPE_SUBTITLES: Record<BossArchetype, string> = {
  carrier: 'Nimitz-Class Flagship Carrier',
  dreadnought: 'Heavy Aerial Dreadnought',
  tank_column: 'Armored Heavy Tank Command',
  satellite: 'Stratosphere Command Dreadnought',
};

const COMMANDER_RANKS = [
  'Supreme Warlord',
  'Grand Marshal',
  'Field Marshal',
  'High Admiral',
  'Arch-Strategist',
  'Iron Chancellor',
  'Overlord',
  'Fleet General',
  'Strike Commander',
  'Dread Marshal',
];

const COMMANDER_SURNAMES = [
  'Vespera',
  'Kaelen',
  'Thorne',
  'Malakor',
  'Zora',
  'Vance',
  'Draven',
  'Korvus',
  'Valkor',
  'Tarkus',
  'Soren',
  'Krieg',
  'Voron',
  'Richter',
  'Cassian',
  'Vexen',
  'Moros',
  'Cinder',
];

const COMMANDER_EPITHETS = [
  "'Iron-Fang'",
  "'Storm-Breaker'",
  "'Ash-Bringer'",
  "'Valkyrie'",
  "'Black-Sun'",
  "'Siege-Lord'",
  "'Sky-Reaver'",
  "'Steel-Wraith'",
  "'Razor-Wing'",
  "'Hell-Lance'",
  "'Void-Caller'",
  "'Dread-Talon'",
  "'Blitz-Hammer'",
  "'Cold-Horizon'",
  "'War-Hawk'",
  "'Aegis-Bane'",
];

const usedBossFullNames = new Set<string>();
const usedBossIdentityKeys = new Set<string>();

export function resetUsedBossNames() {
  usedBossFullNames.clear();
  usedBossIdentityKeys.clear();
}

export function generateBossCommanderName(stage: number, extraSeed = 0): string {
  const maxAttempts = COMMANDER_RANKS.length * COMMANDER_SURNAMES.length;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rIdx = (stage * 3 + extraSeed + attempt * 5) % COMMANDER_RANKS.length;
    const sIdx = (stage * 7 + extraSeed * 3 + attempt * 11) % COMMANDER_SURNAMES.length;
    const eIdx = (stage * 5 + extraSeed * 7 + attempt * 13) % COMMANDER_EPITHETS.length;
    const rank = COMMANDER_RANKS[rIdx];
    const surname = COMMANDER_SURNAMES[sIdx];
    const epithet = COMMANDER_EPITHETS[eIdx];
    const useEpithet = (stage + attempt + extraSeed) % 2 === 0;
    const candidate = useEpithet ? `${rank} ${surname} ${epithet}` : `${rank} ${surname} ${COMMANDER_SURNAMES[(sIdx + 5) % COMMANDER_SURNAMES.length]}`;
    const identityKey = `${surname}|${useEpithet ? epithet : COMMANDER_SURNAMES[(sIdx + 5) % COMMANDER_SURNAMES.length]}`;

    if (!usedBossFullNames.has(candidate) && !usedBossIdentityKeys.has(identityKey)) {
      usedBossFullNames.add(candidate);
      usedBossIdentityKeys.add(identityKey);
      return candidate;
    }
  }

  // Fallback unique suffix only if every single combination in a marathon >180-boss run is exhausted
  const serial = usedBossFullNames.size + 1;
  const rank = COMMANDER_RANKS[stage % COMMANDER_RANKS.length];
  const surname = COMMANDER_SURNAMES[(stage + serial) % COMMANDER_SURNAMES.length];
  const fallback = `${rank} ${surname} Division-${serial}`;
  usedBossFullNames.add(fallback);
  return fallback;
}

export interface ZoneVictorySummary {
  clearedZone: TheaterZoneSpec;
  nextZone: TheaterZoneSpec;
  defeatedCommanders: string[];
  totalCommandersDefeated: number;
  nextStage: number;
}

export interface HudSnapshot {
  score: number;
  stage: number;
  stageTimer: number;
  tierLabel: string;
  biomeName: string;
  zoneIndex: number;
  zoneProgress: number;
  lives: number;
  infiniteLives: boolean;
  weaponLevel: number;
  overdriveRemaining: number;
  bombs: number;
  dronesCount: number;
  droneOverclockRemaining: number;
  bossName: string | null;
  upcomingBossName: string | null;
  bossHpRatio: number;
  warningActive: boolean;
  fps: number;
  frameMs: number;
  squadCount: number;
  quality: QualityMode;
  ammoStyle: AmmoStyleId;
  modelsLoaded: number;
  modelsTotal: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_sortie', title: 'First Launch', description: 'Complete your first 3D sortie wave.' },
  { id: 'boss_slayer', title: 'Warlord Breaker', description: 'Defeat your first Supreme Warlord.' },
  { id: 'overdrive_ace', title: 'Overdrive Ace', description: 'Trigger Level 5 Max Overdrive.' },
  { id: 'top_collector', title: 'Apex Collector', description: 'Grab a Gold Core in the top 30% zone for 10,000 pts.' },
  { id: 'veteran_pilot', title: 'Veteran Wings', description: 'Reach Stage 6 (Veteran Difficulty).' },
  { id: 'ace_pilot', title: 'Ace Supremacy', description: 'Reach Stage 11 (Ace Difficulty).' },
];

export interface ErrorLogItem {
  id: string;
  timestamp: string;
  source: string;
  message: string;
}

export interface FeedbackItem {
  id: string;
  timestamp: string;
  category: string;
  message: string;
}
