import fs from 'fs';
import path from 'path';
import * as THREE from 'three';

/**
 * Generates high-detail, sculpted military 3D models (zero primitive Box/Cylinder/Sphere placeholders)
 * and packs them into valid glTF 2.0 binary (.glb) files in public/models/.
 */

interface Station {
  z: number;
  points: [number, number][]; // closed cross-section [x, y] around perimeter (CCW)
}

/**
 * Lofts a smooth multi-station fuselage/hull along Z with welded vertices, UVs, and computed normals.
 */
function createLoftedGeometry(stations: Station[], capEnds = true): THREE.BufferGeometry {
  const ringLen = stations[0].points.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    const v = s / Math.max(1, stations.length - 1);
    for (let i = 0; i <= ringLen; i++) {
      const pt = st.points[i % ringLen];
      positions.push(pt[0], pt[1], st.z);
      uvs.push(i / ringLen, v);
    }
  }

  const stride = ringLen + 1;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let i = 0; i < ringLen; i++) {
      const a = s * stride + i;
      const b = a + 1;
      const c = (s + 1) * stride + i;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  if (capEnds) {
    // Front cap
    const first = stations[0];
    let cx0 = 0;
    let cy0 = 0;
    first.points.forEach(([x, y]) => {
      cx0 += x;
      cy0 += y;
    });
    cx0 /= ringLen;
    cy0 /= ringLen;
    const centerIdx0 = positions.length / 3;
    positions.push(cx0, cy0, first.z);
    uvs.push(0.5, 0);
    for (let i = 0; i < ringLen; i++) {
      indices.push(centerIdx0, i, i + 1);
    }

    // Rear cap
    const last = stations[stations.length - 1];
    let cx1 = 0;
    let cy1 = 0;
    last.points.forEach(([x, y]) => {
      cx1 += x;
      cy1 += y;
    });
    cx1 /= ringLen;
    cy1 /= ringLen;
    const centerIdx1 = positions.length / 3;
    positions.push(cx1, cy1, last.z);
    uvs.push(0.5, 1);
    const base = (stations.length - 1) * stride;
    for (let i = 0; i < ringLen; i++) {
      indices.push(centerIdx1, base + i + 1, base + i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an oval/chined cross-section ring with optional dorsal spine and flat belly.
 */
function chinedRing(rx: number, ryTop: number, ryBot: number, chineSharpness = 0.25, segments = 16): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), 1 - chineSharpness * 0.4) * rx;
    const y = sa >= 0 ? Math.pow(sa, 0.85) * ryTop : -Math.pow(-sa, 1.15) * ryBot;
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Extrudes a 2D airfoil/hull polygon with crisp aerodynamic bevels.
 */
function extrudeAirfoil(points: [number, number][], depth: number, bevel = 0.03): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 2,
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

function makeMat(
  name: string,
  colorHex: number,
  metalness: number,
  roughness: number,
  emissiveHex = 0x000000
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name,
    color: colorHex,
    metalness,
    roughness,
    emissive: emissiveHex,
  });
}

/**
 * Sculpted wing/belly rotary cannon pod (aerodynamic shroud + multi-barrel cluster).
 */
function buildRotaryCannonPod(): THREE.Group {
  const pod = new THREE.Group();
  const shroudMat = makeMat('gunmetal_steel', 0x1e293b, 0.88, 0.28);
  const barrelMat = makeMat('cannon_barrel', 0x475569, 0.92, 0.22);

  // Aerodynamic lofted gun fairing
  const shroudGeo = createLoftedGeometry([
    { z: -0.95, points: chinedRing(0.06, 0.06, 0.06, 0.35, 10) },
    { z: -0.45, points: chinedRing(0.14, 0.12, 0.12, 0.3, 10) },
    { z: 0.45, points: chinedRing(0.15, 0.13, 0.13, 0.3, 10) },
    { z: 0.95, points: chinedRing(0.05, 0.05, 0.05, 0.35, 10) },
  ]);
  pod.add(new THREE.Mesh(shroudGeo, shroudMat));

  // 4 sculpted fluted barrels protruding forward
  const barrelGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.024, 0),
      new THREE.Vector2(0.022, 0.55),
      new THREE.Vector2(0.028, 0.62),
      new THREE.Vector2(0.016, 0.68),
    ],
    8
  );
  barrelGeo.rotateX(-Math.PI / 2);
  const offsets: [number, number][] = [
    [-0.036, 0.036],
    [0.036, 0.036],
    [-0.036, -0.036],
    [0.036, -0.036],
  ];
  for (const [bx, by] of offsets) {
    const b = new THREE.Mesh(barrelGeo, barrelMat);
    b.position.set(bx, by, -0.78);
    pod.add(b);
  }
  return pod;
}

// ---------------------------------------------------------------------------
// 1. F-22 RAPTOR (Modern Stealth Fighter)
// ---------------------------------------------------------------------------
function buildF22Raptor(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'F22_Raptor';

  const airframeMat = makeMat('stealth_airframe', 0x64748b, 0.65, 0.38);
  const darkTrimMat = makeMat('stealth_ram_trim', 0x334155, 0.72, 0.34);
  const canopyMat = makeMat('tinted_canopy', 0xd97706, 0.9, 0.08, 0x221200);
  const nozzleMat = makeMat('titanium_nozzle', 0x1e293b, 0.92, 0.24);
  const glowMat = makeMat('afterburner_core', 0x38bdf8, 0.1, 0.2, 0x38bdf8);

  // Sculpted chined stealth fuselage (-Z forward, +Z aft)
  const fuselageGeo = createLoftedGeometry([
    { z: -4.2, points: chinedRing(0.03, 0.02, 0.02, 0.6) },
    { z: -3.2, points: chinedRing(0.32, 0.2, 0.14, 0.6) },
    { z: -2.0, points: chinedRing(0.62, 0.42, 0.22, 0.55) },
    { z: -0.6, points: chinedRing(0.95, 0.48, 0.28, 0.5) },
    { z: 1.2, points: chinedRing(1.05, 0.46, 0.28, 0.45) },
    { z: 2.8, points: chinedRing(0.88, 0.36, 0.24, 0.45) },
    { z: 3.6, points: chinedRing(0.68, 0.24, 0.18, 0.3) },
  ]);
  root.add(new THREE.Mesh(fuselageGeo, airframeMat));

  // Bubble Stealth Canopy (Lofted teardrop)
  const canopyGeo = createLoftedGeometry([
    { z: -2.6, points: chinedRing(0.06, 0.04, 0.01, 0.2, 12) },
    { z: -2.0, points: chinedRing(0.34, 0.34, 0.02, 0.1, 12) },
    { z: -1.1, points: chinedRing(0.38, 0.38, 0.02, 0.1, 12) },
    { z: -0.2, points: chinedRing(0.24, 0.2, 0.02, 0.1, 12) },
    { z: 0.4, points: chinedRing(0.05, 0.04, 0.01, 0.2, 12) },
  ]);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.36, 0);
  canopy.name = 'Canopy';
  root.add(canopy);

  // Diamond Swept Main Wings (Beveled Airfoil Extrusion)
  const wingGeo = extrudeAirfoil(
    [
      [0.45, -1.6],
      [3.55, 0.65],
      [3.55, 1.55],
      [1.05, 2.15],
      [0.45, 1.85],
    ],
    0.09,
    0.025
  );
  wingGeo.rotateX(Math.PI / 2);
  const rightWing = new THREE.Mesh(wingGeo, airframeMat);
  rightWing.name = 'RightWing';
  root.add(rightWing);

  const leftWing = new THREE.Mesh(wingGeo.clone(), airframeMat);
  leftWing.scale.x = -1;
  leftWing.name = 'LeftWing';
  root.add(leftWing);

  // All-moving Horizontal Stabilators
  const stabGeo = extrudeAirfoil(
    [
      [0.55, 2.25],
      [2.15, 3.05],
      [2.05, 3.65],
      [0.6, 3.45],
    ],
    0.06,
    0.02
  );
  stabGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(stabGeo, darkTrimMat));
  const leftStab = new THREE.Mesh(stabGeo.clone(), darkTrimMat);
  leftStab.scale.x = -1;
  root.add(leftStab);

  // Canted Twin Vertical Stabilizers
  const vTailGeo = extrudeAirfoil(
    [
      [0, 0],
      [0.7, 1.35],
      [1.35, 1.32],
      [1.2, 0],
    ],
    0.05,
    0.018
  );
  vTailGeo.rotateY(Math.PI / 2);
  const rTail = new THREE.Mesh(vTailGeo, darkTrimMat);
  rTail.position.set(0.62, 0.22, 1.75);
  rTail.rotation.z = -0.42;
  root.add(rTail);

  const lTail = new THREE.Mesh(vTailGeo.clone(), darkTrimMat);
  lTail.position.set(-0.62, 0.22, 1.75);
  lTail.rotation.z = 0.42;
  root.add(lTail);

  // Twin Caret Engine Intakes & Thrust Vectoring Nozzles (LatheGeometry)
  const nozzlePts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.26, 0),
    new THREE.Vector2(0.3, 0.25),
    new THREE.Vector2(0.22, 0.65),
    new THREE.Vector2(0.16, 0.65),
    new THREE.Vector2(0.18, 0.2),
  ];
  const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 16);
  nozzleGeo.rotateX(Math.PI / 2);

  const burnerGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.17, 0.15),
      new THREE.Vector2(0.01, 0.95),
    ],
    12
  );
  burnerGeo.rotateX(Math.PI / 2);

  [-0.36, 0.36].forEach((ox) => {
    const noz = new THREE.Mesh(nozzleGeo, nozzleMat);
    noz.position.set(ox, 0.04, 3.45);
    root.add(noz);

    const flame = new THREE.Mesh(burnerGeo, glowMat);
    flame.position.set(ox, 0.04, 3.9);
    flame.name = 'Afterburner';
    root.add(flame);
  });

  // Wing-root twin rotary cannons
  [-0.95, 0.95].forEach((gx, idx) => {
    const gun = buildRotaryCannonPod();
    gun.position.set(gx, -0.18, -0.45);
    gun.name = idx === 0 ? 'LeftCannonPod' : 'RightCannonPod';
    root.add(gun);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 2. F/A-18 HORNET / NAVAL MULTIROLE JET
// ---------------------------------------------------------------------------
function buildFA18Hornet(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'FA18_Hornet';

  const navalGray = makeMat('naval_gray', 0x94a3b8, 0.55, 0.42);
  const squadronTrim = makeMat('squadron_trim', 0x0f172a, 0.6, 0.35);
  const canopyMat = makeMat('tinted_canopy', 0x0284c7, 0.85, 0.1, 0x041e2e);
  const missileMat = makeMat('ordnance_white', 0xe2e8f0, 0.4, 0.3);
  const glowMat = makeMat('afterburner_core', 0xf59e0b, 0.1, 0.2, 0xf59e0b);

  // Slender supersonic fuselage + LERX strakes
  const fuselageGeo = createLoftedGeometry([
    { z: -4.4, points: chinedRing(0.025, 0.025, 0.025, 0.1) },
    { z: -3.2, points: chinedRing(0.28, 0.26, 0.24, 0.15) },
    { z: -1.8, points: chinedRing(0.54, 0.4, 0.32, 0.2) },
    { z: -0.2, points: chinedRing(0.82, 0.44, 0.34, 0.3) },
    { z: 1.6, points: chinedRing(0.86, 0.42, 0.32, 0.25) },
    { z: 3.4, points: chinedRing(0.72, 0.3, 0.26, 0.2) },
  ]);
  root.add(new THREE.Mesh(fuselageGeo, navalGray));

  // LERX + Swept Main Wings
  const wingGeo = extrudeAirfoil(
    [
      [0.35, -1.9],
      [0.75, -0.7],
      [3.65, 0.75],
      [3.65, 1.4],
      [0.85, 1.8],
      [0.38, 1.4],
    ],
    0.08,
    0.02
  );
  wingGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(wingGeo, navalGray));
  const lw = new THREE.Mesh(wingGeo.clone(), navalGray);
  lw.scale.x = -1;
  root.add(lw);

  // Wingtip Sidewinder Missiles (LatheGeometry)
  const missileGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.005, -0.75),
      new THREE.Vector2(0.07, -0.55),
      new THREE.Vector2(0.07, 0.65),
      new THREE.Vector2(0.04, 0.72),
    ],
    10
  );
  missileGeo.rotateX(Math.PI / 2);
  [-3.68, 3.68].forEach((mx) => {
    const m = new THREE.Mesh(missileGeo, missileMat);
    m.position.set(mx, 0.02, 1.05);
    root.add(m);
  });

  // Canopy
  const canopyGeo = createLoftedGeometry([
    { z: -2.7, points: chinedRing(0.05, 0.04, 0.01, 0.1, 12) },
    { z: -1.9, points: chinedRing(0.3, 0.36, 0.01, 0.05, 12) },
    { z: -0.9, points: chinedRing(0.32, 0.36, 0.01, 0.05, 12) },
    { z: 0.1, points: chinedRing(0.14, 0.15, 0.01, 0.1, 12) },
  ]);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.35, 0);
  root.add(canopy);

  // Twin Canted Tails & Horizontal Stabs
  const vTailGeo = extrudeAirfoil(
    [
      [0, 0],
      [0.65, 1.25],
      [1.2, 1.22],
      [1.1, 0],
    ],
    0.05,
    0.015
  );
  vTailGeo.rotateY(Math.PI / 2);
  const rt = new THREE.Mesh(vTailGeo, squadronTrim);
  rt.position.set(0.52, 0.25, 1.9);
  rt.rotation.z = -0.35;
  root.add(rt);

  const lt = new THREE.Mesh(vTailGeo.clone(), squadronTrim);
  lt.position.set(-0.52, 0.25, 1.9);
  lt.rotation.z = 0.35;
  root.add(lt);

  const stabGeo = extrudeAirfoil(
    [
      [0.5, 2.3],
      [2.0, 2.95],
      [1.95, 3.55],
      [0.52, 3.3],
    ],
    0.05,
    0.015
  );
  stabGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(stabGeo, navalGray));
  const ls = new THREE.Mesh(stabGeo.clone(), navalGray);
  ls.scale.x = -1;
  root.add(ls);

  // Twin Jet Exhausts
  const burnerGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.18, 0.18),
      new THREE.Vector2(0.01, 0.9),
    ],
    12
  );
  burnerGeo.rotateX(Math.PI / 2);
  [-0.32, 0.32].forEach((ox) => {
    const flame = new THREE.Mesh(burnerGeo, glowMat);
    flame.position.set(ox, 0, 3.55);
    flame.name = 'Afterburner';
    root.add(flame);
  });

  [-0.92, 0.92].forEach((gx, idx) => {
    const gun = buildRotaryCannonPod();
    gun.position.set(gx, -0.2, -0.5);
    gun.name = idx === 0 ? 'LeftCannonPod' : 'RightCannonPod';
    root.add(gun);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 3. FORWARD-SWEPT STEALTH INTERCEPTOR (SU-57X / XF-04 / SR-91)
// ---------------------------------------------------------------------------
function buildStealthInterceptor(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Stealth_Interceptor';

  const bodyMat = makeMat('stealth_airframe', 0x475569, 0.72, 0.32);
  const accentMat = makeMat('stealth_ram_trim', 0x0f172a, 0.78, 0.28);
  const canopyMat = makeMat('tinted_canopy', 0xa855f7, 0.88, 0.1, 0x2e1065);
  const glowMat = makeMat('afterburner_core', 0xc084fc, 0.1, 0.2, 0xa855f7);

  const fuselageGeo = createLoftedGeometry([
    { z: -4.5, points: chinedRing(0.03, 0.02, 0.02, 0.65) },
    { z: -3.0, points: chinedRing(0.4, 0.24, 0.14, 0.6) },
    { z: -1.4, points: chinedRing(0.75, 0.42, 0.24, 0.55) },
    { z: 0.4, points: chinedRing(1.05, 0.45, 0.26, 0.5) },
    { z: 2.2, points: chinedRing(0.95, 0.35, 0.22, 0.45) },
    { z: 3.6, points: chinedRing(0.66, 0.22, 0.18, 0.3) },
  ]);
  root.add(new THREE.Mesh(fuselageGeo, bodyMat));

  // Forward-swept gull wings
  const wingGeo = extrudeAirfoil(
    [
      [0.45, 0.2],
      [3.75, -1.15],
      [3.65, -0.25],
      [1.1, 1.85],
      [0.45, 1.9],
    ],
    0.08,
    0.022
  );
  wingGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(wingGeo, bodyMat));
  const lw = new THREE.Mesh(wingGeo.clone(), bodyMat);
  lw.scale.x = -1;
  root.add(lw);

  // Foreplane Canards
  const canardGeo = extrudeAirfoil(
    [
      [0.35, -2.35],
      [1.55, -1.85],
      [1.45, -1.35],
      [0.45, -1.45],
    ],
    0.05,
    0.015
  );
  canardGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(canardGeo, accentMat));
  const lc = new THREE.Mesh(canardGeo.clone(), accentMat);
  lc.scale.x = -1;
  root.add(lc);

  // Canopy
  const canopyGeo = createLoftedGeometry([
    { z: -2.6, points: chinedRing(0.05, 0.04, 0.01, 0.15, 12) },
    { z: -1.7, points: chinedRing(0.33, 0.35, 0.01, 0.1, 12) },
    { z: -0.6, points: chinedRing(0.3, 0.32, 0.01, 0.1, 12) },
    { z: 0.3, points: chinedRing(0.06, 0.05, 0.01, 0.15, 12) },
  ]);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.34, 0);
  root.add(canopy);

  const burnerGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.18, 0.18),
      new THREE.Vector2(0.01, 0.95),
    ],
    12
  );
  burnerGeo.rotateX(Math.PI / 2);
  [-0.36, 0.36].forEach((ox) => {
    const flame = new THREE.Mesh(burnerGeo, glowMat);
    flame.position.set(ox, 0, 3.7);
    flame.name = 'Afterburner';
    root.add(flame);
  });

  [-1.02, 1.02].forEach((gx, idx) => {
    const gun = buildRotaryCannonPod();
    gun.position.set(gx, -0.18, -0.35);
    gun.name = idx === 0 ? 'LeftCannonPod' : 'RightCannonPod';
    root.add(gun);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 4. ATTACK HELICOPTER (With Spinning MainRotor & TailRotor)
// ---------------------------------------------------------------------------
function buildAttackHelicopter(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Attack_Helicopter';

  const camoMat = makeMat('olive_camo', 0x3f4f38, 0.35, 0.65);
  const metalMat = makeMat('gunmetal_steel', 0x1e293b, 0.85, 0.3);
  const canopyMat = makeMat('tinted_canopy', 0x0f172a, 0.9, 0.1, 0x082f49);

  // Sculpted gunship fuselage + slender tail boom
  const bodyGeo = createLoftedGeometry([
    { z: -3.2, points: chinedRing(0.08, 0.08, 0.08, 0.3, 12) },
    { z: -2.2, points: chinedRing(0.38, 0.42, 0.35, 0.35, 12) },
    { z: -0.6, points: chinedRing(0.62, 0.72, 0.48, 0.35, 12) },
    { z: 1.0, points: chinedRing(0.55, 0.65, 0.4, 0.3, 12) },
    { z: 2.2, points: chinedRing(0.24, 0.28, 0.22, 0.2, 12) },
    { z: 4.5, points: chinedRing(0.14, 0.18, 0.14, 0.2, 12) },
  ]);
  root.add(new THREE.Mesh(bodyGeo, camoMat));

  // Tandem cockpit greenhouse canopy
  const canopyGeo = createLoftedGeometry([
    { z: -2.4, points: chinedRing(0.08, 0.08, 0.01, 0.2, 10) },
    { z: -1.6, points: chinedRing(0.34, 0.45, 0.01, 0.2, 10) },
    { z: -0.4, points: chinedRing(0.38, 0.48, 0.01, 0.2, 10) },
    { z: 0.4, points: chinedRing(0.2, 0.24, 0.01, 0.2, 10) },
  ]);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.38, 0);
  root.add(canopy);

  // Stub weapon wings & rocket pods
  const stubGeo = extrudeAirfoil(
    [
      [0.45, -0.4],
      [1.95, -0.1],
      [1.95, 0.45],
      [0.45, 0.5],
    ],
    0.1,
    0.02
  );
  stubGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(stubGeo, camoMat));
  const ls = new THREE.Mesh(stubGeo.clone(), camoMat);
  ls.scale.x = -1;
  root.add(ls);

  const podGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.7),
      new THREE.Vector2(0.2, -0.6),
      new THREE.Vector2(0.2, 0.65),
      new THREE.Vector2(0.01, 0.72),
    ],
    12
  );
  podGeo.rotateX(Math.PI / 2);
  [-1.65, 1.65].forEach((px) => {
    const pod = new THREE.Mesh(podGeo, metalMat);
    pod.position.set(px, -0.22, 0.15);
    root.add(pod);
  });

  // Tail fin
  const finGeo = extrudeAirfoil(
    [
      [0, 0],
      [0.45, 1.15],
      [0.95, 1.1],
      [0.75, 0],
    ],
    0.08,
    0.015
  );
  finGeo.rotateY(Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, camoMat);
  fin.position.set(0, 0.1, 3.85);
  root.add(fin);

  // Spinning 4-Blade Main Rotor
  const mainRotor = new THREE.Group();
  mainRotor.name = 'MainRotor';
  mainRotor.position.set(0, 1.02, 0.1);
  const hubGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.25),
      new THREE.Vector2(0.22, -0.15),
      new THREE.Vector2(0.22, 0.15),
      new THREE.Vector2(0.01, 0.28),
    ],
    12
  );
  mainRotor.add(new THREE.Mesh(hubGeo, metalMat));

  const bladeGeo = extrudeAirfoil(
    [
      [0.12, -0.12],
      [3.85, -0.1],
      [3.9, 0.1],
      [0.12, 0.12],
    ],
    0.03,
    0.008
  );
  bladeGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(bladeGeo, metalMat);
    blade.rotation.y = (i * Math.PI) / 2;
    mainRotor.add(blade);
  }
  root.add(mainRotor);

  // Spinning Tail Rotor
  const tailRotor = new THREE.Group();
  tailRotor.name = 'TailRotor';
  tailRotor.position.set(0.18, 0.95, 4.45);
  const tailBladeGeo = extrudeAirfoil(
    [
      [-0.06, 0.05],
      [0.06, 0.05],
      [0.05, 0.75],
      [-0.05, 0.75],
    ],
    0.025,
    0.005
  );
  for (let i = 0; i < 4; i++) {
    const tb = new THREE.Mesh(tailBladeGeo, metalMat);
    tb.rotation.x = (i * Math.PI) / 2;
    tb.rotation.y = Math.PI / 2;
    tailRotor.add(tb);
  }
  root.add(tailRotor);

  return root;
}

// ---------------------------------------------------------------------------
// 5. MAIN BATTLE TANK (M1A2 / T-90 Hybrid: ERA Bricks, Road Wheels, Cupola, Bustle)
// ---------------------------------------------------------------------------
function buildMainBattleTank(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Main_Battle_Tank';

  const armorMat = makeMat('tank_camo', 0x5c5340, 0.38, 0.72);
  const eraMat = makeMat('era_reactive', 0x453e2f, 0.48, 0.58);
  const trackMat = makeMat('track_steel', 0x1c1917, 0.78, 0.45);
  const gunmetalMat = makeMat('gunmetal_steel', 0x334155, 0.85, 0.3);

  // Contoured Sloped Composite Glacis Hull
  const hullGeo = extrudeAirfoil(
    [
      [-3.25, 0.3],
      [-2.25, 1.02],
      [2.3, 1.04],
      [3.05, 0.68],
      [2.9, 0.16],
      [-2.85, 0.12],
    ],
    2.24,
    0.08
  );
  hullGeo.rotateY(Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, armorMat);
  hull.position.set(0, 0.18, 0);
  root.add(hull);

  // Rear Engine Deck Louvers
  const louverGeo = extrudeAirfoil(
    [
      [-0.78, -0.02],
      [0.78, -0.02],
      [0.74, 0.06],
      [-0.74, 0.06],
    ],
    0.16,
    0.01
  );
  for (let i = 0; i < 4; i++) {
    const lv = new THREE.Mesh(louverGeo, gunmetalMat);
    lv.position.set(0, 1.25, 1.4 + i * 0.34);
    root.add(lv);
  }

  // Sculpted LatheGeometry Road Wheel & Drive Sprocket Assemblies (7 Pairs)
  const roadWheelGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.18),
      new THREE.Vector2(0.16, -0.18),
      new THREE.Vector2(0.28, -0.12),
      new THREE.Vector2(0.36, -0.14),
      new THREE.Vector2(0.36, 0.14),
      new THREE.Vector2(0.28, 0.12),
      new THREE.Vector2(0.16, 0.18),
      new THREE.Vector2(0.01, 0.18),
    ],
    14
  );
  roadWheelGeo.rotateZ(Math.PI / 2);

  // Continuous Armored Track Belt & Sculpted Side Skirt ERA Modules
  const trackBeltGeo = extrudeAirfoil(
    [
      [-3.18, 0.44],
      [-2.62, 0.88],
      [2.62, 0.88],
      [3.18, 0.44],
      [2.68, 0.0],
      [-2.68, 0.0],
    ],
    0.58,
    0.04
  );
  trackBeltGeo.rotateY(Math.PI / 2);

  const skirtSegmentGeo = extrudeAirfoil(
    [
      [-0.36, -0.22],
      [0.36, -0.22],
      [0.34, 0.22],
      [-0.34, 0.22],
    ],
    0.11,
    0.025
  );
  skirtSegmentGeo.rotateY(Math.PI / 2);

  [-1.36, 1.36].forEach((tx) => {
    const tr = new THREE.Mesh(trackBeltGeo, trackMat);
    tr.position.set(tx, 0, 0);
    root.add(tr);

    // 7 road wheels + front idler + rear sprocket per side
    for (let w = 0; w < 7; w++) {
      const wz = -2.25 + w * 0.75;
      const wheel = new THREE.Mesh(roadWheelGeo, gunmetalMat);
      wheel.position.set(tx + Math.sign(tx) * 0.16, 0.36, wz);
      root.add(wheel);
    }

    // Segmented reactive armor side skirt blocks
    for (let s = 0; s < 6; s++) {
      const sk = new THREE.Mesh(skirtSegmentGeo, eraMat);
      sk.position.set(tx + Math.sign(tx) * 0.34, 0.72, -2.0 + s * 0.8);
      root.add(sk);
    }
  });

  // Angled Front Glacis Reactive Armor (ERA) Tile Array
  const eraTileGeo = extrudeAirfoil(
    [
      [-0.22, -0.06],
      [0.22, -0.06],
      [0.2, 0.06],
      [-0.2, 0.06],
    ],
    0.34,
    0.015
  );
  for (let row = 0; row < 2; row++) {
    for (let i = -2; i <= 2; i++) {
      const tile = new THREE.Mesh(eraTileGeo, eraMat);
      tile.position.set(i * 0.43, 0.62 + row * 0.24, -2.72 + row * 0.34);
      tile.rotation.x = 0.56;
      root.add(tile);
    }
  }

  // Articulated TurretPivot (rotates to track player targets)
  const turretPivot = new THREE.Group();
  turretPivot.name = 'TurretPivot';
  turretPivot.position.set(0, 1.2, 0.12);

  const turretGeo = createLoftedGeometry([
    { z: -1.85, points: chinedRing(0.58, 0.3, 0.05, 0.72, 10) },
    { z: -0.95, points: chinedRing(1.26, 0.5, 0.08, 0.66, 10) },
    { z: 0.45, points: chinedRing(1.42, 0.54, 0.08, 0.6, 10) },
    { z: 2.05, points: chinedRing(1.06, 0.46, 0.06, 0.5, 10) },
  ]);
  const turretMesh = new THREE.Mesh(turretGeo, armorMat);
  turretMesh.position.set(0, 0.2, 0);
  turretPivot.add(turretMesh);

  // Wedge Turret Cheek ERA Modules
  [-0.82, 0.82].forEach((cx) => {
    const cheek = new THREE.Mesh(eraTileGeo, eraMat);
    cheek.scale.set(1.35, 1.45, 1.85);
    cheek.position.set(cx, 0.36, -1.32);
    cheek.rotation.y = Math.sign(cx) * -0.45;
    turretPivot.add(cheek);
  });

  // Turret Rear Bustle Storage Rack
  const bustleRailGeo = extrudeAirfoil(
    [
      [-0.95, -0.06],
      [0.95, -0.06],
      [0.88, 0.14],
      [-0.88, 0.14],
    ],
    0.58,
    0.02
  );
  const bustle = new THREE.Mesh(bustleRailGeo, gunmetalMat);
  bustle.position.set(0, 0.44, 2.25);
  turretPivot.add(bustle);

  // Twin Smoke Grenade Discharger Banks (Left & Right cheeks)
  const launcherGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.055, 0.02),
      new THREE.Vector2(0.055, 0.32),
      new THREE.Vector2(0.035, 0.34),
    ],
    8
  );
  launcherGeo.rotateX(-Math.PI / 2);
  [-1.22, 1.22].forEach((sx) => {
    for (let k = 0; k < 3; k++) {
      const tube = new THREE.Mesh(launcherGeo, gunmetalMat);
      tube.position.set(sx, 0.32 + k * 0.06, -0.65 + k * 0.14);
      tube.rotation.y = Math.sign(sx) * -0.48;
      tube.rotation.x = 0.28;
      turretPivot.add(tube);
    }
  });

  // Detailed Commander Cupola + Pintle-Mounted Heavy Machine Gun
  const cupola = new THREE.Group();
  cupola.name = 'CommanderCupola';
  cupola.position.set(-0.56, 0.72, 0.35);
  const cupolaRingGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.36, 0),
      new THREE.Vector2(0.34, 0.18),
      new THREE.Vector2(0.28, 0.22),
      new THREE.Vector2(0.01, 0.22),
    ],
    14
  );
  cupola.add(new THREE.Mesh(cupolaRingGeo, armorMat));
  const mgGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.04, -0.22),
      new THREE.Vector2(0.05, 0.08),
      new THREE.Vector2(0.024, 0.14),
      new THREE.Vector2(0.02, 0.72),
      new THREE.Vector2(0.03, 0.76),
    ],
    8
  );
  mgGeo.rotateX(-Math.PI / 2);
  const pintleMg = new THREE.Mesh(mgGeo, trackMat);
  pintleMg.position.set(0.16, 0.34, -0.18);
  cupola.add(pintleMg);
  turretPivot.add(cupola);

  // 125mm Smoothbore Main Cannon (Ribbed Thermal Sleeve + Bore Evacuator + Muzzle Sensor)
  const barrelPivot = new THREE.Group();
  barrelPivot.name = 'BarrelPivot';
  barrelPivot.position.set(0, 0.38, -1.46);
  const barrelGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.15, 0),
      new THREE.Vector2(0.14, 0.95),
      new THREE.Vector2(0.2, 1.12), // bore evacuator bulge
      new THREE.Vector2(0.2, 1.78),
      new THREE.Vector2(0.12, 1.9),
      new THREE.Vector2(0.12, 3.65),
      new THREE.Vector2(0.15, 3.76), // muzzle reference sensor
      new THREE.Vector2(0.08, 3.88),
    ],
    16
  );
  barrelGeo.rotateX(-Math.PI / 2);
  barrelPivot.add(new THREE.Mesh(barrelGeo, trackMat));
  turretPivot.add(barrelPivot);

  root.add(turretPivot);
  return root;
}

// ---------------------------------------------------------------------------
// 6. NIMITZ-CLASS AIRCRAFT CARRIER (Textured Flight Deck, Island, Spinning Radar)
// ---------------------------------------------------------------------------
function buildNimitzCarrier(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Nimitz_Carrier';

  const hullMat = makeMat('carrier_hull', 0x475569, 0.55, 0.48);
  const deckMat = makeMat('carrier_deck', 0x334155, 0.25, 0.78);
  const islandMat = makeMat('carrier_island', 0x64748b, 0.52, 0.44);
  const radarMat = makeMat('gunmetal_steel', 0xcbd5e1, 0.85, 0.25);

  // Hydrodynamic Flared Naval Hull (Lofted bow to stern)
  const hullGeo = createLoftedGeometry([
    { z: -15.0, points: chinedRing(0.25, 1.4, 0.6, 0.4, 12) },
    { z: -11.0, points: chinedRing(2.1, 1.8, 1.0, 0.4, 12) },
    { z: -4.0, points: chinedRing(3.2, 2.0, 1.2, 0.35, 12) },
    { z: 6.0, points: chinedRing(3.3, 2.0, 1.2, 0.35, 12) },
    { z: 13.5, points: chinedRing(2.8, 1.85, 1.0, 0.4, 12) },
    { z: 15.0, points: chinedRing(2.2, 1.75, 0.8, 0.45, 12) },
  ]);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.set(0, 1.1, 0);
  root.add(hull);

  // Iconic Angled Flight Deck (ExtrudeGeometry with sponson bevels)
  const deckGeo = extrudeAirfoil(
    [
      [-1.4, -15.2], // bow catapult edge
      [1.8, -15.2],
      [2.6, -7.5],
      [3.6, -5.0], // starboard island sponson
      [3.6, 8.5],
      [2.7, 14.8], // stern transom
      [-2.2, 14.8],
      [-5.2, 4.5], // angled port landing waist
      [-4.8, -4.5],
      [-2.4, -8.5],
    ],
    0.35,
    0.08
  );
  deckGeo.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, 3.05, 0);
  deck.name = 'FlightDeck';
  root.add(deck);

  // Multi-Tier Island Superstructure (Starboard Side)
  const islandGeo = createLoftedGeometry([
    { z: -2.6, points: chinedRing(0.55, 1.2, 0.05, 0.65, 8) },
    { z: -1.4, points: chinedRing(0.85, 2.6, 0.05, 0.65, 8) },
    { z: 1.2, points: chinedRing(0.9, 2.8, 0.05, 0.65, 8) },
    { z: 2.5, points: chinedRing(0.6, 1.6, 0.05, 0.65, 8) },
  ]);
  const island = new THREE.Mesh(islandGeo, islandMat);
  island.position.set(2.55, 3.2, 1.4);
  root.add(island);

  // Spinning SPS-48 / SPS-49 Radar Array on Island Mast
  const radarPivot = new THREE.Group();
  radarPivot.name = 'RadarArray';
  radarPivot.position.set(2.55, 6.25, 1.4);
  const dishGeo = extrudeAirfoil(
    [
      [-1.1, -0.24],
      [1.1, -0.24],
      [0.95, 0.24],
      [-0.95, 0.24],
    ],
    0.1,
    0.02
  );
  radarPivot.add(new THREE.Mesh(dishGeo, radarMat));
  root.add(radarPivot);

  return root;
}

// ---------------------------------------------------------------------------
// 7. GIANT AERIAL DREADNOUGHT BOSS (Multi-Turret War Machine)
// ---------------------------------------------------------------------------
function buildDreadnoughtBoss(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Aerial_Dreadnought';

  const hullMat = makeMat('dreadnought_armor', 0x334155, 0.75, 0.35);
  const trimMat = makeMat('gunmetal_steel', 0x1e293b, 0.85, 0.28);
  const coreMat = makeMat('reactor_core', 0xf59e0b, 0.2, 0.2, 0xf59e0b);

  // Massive sculpted command hull
  const hullGeo = createLoftedGeometry([
    { z: -5.5, points: chinedRing(0.35, 0.25, 0.2, 0.6) },
    { z: -3.2, points: chinedRing(1.8, 0.85, 0.55, 0.55) },
    { z: 0.0, points: chinedRing(2.8, 1.1, 0.7, 0.5) },
    { z: 3.4, points: chinedRing(2.1, 0.85, 0.55, 0.45) },
    { z: 5.2, points: chinedRing(1.1, 0.45, 0.35, 0.4) },
  ]);
  root.add(new THREE.Mesh(hullGeo, hullMat));

  // Giant Swept Gunship Wings
  const wingGeo = extrudeAirfoil(
    [
      [1.6, -2.5],
      [8.2, 0.8],
      [7.8, 2.8],
      [2.2, 3.2],
      [1.4, 2.0],
    ],
    0.35,
    0.06
  );
  wingGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(wingGeo, hullMat));
  const lw = new THREE.Mesh(wingGeo.clone(), hullMat);
  lw.scale.x = -1;
  root.add(lw);

  // Glowing Reactor Core
  const coreGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.5),
      new THREE.Vector2(0.85, 0),
      new THREE.Vector2(0.01, 0.5),
    ],
    18
  );
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.set(0, 0.95, 0);
  core.name = 'ReactorCore';
  root.add(core);

  // Articulated Destructible Wing Turrets (LeftTurret & RightTurret)
  const turretHullGeo = createLoftedGeometry([
    { z: -0.9, points: chinedRing(0.42, 0.32, 0.05, 0.5, 10) },
    { z: 0.4, points: chinedRing(0.72, 0.44, 0.05, 0.5, 10) },
    { z: 1.1, points: chinedRing(0.55, 0.34, 0.05, 0.5, 10) },
  ]);
  const twinBarrelGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.08, 0),
      new THREE.Vector2(0.07, 1.8),
      new THREE.Vector2(0.04, 1.85),
    ],
    10
  );
  twinBarrelGeo.rotateX(-Math.PI / 2);

  [
    { name: 'LeftTurret', x: -4.4 },
    { name: 'RightTurret', x: 4.4 },
  ].forEach((cfg) => {
    const tGroup = new THREE.Group();
    tGroup.name = cfg.name;
    tGroup.position.set(cfg.x, 0.45, 0.6);
    tGroup.add(new THREE.Mesh(turretHullGeo, trimMat));
    [-0.22, 0.22].forEach((bx) => {
      const b = new THREE.Mesh(twinBarrelGeo, trimMat);
      b.position.set(bx, 0.15, -0.6);
      tGroup.add(b);
    });
    root.add(tGroup);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 8. 3D GUIDED MISSILE (Matte-Gray Fuselage, Dark Radar Cone, Fins, Canards, Calibrated Amber Thruster)
// ---------------------------------------------------------------------------
function buildGuidedMissile(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Guided_Missile';

  const noseMat = makeMat('missile_nose', 0x1e293b, 0.48, 0.36);
  const bodyMat = makeMat('missile_body', 0x4b5563, 0.72, 0.34);
  const warheadMat = makeMat('missile_band', 0xf59e0b, 0.78, 0.28);
  const finMat = makeMat('missile_fins', 0x334155, 0.82, 0.30);
  const exhaustMat = makeMat('missile_exhaust', 0xff6a00, 0.12, 0.24, 0xff5500);

  // Dark radar nose cone (-Z forward: -1.38 to -0.82)
  const noseGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, -1.38),
      new THREE.Vector2(0.062, -1.12),
      new THREE.Vector2(0.116, -0.82),
    ],
    14
  );
  noseGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(noseGeo, noseMat));

  // Matte-gray metallic main fuselage (-0.82 to +1.15)
  const hullGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.116, -0.82),
      new THREE.Vector2(0.126, -0.45),
      new THREE.Vector2(0.126, 0.88),
      new THREE.Vector2(0.092, 1.05),
      new THREE.Vector2(0.11, 1.15),
      new THREE.Vector2(0.052, 1.15),
    ],
    14
  );
  hullGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(hullGeo, bodyMat));

  // Amber-brass warhead collar ring
  const bandGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.127, -0.58),
      new THREE.Vector2(0.133, -0.52),
      new THREE.Vector2(0.133, -0.4),
      new THREE.Vector2(0.127, -0.34),
    ],
    14
  );
  bandGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(bandGeo, warheadMat));

  // 4 Swept Cruciform Rear Fins + 4 Forward Canard Fins
  const rearFinGeo = extrudeAirfoil(
    [
      [0.11, 0.35],
      [0.4, 0.84],
      [0.37, 1.04],
      [0.11, 1.0],
    ],
    0.024,
    0.008
  );
  rearFinGeo.rotateX(Math.PI / 2);

  const canardGeo = extrudeAirfoil(
    [
      [0.1, -0.78],
      [0.27, -0.56],
      [0.25, -0.45],
      [0.1, -0.48],
    ],
    0.02,
    0.006
  );
  canardGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 4; i++) {
    const rf = new THREE.Mesh(rearFinGeo, finMat);
    rf.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
    root.add(rf);

    const cf = new THREE.Mesh(canardGeo, finMat);
    cf.rotation.z = (i * Math.PI) / 2 + Math.PI / 4;
    root.add(cf);
  }

  // Sculpted Glowing Orange Rocket Thruster Plume
  const flameGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.095, 0.16),
      new THREE.Vector2(0.058, 0.45),
      new THREE.Vector2(0.005, 0.72),
    ],
    12
  );
  flameGeo.rotateX(Math.PI / 2);
  const flame = new THREE.Mesh(flameGeo, exhaustMat);
  flame.position.set(0, 0, 1.15);
  flame.name = 'ExhaustFlame';
  root.add(flame);

  return root;
}

// ---------------------------------------------------------------------------
// 9. BALLISTIC TRACER ROUND (Copper-Amber Tip + Glowing Orange Core & Tail)
// ---------------------------------------------------------------------------
function buildTracerRound(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Tracer_Round';

  const tipMat = makeMat('tracer_tip', 0xd97706, 0.55, 0.28, 0xc2410c);
  const tipGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, -0.68),
      new THREE.Vector2(0.056, -0.44),
      new THREE.Vector2(0.088, -0.14),
    ],
    10
  );
  tipGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(tipGeo, tipMat));

  const tracerMat = makeMat('tracer_glow', 0xff7a00, 0.12, 0.24, 0xff5500);
  const coreGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.088, -0.14),
      new THREE.Vector2(0.086, 0.28),
      new THREE.Vector2(0.054, 0.52),
      new THREE.Vector2(0.014, 0.8),
    ],
    10
  );
  coreGeo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(coreGeo, tracerMat));

  return root;
}

// ---------------------------------------------------------------------------
// 10. BRASS SHELL CASING (Bottleneck Spent Brass Cartridge)
// ---------------------------------------------------------------------------
function buildShellCasing(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Shell_Casing';

  const brassMat = makeMat('brass_casing', 0xd9a036, 0.92, 0.24);
  const geo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.005, -0.28),
      new THREE.Vector2(0.065, -0.28),
      new THREE.Vector2(0.048, -0.24),
      new THREE.Vector2(0.068, -0.2),
      new THREE.Vector2(0.064, 0.08),
      new THREE.Vector2(0.046, 0.17),
      new THREE.Vector2(0.046, 0.28),
      new THREE.Vector2(0.036, 0.28),
      new THREE.Vector2(0.036, 0.16),
    ],
    10
  );
  geo.rotateX(Math.PI / 2);
  root.add(new THREE.Mesh(geo, brassMat));
  return root;
}

// ---------------------------------------------------------------------------
// 11. MILITARY AMMO CRATE (Beveled Ordnance Box, Lid Ribs, Latches, Handles)
// ---------------------------------------------------------------------------
function buildAmmoCrate(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Ammo_Crate';

  const crateMat = makeMat('crate_steel', 0x425236, 0.42, 0.58);
  const latchMat = makeMat('crate_latch', 0xd97706, 0.85, 0.28);
  const darkMat = makeMat('gunmetal_steel', 0x1e293b, 0.82, 0.34);

  // Beveled main hull (octagonal chamfered military container)
  const bodyGeo = extrudeAirfoil(
    [
      [-0.78, -0.48],
      [0.78, -0.48],
      [0.86, -0.38],
      [0.86, 0.32],
      [0.76, 0.42],
      [-0.76, 0.42],
      [-0.86, 0.32],
      [-0.86, -0.38],
    ],
    0.84,
    0.05
  );
  const body = new THREE.Mesh(bodyGeo, crateMat);
  body.name = 'CrateBody';
  root.add(body);

  // Overhanging reinforced top lid with ribs
  const lidGeo = extrudeAirfoil(
    [
      [-0.9, 0.38],
      [0.9, 0.38],
      [0.84, 0.56],
      [-0.84, 0.56],
    ],
    0.92,
    0.04
  );
  const lid = new THREE.Mesh(lidGeo, crateMat);
  lid.name = 'CrateLid';
  root.add(lid);

  // Raised reinforcing ribs + brass toggle latches
  const ribGeo = extrudeAirfoil(
    [
      [-0.08, -0.04],
      [0.08, -0.04],
      [0.06, 0.05],
      [-0.06, 0.05],
    ],
    0.96,
    0.015
  );
  [-0.45, 0, 0.45].forEach((rx) => {
    const r = new THREE.Mesh(ribGeo, darkMat);
    r.position.set(rx, 0.57, 0);
    root.add(r);
  });

  const latchGeo = extrudeAirfoil(
    [
      [-0.07, -0.14],
      [0.07, -0.14],
      [0.06, 0.14],
      [-0.06, 0.14],
    ],
    0.06,
    0.015
  );
  [-0.46, 0.46].forEach((lx) => {
    const lf = new THREE.Mesh(latchGeo, latchMat);
    lf.position.set(lx, 0.28, 0.48);
    root.add(lf);
    const lb = new THREE.Mesh(latchGeo, latchMat);
    lb.position.set(lx, 0.28, -0.48);
    root.add(lb);
  });

  // Side carrying grips
  const gripGeo = extrudeAirfoil(
    [
      [-0.04, -0.08],
      [0.06, -0.08],
      [0.06, 0.08],
      [-0.04, 0.08],
    ],
    0.38,
    0.015
  );
  gripGeo.rotateY(Math.PI / 2);
  [-0.9, 0.9].forEach((gx) => {
    const g = new THREE.Mesh(gripGeo, darkMat);
    g.position.set(gx, 0.08, 0);
    root.add(g);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 12. BELTED CARTRIDGE STRIP (Linked 20mm Brass Shells + Copper Tips)
// ---------------------------------------------------------------------------
function buildCartridgeBelt(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Cartridge_Belt';

  const brassMat = makeMat('brass_casing', 0xeab308, 0.92, 0.22);
  const copperMat = makeMat('copper_tip', 0xd97706, 0.88, 0.26);
  const linkMat = makeMat('gunmetal_steel', 0x334155, 0.85, 0.32);

  const casingGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.005, -0.42),
      new THREE.Vector2(0.11, -0.42),
      new THREE.Vector2(0.09, -0.36),
      new THREE.Vector2(0.115, -0.3),
      new THREE.Vector2(0.108, 0.14),
      new THREE.Vector2(0.075, 0.28),
      new THREE.Vector2(0.075, 0.36),
    ],
    12
  );

  const tipGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.074, 0.34),
      new THREE.Vector2(0.072, 0.48),
      new THREE.Vector2(0.04, 0.68),
      new THREE.Vector2(0.004, 0.82),
    ],
    12
  );

  const linkGeo = extrudeAirfoil(
    [
      [-0.18, -0.1],
      [0.18, -0.1],
      [0.16, 0.1],
      [-0.16, 0.1],
    ],
    0.26,
    0.02
  );

  for (let i = -2; i <= 2; i++) {
    const x = i * 0.25;
    const z = Math.sin(i * 0.65) * 0.14;
    const round = new THREE.Group();
    round.position.set(x, 0, z);
    round.rotation.z = -i * 0.06;

    round.add(new THREE.Mesh(casingGeo, brassMat));
    round.add(new THREE.Mesh(tipGeo, copperMat));

    const link = new THREE.Mesh(linkGeo, linkMat);
    link.position.set(0, -0.06, 0);
    round.add(link);

    root.add(round);
  }

  return root;
}

// ---------------------------------------------------------------------------
// 13. FACETED ENERGY CRYSTAL CORE ('P' / 'F' Weapon Power-Up Core)
// ---------------------------------------------------------------------------
function buildCrystalCore(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Crystal_Core';

  const crystalMat = makeMat('crystal_prism', 0x0ea5e9, 0.15, 0.08, 0x0284c7);
  const rimMat = makeMat('crystal_rim', 0xe2e8f0, 0.94, 0.18);

  // Asymmetrical faceted hex-quartz crystal spire
  const hexRing = (rx: number, rz: number, rot = 0): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + rot;
      const jitter = i % 2 === 0 ? 1.06 : 0.94;
      pts.push([Math.cos(a) * rx * jitter, Math.sin(a) * rz * jitter]);
    }
    return pts;
  };

  const shardGeo = createLoftedGeometry([
    { z: -1.05, points: hexRing(0.02, 0.02, 0.1) },
    { z: -0.45, points: hexRing(0.48, 0.42, 0.15) },
    { z: 0.05, points: hexRing(0.58, 0.52, 0.0) },
    { z: 0.58, points: hexRing(0.42, 0.38, -0.1) },
    { z: 1.08, points: hexRing(0.02, 0.02, -0.2) },
  ]);
  shardGeo.rotateX(Math.PI / 2);
  const shard = new THREE.Mesh(shardGeo, crystalMat);
  shard.name = 'CrystalPrism';
  root.add(shard);

  // Sculpted metallic equatorial containment ring + twin fin brackets
  const ringGeo = extrudeAirfoil(
    [
      [-0.78, -0.12],
      [0.78, -0.12],
      [0.86, 0.0],
      [0.78, 0.12],
      [-0.78, 0.12],
      [-0.86, 0.0],
    ],
    0.16,
    0.03
  );
  const collar = new THREE.Mesh(ringGeo, rimMat);
  collar.name = 'MetallicRim';
  root.add(collar);

  const bracketGeo = extrudeAirfoil(
    [
      [0.54, -0.48],
      [0.88, -0.18],
      [0.88, 0.18],
      [0.54, 0.48],
    ],
    0.1,
    0.02
  );
  const brR = new THREE.Mesh(bracketGeo, rimMat);
  root.add(brR);
  const brL = new THREE.Mesh(bracketGeo.clone(), rimMat);
  brL.scale.x = -1;
  root.add(brL);

  return root;
}

// ---------------------------------------------------------------------------
// 14. TACTICAL 3D FLIGHT JOYSTICK (Beveled Gimbal Ring, Carbon-Fiber Socket, Thumb Stick)
// ---------------------------------------------------------------------------
function buildFlightJoystick(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Flight_Joystick';

  const carbonMat = makeMat('carbon_fiber', 0x161c26, 0.32, 0.52);
  const bezelMat = makeMat('gunmetal_bezel', 0x475569, 0.9, 0.24);
  const rubberMat = makeMat('rubber_boot', 0x111827, 0.08, 0.85);
  const rimAccentMat = makeMat('rim_accent', 0x0ea5e9, 0.25, 0.2, 0x00a8ff);
  const thumbAccentMat = makeMat('thumb_accent', 0xf59e0b, 0.3, 0.22, 0xd97706);

  // Sculpted Base Housing & Recessed Socket Bowl
  const baseGroup = new THREE.Group();
  baseGroup.name = 'JoystickBase';

  // Beveled octagonal housing flange
  const octagonPts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    octagonPts.push([Math.cos(a) * 1.48, Math.sin(a) * 1.48]);
  }
  const flangeGeo = extrudeAirfoil(octagonPts, 0.28, 0.08);
  flangeGeo.rotateX(Math.PI / 2);
  const flange = new THREE.Mesh(flangeGeo, carbonMat);
  flange.position.y = 0.14;
  baseGroup.add(flange);

  // Machined metallic beveled gimbal ring + recessed concave socket interior
  const gimbalGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0.06), // concave inner floor
      new THREE.Vector2(0.55, 0.09),
      new THREE.Vector2(0.88, 0.24),
      new THREE.Vector2(0.95, 0.44), // inner socket rim
      new THREE.Vector2(1.16, 0.44), // beveled metallic top bezel
      new THREE.Vector2(1.32, 0.26),
      new THREE.Vector2(1.32, 0.16),
    ],
    28
  );
  baseGroup.add(new THREE.Mesh(gimbalGeo, bezelMat));

  // Subtle glowing electric-blue inner rim accent collar
  const rimGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.91, 0.41),
      new THREE.Vector2(0.96, 0.45),
      new THREE.Vector2(1.01, 0.45),
      new THREE.Vector2(0.98, 0.4),
    ],
    28
  );
  baseGroup.add(new THREE.Mesh(rimGeo, rimAccentMat));

  // 8 Directional Tactical Tick Marks carved along the metallic bezel
  const tickGeo = extrudeAirfoil(
    [
      [-0.032, -0.02],
      [0.032, -0.02],
      [0.026, 0.02],
      [-0.026, 0.02],
    ],
    0.16,
    0.008
  );
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tick = new THREE.Mesh(tickGeo, i % 2 === 0 ? rimAccentMat : thumbAccentMat);
    tick.position.set(Math.sin(a) * 1.12, 0.42, Math.cos(a) * 1.12);
    tick.rotation.y = a;
    tick.rotation.x = 0.22;
    baseGroup.add(tick);
  }
  root.add(baseGroup);

  // Articulated 3D Joystick Pivot (Tilts in 3D inside the recessed socket)
  const stickPivot = new THREE.Group();
  stickPivot.name = 'JoystickStick';
  stickPivot.position.set(0, 0.14, 0);

  // Accordion pleated dust boot + tapered titanium shaft
  const bootGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.42, 0.0),
      new THREE.Vector2(0.32, 0.14),
      new THREE.Vector2(0.4, 0.22),
      new THREE.Vector2(0.28, 0.34),
      new THREE.Vector2(0.34, 0.42),
      new THREE.Vector2(0.22, 0.54),
      new THREE.Vector2(0.18, 0.72),
    ],
    18
  );
  stickPivot.add(new THREE.Mesh(bootGeo, rubberMat));

  // Contoured Ergonomic Flight-Stick Head & Thumb Dish
  const headGeo = createLoftedGeometry([
    { z: 0.68, points: chinedRing(0.22, 0.24, 0.22, 0.35, 14) },
    { z: 0.98, points: chinedRing(0.38, 0.42, 0.36, 0.3, 14) },
    { z: 1.24, points: chinedRing(0.56, 0.54, 0.46, 0.25, 14) },
    { z: 1.44, points: chinedRing(0.48, 0.44, 0.38, 0.25, 14) },
    { z: 1.56, points: chinedRing(0.28, 0.24, 0.2, 0.35, 14) },
  ]);
  headGeo.rotateX(-Math.PI / 2); // loft along +Y upward
  const head = new THREE.Mesh(headGeo, carbonMat);
  stickPivot.add(head);

  // Metallic thumb crown ring + glowing tactile center cap
  const crownGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.36, 1.38),
      new THREE.Vector2(0.54, 1.42),
      new THREE.Vector2(0.46, 1.54),
      new THREE.Vector2(0.26, 1.54),
    ],
    20
  );
  stickPivot.add(new THREE.Mesh(crownGeo, bezelMat));

  const hatGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 1.52),
      new THREE.Vector2(0.24, 1.5),
      new THREE.Vector2(0.2, 1.62),
      new THREE.Vector2(0.01, 1.64),
    ],
    16
  );
  stickPivot.add(new THREE.Mesh(hatGeo, thumbAccentMat));

  root.add(stickPivot);
  return root;
}

// ---------------------------------------------------------------------------
// 15. MILITARY CAMP ROTATING RADAR STATION (camp_radar.glb)
// ---------------------------------------------------------------------------
function buildCampRadar(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Camp_Radar';

  const concreteMat = makeMat('camp_concrete', 0x57534e, 0.1, 0.88);
  const steelMat = makeMat('gunmetal_steel', 0x475569, 0.85, 0.3);
  const dishMat = makeMat('radar_mesh', 0x94a3b8, 0.75, 0.35);
  const beaconMat = makeMat('beacon_amber', 0xf59e0b, 0.2, 0.2, 0xd97706);

  const pedGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(1.8, 0),
      new THREE.Vector2(1.45, 0.85),
      new THREE.Vector2(0.95, 1.15),
      new THREE.Vector2(0.65, 2.4),
      new THREE.Vector2(0.75, 2.65),
      new THREE.Vector2(0.01, 2.65),
    ],
    12
  );
  root.add(new THREE.Mesh(pedGeo, concreteMat));

  // Rotating Parabolic Dish Assembly
  const dishPivot = new THREE.Group();
  dishPivot.name = 'CampRadarDish';
  dishPivot.position.set(0, 2.85, 0);

  const yokeGeo = extrudeAirfoil(
    [
      [-0.55, 0],
      [0.55, 0],
      [0.42, 1.05],
      [-0.42, 1.05],
    ],
    0.35,
    0.04
  );
  dishPivot.add(new THREE.Mesh(yokeGeo, steelMat));

  const dishGeo = extrudeAirfoil(
    [
      [-1.75, -0.58],
      [0.0, -0.78],
      [1.75, -0.58],
      [1.55, 0.58],
      [0.0, 0.78],
      [-1.55, 0.58],
    ],
    0.22,
    0.04
  );
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.position.set(0, 1.15, 0.15);
  dish.rotation.x = -0.35;
  dishPivot.add(dish);

  const hornGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.06, 0),
      new THREE.Vector2(0.04, 0.9),
      new THREE.Vector2(0.14, 1.05),
      new THREE.Vector2(0.02, 1.1),
    ],
    10
  );
  hornGeo.rotateX(Math.PI / 2);
  const horn = new THREE.Mesh(hornGeo, beaconMat);
  horn.position.set(0, 1.15, 0.25);
  dishPivot.add(horn);

  root.add(dishPivot);
  return root;
}

// ---------------------------------------------------------------------------
// 16. MILITARY CAMP DUAL-BARREL AA TURRET (camp_aa_turret.glb)
// ---------------------------------------------------------------------------
function buildCampAATurret(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Camp_AA_Turret';

  const armorMat = makeMat('aa_armor', 0x4b5338, 0.42, 0.62);
  const gunMat = makeMat('gunmetal_steel', 0x1e293b, 0.88, 0.28);
  const radarMat = makeMat('radar_dome', 0x64748b, 0.65, 0.32);

  // Sloped octagonal bunker base
  const octPts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    octPts.push([Math.cos(a) * 1.95, Math.sin(a) * 1.95]);
  }
  const baseGeo = extrudeAirfoil(octPts, 0.85, 0.12);
  baseGeo.rotateX(Math.PI / 2);
  const base = new THREE.Mesh(baseGeo, armorMat);
  base.position.y = 0.45;
  root.add(base);

  // Rotating Twin-Barrel Anti-Aircraft Head
  const head = new THREE.Group();
  head.name = 'AATurretHead';
  head.position.set(0, 1.05, 0);

  const housingGeo = createLoftedGeometry([
    { z: -1.1, points: chinedRing(0.75, 0.55, 0.15, 0.5, 10) },
    { z: 0.0, points: chinedRing(1.25, 0.82, 0.2, 0.5, 10) },
    { z: 1.15, points: chinedRing(1.05, 0.68, 0.18, 0.5, 10) },
  ]);
  head.add(new THREE.Mesh(housingGeo, armorMat));

  // Tracking radar dish atop AA turret
  const domeGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.45, 0.1),
      new THREE.Vector2(0.38, 0.48),
      new THREE.Vector2(0.01, 0.58),
    ],
    12
  );
  const dome = new THREE.Mesh(domeGeo, radarMat);
  dome.position.set(0, 0.78, 0.35);
  head.add(dome);

  // Twin Elevated 35mm Autocannons
  const barrelGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.11, 0),
      new THREE.Vector2(0.1, 0.75),
      new THREE.Vector2(0.06, 0.85),
      new THREE.Vector2(0.055, 2.35),
      new THREE.Vector2(0.08, 2.45),
      new THREE.Vector2(0.04, 2.52),
    ],
    10
  );
  barrelGeo.rotateX(-Math.PI / 2);
  [-0.58, 0.58].forEach((bx) => {
    const b = new THREE.Mesh(barrelGeo, gunMat);
    b.position.set(bx, 0.42, -0.75);
    b.rotation.x = 0.42; // pitched upward for AA fire
    head.add(b);
  });

  root.add(head);
  return root;
}

// ---------------------------------------------------------------------------
// 17. FORTIFIED COMMAND BUNKER & QUONSET BARRACKS (camp_bunker.glb)
// ---------------------------------------------------------------------------
function buildCampBunker(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Camp_Bunker';

  const concreteMat = makeMat('camp_concrete', 0x57534e, 0.12, 0.88);
  const steelArchMat = makeMat('quonset_steel', 0x3f4a33, 0.52, 0.55);
  const slitMat = makeMat('slit_dark', 0x0f172a, 0.3, 0.7);

  // Sloped Reinforced Concrete Pillbox
  const bunkerGeo = createLoftedGeometry([
    { z: -2.4, points: chinedRing(2.2, 1.35, 0.1, 0.75, 8) },
    { z: 0.0, points: chinedRing(2.9, 1.55, 0.1, 0.75, 8) },
    { z: 2.4, points: chinedRing(2.2, 1.35, 0.1, 0.75, 8) },
  ]);
  const bunker = new THREE.Mesh(bunkerGeo, concreteMat);
  bunker.position.set(-2.2, 0.2, 0);
  root.add(bunker);

  // Dark embrasure observation visor
  const visorGeo = extrudeAirfoil(
    [
      [-1.35, -0.14],
      [1.35, -0.14],
      [1.25, 0.14],
      [-1.25, 0.14],
    ],
    0.4,
    0.02
  );
  const visor = new THREE.Mesh(visorGeo, slitMat);
  visor.position.set(-2.2, 1.05, 1.65);
  root.add(visor);

  // Ribbed Corrugated Quonset Barracks beside bunker
  const archPts: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    archPts.push([Math.cos(a) * 1.75, Math.sin(a) * 1.45]);
  }
  const quonsetGeo = extrudeAirfoil(archPts, 4.6, 0.06);
  const quonset = new THREE.Mesh(quonsetGeo, steelArchMat);
  quonset.position.set(2.4, 0, 0);
  root.add(quonset);

  return root;
}

// ---------------------------------------------------------------------------
// 18. TACTICAL 6x6 MILITARY TRANSPORT TRUCK (camp_truck.glb)
// ---------------------------------------------------------------------------
function buildCampTruck(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Camp_Truck';

  const bodyMat = makeMat('truck_camo', 0x4b5338, 0.35, 0.68);
  const canvasMat = makeMat('canvas_olive', 0x3b422d, 0.08, 0.92);
  const tireMat = makeMat('track_steel', 0x18181b, 0.15, 0.85);
  const glassMat = makeMat('windshield_glass', 0x0f172a, 0.9, 0.12);

  // Armored sloped truck cab
  const cabGeo = extrudeAirfoil(
    [
      [-1.4, 0.42],
      [-0.75, 1.42],
      [0.35, 1.42],
      [0.35, 0.42],
    ],
    1.75,
    0.06
  );
  cabGeo.rotateY(Math.PI / 2);
  const cab = new THREE.Mesh(cabGeo, bodyMat);
  cab.position.set(0, 0.1, -1.25);
  root.add(cab);

  const glassGeo = extrudeAirfoil(
    [
      [-0.4, -0.22],
      [0.4, -0.22],
      [0.36, 0.22],
      [-0.36, 0.22],
    ],
    1.52,
    0.02
  );
  glassGeo.rotateY(Math.PI / 2);
  const windshield = new THREE.Mesh(glassGeo, glassMat);
  windshield.position.set(0, 1.14, -2.02);
  windshield.rotation.x = 0.45;
  root.add(windshield);

  // Ribbed arched canvas cargo canopy
  const canopyPts: [number, number][] = [
    [-0.94, 0.65],
    [0.94, 0.65],
    [0.92, 1.55],
    [0.62, 1.85],
    [-0.62, 1.85],
    [-0.92, 1.55],
  ];
  const canopyGeo = extrudeAirfoil(canopyPts, 2.8, 0.05);
  const canopy = new THREE.Mesh(canopyGeo, canvasMat);
  canopy.position.set(0, 0.15, 0.75);
  root.add(canopy);

  // 6 Sculpted LatheGeometry Tires (3 Axles)
  const tireGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.18),
      new THREE.Vector2(0.22, -0.18),
      new THREE.Vector2(0.42, -0.14),
      new THREE.Vector2(0.45, 0),
      new THREE.Vector2(0.42, 0.14),
      new THREE.Vector2(0.22, 0.18),
      new THREE.Vector2(0.01, 0.18),
    ],
    14
  );
  tireGeo.rotateZ(Math.PI / 2);
  [-1.7, 0.25, 1.45].forEach((az) => {
    [-0.96, 0.96].forEach((ax) => {
      const w = new THREE.Mesh(tireGeo, tireMat);
      w.position.set(ax, 0.45, az);
      root.add(w);
    });
  });

  return root;
}

// ---------------------------------------------------------------------------
// 19. PERIMETER GUARD WATCHTOWER (camp_watchtower.glb)
// ---------------------------------------------------------------------------
function buildCampWatchtower(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Camp_Watchtower';

  const steelMat = makeMat('gunmetal_steel', 0x334155, 0.8, 0.35);
  const cabinMat = makeMat('truck_camo', 0x4b5338, 0.4, 0.65);
  const beaconMat = makeMat('beacon_amber', 0xf59e0b, 0.2, 0.15, 0xf59e0b);

  // Tapered lattice spire tower
  const towerGeo = createLoftedGeometry([
    { z: 0, points: chinedRing(1.2, 1.2, 1.2, 0.85, 4) },
    { z: 4.5, points: chinedRing(0.78, 0.78, 0.78, 0.85, 4) },
  ]);
  towerGeo.rotateX(-Math.PI / 2);
  root.add(new THREE.Mesh(towerGeo, steelMat));

  // Crow's Nest Guardhouse + Sloped Roof
  const nestGeo = createLoftedGeometry([
    { z: 4.4, points: chinedRing(1.05, 1.05, 1.05, 0.8, 8) },
    { z: 5.5, points: chinedRing(1.22, 1.22, 1.22, 0.8, 8) },
    { z: 6.1, points: chinedRing(1.38, 1.38, 1.38, 0.8, 8) },
    { z: 6.5, points: chinedRing(0.25, 0.25, 0.25, 0.8, 8) },
  ]);
  nestGeo.rotateX(-Math.PI / 2);
  root.add(new THREE.Mesh(nestGeo, cabinMat));

  const beaconGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.2, 0.12),
      new THREE.Vector2(0.16, 0.32),
      new THREE.Vector2(0.01, 0.4),
    ],
    10
  );
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.y = 6.5;
  root.add(beacon);

  return root;
}

// ---------------------------------------------------------------------------
// 20. HYPER-REALISTIC SCULPTED SKYSCRAPER (city_skyscraper.glb)
// ---------------------------------------------------------------------------
function buildCitySkyscraper(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'City_Skyscraper';

  const glassMat = makeMat('facade_glass', 0x334155, 0.85, 0.16);
  const concreteMat = makeMat('concrete_trim', 0x475569, 0.35, 0.65);
  const beaconMat = makeMat('spire_beacon', 0xef4444, 0.2, 0.2, 0xef4444);

  // Chamfered Art-Deco / Modernist Setback Tower Tiers (zero plain boxes)
  const tier1 = extrudeAirfoil(
    [
      [-2.5, -2.0],
      [2.5, -2.0],
      [2.85, -1.65],
      [2.85, 1.65],
      [2.5, 2.0],
      [-2.5, 2.0],
      [-2.85, 1.65],
      [-2.85, -1.65],
    ],
    6.5,
    0.08
  );
  tier1.rotateX(-Math.PI / 2);
  const m1 = new THREE.Mesh(tier1, glassMat);
  m1.position.y = 3.25;
  root.add(m1);

  // Horizontal concrete spandrel ledges + corner structural pilasters
  const collarGeo = extrudeAirfoil(
    [
      [-2.62, -2.12],
      [2.62, -2.12],
      [2.95, -1.75],
      [2.95, 1.75],
      [2.62, 2.12],
      [-2.62, 2.12],
      [-2.95, 1.75],
      [-2.95, -1.75],
    ],
    0.26,
    0.03
  );
  collarGeo.rotateX(-Math.PI / 2);
  [1.8, 4.2, 6.5].forEach((cy) => {
    const c = new THREE.Mesh(collarGeo, concreteMat);
    c.position.y = cy;
    root.add(c);
  });

  // Mid Setback Tower
  const tier2 = extrudeAirfoil(
    [
      [-1.95, -1.55],
      [1.95, -1.55],
      [2.25, -1.25],
      [2.25, 1.25],
      [1.95, 1.55],
      [-1.95, 1.55],
      [-2.25, 1.25],
      [-2.25, -1.25],
    ],
    6.0,
    0.07
  );
  tier2.rotateX(-Math.PI / 2);
  const m2 = new THREE.Mesh(tier2, glassMat);
  m2.position.y = 9.5;
  root.add(m2);

  // Upper Crown Setback + Helipad Pad + Spire Antenna
  const tier3 = extrudeAirfoil(
    [
      [-1.35, -1.1],
      [1.35, -1.1],
      [1.55, -0.9],
      [1.55, 0.9],
      [1.35, 1.1],
      [-1.35, 1.1],
      [-1.55, 0.9],
      [-1.55, -0.9],
    ],
    3.6,
    0.06
  );
  tier3.rotateX(-Math.PI / 2);
  const m3 = new THREE.Mesh(tier3, concreteMat);
  m3.position.y = 14.3;
  root.add(m3);

  const spireGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.18, 1.2),
      new THREE.Vector2(0.05, 3.8),
      new THREE.Vector2(0.01, 4.1),
    ],
    10
  );
  const spire = new THREE.Mesh(spireGeo, concreteMat);
  spire.position.set(0, 16.1, 0);
  root.add(spire);

  const tipGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.12, 0.14),
      new THREE.Vector2(0.01, 0.28),
    ],
    10
  );
  const tip = new THREE.Mesh(tipGeo, beaconMat);
  tip.position.set(0, 20.1, 0);
  root.add(tip);

  return root;
}

// ---------------------------------------------------------------------------
// 21. SCULPTED CABLE-STAYED URBAN HIGHWAY BRIDGE (city_bridge.glb)
// ---------------------------------------------------------------------------
function buildCityBridge(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'City_Bridge';

  const deckMat = makeMat('concrete_trim', 0x475569, 0.35, 0.72);
  const cableMat = makeMat('gunmetal_steel', 0x94a3b8, 0.85, 0.28);
  const beaconMat = makeMat('spire_beacon', 0xf59e0b, 0.2, 0.2, 0xf59e0b);

  // Beveled Roadway Deck Truss
  const deckGeo = extrudeAirfoil(
    [
      [-18, -0.32],
      [18, -0.32],
      [17.6, 0.28],
      [-17.6, 0.28],
    ],
    4.4,
    0.05
  );
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, 2.2, 0);
  root.add(deck);

  // Twin Sculpted Pylon Towers & Diagonal Stay Cables
  const towerGeo = createLoftedGeometry([
    { z: 0, points: chinedRing(0.65, 0.65, 0.65, 0.7, 8) },
    { z: 5.5, points: chinedRing(0.45, 0.45, 0.45, 0.7, 8) },
    { z: 11.2, points: chinedRing(0.24, 0.24, 0.24, 0.7, 8) },
  ]);
  towerGeo.rotateX(-Math.PI / 2);

  const cableGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.035, 0),
      new THREE.Vector2(0.035, 1),
    ],
    6
  );

  [-8.5, 8.5].forEach((tx) => {
    [-2.1, 2.1].forEach((tz) => {
      const pylon = new THREE.Mesh(towerGeo, deckMat);
      pylon.position.set(tx, 0, tz);
      root.add(pylon);

      // Diagonal cables down to deck
      [-5.5, -3.2, 3.2, 5.5].forEach((dx) => {
        const len = Math.hypot(dx, 7.6);
        const cable = new THREE.Mesh(cableGeo, cableMat);
        cable.scale.set(1, len, 1);
        cable.position.set(tx + dx, 2.45, tz);
        cable.rotation.z = Math.atan2(dx, 7.6);
        root.add(cable);
      });
    });

    const lampGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, 0),
        new THREE.Vector2(0.16, 0.16),
        new THREE.Vector2(0.01, 0.32),
      ],
      8
    );
    const lamp = new THREE.Mesh(lampGeo, beaconMat);
    lamp.position.set(tx, 11.2, 0);
    root.add(lamp);
  });

  return root;
}

// ---------------------------------------------------------------------------
// 22. TACTICAL 3D METALLIC BOMB TRIGGER BUTTON (tactical_bomb_button.glb)
// ---------------------------------------------------------------------------
function buildTacticalBombButton(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Tactical_Bomb_Button';

  const carbonMat = makeMat('carbon_fiber', 0x161c26, 0.35, 0.5);
  const bezelMat = makeMat('gunmetal_bezel', 0x475569, 0.92, 0.22);
  const collarMat = makeMat('hazard_collar', 0xf59e0b, 0.45, 0.28, 0xb45309);
  const capMat = makeMat('bomb_cap_metal', 0x7f1d1d, 0.65, 0.24, 0x991b1b);
  const coreMat = makeMat('bomb_core', 0xff6a00, 0.25, 0.16, 0xff4500);
  const warheadMat = makeMat('warhead_emblem', 0xfbbf24, 0.85, 0.18, 0xd97706);

  // Beveled octagonal armored housing flange
  const octPts: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    octPts.push([Math.cos(a) * 1.46, Math.sin(a) * 1.46]);
  }
  const baseGeo = extrudeAirfoil(octPts, 0.26, 0.08);
  baseGeo.rotateX(Math.PI / 2);
  const base = new THREE.Mesh(baseGeo, carbonMat);
  base.position.y = 0.14;
  root.add(base);

  // Machined metallic protective shroud ring + recessed bezel
  const shroudGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0.08),
      new THREE.Vector2(0.88, 0.08),
      new THREE.Vector2(0.92, 0.42),
      new THREE.Vector2(1.18, 0.42),
      new THREE.Vector2(1.32, 0.24),
      new THREE.Vector2(1.32, 0.14),
    ],
    28
  );
  root.add(new THREE.Mesh(shroudGeo, bezelMat));

  // Glowing amber safety rim collar
  const collarGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.89, 0.39),
      new THREE.Vector2(0.94, 0.44),
      new THREE.Vector2(1.01, 0.44),
      new THREE.Vector2(0.97, 0.38),
    ],
    28
  );
  root.add(new THREE.Mesh(collarGeo, collarMat));

  // 4 Machined Guard Lugs around outer bezel
  const lugGeo = extrudeAirfoil(
    [
      [-0.14, -0.06],
      [0.14, -0.06],
      [0.1, 0.06],
      [-0.1, 0.06],
    ],
    0.2,
    0.02
  );
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const lug = new THREE.Mesh(lugGeo, collarMat);
    lug.position.set(Math.sin(a) * 1.08, 0.42, Math.cos(a) * 1.08);
    lug.rotation.y = a;
    root.add(lug);
  }

  // Spring-loaded Depressible Tactical Trigger Cap (BombCap pivot)
  const capPivot = new THREE.Group();
  capPivot.name = 'BombCap';
  capPivot.position.set(0, 0.24, 0);

  const plungerGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.82, 0.0),
      new THREE.Vector2(0.84, 0.34),
      new THREE.Vector2(0.76, 0.46),
      new THREE.Vector2(0.56, 0.52),
      new THREE.Vector2(0.01, 0.54),
    ],
    24
  );
  capPivot.add(new THREE.Mesh(plungerGeo, capMat));

  // Glowing amber/orange inner ring lens
  const lensGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.42, 0.49),
      new THREE.Vector2(0.55, 0.51),
      new THREE.Vector2(0.48, 0.56),
      new THREE.Vector2(0.36, 0.55),
    ],
    24
  );
  capPivot.add(new THREE.Mesh(lensGeo, coreMat));

  // Sculpted 3D miniature finned warhead emblem embossed on top of the trigger cap
  const warheadBodyGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.34),
      new THREE.Vector2(0.14, -0.28),
      new THREE.Vector2(0.16, 0.08),
      new THREE.Vector2(0.11, 0.26),
      new THREE.Vector2(0.01, 0.4),
    ],
    14
  );
  warheadBodyGeo.rotateX(Math.PI / 2);
  const warhead = new THREE.Mesh(warheadBodyGeo, warheadMat);
  warhead.position.set(0, 0.59, 0);
  warhead.rotation.y = -Math.PI / 4;
  capPivot.add(warhead);

  const finGeo = extrudeAirfoil(
    [
      [-0.26, -0.06],
      [0.26, -0.06],
      [0.16, 0.14],
      [-0.16, 0.14],
    ],
    0.04,
    0.01
  );
  const tailFins = new THREE.Mesh(finGeo, warheadMat);
  tailFins.position.set(0, 0.59, 0);
  tailFins.rotation.y = -Math.PI / 4;
  tailFins.rotation.z = Math.PI / 2;
  capPivot.add(tailFins);

  root.add(capPivot);
  return root;
}

// ---------------------------------------------------------------------------
// 23. AUTONOMOUS STEALTH WINGMAN DRONE UCAV (stealth_drone.glb)
// ---------------------------------------------------------------------------
function buildStealthDrone(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Stealth_Drone';

  const bodyMat = makeMat('stealth_airframe', 0x334155, 0.65, 0.36);
  const darkRamMat = makeMat('stealth_ram_trim', 0x1e293b, 0.7, 0.32);
  const sensorMat = makeMat('drone_sensor', 0x00d8ff, 0.2, 0.1, 0x00a8ff);
  const exhaustMat = makeMat('afterburner_core', 0x22d3ee, 0.2, 0.15, 0x0ea5e9);
  const railMat = makeMat('gunmetal_steel', 0x475569, 0.88, 0.25);

  // Chined blended flying-wing UCAV fuselage (forward is -Z)
  const hullGeo = createLoftedGeometry([
    { z: -1.45, points: chinedRing(0.04, 0.02, 0.02, 0.05, 10) },
    { z: -0.95, points: chinedRing(0.32, 0.14, 0.08, 0.1, 10) },
    { z: -0.35, points: chinedRing(0.56, 0.24, 0.12, 0.1, 12) },
    { z: 0.35, points: chinedRing(0.52, 0.22, 0.11, 0.1, 12) },
    { z: 0.95, points: chinedRing(0.32, 0.13, 0.09, 0.1, 10) },
    { z: 1.25, points: chinedRing(0.18, 0.08, 0.06, 0.1, 10) },
  ]);
  root.add(new THREE.Mesh(hullGeo, bodyMat));

  // Swept Cranked-Kite Stealth Flying Wings
  const wingShapePts: [number, number][] = [
    [-0.38, -0.55],
    [-1.78, 0.42],
    [-1.72, 0.78],
    [-0.85, 0.62],
    [-0.36, 0.88],
    [0.36, 0.88],
    [0.85, 0.62],
    [1.72, 0.78],
    [1.78, 0.42],
    [0.38, -0.55],
  ];
  const wingGeo = extrudeAirfoil(wingShapePts, 0.07, 0.02);
  wingGeo.rotateX(-Math.PI / 2);
  const wing = new THREE.Mesh(wingGeo, darkRamMat);
  wing.position.set(0, -0.02, 0.05);
  root.add(wing);

  // Dorsal stealth air intake scoop
  const scoopGeo = createLoftedGeometry([
    { z: -0.55, points: chinedRing(0.16, 0.11, 0.02, 0.4, 8) },
    { z: 0.05, points: chinedRing(0.2, 0.15, 0.02, 0.4, 8) },
    { z: 0.45, points: chinedRing(0.14, 0.09, 0.02, 0.4, 8) },
  ]);
  const scoop = new THREE.Mesh(scoopGeo, darkRamMat);
  scoop.position.set(0, 0.16, -0.08);
  root.add(scoop);

  // Glowing electric-cyan optical targeting sensor array on nose
  const sensorGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, -0.14),
      new THREE.Vector2(0.14, -0.04),
      new THREE.Vector2(0.12, 0.08),
      new THREE.Vector2(0.01, 0.12),
    ],
    12
  );
  sensorGeo.rotateX(Math.PI / 2);
  const sensor = new THREE.Mesh(sensorGeo, sensorMat);
  sensor.position.set(0, 0.09, -0.78);
  root.add(sensor);

  // Vectored thruster nozzle + glowing plasma core
  const nozzleGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.15, 0),
      new THREE.Vector2(0.12, 0.22),
      new THREE.Vector2(0.02, 0.22),
    ],
    12
  );
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, exhaustMat);
  nozzle.position.set(0, 0.02, 1.18);
  root.add(nozzle);

  // Twin underwing micro-missile pylon rails
  const pylonGeo = extrudeAirfoil(
    [
      [-0.04, -0.35],
      [0.04, -0.35],
      [0.03, 0.35],
      [-0.03, 0.35],
    ],
    0.1,
    0.01
  );
  pylonGeo.rotateX(-Math.PI / 2);
  [-0.95, 0.95].forEach((px) => {
    const pylon = new THREE.Mesh(pylonGeo, railMat);
    pylon.position.set(px, -0.09, 0.24);
    root.add(pylon);
  });

  return root;
}

// ---------------------------------------------------------------------------
// SPEC-COMPLIANT GLB BINARY PACKER (glTF 2.0)
// ---------------------------------------------------------------------------
function exportGroupToGlbBuffer(root: THREE.Group): Buffer {
  root.updateMatrixWorld(true);

  const binParts: Buffer[] = [];
  let binByteOffset = 0;

  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const meshes: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const matIndexMap = new Map<THREE.Material, number>();
  const nodes: Record<string, unknown>[] = [];

  function pushBin(buf: Buffer): { bufferViewIndex: number; byteLength: number } {
    const pad = (4 - (binByteOffset % 4)) % 4;
    if (pad > 0) {
      binParts.push(Buffer.alloc(pad));
      binByteOffset += pad;
    }
    const bvIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: binByteOffset,
      byteLength: buf.length,
    });
    binParts.push(buf);
    binByteOffset += buf.length;
    return { bufferViewIndex: bvIdx, byteLength: buf.length };
  }

  function getMaterialIndex(mat: THREE.Material): number {
    if (matIndexMap.has(mat)) return matIndexMap.get(mat)!;
    const std = mat as THREE.MeshStandardMaterial;
    const c = std.color ?? new THREE.Color(0x94a3b8);
    const e = std.emissive ?? new THREE.Color(0x000000);
    const idx = materials.length;
    materials.push({
      name: std.name || `mat_${idx}`,
      pbrMetallicRoughness: {
        baseColorFactor: [c.r, c.g, c.b, 1.0],
        metallicFactor: std.metalness ?? 0.5,
        roughnessFactor: std.roughness ?? 0.5,
      },
      emissiveFactor: [e.r, e.g, e.b],
      doubleSided: true,
    });
    matIndexMap.set(mat, idx);
    return idx;
  }

  function addMesh(meshObj: THREE.Mesh): number {
    const geo = meshObj.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const idxAttr = geo.getIndex();

    const posBuf = Buffer.from(
      (pos.array as Float32Array).buffer,
      (pos.array as Float32Array).byteOffset,
      pos.array.byteLength
    );
    const posBv = pushBin(posBuf);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    }

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv.bufferViewIndex,
      componentType: 5126,
      count: pos.count,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    const normBuf = Buffer.from(
      (norm.array as Float32Array).buffer,
      (norm.array as Float32Array).byteOffset,
      norm.array.byteLength
    );
    const normBv = pushBin(normBuf);
    const normAcc = accessors.length;
    accessors.push({
      bufferView: normBv.bufferViewIndex,
      componentType: 5126,
      count: norm.count,
      type: 'VEC3',
    });

    const attributes: Record<string, number> = {
      POSITION: posAcc,
      NORMAL: normAcc,
    };

    if (uv) {
      const uvBuf = Buffer.from(
        (uv.array as Float32Array).buffer,
        (uv.array as Float32Array).byteOffset,
        uv.array.byteLength
      );
      const uvBv = pushBin(uvBuf);
      const uvAcc = accessors.length;
      accessors.push({
        bufferView: uvBv.bufferViewIndex,
        componentType: 5126,
        count: uv.count,
        type: 'VEC2',
      });
      attributes.TEXCOORD_0 = uvAcc;
    }

    let indicesAcc: number | undefined;
    if (idxAttr) {
      const arr = new Uint32Array(idxAttr.count);
      for (let i = 0; i < idxAttr.count; i++) arr[i] = idxAttr.getX(i);
      const idxBuf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
      const idxBv = pushBin(idxBuf);
      indicesAcc = accessors.length;
      accessors.push({
        bufferView: idxBv.bufferViewIndex,
        componentType: 5125,
        count: idxAttr.count,
        type: 'SCALAR',
      });
    }

    const mat = Array.isArray(meshObj.material) ? meshObj.material[0] : meshObj.material;
    const matIdx = getMaterialIndex(mat);

    const meshIdx = meshes.length;
    meshes.push({
      name: meshObj.name || `mesh_${meshIdx}`,
      primitives: [
        {
          attributes,
          ...(indicesAcc !== undefined ? { indices: indicesAcc } : {}),
          material: matIdx,
        },
      ],
    });
    return meshIdx;
  }

  function visitNode(obj: THREE.Object3D): number {
    const nodeIdx = nodes.length;
    const node: Record<string, unknown> = {
      name: obj.name || `node_${nodeIdx}`,
    };
    if (obj.position.x !== 0 || obj.position.y !== 0 || obj.position.z !== 0) {
      node.translation = [obj.position.x, obj.position.y, obj.position.z];
    }
    if (obj.quaternion.x !== 0 || obj.quaternion.y !== 0 || obj.quaternion.z !== 0 || obj.quaternion.w !== 1) {
      node.rotation = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w];
    }
    if (obj.scale.x !== 1 || obj.scale.y !== 1 || obj.scale.z !== 1) {
      node.scale = [obj.scale.x, obj.scale.y, obj.scale.z];
    }
    nodes.push(node);

    if (obj instanceof THREE.Mesh) {
      node.mesh = addMesh(obj);
    }
    if (obj.children.length > 0) {
      node.children = obj.children.map((c) => visitNode(c));
    }
    return nodeIdx;
  }

  const rootNodeIdx = visitNode(root);

  const gltfJson = {
    asset: { version: '2.0', generator: 'AirSupremacy3D-JMCDesigns' },
    scene: 0,
    scenes: [{ nodes: [rootNodeIdx] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binByteOffset }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) {
    jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  }

  let binBuf = Buffer.concat(binParts);
  const binPad = (4 - (binBuf.length % 4)) % 4;
  if (binPad > 0) {
    binBuf = Buffer.concat([binBuf, Buffer.alloc(binPad, 0x00)]);
  }

  const totalLength = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuf.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuf.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonBuf, binHeader, binBuf]);
}

const outDir = path.resolve(process.cwd(), 'public/models');
fs.mkdirSync(outDir, { recursive: true });

const assets: Array<{ file: string; build: () => THREE.Group }> = [
  { file: 'f22_raptor.glb', build: buildF22Raptor },
  { file: 'fa18_hornet.glb', build: buildFA18Hornet },
  { file: 'stealth_interceptor.glb', build: buildStealthInterceptor },
  { file: 'attack_helicopter.glb', build: buildAttackHelicopter },
  { file: 'mbt_tank.glb', build: buildMainBattleTank },
  { file: 'nimitz_carrier.glb', build: buildNimitzCarrier },
  { file: 'dreadnought_boss.glb', build: buildDreadnoughtBoss },
  { file: 'missile.glb', build: buildGuidedMissile },
  { file: 'tracer_round.glb', build: buildTracerRound },
  { file: 'shell_casing.glb', build: buildShellCasing },
  { file: 'ammo_crate.glb', build: buildAmmoCrate },
  { file: 'cartridge_belt.glb', build: buildCartridgeBelt },
  { file: 'crystal_core.glb', build: buildCrystalCore },
  { file: 'flight_joystick.glb', build: buildFlightJoystick },
  { file: 'camp_radar.glb', build: buildCampRadar },
  { file: 'camp_aa_turret.glb', build: buildCampAATurret },
  { file: 'camp_bunker.glb', build: buildCampBunker },
  { file: 'camp_truck.glb', build: buildCampTruck },
  { file: 'camp_watchtower.glb', build: buildCampWatchtower },
  { file: 'city_skyscraper.glb', build: buildCitySkyscraper },
  { file: 'city_bridge.glb', build: buildCityBridge },
  { file: 'tactical_bomb_button.glb', build: buildTacticalBombButton },
  { file: 'stealth_drone.glb', build: buildStealthDrone },
];

for (const item of assets) {
  const group = item.build();
  const glb = exportGroupToGlbBuffer(group);
  const dest = path.join(outDir, item.file);
  fs.writeFileSync(dest, glb);
  console.log(`Generated ${item.file} (${(glb.length / 1024).toFixed(1)} KB)`);
}
