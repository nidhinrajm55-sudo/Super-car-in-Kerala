import * as THREE from "three/webgpu";

function material(color, roughness = 0.82, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function addBox(group, geometry, mat, position, name = "kerala-prop") {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function createSignTexture(title, subtitle, bg, fg) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = "#f5e8c7";
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '800 50px "Noto Sans Malayalam", sans-serif';
  ctx.fillText(title, 256, 62);
  ctx.font = '600 24px "Noto Sans Malayalam", system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 118);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRoofTileTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#8f3422";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    ctx.fillStyle = y % 48 === 0 ? "rgba(45,12,6,0.28)" : "rgba(210,95,55,0.16)";
    ctx.fillRect(0, y, 256, 4);
    for (let x = 0; x < 256; x += 20) {
      ctx.fillStyle = "rgba(35,10,5,0.22)";
      ctx.fillRect(x, y, 2, 24);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createKeralaAssetLibrary({ root, colliderGroup, groundY }) {
  const plaster = [0xe8d9be, 0xd8e4d6, 0xedd0b4, 0xdcd6c8].map((c) => material(c, 0.88));
  const roofTex = createRoofTileTexture();
  const terracotta = new THREE.MeshStandardMaterial({ map: roofTex, color: 0xa63f2a, roughness: 0.86 });
  const ridgeMat = material(0x6e2316, 0.9);
  const laterite = material(0x8a3f28, 0.95);
  const concreteCap = material(0xb5b1a8, 0.9);
  const timber = material(0x4f2f1e, 0.76);
  const darkTimber = material(0x331d12, 0.72);
  const metal = material(0x4d5855, 0.45, 0.6);
  const steel = material(0xcfd6d8, 0.25, 0.85);
  const glass = material(0x163f4a, 0.12, 0.35);
  const warmBulb = new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
  const bananaMat = material(0xe3b82b, 0.7);
  const leaf = material(0x2c7632, 0.86);
  const trunk = material(0x765337, 0.94);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
  const assets = {};

  function addPitchedRoof(group, width, depth, height, yBase) {
    const slopeAngle = Math.atan2(height, depth * 0.5);
    const slopeLen = Math.hypot(depth * 0.5 + 0.55, height);
    const leftSlope = addBox(group, box, terracotta, [0, yBase + height * 0.5, -depth * 0.25 - 0.12], "roof-slope-back");
    leftSlope.scale.set(width + 1.0, 0.14, slopeLen);
    leftSlope.rotation.x = slopeAngle;

    const rightSlope = addBox(group, box, terracotta, [0, yBase + height * 0.5, depth * 0.25 + 0.12], "roof-slope-front");
    rightSlope.scale.set(width + 1.0, 0.14, slopeLen);
    rightSlope.rotation.x = -slopeAngle;

    const ridge = addBox(group, box, ridgeMat, [0, yBase + height + 0.08, 0], "roof-ridge");
    ridge.scale.set(width + 1.1, 0.22, 0.32);

    const fasciaFront = addBox(group, box, darkTimber, [0, yBase + 0.05, depth * 0.5 + 0.45], "roof-fascia");
    fasciaFront.scale.set(width + 1.05, 0.16, 0.08);
  }

  function addWindow(group, x, y, z, rotY = 0) {
    const frame = addBox(group, box, darkTimber, [x, y, z], "window-frame");
    frame.scale.set(1.35, 1.15, 0.12);
    frame.rotation.y = rotY;
    const pane = addBox(group, box, glass, [x, y, z + (rotY === 0 ? 0.03 : 0)], "window-glass");
    pane.scale.set(1.1, 0.92, 0.08);
    pane.rotation.y = rotY;
  }

  assets.createHouse = ({ x = 0, z = 0, scale = 1, variant = 0, rotation = 0 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-house";
    group.position.set(x, groundY, z);
    group.rotation.y = rotation;
    group.scale.setScalar(scale);

    // Laterite stone plinth + front steps
    addBox(group, box, laterite, [0, 0.28, 0.4], "house-plinth").scale.set(7.6, 0.56, 7.8);
    addBox(group, box, concreteCap, [0, 0.14, 4.55], "house-step-1").scale.set(2.2, 0.28, 0.6);
    addBox(group, box, concreteCap, [0, 0.36, 4.2], "house-step-2").scale.set(2.2, 0.24, 0.5);

    // Main plastered house body
    addBox(group, box, plaster[variant % plaster.length], [0, 2.25, -0.35], "house-plaster").scale.set(7.0, 3.4, 5.4);

    // Veranda / Sit-out deck + parapet + pillars
    addBox(group, box, concreteCap, [0, 0.58, 3.3], "house-veranda").scale.set(7.4, 0.14, 2.0);
    addBox(group, box, plaster[variant % plaster.length], [-2.25, 0.98, 4.22], "veranda-parapet-l").scale.set(2.6, 0.68, 0.18);
    addBox(group, box, plaster[variant % plaster.length], [2.25, 0.98, 4.22], "veranda-parapet-r").scale.set(2.6, 0.68, 0.18);
    for (const sx of [-3.3, -1.15, 1.15, 3.3]) {
      addBox(group, cylinder, timber, [sx, 1.95, 4.22], "house-veranda-column").scale.set(0.14, 2.6, 0.14);
    }

    // Sloped Mangalore-tile main roof + veranda awning
    addPitchedRoof(group, 7.2, 5.6, 1.85, 3.95);
    const verandaRoof = addBox(group, box, terracotta, [0, 3.35, 3.35], "veranda-roof");
    verandaRoof.scale.set(7.8, 0.12, 2.35);
    verandaRoof.rotation.x = 0.22;

    // Front teak door + windows + warm porch light
    addBox(group, box, darkTimber, [0, 1.65, 2.38], "house-door-frame").scale.set(1.25, 2.15, 0.14);
    addBox(group, box, timber, [0, 1.65, 2.42], "house-door").scale.set(1.05, 1.98, 0.1);
    addWindow(group, -2.1, 2.0, 2.38);
    addWindow(group, 2.1, 2.0, 2.38);
    addBox(group, box, warmBulb, [0, 3.05, 2.55], "house-porch-bulb").scale.set(0.22, 0.12, 0.22);

    root.add(group);
    const collider = addBox(colliderGroup, box, material(0xffffff), [x, groundY + 2.5 * scale, z], "kerala-house-collider");
    collider.scale.set(7.6 * scale, 5.0 * scale, 7.8 * scale);
    return group;
  };

  assets.createTeaStall = ({ x = 0, z = 0, rotation = 0 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-tea-stall";
    group.position.set(x, groundY, z);
    group.rotation.y = rotation;

    // Laterite base + main walls
    addBox(group, box, laterite, [0, 0.2, 0], "tea-plinth").scale.set(4.8, 0.4, 3.6);
    addBox(group, box, plaster[1], [0, 1.8, -0.2], "tea-stall-body").scale.set(4.5, 2.8, 3.0);

    // Pitched roof + front corrugated awning
    addPitchedRoof(group, 4.6, 3.2, 1.15, 3.2);
    const awning = addBox(group, box, metal, [0, 2.85, 1.9], "tea-stall-awning");
    awning.scale.set(5.2, 0.1, 1.8);
    awning.rotation.x = 0.24;
    for (const px of [-2.2, 2.2]) {
      addBox(group, cylinder, timber, [px, 1.5, 2.6], "tea-awning-post").scale.set(0.1, 2.5, 0.1);
    }

    // Wooden counter + samovar + snack jar + hanging bananas
    addBox(group, box, timber, [0, 0.85, 1.4], "tea-stall-counter").scale.set(3.9, 0.9, 0.65);
    addBox(group, cylinder, steel, [-1.1, 1.58, 1.4], "tea-samovar").scale.set(0.24, 0.56, 0.24);
    addBox(group, box, glass, [0.85, 1.52, 1.4], "tea-snack-case").scale.set(0.95, 0.45, 0.42);
    addBox(group, cylinder, bananaMat, [1.85, 2.15, 2.1], "tea-bananas").scale.set(0.18, 0.65, 0.18);

    // Customer wooden bench outside + warm bulb
    addBox(group, box, timber, [0, 0.45, 2.55], "tea-bench").scale.set(2.8, 0.12, 0.5);
    addBox(group, box, warmBulb, [0, 2.65, 1.75], "tea-bulb").scale.set(0.18, 0.14, 0.18);

    // Malayalam Chayakada sign
    const signMat = new THREE.MeshBasicMaterial({
      map: createSignTexture("ചായക്കട", "TEA & SNACKS", "#0f5e3e", "#ffe680"),
    });
    addBox(group, box, signMat, [0, 3.35, 1.45], "tea-stall-sign").scale.set(3.2, 0.85, 0.08);

    root.add(group);
    const collider = addBox(colliderGroup, box, material(0xffffff), [x, groundY + 1.7, z], "tea-stall-collider");
    collider.scale.set(5.0, 3.5, 4.2);
    return group;
  };

  assets.createBarberShop = ({ x = 0, z = 0, rotation = 0 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-barber-shop";
    group.position.set(x, groundY, z);
    group.rotation.y = rotation;

    addBox(group, box, laterite, [0, 0.2, 0], "barber-plinth").scale.set(4.4, 0.4, 3.4);
    addBox(group, box, plaster[2], [0, 1.85, 0], "barber-body").scale.set(4.1, 2.9, 3.1);
    addPitchedRoof(group, 4.2, 3.2, 1.05, 3.3);

    // Glass storefront + wooden door
    addBox(group, box, glass, [-0.65, 1.65, 1.57], "barber-window").scale.set(2.1, 1.6, 0.08);
    addBox(group, box, timber, [1.25, 1.35, 1.57], "barber-door").scale.set(0.95, 2.1, 0.1);
    addBox(group, box, warmBulb, [-0.65, 2.6, 1.2], "barber-interior-light").scale.set(0.35, 0.1, 0.2);

    // Classic red/white/blue barber pole
    addBox(group, cylinder, material(0xffffff, 0.3), [-2.05, 1.65, 1.68], "barber-pole-base").scale.set(0.11, 0.9, 0.11);
    addBox(group, cylinder, material(0xd62828, 0.3), [-2.05, 1.85, 1.68], "barber-pole-red").scale.set(0.12, 0.28, 0.12);
    addBox(group, cylinder, material(0x1d4ed8, 0.3), [-2.05, 1.45, 1.68], "barber-pole-blue").scale.set(0.12, 0.28, 0.12);

    const signMat = new THREE.MeshBasicMaterial({
      map: createSignTexture("ബാർബർ ഷോപ്പ്", "BARBER SHOP", "#1d4ed8", "#ffffff"),
    });
    addBox(group, box, signMat, [0, 3.1, 1.62], "barber-sign").scale.set(3.2, 0.8, 0.08);

    root.add(group);
    const collider = addBox(colliderGroup, box, material(0xffffff), [x, groundY + 1.7, z], "barber-shop-collider");
    collider.scale.set(4.5, 3.5, 3.6);
    return group;
  };

  assets.createLateriteWall = ({ x = 0, z = 0, length = 8, rotation = 0 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-laterite-wall";
    group.position.set(x, groundY, z);
    group.rotation.y = rotation;
    addBox(group, box, laterite, [0, 0.72, 0], "laterite-wall").scale.set(length, 1.44, 0.32);
    addBox(group, box, concreteCap, [0, 1.48, 0], "laterite-cap").scale.set(length + 0.1, 0.12, 0.4);
    root.add(group);
    const collider = addBox(colliderGroup, box, material(0xffffff), [x, groundY + 0.75, z], "laterite-wall-collider");
    collider.scale.set(length, 1.5, 0.34);
    return group;
  };

  assets.createPalm = ({ x = 0, z = 0, scale = 1 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-coconut-palm";
    group.position.set(x, groundY, z);
    group.scale.setScalar(scale);
    const stem = addBox(group, cylinder, trunk, [0, 5, 0], "palm-trunk");
    stem.scale.set(0.35, 5, 0.35);
    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * Math.PI * 2;
      const frond = addBox(group, box, leaf, [Math.cos(angle) * 1.7, 10, Math.sin(angle) * 1.7], "palm-frond");
      frond.scale.set(3.2, 0.08, 0.32);
      frond.rotation.y = -angle;
      frond.rotation.z = 0.28;
    }
    root.add(group);
    return group;
  };

  assets.createBusShelter = ({ x = 0, z = 0, rotation = 0 } = {}) => {
    const group = new THREE.Group();
    group.name = "kerala-asset-bus-shelter";
    group.position.set(x, groundY, z);
    group.rotation.y = rotation;
    const roofMesh = addBox(group, box, terracotta, [0, 2.8, 0], "bus-shelter-roof");
    roofMesh.scale.set(4.8, 0.16, 2.4);
    roofMesh.rotation.x = 0.12;
    for (const sx of [-2, 2]) {
      addBox(group, cylinder, metal, [sx, 1.4, -0.8], "bus-shelter-post").scale.set(0.1, 2.8, 0.1);
    }
    addBox(group, box, plaster[0], [0, 1.4, -0.95], "bus-shelter-back").scale.set(4.4, 2.6, 0.16);
    addBox(group, box, timber, [0, 0.65, -0.45], "bus-shelter-bench").scale.set(3.6, 0.16, 0.6);
    root.add(group);
    return group;
  };

  return assets;
}
