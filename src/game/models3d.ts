import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createAmmoCratePBR,
  createCamouflagePBR,
  createCarbonFiberPBR,
  createCarrierDeckPBR,
  createDroneCrystalBadgeTexture,
  createEmblemBadgeTexture,
  createLifeCrystalBadgeTexture,
  createSkyscraperFacadePBR,
  PBRTextureSet,
} from './materials3d';
import { EnemyTierLevel, FighterSpec, getEnemyUpgradeTier } from './types';
import { createAfterburnerShaderMaterial, getSharedAfterburnerGeometry } from './vfx3d';

export type AssetSlotKey =
  | 'f22'
  | 'fa18'
  | 'stealth'
  | 'helicopter'
  | 'tank'
  | 'carrier'
  | 'dreadnought'
  | 'missile'
  | 'tracer'
  | 'casing'
  | 'ammo_crate'
  | 'cartridge_belt'
  | 'crystal_core'
  | 'joystick'
  | 'camp_radar'
  | 'camp_aa'
  | 'camp_bunker'
  | 'camp_truck'
  | 'camp_watchtower'
  | 'city_skyscraper'
  | 'city_bridge'
  | 'bomb_button'
  | 'drone';

export interface LoadedMilitaryModels {
  templates: Record<AssetSlotKey, THREE.Group>;
  textures: PBRTextureSet[];
  enemyJetCamos: PBRTextureSet[];
  enemyTankCamos: PBRTextureSet[];
  enemyTierCamos: PBRTextureSet[];
  pBadgeTex: THREE.CanvasTexture;
  fBadgeTex: THREE.CanvasTexture;
  lifeBadgeTex: THREE.CanvasTexture;
  droneBadgeTex: THREE.CanvasTexture;
  dispose: () => void;
}

const ASSET_URLS: Record<AssetSlotKey, string> = {
  f22: '/models/f22_raptor.glb',
  fa18: '/models/fa18_hornet.glb',
  stealth: '/models/stealth_interceptor.glb',
  helicopter: '/models/attack_helicopter.glb',
  tank: '/models/mbt_tank.glb',
  carrier: '/models/nimitz_carrier.glb',
  dreadnought: '/models/dreadnought_boss.glb',
  missile: '/models/missile.glb',
  tracer: '/models/tracer_round.glb',
  casing: '/models/shell_casing.glb',
  ammo_crate: '/models/ammo_crate.glb',
  cartridge_belt: '/models/cartridge_belt.glb',
  crystal_core: '/models/crystal_core.glb',
  joystick: '/models/flight_joystick.glb',
  camp_radar: '/models/camp_radar.glb',
  camp_aa: '/models/camp_aa_turret.glb',
  camp_bunker: '/models/camp_bunker.glb',
  camp_truck: '/models/camp_truck.glb',
  camp_watchtower: '/models/camp_watchtower.glb',
  city_skyscraper: '/models/city_skyscraper.glb',
  city_bridge: '/models/city_bridge.glb',
  bomb_button: '/models/tactical_bomb_button.glb',
  drone: '/models/stealth_drone.glb',
};

export function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (!obj.userData?.sharedGeo) {
        obj.geometry?.dispose();
      }
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose());
      } else {
        obj.material?.dispose();
      }
    } else if (obj instanceof THREE.Sprite) {
      obj.material.dispose();
    }
  });
}

function enableShadows(group: THREE.Object3D) {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/**
 * Extracts and merges ALL sculpted child meshes from a loaded GLB group into a single
 * vertex-colored BufferGeometry so InstancedMesh preserves fins, canards, nose cones,
 * brass jackets, and compact exhaust nozzles.
 */
export function extractSculptedGeometry(group: THREE.Object3D): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      let g = obj.geometry.clone();
      if (g.index) {
        const nonIdx = g.toNonIndexed();
        g.dispose();
        g = nonIdx;
      }
      g.applyMatrix4(obj.matrixWorld);
      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      const posAttr = g.attributes.position;
      if (!posAttr || posAttr.count === 0) {
        g.dispose();
        return;
      }

      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat && 'color' in mat && (mat as THREE.MeshStandardMaterial).color instanceof THREE.Color) {
        tmpColor.copy((mat as THREE.MeshStandardMaterial).color);
      } else {
        tmpColor.setHex(0x64748b);
      }

      const colors = new Float32Array(posAttr.count * 3);
      for (let i = 0; i < posAttr.count; i++) {
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));

      // Keep consistent attributes across all parts for mergeGeometries
      if (!g.attributes.uv) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
      }
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'color') {
          g.deleteAttribute(attrName);
        }
      }
      parts.push(g);
    }
  });

  if (parts.length === 0) return new THREE.BufferGeometry();
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.BufferGeometry();
}

/**
 * Loads all 23 binary .glb military, joystick, bomb button, drone, camp, and city models through THREE.GLTFLoader & LoadingManager,
 * and enhances surfaces with procedural PBR albedo/roughness/metalness/normal maps.
 */
export async function loadAllMilitaryModels(
  anisotropy: number,
  onProgress?: (loaded: number, total: number) => void
): Promise<LoadedMilitaryModels> {
  const manager = new THREE.LoadingManager();
  let lastLoaded = 0;
  const total = Object.keys(ASSET_URLS).length;

  manager.onProgress = (_url, loaded, tot) => {
    lastLoaded = loaded;
    onProgress?.(loaded, tot);
  };

  const loader = new GLTFLoader(manager);
  const entries = await Promise.all(
    (Object.keys(ASSET_URLS) as AssetSlotKey[]).map(async (key) => {
      const gltf = await loader.loadAsync(ASSET_URLS[key]);
      lastLoaded += 1;
      onProgress?.(Math.min(total, lastLoaded), total);
      enableShadows(gltf.scene);
      return [key, gltf.scene] as const;
    })
  );

  const templates = Object.fromEntries(entries) as Record<AssetSlotKey, THREE.Group>;
  const textures: PBRTextureSet[] = [];

  const tankTex = createCamouflagePBR(['#5A523F', '#3F4A33', '#7A6C50'], '#3F4A33', anisotropy, 512);
  const heliTex = createCamouflagePBR(['#3C4A36', '#2B3527', '#4D5B44'], '#2B3527', anisotropy, 512);
  const deckTex = createCarrierDeckPBR(anisotropy, 512);
  const hullTex = createCamouflagePBR(['#64748B', '#475569', '#94A3B8'], '#334155', anisotropy, 512);
  const crateTex = createAmmoCratePBR(anisotropy, 256);
  const carbonTex = createCarbonFiberPBR(anisotropy, 256);
  const facadeTex = createSkyscraperFacadePBR(anisotropy, 256);
  const droneCamo = createCamouflagePBR(['#1E293B', '#334155', '#0F172A'], '#22D3EE', anisotropy, 256);
  textures.push(tankTex, heliTex, deckTex, hullTex, crateTex, carbonTex, facadeTex, droneCamo);

  // Distinct randomized camouflage liveries so enemies are never identical clones
  const enemyJetCamos: PBRTextureSet[] = [
    createCamouflagePBR(['#451A1A', '#7F1D1D', '#1F2937'], '#EF4444', anisotropy, 256),
    createCamouflagePBR(['#2E3A47', '#475569', '#1E293B'], '#F97316', anisotropy, 256),
    createCamouflagePBR(['#6E583D', '#8C704D', '#4A3B28'], '#D97706', anisotropy, 256),
    createCamouflagePBR(['#3B4934', '#516347', '#263022'], '#DC2626', anisotropy, 256),
  ];
  const enemyTankCamos: PBRTextureSet[] = [
    tankTex,
    createCamouflagePBR(['#8B7355', '#A68B6B', '#5C4934'], '#6B563E', anisotropy, 256),
    createCamouflagePBR(['#475569', '#64748B', '#334155'], '#1E293B', anisotropy, 256),
    createCamouflagePBR(['#3F4A33', '#2B3527', '#556146'], '#1F2937', anisotropy, 256),
  ];

  // Progressive 5-stage enemy upgrade camos (Standard -> Urban/Desert Splinter -> Digital Hex -> Stealth Obsidian -> Apex Crimson-Gunmetal)
  const enemyTierCamos: PBRTextureSet[] = ([1, 5, 11, 16, 21] as const).map((st) => {
    const tInfo = getEnemyUpgradeTier(st);
    return createCamouflagePBR(tInfo.camoPalette, tInfo.accentHex, anisotropy, 256);
  });

  applyTextureSetToGroup(templates.tank, tankTex, ['tank_camo', 'era_reactive']);
  applyTextureSetToGroup(templates.helicopter, heliTex, ['olive_camo']);
  applyTextureSetToGroup(templates.carrier, deckTex, ['carrier_deck']);
  applyTextureSetToGroup(templates.carrier, hullTex, ['carrier_hull', 'carrier_island']);
  applyTextureSetToGroup(templates.dreadnought, hullTex, ['dreadnought_armor']);
  applyTextureSetToGroup(templates.ammo_crate, crateTex, ['crate_steel']);
  applyTextureSetToGroup(templates.joystick, carbonTex, ['carbon_fiber']);
  applyTextureSetToGroup(templates.bomb_button, carbonTex, ['carbon_fiber']);
  applyTextureSetToGroup(templates.drone, droneCamo, ['stealth_airframe', 'stealth_ram_trim']);
  applyTextureSetToGroup(templates.city_skyscraper, facadeTex, ['facade_glass']);

  const pBadgeTex = createEmblemBadgeTexture('P', '#00D8FF');
  const fBadgeTex = createEmblemBadgeTexture('F', '#A855F7');
  const lifeBadgeTex = createLifeCrystalBadgeTexture();
  const droneBadgeTex = createDroneCrystalBadgeTexture();

  return {
    templates,
    textures,
    enemyJetCamos,
    enemyTankCamos,
    enemyTierCamos,
    pBadgeTex,
    fBadgeTex,
    lifeBadgeTex,
    droneBadgeTex,
    dispose: () => {
      pBadgeTex.dispose();
      fBadgeTex.dispose();
      lifeBadgeTex.dispose();
      droneBadgeTex.dispose();
      textures.forEach((t) => t.dispose());
      enemyJetCamos.forEach((t) => t.dispose());
      enemyTankCamos.slice(1).forEach((t) => t.dispose());
      enemyTierCamos.forEach((t) => t.dispose());
      Object.values(templates).forEach((g) => disposeObject3D(g));
    },
  };
}

export function applyTextureSetToGroup(
  group: THREE.Object3D,
  tex: PBRTextureSet,
  targetMaterialNames?: string[]
) {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
      if (targetMaterialNames && !targetMaterialNames.includes(child.material.name)) {
        return;
      }
      const cloned = child.material.clone();
      cloned.map = tex.map;
      cloned.roughnessMap = tex.roughnessMap;
      cloned.metalnessMap = tex.metalnessMap;
      cloned.normalMap = tex.normalMap;
      cloned.normalScale.set(0.85, 0.85);
      cloned.color.setHex(0xffffff);
      cloned.needsUpdate = true;
      child.material = cloned;
    }
  });
}

/**
 * Instantiates a realistic 3D pickup from sculpted .glb assets:
 * - 'P': Faceted blue refractive crystal core with metallic rim & glowing 'P' emblem
 * - 'F': Faceted violet overdrive crystal core with metallic rim & glowing 'F' emblem
 * - 'LIFE': Faceted emerald/crimson 1UP crystal core
 * - 'DRONE': Faceted gold/cyan wingman crystal core with 'D' emblem
 * - 'B': Stenciled steel military ammo crate
 * - 'COIN': Belted brass 20mm cartridges & copper shells
 */
export function instantiatePickupFromGlb(
  type: 'P' | 'F' | 'B' | 'COIN' | 'LIFE' | 'DRONE',
  assets: LoadedMilitaryModels,
  isSoftwareGl: boolean
): THREE.Group {
  if (type === 'P' || type === 'F' || type === 'LIFE' || type === 'DRONE') {
    const group = assets.templates.crystal_core.clone(true);
    const isP = type === 'P';
    const isLife = type === 'LIFE';
    const isDrone = type === 'DRONE';
    const crystalHex = isDrone ? 0xfbbf24 : isLife ? 0x10b981 : isP ? 0x00d8ff : 0xa855f7;
    const emissiveHex = isDrone ? 0x0ea5e9 : isLife ? 0xe11d48 : isP ? 0x0284c7 : 0x7e22ce;

    group.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
        if (child.material.name === 'crystal_prism') {
          if (isSoftwareGl) {
            const m = child.material.clone();
            m.color.setHex(crystalHex);
            m.emissive.setHex(emissiveHex);
            m.emissiveIntensity = isDrone || isLife ? 1.55 : 1.38;
            m.roughness = 0.08;
            m.metalness = 0.15;
            m.transparent = true;
            m.opacity = 0.92;
            child.material = m;
          } else {
            child.material = new THREE.MeshPhysicalMaterial({
              color: crystalHex,
              emissive: emissiveHex,
              emissiveIntensity: isDrone || isLife ? 1.62 : 1.42,
              metalness: 0.05,
              roughness: 0.06,
              transmission: 0.84,
              ior: 1.72,
              thickness: 1.15,
              clearcoat: 1.0,
              clearcoatRoughness: 0.06,
            });
          }
        } else {
          child.material = child.material.clone();
        }
      }
    });

    // Floating crisp 'P' / 'F' / '1UP' / 'D' emblem badge
    const badgeMap = isDrone
      ? assets.droneBadgeTex
      : isLife
        ? assets.lifeBadgeTex
        : isP
          ? assets.pBadgeTex
          : assets.fBadgeTex;
    const spriteMat = new THREE.SpriteMaterial({
      map: badgeMap,
      transparent: true,
      depthTest: false,
    });
    const badge = new THREE.Sprite(spriteMat);
    const badgeSize = isLife || isDrone ? 1.42 : 1.25;
    badge.scale.set(badgeSize, badgeSize, 1);
    badge.position.set(0, 0.35, 0);
    group.add(badge);
    group.scale.setScalar(isLife || isDrone ? 1.38 : 1.25);
    return group;
  }

  if (type === 'B') {
    const crate = assets.templates.ammo_crate.clone(true);
    crate.traverse((c) => {
      if (c instanceof THREE.Mesh && c.material instanceof THREE.Material) {
        c.material = c.material.clone();
      }
    });
    crate.scale.setScalar(1.15);
    return crate;
  }

  // 'COIN' -> Belted brass cartridges & ordnance shells
  const belt = assets.templates.cartridge_belt.clone(true);
  belt.traverse((c) => {
    if (c instanceof THREE.Mesh && c.material instanceof THREE.Material) {
      c.material = c.material.clone();
    }
  });
  belt.scale.setScalar(1.2);
  return belt;
}

/**
 * Instantiates a miniature 3D Autonomous Stealth Drone Wingman from stealth_drone.glb.
 */
export function instantiateStealthDroneFromGlb(templates: Record<AssetSlotKey, THREE.Group>): THREE.Group {
  const clone = templates.drone.clone(true);
  const burnerMats: THREE.ShaderMaterial[] = [];
  const sharedBurnerGeo = getSharedAfterburnerGeometry();

  clone.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
      if (child.material.name === 'afterburner_core') {
        const shaderMat = createAfterburnerShaderMaterial(false);
        shaderMat.uniforms.uThrottle.value = 0.24;
        child.geometry = sharedBurnerGeo;
        child.userData.sharedGeo = true;
        child.material = shaderMat;
        child.scale.set(0.72, 0.72, 0.58);
        child.castShadow = false;
        child.receiveShadow = false;
        burnerMats.push(shaderMat);
        return;
      }
      const m = child.material.clone();
      if (m.name === 'drone_sensor') {
        m.emissive.setHex(0x00d8ff);
        m.emissiveIntensity = 1.55;
      }
      child.material = m;
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  clone.userData.afterburnerMats = burnerMats;
  clone.scale.setScalar(0.36);
  return clone;
}

/**
 * Instantiates one of the 6 playable fighters from its loaded .glb template with unique PBR camo
 * and shader-driven volumetric jet engine afterburners with standing Mach shock diamonds.
 */
export function instantiateFighterFromGlb(
  fighter: FighterSpec,
  templates: Record<AssetSlotKey, THREE.Group>,
  anisotropy: number,
  isEnemyHostile = false,
  sharedCamo?: PBRTextureSet
): { group: THREE.Group; disposeExtra: () => void } {
  const slot: AssetSlotKey = fighter.glbPath.includes('fa18')
    ? 'fa18'
    : fighter.glbPath.includes('stealth')
      ? 'stealth'
      : 'f22';

  const clone = templates[slot].clone(true);
  const ownedCamo = sharedCamo
    ? null
    : isEnemyHostile
      ? createCamouflagePBR(['#451A1A', '#7F1D1D', '#1F2937'], '#EF4444', anisotropy, 256)
      : createCamouflagePBR(fighter.camoPalette, fighter.primaryColor, anisotropy, 512);
  const camo = sharedCamo ?? ownedCamo!;
  const burnerMats: THREE.ShaderMaterial[] = [];
  const sharedBurnerGeo = getSharedAfterburnerGeometry();

  clone.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
      if (child.name === 'Afterburner' || child.material.name === 'afterburner_core') {
        const shaderMat = createAfterburnerShaderMaterial(isEnemyHostile);
        shaderMat.uniforms.uThrottle.value = isEnemyHostile ? 0.52 : 0.24;
        child.geometry = sharedBurnerGeo;
        child.userData.sharedGeo = true;
        child.material = shaderMat;
        child.castShadow = false;
        child.receiveShadow = false;
        child.renderOrder = 4;
        burnerMats.push(shaderMat);
        return;
      }

      const m = child.material.clone();
      if (m.name === 'stealth_airframe' || m.name === 'naval_gray' || m.name === 'stealth_ram_trim') {
        m.map = camo.map;
        m.roughnessMap = camo.roughnessMap;
        m.metalnessMap = camo.metalnessMap;
        m.normalMap = camo.normalMap;
        m.normalScale.set(0.7, 0.7);
        m.color.setHex(0xffffff);
      }
      m.needsUpdate = true;
      child.material = m;
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  clone.userData.afterburnerMats = burnerMats;

  return {
    group: clone,
    disposeExtra: () => {
      ownedCamo?.dispose();
      disposeObject3D(clone);
    },
  };
}

function createSculptedPolygon(points: [number, number][], depth: number, bevel = 0.02): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Attaches visible sculpted 3D military hardware upgrades to enemy aircraft, helicopters,
 * tanks, and bosses for every 5-stage tier progression (Tier 2..Tier 5).
 * Strictly uses sculpted LatheGeometry and beveled ExtrudeGeometry — zero primitive cubes/spheres/cylinders.
 */
export function attachTierUpgradeHardware(
  root: THREE.Group,
  kind: 'jet' | 'heli' | 'tank' | 'boss',
  tier: EnemyTierLevel
) {
  if (tier <= 1) return;

  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.82,
    roughness: 0.3,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x181f2a,
    metalness: 0.78,
    roughness: 0.34,
  });
  const amberHeatMat = new THREE.MeshStandardMaterial({
    color: 0xb45309,
    emissive: 0xd95f00,
    emissiveIntensity: 0.95,
    metalness: 0.55,
    roughness: 0.3,
  });
  const cobaltCoilMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    emissive: 0x0088ee,
    emissiveIntensity: 1.05,
    metalness: 0.45,
    roughness: 0.25,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.55,
    metalness: 0.72,
    roughness: 0.32,
  });

  const isBoss = kind === 'boss';
  const spanScale = isBoss ? 1.85 : kind === 'tank' ? 1.15 : 1.0;

  // TIER 2+: Heavy Assault Retrofit (Podded Autocannons, Slat Armor, Drop Fuel Tanks, Sensor Dome)
  if (tier >= 2) {
    const podGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -0.95),
        new THREE.Vector2(0.16, -0.7),
        new THREE.Vector2(0.18, 0.55),
        new THREE.Vector2(0.08, 0.85),
        new THREE.Vector2(0.01, 0.9),
      ],
      10
    );
    podGeo.rotateX(Math.PI / 2);

    const barrelGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.055, -1.55),
        new THREE.Vector2(0.06, -0.75),
        new THREE.Vector2(0.03, -0.72),
      ],
      8
    );
    barrelGeo.rotateX(Math.PI / 2);

    const sideOff = kind === 'tank' ? 0.95 : 1.75 * spanScale;
    const py = kind === 'tank' ? 0.95 : -0.15;
    [-sideOff, sideOff].forEach((px) => {
      const pod = new THREE.Mesh(podGeo, gunmetalMat);
      pod.position.set(px, py, 0.2);
      pod.castShadow = true;
      root.add(pod);

      const brl = new THREE.Mesh(barrelGeo, obsidianMat);
      brl.position.set(px, py, 0.05);
      root.add(brl);
    });

    // Dorsal tactical radar sensor dome
    const domeGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.32, 0),
        new THREE.Vector2(0.28, 0.16),
        new THREE.Vector2(0.14, 0.28),
        new THREE.Vector2(0.01, 0.32),
      ],
      12
    );
    const dome = new THREE.Mesh(domeGeo, obsidianMat);
    dome.position.set(0, kind === 'tank' ? 1.48 : 0.65 * spanScale, 0.4);
    root.add(dome);

    if (kind === 'tank' || isBoss) {
      // Bolt-on angled slat armor skirts
      const slatGeo = createSculptedPolygon(
        [
          [-0.12, -0.25],
          [0.14, -0.25],
          [0.08, 0.25],
          [-0.08, 0.25],
        ],
        2.6 * spanScale,
        0.02
      );
      [-1.35 * spanScale, 1.35 * spanScale].forEach((sx) => {
        const slat = new THREE.Mesh(slatGeo, gunmetalMat);
        slat.position.set(sx, 0.55, 0.1);
        root.add(slat);
      });
    }
  }

  // TIER 3+: Siege & Electronic Warfare (VLS Missile Pods, Spinning AWACS Dish, Amber Heat Vents)
  if (tier >= 3) {
    const vlsGeo = createSculptedPolygon(
      [
        [-0.36, -0.18],
        [0.36, -0.18],
        [0.28, 0.22],
        [-0.28, 0.22],
      ],
      0.95,
      0.025
    );
    const vls = new THREE.Mesh(vlsGeo, gunmetalMat);
    vls.position.set(0, kind === 'tank' ? 1.45 : 0.72 * spanScale, 0.9);
    root.add(vls);

    // Spinning AWACS / EW radar dish ('TierRadarDish' rotated in engine3d update loop)
    const dishGroup = new THREE.Group();
    dishGroup.name = 'TierRadarDish';
    dishGroup.position.set(0, kind === 'tank' ? 1.95 : 1.15 * spanScale, 0.75);
    const dishGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.58, 0),
        new THREE.Vector2(0.62, 0.1),
        new THREE.Vector2(0.45, 0.16),
        new THREE.Vector2(0.02, 0.18),
      ],
      14
    );
    const dish = new THREE.Mesh(dishGeo, obsidianMat);
    const finGeo = createSculptedPolygon(
      [
        [-0.55, -0.06],
        [0.55, -0.06],
        [0.45, 0.14],
        [-0.45, 0.14],
      ],
      0.08,
      0.015
    );
    const fin = new THREE.Mesh(finGeo, amberHeatMat);
    fin.position.set(0, 0.16, 0);
    dishGroup.add(dish, fin);
    root.add(dishGroup);

    // Glowing amber heat-shield vents along flanks
    const ventGeo = createSculptedPolygon(
      [
        [-0.14, -0.1],
        [0.14, -0.1],
        [0.1, 0.12],
        [-0.1, 0.12],
      ],
      0.85,
      0.015
    );
    [-1.15 * spanScale, 1.15 * spanScale].forEach((vx) => {
      const vent = new THREE.Mesh(ventGeo, amberHeatMat);
      vent.position.set(vx, 0.35, 1.1);
      root.add(vent);
    });
  }

  // TIER 4+: Experimental Prototype Division (Forward Canards, Cobalt-Blue Railgun Emitters, Cooling Coils)
  if (tier >= 4) {
    const canardGeo = createSculptedPolygon(
      [
        [0, -0.45],
        [1.15 * spanScale, -0.1],
        [1.0 * spanScale, 0.28],
        [0, 0.25],
      ],
      0.05,
      0.015
    );
    canardGeo.rotateX(Math.PI / 2);

    if (kind === 'jet' || isBoss) {
      const rc = new THREE.Mesh(canardGeo, obsidianMat);
      rc.position.set(0.45 * spanScale, 0.08, -1.65 * spanScale);
      const lc = new THREE.Mesh(canardGeo, obsidianMat);
      lc.scale.x = -1;
      lc.position.set(-0.45 * spanScale, 0.08, -1.65 * spanScale);
      root.add(rc, lc);
    }

    // Shoulder-mounted cobalt-blue railgun emitters + cooling coils
    const railGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.02, -1.6),
        new THREE.Vector2(0.11, -1.2),
        new THREE.Vector2(0.13, 0.6),
        new THREE.Vector2(0.06, 0.75),
      ],
      10
    );
    railGeo.rotateX(Math.PI / 2);
    const coilGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.14, -0.85),
        new THREE.Vector2(0.16, -0.7),
        new THREE.Vector2(0.16, -0.25),
        new THREE.Vector2(0.14, -0.1),
      ],
      10
    );
    coilGeo.rotateX(Math.PI / 2);

    const rx = (kind === 'tank' ? 1.1 : 1.25) * spanScale;
    const ry = kind === 'tank' ? 1.25 : 0.42 * spanScale;
    [-rx, rx].forEach((px) => {
      const rail = new THREE.Mesh(railGeo, obsidianMat);
      rail.position.set(px, ry, -0.2);
      const coil = new THREE.Mesh(coilGeo, cobaltCoilMat);
      coil.position.set(px, ry, -0.2);
      root.add(rail, coil);
    });
  }

  // TIER 5: Apex Dreadnought Arsenal (Quad Missile Racks, Twin Mortar Turrets, Shield Pylons, Crimson Insignia)
  if (tier >= 5) {
    const rackGeo = createSculptedPolygon(
      [
        [-0.45, -0.16],
        [0.45, -0.16],
        [0.38, 0.24],
        [-0.38, 0.24],
      ],
      1.15,
      0.025
    );
    const pylonGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.02, -0.55),
        new THREE.Vector2(0.18, -0.3),
        new THREE.Vector2(0.22, 0.35),
        new THREE.Vector2(0.05, 0.65),
      ],
      10
    );
    const insigniaGeo = createSculptedPolygon(
      [
        [0, -0.42],
        [0.35, 0.18],
        [0, 0.04],
        [-0.35, 0.18],
      ],
      0.06,
      0.015
    );
    insigniaGeo.rotateX(Math.PI / 2);

    [-2.15 * spanScale, 2.15 * spanScale].forEach((px) => {
      const rack = new THREE.Mesh(rackGeo, crimsonMat);
      rack.position.set(px, -0.28, 0.4);
      const pylon = new THREE.Mesh(pylonGeo, cobaltCoilMat);
      pylon.position.set(px * 0.72, 0.55 * spanScale, 0.5);
      root.add(rack, pylon);
    });

    const insignia = new THREE.Mesh(insigniaGeo, crimsonMat);
    insignia.position.set(0, kind === 'tank' ? 1.65 : 0.86 * spanScale, -0.35);
    root.add(insignia);
  }
}

/**
 * Parses a user-selected external Sketchfab / local .glb file into a normalized 3D Group.
 */
export async function parseCustomGlbFile(file: File, targetRadius = 3.6): Promise<THREE.Group> {
  const buffer = await file.arrayBuffer();
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buffer, '');
  const group = gltf.scene;

  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = (targetRadius * 2) / maxDim;

  group.position.sub(center);
  const wrapper = new THREE.Group();
  group.scale.setScalar(scale);
  wrapper.add(group);
  enableShadows(wrapper);
  return wrapper;
}
