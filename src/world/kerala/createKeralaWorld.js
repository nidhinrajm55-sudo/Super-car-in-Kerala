import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { buildModelBvh } from "../bvh.js";
import { createRoadSurface } from "./roadSurface.js";
import { DEFAULT_KERALA_GEO_CONFIG } from "./loadKeralaMapConfig.js";
import { createKeralaAssetLibrary } from "./createKeralaAssetLibrary.js";
import { buildKochiOsmLayer } from "./loadKochiOsm.js";

export const KERALA_GROUND_Y = -5.4;

/** Start in the Indian LEFT lane on NH-66 in Kochi, facing North (+Z). */
export const KERALA_CAR_START = {
  position: [-116.2, KERALA_GROUND_Y + 0.55, -20],
  rotationY: 0, // +Z (North toward Thrissur / Kozhikode / Kasaragod)
};

export const KERALA_TOWNS = [
  { id: "kasaragod", ml: "കാസർകോട്", en: "Kasaragod", x: -120, z: 330 },
  { id: "kozhikode", ml: "കോഴിക്കോട്", en: "Kozhikode", x: -120, z: 260 },
  { id: "wayanad", ml: "വയനാട്", en: "Wayanad", x: 240, z: 260 },
  { id: "thrissur", ml: "തൃശൂർ", en: "Thrissur", x: 90, z: 110 },
  { id: "kochi", ml: "കൊച്ചി", en: "Kochi", x: -120, z: -20 },
  { id: "munnar", ml: "മൂന്നാർ", en: "Munnar", x: 240, z: -20 },
  { id: "alappuzha", ml: "ആലപ്പുഴ", en: "Alappuzha", x: -120, z: -170 },
  { id: "kottayam", ml: "കോട്ടയം", en: "Kottayam", x: 90, z: -170 },
  { id: "trivandrum", ml: "തിരുവനന്തപുരം", en: "Thiruvananthapuram", x: -120, z: -320 },
  { id: "pathanamthitta", ml: "പത്തനംതിട്ട", en: "Pathanamthitta", x: 90, z: -320 },
];

export const KERALA_ROADS = [
  // North-South highways
  { name: "NH-66", ml: "ദേശീയപാത 66", x1: -120, z1: -360, x2: -120, z2: 360, width: 18, seed: 66, surface: { crownHeight: 0.07, bumpAmplitude: 0.08, crackDensity: 1.35, roughness: 0.82 } },
  { name: "MC Road", ml: "എം.സി. റോഡ്", x1: 90, z1: -360, x2: 90, z2: 360, width: 16, seed: 120, surface: { crownHeight: 0.06, bumpAmplitude: 0.06, crackDensity: 1.1, roughness: 0.8 } },
  // East-West connectors
  { name: "Wayanad Ghat", ml: "വയനാട് ചുരം റോഡ്", x1: -120, z1: 260, x2: 280, z2: 260, width: 14, seed: 260, surface: { crownHeight: 0.055, bumpAmplitude: 0.105, crackDensity: 1.55, roughness: 0.88 } },
  { name: "Thrissur Link", ml: "തൃശൂർ റോഡ്", x1: -120, z1: 110, x2: 90, z2: 110, width: 14, seed: 311, surface: { crownHeight: 0.06, bumpAmplitude: 0.075, crackDensity: 1.35, roughness: 0.85 } },
  { name: "Munnar Road", ml: "മുന്നാർ റോഡ്", x1: -120, z1: -20, x2: 280, z2: -20, width: 15, seed: 420, surface: { crownHeight: 0.065, bumpAmplitude: 0.115, crackDensity: 1.7, roughness: 0.9 } },
  { name: "Alappuzha Causeway", ml: "ആലപ്പുഴ കായൽ റോഡ്", x1: -260, z1: -170, x2: 90, z2: -170, width: 14, seed: 517, surface: { crownHeight: 0.04, bumpAmplitude: 0.045, crackDensity: 1.05, roughness: 0.78 } },
  { name: "Trivandrum Ring", ml: "തിരുവനന്തപുരം റോഡ്", x1: -220, z1: -320, x2: 160, z2: -320, width: 14, seed: 623, surface: { crownHeight: 0.06, bumpAmplitude: 0.09, crackDensity: 1.45, roughness: 0.86 } },
];

const MALAYALAM_SHOPS = [
  { text: "ചായക്കട", sub: "TEA & SNACKS", bg: "#0f5e3e", fg: "#ffe680" },
  { text: "കേരള ബേക്കറി", sub: "BAKERY", bg: "#a63a1e", fg: "#fff4d9" },
  { text: "ഭക്ഷണശാല", sub: "SADHYA MEALS", bg: "#1c4a7d", fg: "#ffffff" },
  { text: "കെ.എസ്.ആർ.ടി.സി", sub: "BUS STOP", bg: "#b52025", fg: "#fff2a8" },
  { text: "കരിക്കിൻ വെള്ളം", sub: "TENDER COCONUT", bg: "#1e6f43", fg: "#f9ffd9" },
];

function createTextTexture(
  title,
  subtitle = "",
  {
    bg = "#0c6b43",
    fg = "#ffffff",
    border = "#ffffff",
    width = 512,
    height = 192,
  } = {},
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, width - 20, height - 20);
  }

  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${subtitle ? 58 : 66}px "Noto Sans Malayalam", sans-serif`;
  ctx.fillText(title, width / 2, subtitle ? height * 0.42 : height * 0.5);

  if (subtitle) {
    ctx.font = `600 28px "Noto Sans Malayalam", system-ui, sans-serif`;
    ctx.globalAlpha = 0.92;
    ctx.fillText(subtitle, width / 2, height * 0.76);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRoadTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 2048;
  const ctx = canvas.getContext("2d");

  // Asphalt base
  ctx.fillStyle = "#252a2d";
  ctx.fillRect(0, 0, 1024, 2048);

  // Dense asphalt grain and repaired patches make the road read as wet, used pavement.
  for (let i = 0; i < 10000; i += 1) {
    const shade = 31 + Math.floor(seededNoise(i * 1.37) * 35);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},${0.22 + seededNoise(i * 2.1) * 0.35})`;
    const x = seededNoise(i * 4.7) * 1024;
    const y = seededNoise(i * 8.3) * 2048;
    const size = 2 + seededNoise(i * 9.1) * 8;
    ctx.fillRect(x, y, size, size * 0.45);
  }

  for (let i = 0; i < 12; i += 1) {
    ctx.fillStyle = "rgba(12, 16, 18, 0.22)";
    ctx.fillRect(seededNoise(i * 13) * 840 + 80, i * 180 + 40, 140, 42);
  }

  // Indian white edge lines and reflective shoulder ticks.
  ctx.fillStyle = "#f2f5f7";
  ctx.fillRect(38, 0, 20, 2048);
  ctx.fillRect(966, 0, 20, 2048);
  ctx.fillStyle = "#a9b4ba";
  for (let y = 32; y < 2048; y += 128) {
    ctx.fillRect(62, y, 14, 46);
    ctx.fillRect(948, y, 14, 46);
  }

  // Yellow dashed center divider with a worn orange edge.
  ctx.fillStyle = "#ffd13b";
  for (let y = 64; y < 2048; y += 192) {
    ctx.fillRect(492, y, 40, 112);
  }
  ctx.fillStyle = "rgba(255, 190, 35, 0.35)";
  ctx.fillRect(484, 0, 8, 2048);
  ctx.fillRect(532, 0, 8, 2048);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

function createTileTexture({ base, accent, size = 256, detail = 1800 }) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < detail; i += 1) {
    const shade = seededNoise(i * 3.17);
    ctx.fillStyle = shade > 0.58 ? accent : `rgba(255,255,255,${0.025 + shade * 0.05})`;
    const x = seededNoise(i * 6.11) * size;
    const y = seededNoise(i * 9.43) * size;
    const s = 1 + seededNoise(i * 4.91) * 7;
    ctx.fillRect(x, y, s, s * (0.35 + seededNoise(i * 2.37)));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

function isNearAnyRoad(x, z, margin = 12) {
  for (const r of KERALA_ROADS) {
    const minX = Math.min(r.x1, r.x2) - r.width / 2 - margin;
    const maxX = Math.max(r.x1, r.x2) + r.width / 2 + margin;
    const minZ = Math.min(r.z1, r.z2) - r.width / 2 - margin;
    const maxZ = Math.max(r.z1, r.z2) + r.width / 2 + margin;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return true;
    }
  }
  return false;
}

function isInLagoon(x, z) {
  // Vembanad Backwater on the west side near Alappuzha / Kochi
  return x < -145 && x > -340 && z < -60 && z > -280;
}

function isInSea(x) {
  return x < -310;
}

function seededNoise(value) {
  const x = Math.sin(value * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function getNearestKeralaTown(x, z) {
  let best = KERALA_TOWNS[0];
  let bestDist = Infinity;
  for (const town of KERALA_TOWNS) {
    const d = Math.hypot(x - town.x, z - town.z);
    if (d < bestDist) {
      bestDist = d;
      best = town;
    }
  }
  return { town: best, distance: bestDist };
}

export function createKeralaWorld({ scene, geoConfig = DEFAULT_KERALA_GEO_CONFIG, osmData = null }) {
  const root = new THREE.Group();
  root.name = "kerala-world";
  scene.add(root);

  const colliderGroup = new THREE.Group();
  colliderGroup.name = "kerala-bounds-collider";
  colliderGroup.visible = false;
  scene.add(colliderGroup);

  const groundGroup = new THREE.Group();
  groundGroup.name = "kerala-ground-surfaces";
  scene.add(groundGroup);

  const assetLibrary = createKeralaAssetLibrary({
    root,
    colliderGroup,
    groundY: KERALA_GROUND_Y,
  });

  const roadBaseTex = createRoadTexture();
  const terrainTex = createTileTexture({ base: "#2f7139", accent: "rgba(117, 167, 62, 0.42)", detail: 3200 });
  terrainTex.repeat.set(0.03, 0.03);
  const paddyTex = createTileTexture({ base: "#6b9d3b", accent: "rgba(224, 190, 62, 0.5)", detail: 2400 });
  paddyTex.repeat.set(4, 4);
  const lateriteTex = createTileTexture({ base: "#8b402a", accent: "rgba(208, 109, 52, 0.35)", detail: 2200 });
  lateriteTex.repeat.set(2, 8);
  const roofTex = createTileTexture({ base: "#9b3d28", accent: "rgba(235, 118, 60, 0.42)", detail: 1200 });
  roofTex.repeat.set(2, 2);

  // 1. Kerala-shaped terrain mask from the imported geographic boundary.
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    bumpMap: terrainTex,
    bumpScale: 0.14,
    color: 0x4b7f3d,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const projectedRing = geoConfig.region?.polygon?.coordinates?.[0]
    ?.map(([lng, lat]) => geoConfig.projection.toWorld(lng, lat)) ?? [
      { x: -305, z: -360 }, { x: 70, z: -360 }, { x: 300, z: 360 }, { x: -305, z: 360 },
    ];
  const terrainShape = new THREE.Shape();
  projectedRing.forEach((point, index) => {
    if (index === 0) terrainShape.moveTo(point.x, -point.z);
    else terrainShape.lineTo(point.x, -point.z);
  });
  terrainShape.closePath();
  const terrain = new THREE.Mesh(new THREE.ShapeGeometry(terrainShape, 2), terrainMat);
  terrain.position.y = KERALA_GROUND_Y - 0.08;
  terrain.rotation.x = -Math.PI / 2; // lay the ground flat
  terrain.receiveShadow = true;
  groundGroup.add(terrain);

  // Solid base ground plane so no pale-sky holes ever appear under roads or buildings
  const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), terrainMat);
  baseGround.position.y = KERALA_GROUND_Y - 0.10;
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.receiveShadow = true;
  groundGroup.add(baseGround);

  const assetSites = [
    [-104, 38, 1, 0], [-79, 176, 0.9, 1], [116, 138, 1.05, 2],
    [210, 18, 0.85, 3], [218, 304, 0.92, 0],
  ];
  const buildingFootprints = [];
  for (const [x, z, scale, variant] of assetSites) {
    assetLibrary.createHouse({ x, z, scale, variant });
    buildingFootprints.push({ x, z, r: 16 * scale });
  }
  const roadsideHomes = [
    [-135, 78, 0.72, 2, 0], [-105, 188, 0.82, 1, Math.PI],
    [-74, -108, 0.68, 3, Math.PI / 2], [58, 155, 0.78, 0, -Math.PI / 2],
    [132, -94, 0.75, 2, Math.PI], [228, 108, 0.7, 1, Math.PI / 2],
  ];
  for (const [x, z, scale, variant, rotation] of roadsideHomes) {
    assetLibrary.createHouse({ x, z, scale, variant, rotation });
    buildingFootprints.push({ x, z, r: 16 * scale });
  }
  const teaStalls = [
    { x: 210, z: -20, rotation: Math.PI / 2 },
    { x: 218, z: 260, rotation: Math.PI },
    { x: -82, z: 108, rotation: -Math.PI / 2 },
  ];
  for (const s of teaStalls) {
    assetLibrary.createTeaStall(s);
    buildingFootprints.push({ x: s.x, z: s.z, r: 12 });
  }
  const barberShops = [
    { x: -102, z: -48, rotation: -Math.PI / 2 },
    { x: 106, z: 92, rotation: Math.PI / 2 },
  ];
  for (const b of barberShops) {
    assetLibrary.createBarberShop(b);
    buildingFootprints.push({ x: b.x, z: b.z, r: 11 });
  }
  const busShelters = [
    { x: -100, z: 112, rotation: Math.PI / 2 },
    { x: -98, z: -168, rotation: Math.PI / 2 },
    { x: 84, z: 112, rotation: -Math.PI / 2 },
  ];
  for (const b of busShelters) {
    assetLibrary.createBusShelter(b);
    buildingFootprints.push({ x: b.x, z: b.z, r: 11 });
  }
  function isNearBuilding(px, pz) {
    for (const b of buildingFootprints) {
      if (Math.hypot(px - b.x, pz - b.z) < b.r) return true;
    }
    return false;
  }
  assetLibrary.createLateriteWall({ x: -60, z: 48, length: 18, rotation: Math.PI / 2 });
  assetLibrary.createLateriteWall({ x: 134, z: 144, length: 14, rotation: 0 });
  assetLibrary.createLateriteWall({ x: -52, z: -108, length: 16, rotation: Math.PI / 2 });

  // Subtle golden paddy patches (നെൽപ്പാടം)
  const paddyMat = new THREE.MeshStandardMaterial({
    map: paddyTex,
    color: 0x9fca52,
    roughness: 0.82,
  });
  const paddyPatches = [
    [-40, 40, 80, 70],
    [-25, -100, 90, 65],
    [160, 180, 95, 80],
    [175, -110, 90, 70],
    [-220, 110, 75, 90],
  ];
  for (const [x, z, w, d] of paddyPatches) {
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paddyMat);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, KERALA_GROUND_Y - 0.05, z);
    patch.receiveShadow = true;
    root.add(patch);
  }

  // 2. Arabian Sea (West) + Vembanad Backwaters (ആലപ്പുഴ കായൽ)
  const waterTex = createTileTexture({ base: "#08758d", accent: "rgba(123, 224, 214, 0.28)", detail: 1600 });
  waterTex.repeat.set(8, 24);
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: 0x4bc4c1,
    roughness: 0.16,
    metalness: 0.24,
    transparent: true,
    opacity: 0.92,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(240, 1100), waterMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(-430, KERALA_GROUND_Y + 0.01, 0);
  root.add(sea);

  const lagoon = new THREE.Mesh(new THREE.PlaneGeometry(195, 220), waterMat);
  lagoon.rotation.x = -Math.PI / 2;
  lagoon.position.set(-240, KERALA_GROUND_Y + 0.02, -170);
  root.add(lagoon);

  // Golden Kerala beach sand strip along Arabian Sea
  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xe6cfa1,
    roughness: 0.95,
  });
  const beach = new THREE.Mesh(new THREE.PlaneGeometry(42, 1100), sandMat);
  beach.rotation.x = -Math.PI / 2;
  beach.position.set(-295, KERALA_GROUND_Y - 0.03, 0);
  beach.receiveShadow = true;
  root.add(beach);

  // 3. Drivable Kerala Highways + red laterite shoulders (ചെങ്കല്ല്)
  const shoulderMat = new THREE.MeshStandardMaterial({
    map: lateriteTex,
    color: 0xc26b45,
    roughness: 0.9,
  });

  const roadSurfaces = [];
  for (const r of KERALA_ROADS) {
    const surface = createRoadSurface({
      road: r,
      groundY: KERALA_GROUND_Y,
      baseTexture: roadBaseTex,
      detail: 3,
    });
    surface.shoulder.material.map = lateriteTex;
    surface.shoulder.material.needsUpdate = true;
    groundGroup.add(surface.roadMesh);
    root.add(surface.shoulder, surface.overlays);
    roadSurfaces.push(surface);
  }

  // 4. Rolling Western Ghats / Munnar Tea Hills (East horizon)
  const hillMatA = new THREE.MeshStandardMaterial({ color: 0x2f7d3a, roughness: 0.96 });
  const hillMatB = new THREE.MeshStandardMaterial({ color: 0x3b8f42, roughness: 0.96 });
  const hillDefs = [
    [340, -180, 95, 62],
    [355, -20, 110, 76],
    [345, 140, 100, 68],
    [360, 290, 115, 72],
    [290, -340, 88, 52],
    [295, 355, 92, 58],
  ];
  for (let i = 0; i < hillDefs.length; i += 1) {
    const [x, z, radius, height] = hillDefs[i];
    const hill = new THREE.Mesh(
      new THREE.ConeGeometry(radius, height, 10),
      i % 2 === 0 ? hillMatA : hillMatB,
    );
    hill.position.set(x, KERALA_GROUND_Y + height * 0.42, z);
    hill.receiveShadow = true;
    root.add(hill);
  }

  // 5. Instanced Coconut Palms lining every highway (instant Kerala vibe!)
  const palmPositions = [];
  for (const r of KERALA_ROADS) {
    const dx = r.x2 - r.x1;
    const dz = r.z2 - r.z1;
    const len = Math.hypot(dx, dz);
    const isEW = Math.abs(dx) > Math.abs(dz);
    const step = 28;
    for (let t = 16; t < len - 16; t += step) {
      const f = t / len;
      const bx = r.x1 + dx * f;
      const bz = r.z1 + dz * f;
      for (const side of [-1, 1]) {
        const offset = r.width / 2 + 8 + ((t + side * 7) % 5);
        const px = isEW ? bx : bx + side * offset;
        const pz = isEW ? bz + side * offset : bz;
        if (!isNearAnyRoad(px, pz, 5) && !isInSea(px) && !isNearBuilding(px, pz)) {
          const seed = palmPositions.length + Math.round(px * 13 + pz * 7);
          palmPositions.push({
            x: px,
            z: pz,
            lean: (seededNoise(seed) - 0.5) * 0.18,
          });
        }
      }
    }
  }

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.95 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x2a7a2f, roughness: 0.85 });
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.46, 12, 7);
  // Build a realistic multi-frond drooping coconut palm crown
  const frondGeos = [];
  for (let f = 0; f < 8; f += 1) {
    const angle = (f / 8) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.85, 5.2, 4);
    frond.scale(1.0, 1.0, 0.22);
    frond.translate(0, 2.4, 0);
    frond.rotateX(1.18 + (f % 2) * 0.18);
    frond.rotateY(angle);
    frondGeos.push(frond);
  }
  const crownGeo = mergeGeometries(frondGeos, false);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
  const crowns = new THREE.InstancedMesh(crownGeo, frondMat, palmPositions.length);
  trunks.castShadow = true;
  crowns.castShadow = true;
  const dummy = new THREE.Object3D();

  palmPositions.forEach((p, i) => {
    const hScale = 0.85 + (i % 5) * 0.12;
    dummy.position.set(p.x, KERALA_GROUND_Y + 6 * hScale, p.z);
    dummy.rotation.set(p.lean, (i * 1.7) % (Math.PI * 2), p.lean * 0.6);
    dummy.scale.set(1, hScale, 1);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(
      p.x + Math.sin(p.lean) * 1.4,
      KERALA_GROUND_Y + 12.2 * hScale,
      p.z + Math.cos(p.lean) * 0.4,
    );
    dummy.scale.set(1.25, 0.52, 1.25);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  });
  root.add(trunks, crowns);

  // Utility poles and simple overhead wires sell the ribbon development along Kerala roads.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4d4a42, roughness: 0.82 });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x24282a });
  for (let i = 0; i < 22; i += 1) {
    const road = KERALA_ROADS[i % KERALA_ROADS.length];
    const f = 0.12 + ((i * 0.173) % 0.72);
    const bx = road.x1 + (road.x2 - road.x1) * f;
    const bz = road.z1 + (road.z2 - road.z1) * f;
    const dx = road.x2 - road.x1;
    const dz = road.z2 - road.z1;
    const len = Math.max(1, Math.hypot(dx, dz));
    const side = i % 2 ? 1 : -1;
    const px = bx + (-dz / len) * side * (road.width / 2 + 5);
    const pz = bz + (dx / len) * side * (road.width / 2 + 5);
    if (isInLagoon(px, pz) || isInSea(px)) continue;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 8.5, 6), poleMat);
    pole.position.set(px, KERALA_GROUND_Y + 4.25, pz);
    pole.castShadow = true;
    root.add(pole);
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.12), poleMat);
    crossbar.position.set(px, KERALA_GROUND_Y + 7.8, pz);
    root.add(crossbar);
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len * 0.18, 4), wireMat);
    wire.rotation.z = Math.PI / 2;
    wire.rotation.y = Math.atan2(dz, dx);
    wire.position.set(px, KERALA_GROUND_Y + 7.7, pz);
    root.add(wire);
  }

  // Helper to add a solid collider box aligned with any obstacle.
  function addColliderBox(w, h, d, x, y, z, name = "kerala-wall") {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial(),
    );
    box.name = name;
    box.position.set(x, y, z);
    colliderGroup.add(box);
  }

  // 6. Welcome Arch at Kochi spawn + Malayalam highway gantries at major towns
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.7 });
  function addArch(x, z, title, subtitle, rotateY = 0, span = 22) {
    const g = new THREE.Group();
    g.position.set(x, KERALA_GROUND_Y, z);
    g.rotation.y = rotateY;

    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd8a31a, roughness: 0.5 });

    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.5, 1.4), pillarMat);
      p.position.set(side * (span / 2), 4.75, 0);
      p.castShadow = true;
      g.add(p);

      const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), stripeMat);
      base.position.set(side * (span / 2), 0.8, 0);
      g.add(base);

      // Solid collider for each pillar
      const wx = x + Math.cos(rotateY) * side * (span / 2);
      const wz = z - Math.sin(rotateY) * side * (span / 2);
      addColliderBox(1.8, 9, 1.8, wx, KERALA_GROUND_Y + 4.5, wz, "arch-pillar");
    }

    const signTex = createTextTexture(title, subtitle, {
      bg: "#0a6840",
      fg: "#fff7cc",
      border: "#ffd13b",
      width: 768,
      height: 192,
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: 0x3c2a16,
      emissiveIntensity: 0.25,
      roughness: 0.38,
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 2.2, 3.2, 0.9), signMat);
    beam.position.set(0, 8.8, 0);
    beam.castShadow = true;
    g.add(beam);

    root.add(g);
  }

  addArch(-120, -2, "സ്വാഗതം • കേരളം", "GOD'S OWN COUNTRY • NH-66", 0, 22);
  addArch(-120, 240, "കോഴിക്കോട്", "KOZHIKODE • WAYANAD →", 0, 22);
  addArch(-120, -155, "ആലപ്പുഴ", "ALAPPUZHA BACKWATERS", 0, 22);
  addArch(-120, -300, "തിരുവനന്തപുരം", "THIRUVANANTHAPURAM", 0, 22);
  addArch(90, 95, "തൃശൂർ", "THRISSUR • MC ROAD", 0, 20);
  addArch(90, -155, "കോട്ടയം", "KOTTAYAM • IDUKKI", 0, 20);
  addArch(180, -20, "മൂന്നാർ", "MUNNAR TEA HILLS", Math.PI / 2, 18);
  addArch(180, 260, "വയനാട്", "WAYANAD GHATS", Math.PI / 2, 18);

  // Dense foreground dressing: compound walls, drains, shrubs, and road furniture.
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd1c0a7, roughness: 0.82 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x8f9691, roughness: 0.76 });
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x246b32, roughness: 0.9 });
  const bananaMat = new THREE.MeshStandardMaterial({ color: 0x4c9e39, roughness: 0.82 });
  const drainMat = new THREE.MeshStandardMaterial({ color: 0x343936, roughness: 0.94 });
  const wallGeo = new THREE.BoxGeometry(0.35, 1.45, 13);
  const curbGeo = new THREE.BoxGeometry(0.28, 0.22, 12);
  const shrubGeo = new THREE.IcosahedronGeometry(1.35, 1);
  const bananaGeo = new THREE.ConeGeometry(0.48, 3.5, 6);
  const roadsideGrassGeo = new THREE.ConeGeometry(0.16, 0.9, 5);
  const roadsideRockGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f8e3c, roughness: 0.96 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x625e52, roughness: 1 });
  const frontageBodyGeo = new THREE.BoxGeometry(8, 4.2, 6.5);
  const frontageRoofGeo = new THREE.ConeGeometry(6.8, 2.6, 4);
  const frontageRoofTrimGeo = new THREE.BoxGeometry(8.8, 0.16, 0.22);
  const awningGeo = new THREE.BoxGeometry(7.2, 0.18, 1.4);
  const frontageWindowGeo = new THREE.BoxGeometry(2.2, 1.45, 0.12);
  const frontageDoorGeo = new THREE.BoxGeometry(1.25, 2.15, 0.14);
  const frontageVerandaGeo = new THREE.BoxGeometry(8.8, 0.22, 2.2);
  const frontageColumnGeo = new THREE.CylinderGeometry(0.16, 0.2, 2.8, 8);
  const trafficBodyGeo = new THREE.BoxGeometry(2.1, 1.15, 4.3);
  const trafficWheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 10);
  const frontagePalette = [0xffe4c4, 0xf2f0d0, 0xd8f0e8, 0xf6d7a8];
  const frontageMat = frontagePalette.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.82 }));
  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    color: 0xc55331,
    roughness: 0.78,
  });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x244957, roughness: 0.22, metalness: 0.18 });
  const awningMat = new THREE.MeshStandardMaterial({ color: 0x1b6b52, roughness: 0.66 });
  const trafficMats = [0xd72f2f, 0x1e5e9c, 0xe7b22e, 0xeeeeee].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.12 }));
  let roadsideIndex = 0;
  for (const r of KERALA_ROADS) {
    const dx = r.x2 - r.x1;
    const dz = r.z2 - r.z1;
    const len = Math.hypot(dx, dz);
    const sideVector = new THREE.Vector2(-dz / len, dx / len);
    for (let t = 28; t < len - 20; t += 24) {
      const f = t / len;
      const bx = r.x1 + dx * f;
      const bz = r.z1 + dz * f;
      const side = roadsideIndex % 2 ? 1 : -1;
      const offset = r.width / 2 + 4.8;
      const px = bx + sideVector.x * side * offset;
      const pz = bz + sideVector.y * side * offset;
      roadsideIndex += 1;
      if (isInLagoon(px, pz) || isInSea(px) || isNearAnyRoad(px, pz, 2.5)) continue;

      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(px, KERALA_GROUND_Y + 0.1, pz);
      curb.rotation.y = Math.atan2(dx, dz);
      curb.receiveShadow = true;
      root.add(curb);

      if (roadsideIndex % 3 !== 0) {
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(px + sideVector.x * side * 3.6, KERALA_GROUND_Y + 0.72, pz + sideVector.y * side * 3.6);
        wall.rotation.y = Math.atan2(dx, dz);
        wall.scale.z = 0.55 + seededNoise(roadsideIndex * 2.1) * 0.7;
        wall.castShadow = true;
        wall.receiveShadow = true;
        root.add(wall);
      }

      const drain = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 12), drainMat);
      drain.position.set(px + sideVector.x * side * 1.2, KERALA_GROUND_Y + 0.04, pz + sideVector.y * side * 1.2);
      drain.rotation.y = Math.atan2(dx, dz);
      root.add(drain);

      for (let j = 0; j < 2; j += 1) {
        const shrub = new THREE.Mesh(shrubGeo, shrubMat);
        const spread = 5.5 + j * 2.2;
        shrub.position.set(
          px + sideVector.x * side * spread,
          KERALA_GROUND_Y + 0.8 + seededNoise(roadsideIndex * 3 + j) * 1.2,
          pz + sideVector.y * side * spread,
        );
        const scale = 0.65 + seededNoise(roadsideIndex * 4 + j) * 0.75;
        shrub.scale.set(scale, scale * (0.7 + seededNoise(j + 8) * 0.4), scale);
        shrub.castShadow = true;
        root.add(shrub);
      }

      for (let j = 0; j < 5; j += 1) {
        const grass = new THREE.Mesh(roadsideGrassGeo, grassMat);
        const spread = 2.2 + seededNoise(roadsideIndex * 8 + j) * 8;
        grass.position.set(
          px + sideVector.x * side * spread + (seededNoise(j * 4 + roadsideIndex) - 0.5) * 1.5,
          KERALA_GROUND_Y + 0.35,
          pz + sideVector.y * side * spread,
        );
        grass.rotation.z = (seededNoise(j + roadsideIndex * 2) - 0.5) * 0.55;
        grass.scale.setScalar(0.7 + seededNoise(j * 3 + roadsideIndex) * 1.2);
        root.add(grass);
      }

      if (roadsideIndex % 5 === 0) {
        const rock = new THREE.Mesh(roadsideRockGeo, rockMat);
        rock.position.set(
          px + sideVector.x * side * (7 + seededNoise(roadsideIndex) * 3),
          KERALA_GROUND_Y + 0.45,
          pz + sideVector.y * side * (7 + seededNoise(roadsideIndex + 2) * 3),
        );
        rock.scale.set(1.4, 0.65, 0.9);
        rock.rotation.y = seededNoise(roadsideIndex * 4) * Math.PI;
        rock.castShadow = true;
        root.add(rock);
      }

      if (roadsideIndex % 4 === 0) {
        const banana = new THREE.Mesh(bananaGeo, bananaMat);
        banana.position.set(px + sideVector.x * side * 7.5, KERALA_GROUND_Y + 1.7, pz + sideVector.y * side * 7.5);
        banana.scale.set(1.3, 1, 1.3);
        banana.rotation.z = (seededNoise(roadsideIndex) - 0.5) * 0.35;
        banana.castShadow = true;
        root.add(banana);
      }
    }
  }

  // Extra near-camera ribbon development: small homes, frontage awnings, parked vehicles, and local clutter.
  for (let i = 0; i < 20; i += 1) {
    const road = KERALA_ROADS[i % KERALA_ROADS.length];
    const dx = road.x2 - road.x1;
    const dz = road.z2 - road.z1;
    const len = Math.hypot(dx, dz);
    const sideX = -dz / len;
    const sideZ = dx / len;
    const t = 0.055 + (i % 10) * 0.045;
    const side = i % 2 ? 1 : -1;
    const bx = road.x1 + dx * t + sideX * side * (road.width / 2 + 8.5 + (i % 3) * 2.4);
    const bz = road.z1 + dz * t + sideZ * side * (road.width / 2 + 8.5 + (i % 3) * 2.4);
    if (isInLagoon(bx, bz) || isInSea(bx, bz)) continue;

    const frontage = new THREE.Group();
    frontage.position.set(bx, KERALA_GROUND_Y, bz);
    frontage.rotation.y = Math.atan2(dx, dz) + (side < 0 ? Math.PI : 0);
    const body = new THREE.Mesh(frontageBodyGeo, frontageMat[i % frontageMat.length]);
    body.position.y = 2.1;
    body.castShadow = true;
    body.receiveShadow = true;
    frontage.add(body);
    const roof = new THREE.Mesh(frontageRoofGeo, roofMat);
    roof.position.y = 5.45;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    frontage.add(roof);
    const veranda = new THREE.Mesh(frontageVerandaGeo, wallMat);
    veranda.position.set(0, 0.3, 3.75);
    veranda.castShadow = true;
    frontage.add(veranda);

    for (const columnX of [-3.5, 3.5]) {
      const column = new THREE.Mesh(frontageColumnGeo, pillarMat);
      column.position.set(columnX, 1.7, 4.35);
      column.castShadow = true;
      frontage.add(column);
    }

    const awning = new THREE.Mesh(awningGeo, awningMat);
    awning.position.set(0, 3.45, 3.55);
    awning.rotation.x = -0.12;
    awning.castShadow = true;
    frontage.add(awning);

    for (const windowX of [-2.2, 2.2]) {
      const window = new THREE.Mesh(frontageWindowGeo, windowMat);
      window.position.set(windowX, 2.25, 3.29);
      frontage.add(window);
    }

    const door = new THREE.Mesh(frontageDoorGeo, windowMat);
    door.position.set(0, 1.65, 3.31);
    frontage.add(door);

    const roofTrim = new THREE.Mesh(frontageRoofTrimGeo, roofMat);
    roofTrim.position.set(0, 6.55, 0);
    roofTrim.castShadow = true;
    frontage.add(roofTrim);

    root.add(frontage);
    addColliderBox(8.3, 4.5, 6.8, bx, KERALA_GROUND_Y + 2.25, bz, "kerala-frontage");

    if (i % 2 === 0) {
      const vehicle = new THREE.Group();
      vehicle.position.set(bx + sideX * -5.5, KERALA_GROUND_Y + 0.72, bz + sideZ * -5.5);
      vehicle.rotation.y = Math.atan2(dx, dz);
      const vehicleBody = new THREE.Mesh(trafficBodyGeo, trafficMats[i % trafficMats.length]);
      vehicleBody.castShadow = true;
      vehicle.add(vehicleBody);
      for (const wheelX of [-0.82, 0.82]) {
        for (const wheelZ of [-1.45, 1.45]) {
          const wheel = new THREE.Mesh(trafficWheelGeo, new THREE.MeshStandardMaterial({ color: 0x151719, roughness: 0.92 }));
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(wheelX, -0.48, wheelZ);
          vehicle.add(wheel);
        }
      }
      root.add(vehicle);
    }
  }

  // 7. Detailed Kerala frontage kit: layered plaster, deep eaves, veranda railings, and rain-darkened trim.
  const detailedWallTex = createTileTexture({
    base: "#d7c7ad",
    accent: "rgba(91, 67, 46, 0.16)",
    size: 512,
    detail: 2600,
  });
  const detailedRoofTex = createTileTexture({
    base: "#8e3327",
    accent: "rgba(38, 15, 13, 0.28)",
    size: 512,
    detail: 2200,
  });
  const detailedWallMat = new THREE.MeshStandardMaterial({
    map: detailedWallTex,
    color: 0xf0dfc2,
    roughness: 0.9,
  });
  const detailedTrimMat = new THREE.MeshStandardMaterial({
    color: 0x5c3828,
    roughness: 0.78,
  });
  const detailedRoofMat = new THREE.MeshStandardMaterial({
    map: detailedRoofTex,
    color: 0xb24832,
    roughness: 0.86,
  });
  const detailedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x173f4a,
    roughness: 0.16,
    metalness: 0.28,
  });
  const detailedMetalMat = new THREE.MeshStandardMaterial({
    color: 0x59615e,
    roughness: 0.5,
    metalness: 0.62,
  });
  const detailedBodyGeo = new THREE.BoxGeometry(13, 5.6, 9.2);
  const detailedRoofGeo = new THREE.ConeGeometry(9.3, 3.5, 4);
  const detailedEaveGeo = new THREE.BoxGeometry(14.3, 0.22, 0.42);
  const detailedVerandaGeo = new THREE.BoxGeometry(14.2, 0.24, 2.4);
  const detailedColumnGeo = new THREE.CylinderGeometry(0.2, 0.25, 3.2, 10);
  const detailedWindowGeo = new THREE.BoxGeometry(2.45, 1.65, 0.16);
  const detailedDoorGeo = new THREE.BoxGeometry(1.45, 2.5, 0.18);
  const detailedRailGeo = new THREE.BoxGeometry(12.4, 0.12, 0.12);
  const detailedStepGeo = new THREE.BoxGeometry(14.2, 0.18, 0.55);
  const detailedHouseSites = [
    { x: -103, z: 36, rotation: 0, color: 0xf0d3b0 },
    { x: -80, z: 178, rotation: Math.PI / 2, color: 0xd8e6d6 },
    { x: 116, z: 138, rotation: Math.PI, color: 0xe9d7bb },
    { x: 210, z: 18, rotation: -Math.PI / 2, color: 0xd5e2e4 },
    { x: 218, z: 304, rotation: Math.PI / 2, color: 0xf1d0a8 },
  ];
  for (const site of detailedHouseSites) {
    const house = new THREE.Group();
    house.position.set(site.x, KERALA_GROUND_Y, site.z);
    house.rotation.y = site.rotation;

    const body = new THREE.Mesh(detailedBodyGeo, detailedWallMat.clone());
    body.material.color.setHex(site.color);
    body.position.y = 2.8;
    body.castShadow = true;
    body.receiveShadow = true;
    house.add(body);

    const roof = new THREE.Mesh(detailedRoofGeo, detailedRoofMat);
    roof.position.y = 7.35;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    house.add(roof);

    for (const z of [-4.45, 4.45]) {
      const eave = new THREE.Mesh(detailedEaveGeo, detailedTrimMat);
      eave.position.set(0, 6.1, z);
      house.add(eave);
    }

    const veranda = new THREE.Mesh(detailedVerandaGeo, detailedTrimMat);
    veranda.position.set(0, 0.46, 5.55);
    veranda.castShadow = true;
    house.add(veranda);
    const steps = new THREE.Mesh(detailedStepGeo, detailedTrimMat);
    steps.position.set(0, 0.12, 6.75);
    house.add(steps);

    for (const x of [-5.45, -1.8, 1.8, 5.45]) {
      const column = new THREE.Mesh(detailedColumnGeo, pillarMat);
      column.position.set(x, 2.05, 6.15);
      column.castShadow = true;
      house.add(column);
    }

    for (const x of [-4.15, 4.15]) {
      const window = new THREE.Mesh(detailedWindowGeo, detailedGlassMat);
      window.position.set(x, 3.15, 4.66);
      house.add(window);
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.9, 2.7), detailedTrimMat);
      shutter.position.set(x - 1.38, 3.15, 4.58);
      house.add(shutter);
    }

    const door = new THREE.Mesh(detailedDoorGeo, detailedTrimMat);
    door.position.set(0, 1.9, 4.66);
    house.add(door);
    const rail = new THREE.Mesh(detailedRailGeo, detailedMetalMat);
    rail.position.set(0, 1.25, 6.7);
    house.add(rail);
    for (const x of [-5, -2.5, 0, 2.5, 5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.1), detailedMetalMat);
      post.position.set(x, 0.87, 6.7);
      house.add(post);
    }

    const rainBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.8, 12), detailedMetalMat);
    rainBarrel.position.set(7.1, 0.42, 4.7);
    house.add(rainBarrel);
    const downpipe = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.2, 8), detailedMetalMat);
    downpipe.position.set(6.55, 4.1, 4.25);
    house.add(downpipe);

    root.add(house);
    addColliderBox(13.3, 5.8, 9.5, site.x, KERALA_GROUND_Y + 2.9, site.z, "detailed-kerala-house");
  }

  // 8. Terracotta-roofed Kerala houses & Malayalam roadside shops (ചായക്കട / ബേക്കറി)
  const wallColors = [0xfff4e0, 0xfde2c4, 0xd8f3dc, 0xffe0b2, 0xf5ebe0];

  let shopIdx = 0;
  for (const r of KERALA_ROADS) {
    const dx = r.x2 - r.x1;
    const dz = r.z2 - r.z1;
    const len = Math.hypot(dx, dz);
    const isEW = Math.abs(dx) > Math.abs(dz);
    for (let t = 42; t < len - 42; t += 76) {
      const f = t / len;
      const bx = r.x1 + dx * f;
      const bz = r.z1 + dz * f;
      const side = (shopIdx % 2 === 0 ? 1 : -1);
      const offset = r.width / 2 + 15.5;
      const sx = isEW ? bx : bx + side * offset;
      const sz = isEW ? bz + side * offset : bz;

      if (isNearAnyRoad(sx, sz, 7) || isInLagoon(sx, sz) || isInSea(sx)) {
        shopIdx += 1;
        continue;
      }

      const rotY = isEW ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const kind = shopIdx % 3;
      if (kind === 0) {
        assetLibrary.createTeaStall({ x: sx, z: sz, rotation: rotY });
      } else if (kind === 1) {
        assetLibrary.createBarberShop({ x: sx, z: sz, rotation: rotY });
      } else {
        assetLibrary.createHouse({ x: sx, z: sz, scale: 1.05, variant: shopIdx % 4, rotation: rotY });
      }
      shopIdx += 1;
    }
  }

  // Tea-estate pull-offs and monsoon tea stalls on the Munnar/Wayanad roads.
  const teaWoodMat = new THREE.MeshStandardMaterial({ color: 0x6a3e25, roughness: 0.88 });
  const teaTinMat = new THREE.MeshStandardMaterial({ color: 0x9aa7a2, roughness: 0.58, metalness: 0.28 });
  const teaClothMat = new THREE.MeshStandardMaterial({ color: 0xc9482d, roughness: 0.78 });
  const teaLeafMat = new THREE.MeshStandardMaterial({ color: 0x2f7d3f, roughness: 0.94 });
  const teaRowGeo = new THREE.CylinderGeometry(0.28, 0.42, 1.15, 6);
  const teaBenchGeo = new THREE.BoxGeometry(2.8, 0.18, 0.48);
  const teaStopSites = [
    { x: 218, z: -20, rotation: Math.PI / 2, title: "ചായക്കട", subtitle: "MUNNAR TEA STOP" },
    { x: 194, z: 260, rotation: 0, title: "വയനാട് ചായ", subtitle: "WAYANAD TEA SHED" },
    { x: 42, z: 108, rotation: Math.PI, title: "ഒരു ചായ", subtitle: "HOT TEA • RAIN SHELTER" },
  ];
  for (const site of teaStopSites) {
    const stop = new THREE.Group();
    stop.position.set(site.x, KERALA_GROUND_Y, site.z);
    stop.rotation.y = site.rotation;
    const shed = new THREE.Mesh(new THREE.BoxGeometry(8, 3.2, 5), teaWoodMat);
    shed.position.y = 1.6;
    shed.castShadow = true;
    stop.add(shed);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.8, 2.2, 4), teaTinMat);
    roof.position.y = 4.1;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    stop.add(roof);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.14, 2.3), teaClothMat);
    awning.position.set(0, 2.85, 3.2);
    awning.rotation.x = -0.08;
    stop.add(awning);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(6.8, 1.45, 0.16),
      new THREE.MeshStandardMaterial({
        map: createTextTexture(site.title, site.subtitle, { bg: "#0f5e3e", fg: "#ffe680", border: "#f4d35e", width: 640, height: 160 }),
        roughness: 0.5,
      }),
    );
    sign.position.set(0, 3.65, 2.56);
    stop.add(sign);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.9, 0.7), teaWoodMat);
    counter.position.set(0, 1.45, 2.35);
    stop.add(counter);
    for (const x of [-2.2, 2.2]) {
      const bench = new THREE.Mesh(teaBenchGeo, teaWoodMat);
      bench.position.set(x, 0.62, 4.2);
      stop.add(bench);
    }
    for (let row = -2; row <= 2; row += 1) {
      for (let col = -3; col <= 3; col += 1) {
        const leaf = new THREE.Mesh(teaRowGeo, teaLeafMat);
        leaf.position.set(row * 2.6, 0.58, -7 - col * 1.5);
        leaf.scale.set(1.5, 0.65 + seededNoise(row * 13 + col) * 0.35, 1.5);
        stop.add(leaf);
      }
    }
    root.add(stop);
  }

  // 8. Animated Kerala Houseboat (കെട്ടുവള്ളം) gliding on Vembanad Backwaters
  const boat = new THREE.Group();
  boat.position.set(-205, KERALA_GROUND_Y + 0.6, -130);
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 1.4, 15),
    new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.85 }),
  );
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.8, 10, 12, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.9 }),
  );
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.y = 1.0;
  boat.add(hull, canopy);
  root.add(boat);

  // Lightweight walking ambience stays visual-only and never enters the collider BVH.
  const pedestrianRoot = new THREE.Group();
  pedestrianRoot.name = "kerala-pedestrian-ambience";
  root.add(pedestrianRoot);
  const pedestrianBodyGeos = [
    new THREE.CapsuleGeometry(0.24, 0.72, 4, 8),
    new THREE.CapsuleGeometry(0.26, 0.68, 4, 8),
  ];
  const pedestrianHeadGeo = new THREE.SphereGeometry(0.2, 8, 6);
  const pedestrianLegGeo = new THREE.CapsuleGeometry(0.08, 0.48, 3, 6);
  const pedestrianMats = [0x284d72, 0xd4834f, 0x7d3f55, 0x4f6941].map((color) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.86 }),
  );
  const pedestrianSkinMat = new THREE.MeshStandardMaterial({ color: 0x7b4d31, roughness: 0.92 });
  const pedestrianSites = [
    { x: 207, z: -20, dx: 0, dz: 1, length: 18 },
    { x: 183, z: 260, dx: 1, dz: 0, length: 16 },
    { x: 53, z: 108, dx: 1, dz: 0, length: 14 },
  ];
  const pedestrians = [];
  for (let index = 0; index < 9; index += 1) {
    const site = pedestrianSites[index % pedestrianSites.length];
    const person = new THREE.Group();
    person.name = `kerala-pedestrian-${index + 1}`;
    const body = new THREE.Mesh(pedestrianBodyGeos[index % pedestrianBodyGeos.length], pedestrianMats[index % pedestrianMats.length]);
    body.position.y = 1.05;
    body.castShadow = true;
    person.add(body);
    const head = new THREE.Mesh(pedestrianHeadGeo, pedestrianSkinMat);
    head.position.y = 1.72;
    head.castShadow = true;
    person.add(head);
    const legL = new THREE.Mesh(pedestrianLegGeo, pedestrianMats[(index + 1) % pedestrianMats.length]);
    const legR = new THREE.Mesh(pedestrianLegGeo, pedestrianMats[(index + 2) % pedestrianMats.length]);
    legL.position.set(-0.11, 0.43, 0);
    legR.position.set(0.11, 0.43, 0);
    person.add(legL, legR);
    person.position.set(
      site.x + site.dx * ((index % 3) - 1) * 2.2,
      KERALA_GROUND_Y,
      site.z + site.dz * ((index % 3) - 1) * 2.2,
    );
    person.userData = {
      site,
      phase: seededNoise(index * 7.3) * Math.PI * 2,
      stride: 0.7 + seededNoise(index * 3.2) * 0.5,
      safeUntil: 0,
      walkDirection: index % 2 ? 1 : -1,
    };
    pedestrianRoot.add(person);
    pedestrians.push({ person, legL, legR });
  }

  // Outer world boundary walls so the car never falls off Kerala!
  const edge = 420;
  addColliderBox(edge * 2, 12, 6, 0, KERALA_GROUND_Y + 5, edge, "border-north");
  addColliderBox(edge * 2, 12, 6, 0, KERALA_GROUND_Y + 5, -edge, "border-south");
  addColliderBox(6, 12, edge * 2, edge, KERALA_GROUND_Y + 5, 0, "border-east");
  addColliderBox(6, 12, edge * 2, -305, KERALA_GROUND_Y + 5, 0, "border-west-sea");

  buildModelBvh(colliderGroup);
  buildModelBvh(groundGroup);

  let boatTime = 0;
  if (osmData) {
    buildKochiOsmLayer({
      osmData,
      root,
      colliderGroup,
      groundGroup,
      groundY: KERALA_GROUND_Y,
      roadMaterial: roadSurfaces[0]?.roadMesh.material ?? new THREE.MeshStandardMaterial({ color: 0x33373a, roughness: 0.85 }),
    });
  }

  let wetness = 0;

  // 6. Instanced Kerala highway streetlights along NH-66 and MC Road
  const lampSites = [];
  for (let z = -340; z <= 340; z += 45) {
    lampSites.push({ x: -130.5, z, rotY: Math.PI / 2 });
    lampSites.push({ x: 80.5, z, rotY: Math.PI / 2 });
  }
  const streetLampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 6);
  const streetLampPoleMat = new THREE.MeshStandardMaterial({ color: 0x3b4448, roughness: 0.65, metalness: 0.55 });
  const streetLampBulbGeo = new THREE.BoxGeometry(0.9, 0.16, 0.36);
  const streetLampBulbMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
  const streetLampPoles = new THREE.InstancedMesh(streetLampPoleGeo, streetLampPoleMat, lampSites.length);
  const streetLampBulbs = new THREE.InstancedMesh(streetLampBulbGeo, streetLampBulbMat, lampSites.length);
  const lampDummy = new THREE.Object3D();
  lampSites.forEach((site, i) => {
    lampDummy.position.set(site.x, KERALA_GROUND_Y + 3.6, site.z);
    lampDummy.rotation.set(0, site.rotY, 0);
    lampDummy.scale.set(1, 1, 1);
    lampDummy.updateMatrix();
    streetLampPoles.setMatrixAt(i, lampDummy.matrix);

    lampDummy.position.set(site.x + 1.1, KERALA_GROUND_Y + 7.15, site.z);
    lampDummy.updateMatrix();
    streetLampBulbs.setMatrixAt(i, lampDummy.matrix);
  });
  streetLampPoles.instanceMatrix.needsUpdate = true;
  streetLampBulbs.instanceMatrix.needsUpdate = true;
  root.add(streetLampPoles, streetLampBulbs);

  // Strategic warm intersection lights for wet-asphalt reflections
  const intersectionLights = [
    [-120, -20],  // Kochi
    [90, 110],    // Thrissur
    [-120, -170], // Alappuzha
    [-120, 260],  // Kozhikode
  ];
  for (const [lx, lz] of intersectionLights) {
    const pLight = new THREE.PointLight(0xffc978, 18, 42, 1.5);
    pLight.position.set(lx, KERALA_GROUND_Y + 7.0, lz);
    root.add(pLight);
  }

  function setWetness(amount) {
    wetness = THREE.MathUtils.clamp(amount, 0, 1);
    for (const surface of roadSurfaces) surface.setWetness(wetness);
  }

  function update(delta) {
    boatTime += delta;
    waterTex.offset.x = (waterTex.offset.x + delta * 0.012) % 1;
    waterTex.offset.y = (waterTex.offset.y + delta * 0.018) % 1;
    boat.position.z = -170 + Math.sin(boatTime * 0.16) * 58;
    boat.position.x = -210 + Math.cos(boatTime * 0.1) * 14;
    boat.rotation.y = Math.cos(boatTime * 0.16) >= 0 ? 0 : Math.PI;
    for (const { person, legL, legR } of pedestrians) {
      const data = person.userData;
      data.phase += delta * data.stride * 4;
      const travel = Math.sin(data.phase) * data.site.length * 0.5;
      person.position.x = data.site.x + data.site.dx * travel;
      person.position.z = data.site.z + data.site.dz * travel;
      person.rotation.y = Math.atan2(data.site.dx * data.walkDirection, data.site.dz * data.walkDirection);
      const stride = Math.sin(data.phase) * 0.35;
      legL.rotation.x = stride;
      legR.rotation.x = -stride;
      person.position.y = KERALA_GROUND_Y + Math.abs(Math.sin(data.phase * 2)) * 0.025;
    }
    if (wetness > 0) {
      const shimmer = 0.72 + Math.sin(boatTime * 1.7) * 0.08;
      for (const surface of roadSurfaces) {
        surface.roadMesh.material.emissiveIntensity = wetness * shimmer * 0.045;
      }
    }
  }

  return {
    root,
    boundsCollider: colliderGroup,
    groundMesh: groundGroup,
    towns: KERALA_TOWNS,
    roads: KERALA_ROADS,
    geoConfig,
    projection: geoConfig.projection,
    getNearestTown: getNearestKeralaTown,
    setWetness,
    roadSurfaces,
    groundY: KERALA_GROUND_Y,
    update,
  };
}