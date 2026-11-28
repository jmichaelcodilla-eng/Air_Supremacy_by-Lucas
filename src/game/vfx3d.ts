import * as THREE from 'three';

let sharedAfterburnerGeo: THREE.BufferGeometry | null = null;
let sharedVaporConeGeo: THREE.BufferGeometry | null = null;

/**
 * Shared sculpted volumetric jet afterburner plume geometry (LatheGeometry bell stream,
 * zero primitive ConeGeometry/CylinderGeometry). Oriented so +Z points aft from the nozzle.
 */
export function getSharedAfterburnerGeometry(): THREE.BufferGeometry {
  if (sharedAfterburnerGeo) return sharedAfterburnerGeo;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.155, 0.0),
    new THREE.Vector2(0.195, 0.16),
    new THREE.Vector2(0.205, 0.36),
    new THREE.Vector2(0.175, 0.58),
    new THREE.Vector2(0.185, 0.78),
    new THREE.Vector2(0.14, 1.02),
    new THREE.Vector2(0.145, 1.24),
    new THREE.Vector2(0.095, 1.48),
    new THREE.Vector2(0.045, 1.68),
    new THREE.Vector2(0.006, 1.85),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  sharedAfterburnerGeo = geo;
  return geo;
}

/**
 * Custom GLSL volumetric afterburner shader with standing Mach shock diamonds and smooth
 * electric-blue cruise -> glowing orange-amber high-thrust transition (HDR calibrated, zero white glare).
 */
export function createAfterburnerShaderMaterial(isHostile = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uThrottle: { value: 0.22 },
      uHostile: { value: isHostile ? 1.0 : 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uThrottle;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vec3 pos = position;

        float t = clamp(uThrottle, 0.0, 1.0);
        float lenScale = mix(0.62, 1.72, t);
        float radScale = mix(0.84, 1.18, t);
        float pulse = 1.0 + (0.04 + 0.065 * t) * sin(uTime * 56.0 - uv.y * 13.0);
        float radialBreath = 1.0 + 0.05 * sin(uTime * 42.0 + uv.y * 9.0);

        pos.xy *= radScale * radialBreath;
        pos.z *= lenScale * pulse;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = mvPosition.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uThrottle;
      uniform float uHostile;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        float t = clamp(uThrottle, 0.0, 1.0);
        vec3 viewDir = normalize(-vViewPos);
        float fresnel = abs(dot(normalize(vNormalView), viewDir));
        float softEdge = pow(clamp(fresnel, 0.0, 1.0), 1.45);

        // Smooth fade in right at nozzle lip and taper cleanly to plume tail
        float axialFade = smoothstep(0.0, 0.08, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 0.78);

        // Standing Mach shock diamonds along exhaust stream
        float machFreq = mix(17.0, 23.0, t);
        float machWave = pow(max(0.0, sin(vUv.y * machFreq)), 5.0);
        float machMask = smoothstep(0.05, 0.2, vUv.y) * smoothstep(0.92, 0.25, vUv.y);
        float coreFocus = pow(clamp(fresnel, 0.0, 1.0), 2.15);
        float machShimmer = 0.88 + 0.12 * sin(uTime * 52.0 - vUv.y * 8.0);
        float machDiamonds = machWave * machMask * coreFocus * machShimmer;

        // Subtle high-speed gas striations
        float streak = 0.92 + 0.08 * sin(vUv.x * 18.85 + uTime * 20.0) * sin(vUv.y * 24.0 - uTime * 44.0);

        // Palette: Cruise Electric Blue -> High-Thrust Orange-Amber (no #FFFFFF blowout)
        vec3 cruiseOuter = vec3(0.02, 0.62, 0.96);
        vec3 cruiseMach = vec3(0.36, 0.88, 1.0);

        vec3 boostOuter = vec3(0.98, 0.36, 0.02);
        vec3 boostMach = vec3(1.0, 0.66, 0.14);

        vec3 hostileOuter = vec3(0.92, 0.22, 0.02);
        vec3 hostileMach = vec3(1.0, 0.54, 0.12);

        float heatMix = smoothstep(0.26, 0.82, t);
        // Keep nozzle throat slightly cool electric blue at low/mid heat before igniting orange downstream
        float throatCool = 1.0 - smoothstep(0.02, 0.26, vUv.y);

        vec3 playerOuter = mix(cruiseOuter, boostOuter, heatMix * (1.0 - throatCool * 0.55));
        vec3 playerMach = mix(cruiseMach, boostMach, heatMix * (1.0 - throatCool * 0.45));

        vec3 outerCol = mix(playerOuter, hostileOuter, uHostile);
        vec3 machCol = mix(playerMach, hostileMach, uHostile);

        vec3 finalCol = mix(outerCol, machCol, clamp(machDiamonds * 1.25, 0.0, 1.0)) * streak;
        // Calibrated HDR push for subtle crisp bloom without white-out
        finalCol *= (0.98 + 0.32 * machDiamonds + 0.16 * t);

        float alpha = axialFade * (softEdge * 0.78 + machDiamonds * 0.62) * mix(0.68, 0.92, t);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Shared sculpted Prandtl-Glauert transonic condensation vapor cone geometry (LatheGeometry bell).
 * Apex points forward (-Z) around the fighter fuselage.
 */
export function getSharedVaporConeGeometry(): THREE.BufferGeometry {
  if (sharedVaporConeGeo) return sharedVaporConeGeo;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.26, -0.85),
    new THREE.Vector2(0.55, -0.58),
    new THREE.Vector2(1.05, -0.22),
    new THREE.Vector2(1.62, 0.16),
    new THREE.Vector2(2.15, 0.52),
    new THREE.Vector2(2.48, 0.82),
    new THREE.Vector2(2.58, 1.02),
    new THREE.Vector2(2.42, 1.15),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  sharedVaporConeGeo = geo;
  return geo;
}

/**
 * Custom GLSL Prandtl-Glauert supersonic vapor cone shader with subtle air-pressure wave distortion
 * and soft translucent condensation cloud edges.
 */
export function createPrandtlGlauertMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uProgress;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vec3 pos = position;

        // Expand cone radially and add subtle supersonic air-pressure wave ripples
        float expand = 0.62 + uProgress * 1.48;
        float pressureRipple = sin(uv.y * 22.0 - uProgress * 18.0 + uv.x * 6.283) * 0.055 * (1.0 - uProgress);
        pos.xy *= expand * (1.0 + pressureRipple);
        pos.z = pos.z * mix(0.85, 1.28, uProgress) + uProgress * 0.55;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = mvPosition.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uProgress;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vec3 viewDir = normalize(-vViewPos);
        float fresnel = abs(dot(normalize(vNormalView), viewDir));
        float edgeSoft = pow(clamp(fresnel, 0.0, 1.0), 0.95);

        // Condensation ring concentration near shock front lip + soft forward/aft taper
        float axialBell = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        float shockRim = smoothstep(0.45, 0.88, vUv.y) * smoothstep(1.0, 0.86, vUv.y);

        // Animated supersonic vapor wisps & pressure bands
        float wisp = 0.78 + 0.22 * sin(vUv.x * 25.13 + uTime * 14.0) * cos(vUv.y * 16.0 - uProgress * 10.0);
        float lifeFade = smoothstep(0.0, 0.14, uProgress) * pow(clamp(1.0 - uProgress, 0.0, 1.0), 1.32);

        vec3 mistBase = vec3(0.76, 0.86, 0.96);
        vec3 mistRim = vec3(0.88, 0.94, 1.0);
        vec3 col = mix(mistBase, mistRim, shockRim * 0.7) * wisp;

        float alpha = (axialBell * 0.42 + shockRim * 0.36) * edgeSoft * lifeFade * uIntensity * 0.74;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.58));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Soft alpha-feathered 3D ribbon material for G-force wingtip vortices & contrails.
 * Uses vertex attribute `aAlpha` and `aEdge` (-1..+1 across width) for seamless feathered edges.
 */
export function createVortexRibbonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float aAlpha;
      attribute float aEdge;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vEdge;

      void main() {
        vColor = color;
        vAlpha = aAlpha;
        vEdge = aEdge;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vEdge;

      void main() {
        float edgeMask = 1.0 - abs(vEdge);
        float softEdge = pow(clamp(edgeMask, 0.0, 1.0), 1.6);
        float alpha = vAlpha * softEdge;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

export function disposeSharedVfxGeometries() {
  sharedAfterburnerGeo?.dispose();
  sharedAfterburnerGeo = null;
  sharedVaporConeGeo?.dispose();
  sharedVaporConeGeo = null;
}
