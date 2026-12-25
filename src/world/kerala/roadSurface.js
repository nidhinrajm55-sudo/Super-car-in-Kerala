import * as THREE from "three/webgpu";

function seededNoise(value) {
  const x = Math.sin(value * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function hash(seed, index) {
  return seededNoise(seed * 19.17 + index * 7.31);
}

function makeCrackTexture(seed, size = 1024) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#252a2d";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 8500; i += 1) {
    const shade = 30 + Math.floor(hash(seed, i * 2.1) * 28);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 4},${0.16 + hash(seed, i * 2.7) * 0.25})`;
    const x = hash(seed, i * 3.1) * size;
    const y = hash(seed, i * 4.9) * size;
    const s = 1 + hash(seed, i * 5.3) * 8;
    ctx.fillRect(x, y, s, s * 0.4);
  }

  ctx.lineCap = "round";
  for (let i = 0; i < 42; i += 1) {
    let x = hash(seed, 300 + i * 8) * size;
    let y = hash(seed, 301 + i * 8) * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = `rgba(9,12,13,${0.34 + hash(seed, 302 + i) * 0.34})`;
    ctx.lineWidth = 1 + hash(seed, 303 + i) * 3;
    const segments = 3 + Math.floor(hash(seed, 304 + i) * 5);
    for (let j = 0; j < segments; j += 1) {
      x += (hash(seed, 305 + i * 9 + j) - 0.5) * 100;
      y += (hash(seed, 306 + i * 9 + j) - 0.5) * 150;
      ctx.lineTo(x, y);
      if (j === 1 && hash(seed, 307 + i) > 0.35) {
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texWrap(texture);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

function texWrap(texture) {
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
}

function makeAsphaltBumpTexture(seed, size = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, size, size);

  // Coarse aggregate gravel & rough Kerala tarmac grain
  for (let i = 0; i < 14000; i += 1) {
    const v = 70 + Math.floor(hash(seed + 11, i * 1.7) * 130);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    const x = hash(seed + 11, i * 3.1) * size;
    const y = hash(seed + 11, i * 4.3) * size;
    const s = 1 + hash(seed + 11, i * 5.7) * 3.5;
    ctx.fillRect(x, y, s, s);
  }

  // Worn wheel-track ruts & tar patches
  for (let i = 0; i < 14; i += 1) {
    const px = hash(seed + 23, i * 6.1) * size;
    const py = hash(seed + 23, i * 7.3) * size;
    const rx = 18 + hash(seed + 23, i * 8.1) * 42;
    const ry = 12 + hash(seed + 23, i * 9.3) * 32;
    ctx.fillStyle = hash(seed + 23, i * 2.9) > 0.5 ? "rgba(45,45,45,0.45)" : "rgba(195,195,195,0.35)";
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, hash(seed + 23, i) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texWrap(texture);
  texture.anisotropy = 8;
  return texture;
}

function createRoadGeometry(road, detail = 2) {
  const dx = road.x2 - road.x1;
  const dz = road.z2 - road.z1;
  const length = Math.hypot(dx, dz);
  const tangentX = dx / length;
  const tangentZ = dz / length;
  const normalX = -tangentZ;
  const normalZ = tangentX;
  const segments = Math.max(12, Math.ceil(length / (detail > 1 ? 3.5 : 6)));
  const columns = detail >= 3 ? 9 : 7;
  const positions = [];
  const uvs = [];
  const indices = [];
  const elevation = road.surface?.bumpAmplitude ?? 0.035;
  const crown = road.surface?.crownHeight ?? 0.055;

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const x = road.x1 + dx * t;
    const z = road.z1 + dz * t;
    const relief = Math.sin(t * Math.PI * 7 + road.seed) * elevation * Math.sin(t * Math.PI);
    for (let c = 0; c < columns; c += 1) {
      const lateral = -road.width / 2 + (road.width * c) / (columns - 1);
      const normalized = Math.abs(lateral) / (road.width / 2);
      const crownY = crown * (1 - normalized * normalized);
      positions.push(x + normalX * lateral, relief + crownY, z + normalZ * lateral);
      uvs.push(c / (columns - 1), t * Math.max(2, length / 24));
    }
  }

  for (let i = 0; i < segments; i += 1) {
    for (let c = 0; c < columns - 1; c += 1) {
      const a = i * columns + c;
      const b = a + 1;
      const d = (i + 1) * columns + c;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createShoulderGeometry(road) {
  const dx = road.x2 - road.x1;
  const dz = road.z2 - road.z1;
  const length = Math.hypot(dx, dz);
  const tangentX = dx / length;
  const tangentZ = dz / length;
  const normalX = -tangentZ;
  const normalZ = tangentX;
  const segments = Math.max(12, Math.ceil(length / 6));
  const width = road.width + 7;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const x = road.x1 + dx * t;
    const z = road.z1 + dz * t;
    for (let c = 0; c < 2; c += 1) {
      const lateral = -width / 2 + width * c;
      positions.push(x + normalX * lateral, -0.01, z + normalZ * lateral);
      uvs.push(c, t * Math.max(2, length / 24));
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const d = a + 2;
    const e = a + 3;
    indices.push(a, d, b, b, d, e);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createDefectOverlays(road, material, root, groundY, detail) {
  if (detail < 2) return;
  const dx = road.x2 - road.x1;
  const dz = road.z2 - road.z1;
  const length = Math.hypot(dx, dz);
  const normalX = -dz / length;
  const normalZ = dx / length;
  const count = Math.max(4, Math.round(length / 28 * (road.surface?.crackDensity ?? 1)));
  const defectMat = material.clone();
  defectMat.color = new THREE.Color(0x090d0f);
  defectMat.transparent = true;
  defectMat.opacity = 0.72;
  defectMat.roughness = 0.98;

  for (let i = 0; i < count; i += 1) {
    const t = 0.08 + hash(road.seed, i * 9) * 0.84;
    const lateral = (hash(road.seed, i * 9 + 1) - 0.5) * road.width * 0.82;
    const x = road.x1 + dx * t + normalX * lateral;
    const z = road.z1 + dz * t + normalZ * lateral;
    const lengthDefect = 2.2 + hash(road.seed, i * 9 + 2) * 5.5;
    const widthDefect = 0.06 + hash(road.seed, i * 9 + 3) * 0.14;
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(widthDefect, lengthDefect), defectMat);
    crack.rotation.x = -Math.PI / 2;
    crack.rotation.z = Math.atan2(dx, dz) + (hash(road.seed, i * 9 + 4) - 0.5) * 0.9;
    crack.position.set(x, groundY + 0.105, z);
    crack.scale.x = 1 + hash(road.seed, i * 9 + 5) * 1.8;
    crack.receiveShadow = true;
    root.add(crack);
  }
}

export function createRoadSurface({ road, groundY, baseTexture, detail = 2 }) {
  const dx = road.x2 - road.x1;
  const dz = road.z2 - road.z1;
  const length = Math.hypot(dx, dz);
  const texture = baseTexture.clone();
  texture.needsUpdate = true;
  texture.repeat.set(1, Math.max(2, length / 24));
  const bumpTex = makeAsphaltBumpTexture(road.seed);
  bumpTex.repeat.set(1, Math.max(2, length / 24));
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    bumpMap: bumpTex,
    bumpScale: 0.16,
    color: 0x424b4e,
    roughness: road.surface?.roughness ?? 0.84,
    metalness: 0.045,
  });
  const roadMesh = new THREE.Mesh(createRoadGeometry(road, detail), material);
  roadMesh.position.y = groundY + 0.03;
  roadMesh.receiveShadow = true;
  roadMesh.userData.keralaRoadSurface = true;
  roadMesh.userData.roadId = road.name;

  const shoulder = new THREE.Mesh(createShoulderGeometry(road), material.clone());
  shoulder.material.color = new THREE.Color(0xb76643);
  shoulder.material.roughness = 0.93;
  shoulder.position.y = groundY + 0.02;
  shoulder.receiveShadow = true;
  shoulder.userData.keralaShoulder = true;

  const overlays = new THREE.Group();
  overlays.name = `${road.name}-road-defects`;
  createDefectOverlays(road, material, overlays, groundY, detail);

  let wetness = 0;
  function setWetness(amount) {
    wetness = THREE.MathUtils.clamp(amount, 0, 1);
    material.roughness = THREE.MathUtils.lerp(road.surface?.roughness ?? 0.84, 0.28, wetness);
    material.color.setHex(wetness > 0.05 ? 0x26383d : 0x424b4e);
    shoulder.material.color.setHex(wetness > 0.05 ? 0x744432 : 0xb76643);
  }

  return {
    roadMesh,
    shoulder,
    overlays,
    setWetness,
    get wetness() {
      return wetness;
    },
  };
}
