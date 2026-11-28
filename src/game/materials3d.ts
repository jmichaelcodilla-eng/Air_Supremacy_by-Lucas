import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function createNormalFromHeight(
  heightCanvas: HTMLCanvasElement,
  strength = 2.2,
  anisotropy = 4
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const [normCanvas, normCtx] = makeCanvas(w);
  const out = normCtx.createImageData(w, h);

  const sample = (x: number, y: number) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const idx = (y * w + x) * 4;
      out.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[idx + 3] = 255;
    }
  }
  normCtx.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(normCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Generates splinter/digital tactical camouflage + panel seams + rivets PBR texture set.
 */
export function createCamouflagePBR(
  palette: [string, string, string],
  accentHex: string,
  anisotropy = 4,
  size = 512
): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = palette[0];
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(110,110,110)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(175,175,175)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(140,140,140)';
  hCtx.fillRect(0, 0, size, size);

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 28; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const col = i % 2 === 0 ? palette[1] : palette[2];
    aCtx.fillStyle = col;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let v = 0; v < 4; v++) {
      aCtx.lineTo(cx + (rand() - 0.5) * size * 0.48, cy + (rand() - 0.5) * size * 0.48);
    }
    aCtx.closePath();
    aCtx.fill();

    rCtx.fillStyle = i % 2 === 0 ? 'rgb(95,95,95)' : 'rgb(135,135,135)';
    rCtx.beginPath();
    rCtx.arc(cx, cy, size * 0.08, 0, Math.PI * 2);
    rCtx.fill();
  }

  aCtx.fillStyle = accentHex;
  aCtx.fillRect(0, size * 0.46, size, size * 0.03);

  aCtx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  aCtx.lineWidth = 2;
  hCtx.strokeStyle = 'rgb(60, 60, 60)';
  hCtx.lineWidth = 2;
  rCtx.strokeStyle = 'rgb(190, 190, 190)';
  rCtx.lineWidth = 2;

  const step = size / 4;
  for (let g = 0; g <= size; g += step) {
    aCtx.beginPath();
    aCtx.moveTo(g, 0);
    aCtx.lineTo(g, size);
    aCtx.moveTo(0, g);
    aCtx.lineTo(size, g);
    aCtx.stroke();

    hCtx.beginPath();
    hCtx.moveTo(g, 0);
    hCtx.lineTo(g, size);
    hCtx.moveTo(0, g);
    hCtx.lineTo(size, g);
    hCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(g, 0);
    rCtx.lineTo(g, size);
    rCtx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.0, anisotropy);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates high-detail Nimitz-class Carrier Flight Deck texture.
 */
export function createCarrierDeckPBR(anisotropy = 4, size = 512): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = '#2B3442';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(195,195,195)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(85,85,85)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(135,135,135)';
  hCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4000; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    const shade = (i % 3) * 14 + 34;
    aCtx.fillStyle = `rgb(${shade},${shade + 6},${shade + 14})`;
    aCtx.fillRect(x, y, 2, 2);
    hCtx.fillStyle = i % 2 === 0 ? 'rgb(155,155,155)' : 'rgb(115,115,115)';
    hCtx.fillRect(x, y, 2, 2);
  }

  aCtx.strokeStyle = '#F59E0B';
  aCtx.lineWidth = size * 0.016;
  aCtx.setLineDash([size * 0.05, size * 0.03]);
  aCtx.beginPath();
  aCtx.moveTo(size * 0.22, 0);
  aCtx.lineTo(size * 0.22, size);
  aCtx.moveTo(size * 0.78, 0);
  aCtx.lineTo(size * 0.78, size);
  aCtx.stroke();

  aCtx.setLineDash([]);
  aCtx.strokeStyle = '#F8FAFC';
  aCtx.lineWidth = size * 0.02;
  aCtx.beginPath();
  aCtx.moveTo(size * 0.5, size * 0.06);
  aCtx.lineTo(size * 0.5, size * 0.94);
  aCtx.stroke();

  mCtx.fillStyle = 'rgb(225,225,225)';
  rCtx.fillStyle = 'rgb(70,70,70)';
  [0.38, 0.62].forEach((tx) => {
    aCtx.fillStyle = '#475569';
    aCtx.fillRect(size * tx - 4, size * 0.08, 8, size * 0.84);
    mCtx.fillRect(size * tx - 4, size * 0.08, 8, size * 0.84);
    rCtx.fillRect(size * tx - 4, size * 0.08, 8, size * 0.84);
  });

  aCtx.fillStyle = '#E2E8F0';
  aCtx.font = `800 ${Math.round(size * 0.14)}px "Barlow Condensed", sans-serif`;
  aCtx.textAlign = 'center';
  aCtx.fillText('68', size * 0.5, size * 0.24);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.5, anisotropy);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates stenciled military olive-drab steel PBR textures for 3D ammo crates.
 */
export function createAmmoCratePBR(anisotropy = 4, size = 256): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = '#3F4F33';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(140,140,140)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(145,145,145)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Scratched painted steel & edge wear
  for (let i = 0; i < 600; i++) {
    const x = (i * 59) % size;
    const y = (i * 97) % size;
    aCtx.fillStyle = i % 3 === 0 ? 'rgba(203,213,225,0.14)' : 'rgba(20,25,18,0.22)';
    aCtx.fillRect(x, y, 6, 1);
    hCtx.fillStyle = i % 2 === 0 ? 'rgb(145,145,145)' : 'rgb(112,112,112)';
    hCtx.fillRect(x, y, 4, 2);
  }

  // Yellow ordnance stencil band & markings
  aCtx.fillStyle = '#F59E0B';
  aCtx.fillRect(0, size * 0.14, size, size * 0.08);
  aCtx.fillStyle = '#FEF3C7';
  aCtx.font = `800 ${Math.round(size * 0.14)}px monospace`;
  aCtx.textAlign = 'center';
  aCtx.fillText('ORDNANCE', size * 0.5, size * 0.52);
  aCtx.font = `700 ${Math.round(size * 0.11)}px monospace`;
  aCtx.fillText('20MM · BOMB', size * 0.5, size * 0.72);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.2, anisotropy);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates crisp glowing badge texture ('P', 'F') for 3D faceted crystal power-ups.
 */
export function createEmblemBadgeTexture(letter: string, colorHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  grad.addColorStop(0, 'rgba(224,242,254,0.68)');
  grad.addColorStop(0.45, colorHex);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 6;
  ctx.font = '900 68px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(letter, 64, 66);
  ctx.fillText(letter, 64, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp emerald-green / crimson '1UP' + tactical heart/cross badge texture for 3D Life Crystals.
 */
export function createLifeCrystalBadgeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  grad.addColorStop(0, 'rgba(236,253,245,0.95)');
  grad.addColorStop(0.45, '#10B981');
  grad.addColorStop(0.78, 'rgba(244,63,94,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  // Tactical Crimson Heart silhouette behind '1UP'
  ctx.fillStyle = '#E11D48';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 98);
  ctx.bezierCurveTo(28, 72, 22, 42, 42, 30);
  ctx.bezierCurveTo(54, 24, 62, 34, 64, 42);
  ctx.bezierCurveTo(66, 34, 74, 24, 86, 30);
  ctx.bezierCurveTo(106, 42, 100, 72, 64, 98);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 5;
  ctx.font = '900 38px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('1UP', 64, 62);
  ctx.fillText('1UP', 64, 62);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates glowing gold/cyan 'D' + tactical chevron emblem texture for 3D Drone Wingman Crystals.
 */
export function createDroneCrystalBadgeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  ctx.clearRect(0, 0, 128, 128);

  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  grad.addColorStop(0, 'rgba(254,249,195,0.96)');
  grad.addColorStop(0.45, '#FBBF24');
  grad.addColorStop(0.76, 'rgba(6,182,212,0.58)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  // Tactical Cyan Stealth Delta Wing silhouette behind 'D'
  ctx.fillStyle = '#0891B2';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 24);
  ctx.lineTo(102, 86);
  ctx.lineTo(64, 72);
  ctx.lineTo(26, 86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FEF08A';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 5;
  ctx.font = '900 58px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText('D', 64, 64);
  ctx.fillText('D', 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Dynamic Animated PBR Ocean Water Material with rolling swells, deep-to-turquoise depth gradient,
 * sunlit reflections, and white coastal/crest seafoam via onBeforeCompile.
 */
export function createReflectiveOceanMaterial(
  baseColorHex: string,
  isSoftwareGl: boolean,
  anisotropy: number
): {
  material: THREE.MeshStandardMaterial;
  updateTime: (t: number) => void;
  setWaterTint: (hex: string) => void;
  dispose: () => void;
} {
  const [waveC, wCtx] = makeCanvas(256);
  wCtx.fillStyle = 'rgb(128,128,128)';
  wCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    for (let x = 0; x < 256; x += 2) {
      const h =
        Math.sin(x * 0.11 + y * 0.07) * 34 +
        Math.cos(x * 0.23 - y * 0.19) * 26 +
        Math.sin((x + y) * 0.35) * 14 +
        128;
      const v = Math.max(0, Math.min(255, Math.round(h)));
      wCtx.fillStyle = `rgb(${v},${v},${v})`;
      wCtx.fillRect(x, y, 2, 2);
    }
  }
  const normalMap = createNormalFromHeight(waveC, 2.2, anisotropy);
  normalMap.repeat.set(18, 26);

  const uniforms = {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color('#0B5563') },
    uFoamColor: { value: new THREE.Color('#9FB4C7') },
  };

  const material = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: new THREE.Color(baseColorHex),
        metalness: 0.22,
        roughness: 0.24,
        normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        envMapIntensity: 0.72,
      })
    : new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(baseColorHex),
        metalness: 0.18,
        roughness: 0.19,
        clearcoat: 0.58,
        clearcoatRoughness: 0.14,
        normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
        envMapIntensity: 0.78,
      });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uShallowColor = uniforms.uShallowColor;
    shader.uniforms.uFoamColor = uniforms.uFoamColor;

    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vOceanPos;\nvarying float vWaveCrest;\n` +
      shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float w1 = sin(transformed.x * 0.18 + transformed.z * 0.09 + uTime * 1.9) * 0.34;
      float w2 = cos(transformed.z * 0.22 - transformed.x * 0.08 - uTime * 2.4) * 0.28;
      float w3 = sin((transformed.x + transformed.z) * 0.42 + uTime * 3.1) * 0.12;
      float waveH = w1 + w2 + w3;
      transformed.y += waveH;
      vOceanPos = transformed;
      vWaveCrest = waveH;
      `
    );

    shader.fragmentShader =
      `uniform float uTime;\nuniform vec3 uShallowColor;\nuniform vec3 uFoamColor;\nvarying vec3 vOceanPos;\nvarying float vWaveCrest;\n` +
      shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      // Depth gradient: deep blue center channel -> turquoise coastal shelves
      float shoreProx = smoothstep(14.0, 34.0, abs(vOceanPos.x) + sin(vOceanPos.z * 0.08) * 3.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, uShallowColor, shoreProx * 0.62);

      // Animated white seafoam along coastlines and high wave crests
      float shoreBand = smoothstep(23.5, 31.5, abs(vOceanPos.x) + sin(vOceanPos.z * 0.11 + uTime * 1.4) * 3.2);
      float foamNoise = sin(vOceanPos.x * 1.1 + uTime * 2.6) * cos(vOceanPos.z * 0.9 - uTime * 2.1);
      float crestFoam = smoothstep(0.46, 0.72, vWaveCrest + foamNoise * 0.16);
      float coastFoam = shoreBand * smoothstep(-0.15, 0.55, foamNoise);
      float totalFoam = clamp(coastFoam * 0.85 + crestFoam * 0.45, 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, uFoamColor, totalFoam * 0.82);
      `
    );
  };

  return {
    material,
    updateTime: (t: number) => {
      uniforms.uTime.value = t;
      normalMap.offset.y = -(t * 0.22) % 1;
      normalMap.offset.x = Math.sin(t * 0.25) * 0.04;
    },
    setWaterTint: (hex: string) => {
      material.color.set(hex);
    },
    dispose: () => {
      normalMap.dispose();
      material.dispose();
    },
  };
}

/**
 * Animated white seafoam wake ribbon for aircraft carriers & naval vessels.
 */
export function createCarrierWakeMaterial(anisotropy = 4): {
  material: THREE.MeshBasicMaterial;
  updateTime: (t: number) => void;
  dispose: () => void;
} {
  const [c, ctx] = makeCanvas(256);
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(248,250,252,0.85)');
  grad.addColorStop(0.5, 'rgba(226,232,240,0.45)');
  grad.addColorStop(1, 'rgba(226,232,240,0.0)');
  ctx.fillStyle = grad;

  // V-shaped turbulent foam streaks
  for (let i = 0; i < 42; i++) {
    const x = 128 + ((i % 2 === 0 ? -1 : 1) * (10 + (i * 2.4)));
    const y = (i * 19) % 210;
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + (i % 5) * 3, 24, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;

  const material = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xb8cade,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  return {
    material,
    updateTime: (t: number) => {
      tex.offset.y = (t * 0.65) % 1;
    },
    dispose: () => {
      tex.dispose();
      material.dispose();
    },
  };
}

// Deterministic 2D gradient-like value noise for multi-layered terrain sculpting
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function ridgedFbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = noise2D(x * freq, z * freq);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

/**
 * Generates multi-layered PBR terrain textures (striated rock, soil, sand, foliage) + normal map.
 */
export function createMountainTerrainPBR(anisotropy = 4, size = 512): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  const aData = aCtx.createImageData(size, size);
  const rData = rCtx.createImageData(size, size);
  const mData = mCtx.createImageData(size, size);
  const hData = hCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Seamless-friendly strata + rock grain
      const strata = Math.sin(y * 0.14 + noise2D(x * 0.04, y * 0.04) * 5.0) * 0.5 + 0.5;
      const grain = noise2D(x * 0.16, y * 0.16);
      const val = strata * 0.55 + grain * 0.45;
      const idx = (y * size + x) * 4;

      const shade = Math.round(165 + val * 75);
      aData.data[idx] = shade;
      aData.data[idx + 1] = shade;
      aData.data[idx + 2] = Math.min(255, shade + 4);
      aData.data[idx + 3] = 255;

      const rough = Math.round(190 + (1 - val) * 55);
      rData.data[idx] = rough;
      rData.data[idx + 1] = rough;
      rData.data[idx + 2] = rough;
      rData.data[idx + 3] = 255;

      mData.data[idx] = 15;
      mData.data[idx + 1] = 15;
      mData.data[idx + 2] = 15;
      mData.data[idx + 3] = 255;

      const hVal = Math.round(val * 255);
      hData.data[idx] = hVal;
      hData.data[idx + 1] = hVal;
      hData.data[idx + 2] = hVal;
      hData.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aData, 0, 0);
  rCtx.putImageData(rData, 0, 0);
  mCtx.putImageData(mData, 0, 0);
  hCtx.putImageData(hData, 0, 0);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 6);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(6, 6);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(6, 6);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 3.2, anisotropy);
  normalMap.repeat.set(6, 6);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates multi-layered 3D mountain peaks, rocky cliffs, coastal sand, foliage zones,
 * and snow-capped ridges (returns High + Low detail geometries for THREE.LOD).
 */
export function buildMountainHeightfieldGeometry(
  width = 210,
  depth = 160,
  segX = 80,
  segZ = 64
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const cSand = new THREE.Color('#78644B');
  const cDirt = new THREE.Color('#4A3B2D');
  const cForest = new THREE.Color('#1F3521');
  const cRock = new THREE.Color('#383533');
  const cSnow = new THREE.Color('#9AA8B8');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // Tile seamlessly along Z by wrapping periodic Z frequency
    const zPhase = (z / depth) * Math.PI * 2;
    const zSample = Math.sin(zPhase) * 2.2 + Math.cos(zPhase) * 2.2;

    // Open central strait for naval combat + occasional coastal islands near x = ±19
    const absX = Math.abs(x);
    const channelMask = Math.max(0, (absX - 17.5) / 26);
    const ridge = ridgedFbm(x * 0.045 + 3.1, zSample * 0.65 + z * 0.025, 4);
    const crag = noise2D(x * 0.14, z * 0.14);

    // Coastal island outcrops along flanks
    const islandPulse = Math.max(0, Math.sin(zPhase * 2.0 + Math.sign(x) * 1.1));
    const peakHeight = Math.pow(channelMask, 1.25) * (16.5 * ridge + 5.5 * crag) + islandPulse * channelMask * 4.5;
    const h = -3.2 + peakHeight;
    pos.setY(i, h);

    // Biome-rich natural surface coloring by elevation + foliage patch noise
    const foliageNoise = noise2D(x * 0.18 + 9.2, z * 0.18 - 4.7);
    if (h < 0.7) {
      tmp.copy(cSand);
    } else if (h < 3.6) {
      tmp.copy(foliageNoise > 0.44 ? cForest : cDirt);
    } else if (h < 10.5) {
      tmp.copy(foliageNoise > 0.68 ? cForest : cRock);
    } else {
      const snowBlend = Math.min(1, (h - 10.5) / 4.0);
      tmp.copy(cRock).lerp(cSnow, snowBlend);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a scrolling THREE.LOD mountain terrain chunk pair with PBR rock/foliage/snow material.
 */
export function createMountainTerrainLOD(
  material: THREE.MeshStandardMaterial,
  highGeo: THREE.BufferGeometry,
  lowGeo: THREE.BufferGeometry
): THREE.LOD {
  const lod = new THREE.LOD();
  const hiMesh = new THREE.Mesh(highGeo, material);
  hiMesh.castShadow = true;
  hiMesh.receiveShadow = true;

  const loMesh = new THREE.Mesh(lowGeo, material);
  loMesh.receiveShadow = true;

  lod.addLevel(hiMesh, 0);
  lod.addLevel(loMesh, 115);
  return lod;
}

/**
 * Builds sculpted 3D volumetric cloud clusters (displaced multi-lobed noise puffs, NOT flat sprites).
 */
export function createVolumetricCloudGroup(seedOffset: number): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });

  const geometries: THREE.BufferGeometry[] = [];
  const lobeCount = 5;
  const topCol = new THREE.Color('#CBD5E1');
  const botCol = new THREE.Color('#334155');
  const vCol = new THREE.Color();

  for (let i = 0; i < lobeCount; i++) {
    const r = 1.6 + ((i * 7 + seedOffset) % 3) * 0.75;
    const geo = new THREE.IcosahedronGeometry(r, 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      const n = noise2D(vx * 0.8 + seedOffset + i, vz * 0.8 + vy * 0.4);
      const disp = 0.78 + n * 0.45;
      pos.setXYZ(v, vx * disp * 1.35, vy * disp * 0.62, vz * disp);

      const hRatio = THREE.MathUtils.clamp((vy / r + 1) * 0.5, 0, 1);
      vCol.copy(botCol).lerp(topCol, hRatio);
      colors[v * 3] = vCol.r;
      colors[v * 3 + 1] = vCol.g;
      colors[v * 3 + 2] = vCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(
      (i - 2) * 1.9,
      Math.sin(i * 1.4 + seedOffset) * 0.45,
      Math.cos(i * 1.7 + seedOffset) * 1.1
    );
    group.add(mesh);
  }

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      mat.dispose();
    },
  };
}

/**
 * Generates dark woven carbon-fiber PBR textures for the 3D virtual flight joystick.
 */
export function createCarbonFiberPBR(anisotropy = 4, size = 256): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const diag = ((x / cell + y / cell) % 2) === 0;
      aCtx.fillStyle = diag ? '#171E29' : '#0E131B';
      aCtx.fillRect(x, y, cell, cell);
      rCtx.fillStyle = diag ? 'rgb(95,95,95)' : 'rgb(140,140,140)';
      rCtx.fillRect(x, y, cell, cell);
      mCtx.fillStyle = diag ? 'rgb(110,110,110)' : 'rgb(70,70,70)';
      mCtx.fillRect(x, y, cell, cell);
      hCtx.fillStyle = diag ? 'rgb(165,165,165)' : 'rgb(95,95,95)';
      hCtx.fillRect(x, y, cell, cell);
    }
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(3, 3);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 1.8, anisotropy);
  normalMap.repeat.set(3, 3);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates wind-swept desert sand ripple PBR texture set for Scene 2 (Desert).
 */
export function createDesertSandPBR(anisotropy = 4, size = 512): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  const aData = aCtx.createImageData(size, size);
  const rData = rCtx.createImageData(size, size);
  const mData = mCtx.createImageData(size, size);
  const hData = hCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ripple = Math.sin(y * 0.28 + Math.sin(x * 0.05) * 3.0) * 0.5 + 0.5;
      const grain = noise2D(x * 0.35, y * 0.35);
      const val = ripple * 0.68 + grain * 0.32;
      const idx = (y * size + x) * 4;

      aData.data[idx] = Math.round(166 + val * 42);
      aData.data[idx + 1] = Math.round(118 + val * 34);
      aData.data[idx + 2] = Math.round(72 + val * 22);
      aData.data[idx + 3] = 255;

      const rough = Math.round(212 + (1 - val) * 32);
      rData.data[idx] = rough;
      rData.data[idx + 1] = rough;
      rData.data[idx + 2] = rough;
      rData.data[idx + 3] = 255;

      mData.data[idx] = 8;
      mData.data[idx + 1] = 8;
      mData.data[idx + 2] = 8;
      mData.data[idx + 3] = 255;

      const hv = Math.round(val * 255);
      hData.data[idx] = hv;
      hData.data[idx + 1] = hv;
      hData.data[idx + 2] = hv;
      hData.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aData, 0, 0);
  rCtx.putImageData(rData, 0, 0);
  mCtx.putImageData(mData, 0, 0);
  hCtx.putImageData(hData, 0, 0);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(9, 9);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(9, 9);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(9, 9);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.6, anisotropy);
  normalMap.repeat.set(9, 9);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates rolling barchan sand dunes & eroded sandstone mesas for Scene 2 (Desert).
 */
export function buildDesertDunesGeometry(
  width = 210,
  depth = 160,
  segX = 80,
  segZ = 64
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cLightSand = new THREE.Color('#C49562');
  const cShadowSand = new THREE.Color('#7C5232');
  const cMesa = new THREE.Color('#6D3F28');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const zPhase = (z / depth) * Math.PI * 2;
    const zSample = Math.sin(zPhase) * 2.2 + Math.cos(zPhase) * 2.2;

    // Sweeping barchan dunes across center + taller flat-topped mesas on outer flanks
    const dune =
      Math.abs(Math.sin(x * 0.085 + zSample * 0.7)) * 2.3 +
      noise2D(x * 0.06, zSample * 0.8) * 1.9;
    const flankMask = Math.max(0, (Math.abs(x) - 18) / 24);
    const rawMesa = ridgedFbm(x * 0.04, zSample * 0.65, 3);
    const mesa = Math.min(1.0, rawMesa * 1.35) * Math.pow(flankMask, 1.3) * 12.5;
    const h = -1.2 + dune + mesa;
    pos.setY(i, h);

    if (h > 3.6) {
      tmp.copy(cMesa).lerp(cShadowSand, 0.25);
    } else {
      const crestBlend = THREE.MathUtils.clamp((dune - 1.2) / 2.6, 0, 1);
      tmp.copy(cShadowSand).lerp(cLightSand, crestBlend);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates towering jagged alpine peaks, snow-dusted ridges, and deep shadowed valleys for Scene 3.
 */
export function buildAlpinePeaksGeometry(
  width = 210,
  depth = 160,
  segX = 80,
  segZ = 64
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cValley = new THREE.Color('#1E2A23');
  const cGranite = new THREE.Color('#3B424C');
  const cSnow = new THREE.Color('#B8C7D9');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const zPhase = (z / depth) * Math.PI * 2;
    const zSample = Math.sin(zPhase) * 2.2 + Math.cos(zPhase) * 2.2;

    const absX = Math.abs(x);
    const canyonMask = Math.max(0.18, Math.pow(Math.max(0, (absX - 11.5) / 22), 1.15));
    const ridge = ridgedFbm(x * 0.052 + 7.4, zSample * 0.72, 5);
    const peak = canyonMask * (22.0 * ridge + noise2D(x * 0.16, zSample) * 4.5);
    const h = -1.6 + peak;
    pos.setY(i, h);

    if (h < 2.2) {
      tmp.copy(cValley);
    } else if (h < 8.5) {
      tmp.copy(cValley).lerp(cGranite, Math.min(1, (h - 2.2) / 4.5));
    } else {
      tmp.copy(cGranite).lerp(cSnow, Math.min(1, (h - 8.5) / 5.5));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates compacted military camp tarmac & perimeter track PBR textures for Scene 4.
 */
export function createCampGroundPBR(anisotropy = 4, size = 512): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = '#333A2E';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(20,20,20)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Dirt/gravel texture speckle
  for (let i = 0; i < 3200; i++) {
    const x = (i * 83) % size;
    const y = (i * 149) % size;
    const shade = 44 + (i % 4) * 10;
    aCtx.fillStyle = `rgb(${shade + 6},${shade + 9},${shade})`;
    aCtx.fillRect(x, y, 3, 3);
    hCtx.fillStyle = i % 2 === 0 ? 'rgb(142,142,142)' : 'rgb(112,112,112)';
    hCtx.fillRect(x, y, 2, 2);
  }

  // Concrete forward tarmac runway strip down center
  aCtx.fillStyle = '#3B4248';
  aCtx.fillRect(size * 0.28, 0, size * 0.44, size);
  aCtx.strokeStyle = '#D97706';
  aCtx.lineWidth = 4;
  aCtx.setLineDash([24, 18]);
  aCtx.beginPath();
  aCtx.moveTo(size * 0.5, 0);
  aCtx.lineTo(size * 0.5, size);
  aCtx.stroke();

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 4);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(3, 4);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.0, anisotropy);
  normalMap.repeat.set(3, 4);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates paved metropolitan asphalt avenues & concrete city blocks for Scene 5.
 */
export function createCityAvenuePBR(anisotropy = 4, size = 512): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = '#1E242E';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(190,190,190)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(30,30,30)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Sidewalk concrete grids
  aCtx.fillStyle = '#2B3340';
  aCtx.fillRect(0, 0, size * 0.24, size);
  aCtx.fillRect(size * 0.76, 0, size * 0.24, size);
  aCtx.fillRect(0, size * 0.42, size, size * 0.16);

  // Dashed lane lines on main central avenue
  aCtx.strokeStyle = '#CBD5E1';
  aCtx.lineWidth = 3;
  aCtx.setLineDash([22, 18]);
  aCtx.beginPath();
  aCtx.moveTo(size * 0.37, 0);
  aCtx.lineTo(size * 0.37, size);
  aCtx.moveTo(size * 0.63, 0);
  aCtx.lineTo(size * 0.63, size);
  aCtx.stroke();

  aCtx.setLineDash([]);
  aCtx.strokeStyle = '#F59E0B';
  aCtx.lineWidth = 3;
  aCtx.beginPath();
  aCtx.moveTo(size * 0.5, 0);
  aCtx.lineTo(size * 0.5, size);
  aCtx.stroke();

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 4);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(4, 4);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 1.6, anisotropy);
  normalMap.repeat.set(4, 4);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Generates flat-corridor ground geometry with low flanking hills so bases & cities sit firmly grounded.
 */
export function buildFlatCorridorTerrainGeometry(
  width = 210,
  depth = 160,
  segX = 48,
  segZ = 36
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color('#94A3B8');
  const cFlank = new THREE.Color('#64748B');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const zPhase = (z / depth) * Math.PI * 2;
    const zSample = Math.sin(zPhase) * 2.2 + Math.cos(zPhase) * 2.2;
    const absX = Math.abs(x);
    const outerHill = Math.max(0, (absX - 38) / 28);
    const h = outerHill > 0 ? Math.pow(outerHill, 1.35) * ridgedFbm(x * 0.05, zSample * 0.6, 3) * 9.5 : 0;
    pos.setY(i, h);
    tmp.copy(cBase).lerp(cFlank, Math.min(1, outerHill));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates glossy curtain-wall glass & dark mullion PBR facade textures for City Skyscrapers.
 */
export function createSkyscraperFacadePBR(anisotropy = 4, size = 256): PBRTextureSet {
  const [albedoC, aCtx] = makeCanvas(size);
  const [roughC, rCtx] = makeCanvas(size);
  const [metalC, mCtx] = makeCanvas(size);
  const [heightC, hCtx] = makeCanvas(size);

  aCtx.fillStyle = '#1E293B';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(48,48,48)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(210,210,210)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(120,120,120)';
  hCtx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 12;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = ((r * 7 + c * 13) % 5) === 0;
      const warm = ((r + c) % 3) === 0;
      aCtx.fillStyle = lit ? (warm ? '#F59E0B' : '#7DD3FC') : '#29394D';
      aCtx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
      rCtx.fillStyle = lit ? 'rgb(80,80,80)' : 'rgb(34,34,34)';
      rCtx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
      hCtx.fillStyle = 'rgb(95,95,95)';
      hCtx.fillRect(c * cw + 3, r * ch + 3, cw - 6, ch - 6);
    }
  }

  // Structural aluminum mullions
  aCtx.strokeStyle = '#0F172A';
  aCtx.lineWidth = 3;
  hCtx.strokeStyle = 'rgb(195,195,195)';
  hCtx.lineWidth = 3;
  for (let c = 0; c <= cols; c++) {
    aCtx.beginPath();
    aCtx.moveTo(c * cw, 0);
    aCtx.lineTo(c * cw, size);
    aCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(c * cw, 0);
    hCtx.lineTo(c * cw, size);
    hCtx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    aCtx.beginPath();
    aCtx.moveTo(0, r * ch);
    aCtx.lineTo(size, r * ch);
    aCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, r * ch);
    hCtx.lineTo(size, r * ch);
    hCtx.stroke();
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 3);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;

  const metalnessMap = new THREE.CanvasTexture(metalC);
  metalnessMap.wrapS = THREE.RepeatWrapping;
  metalnessMap.wrapT = THREE.RepeatWrapping;
  metalnessMap.repeat.set(2, 3);
  metalnessMap.colorSpace = THREE.NoColorSpace;
  metalnessMap.anisotropy = anisotropy;

  const normalMap = createNormalFromHeight(heightC, 2.0, anisotropy);
  normalMap.repeat.set(2, 3);

  return {
    map,
    roughnessMap,
    metalnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      metalnessMap.dispose();
      normalMap.dispose();
    },
  };
}
