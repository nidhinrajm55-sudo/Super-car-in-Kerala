import * as THREE from "three/webgpu";

const MAX_SEGMENTS = 12000;
const MARK_WIDTH = 0.16;
const SMOKE_POOL_SIZE = 260;
const SMOKE_LIFETIME = 1.85;
const SMOKE_INTERVAL = 0.016;

export function createTireMarks({ car, ground = null, parent = car.parent }) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(MAX_SEGMENTS * 4 * 3);
  const indices = new Uint32Array(MAX_SEGMENTS * 6);
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, 0);

  const material = new THREE.MeshBasicMaterial({
    color: 0x171a18,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "car-tire-marks";
  mesh.frustumCulled = false;
  parent?.add(mesh);

  const smokeCanvas = document.createElement("canvas");
  smokeCanvas.width = 64;
  smokeCanvas.height = 64;
  const smokeContext = smokeCanvas.getContext("2d");
  const gradient = smokeContext.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, "rgba(235, 239, 236, 0.72)");
  gradient.addColorStop(0.38, "rgba(183, 190, 188, 0.42)");
  gradient.addColorStop(1, "rgba(130, 139, 137, 0)");
  smokeContext.fillStyle = gradient;
  smokeContext.fillRect(0, 0, 64, 64);
  const smokeTexture = new THREE.CanvasTexture(smokeCanvas);
  const smokeParticles = Array.from({ length: SMOKE_POOL_SIZE }, () => {
    const material = new THREE.SpriteMaterial({
      map: smokeTexture,
      color: 0xb8bfbd,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.visible = false;
    parent?.add(sprite);
    return {
      sprite,
      velocity: new THREE.Vector3(),
      age: SMOKE_LIFETIME,
      lifetime: SMOKE_LIFETIME,
      size: 0.5,
    };
  });
  let smokeCursor = 0;
  let smokeTimer = 0;
  const smokeWorldPosition = new THREE.Vector3();
  const smokeLocalPosition = new THREE.Vector3();

  const previous = [null, null];
  const worldPoint = new THREE.Vector3();
  const groundRaycaster = new THREE.Raycaster();
  groundRaycaster.firstHitOnly = true;
  const groundOrigin = new THREE.Vector3();
  const groundDirection = new THREE.Vector3(0, -1, 0);
  const sidePoint = [new THREE.Vector3(), new THREE.Vector3()];
  let segmentCount = 0;
  let segmentStart = 0;

  function updateSmoke(active, delta) {
    const step = Math.min(Math.max(delta, 0), 0.1);
    for (const particle of smokeParticles) {
      if (particle.age >= particle.lifetime) continue;
      particle.age += step;
      const life = Math.max(0, 1 - particle.age / particle.lifetime);
      particle.sprite.position.addScaledVector(particle.velocity, step);
      particle.velocity.y += step * 0.75;
      particle.velocity.x *= 1 - step * 0.35;
      particle.velocity.z *= 1 - step * 0.35;
      particle.sprite.material.opacity = life * 0.48;
      const size = particle.size * (1 + (1 - life) * 1.35);
      particle.sprite.scale.set(size, size, 1);
      if (life <= 0.01) particle.sprite.visible = false;
    }

    if (!active || !parent) {
      smokeTimer = 0;
      return;
    }

    smokeTimer += step;
    while (smokeTimer >= SMOKE_INTERVAL) {
      smokeTimer -= SMOKE_INTERVAL;
      for (let side = 0; side < 2; side += 1) {
        const particle = smokeParticles[smokeCursor];
        smokeCursor = (smokeCursor + 1) % smokeParticles.length;
        const local = particle.sprite.position;
        smokeWorldPosition.set(side === 0 ? -0.68 : 0.68, -0.48, -1.0);
        car.localToWorld(smokeWorldPosition);
        smokeLocalPosition.copy(smokeWorldPosition);
        parent.worldToLocal(smokeLocalPosition);
        local.copy(smokeLocalPosition);
        particle.velocity.set((Math.random() - 0.5) * 0.7, 0.45 + Math.random() * 0.55, (Math.random() - 0.5) * 0.7);
        particle.age = 0;
        particle.lifetime = SMOKE_LIFETIME * (0.8 + Math.random() * 0.4);
        particle.size = 0.35 + Math.random() * 0.25;
        particle.sprite.material.opacity = 0.48;
        particle.sprite.scale.set(particle.size, particle.size, 1);
        particle.sprite.visible = true;
      }
    }
  }

  function update(active, delta = 1 / 60) {
    updateSmoke(active, delta);
    if (!active || !parent) {
      previous[0] = null;
      previous[1] = null;
      return;
    }

    for (let side = 0; side < 2; side += 1) {
      worldPoint.set(side === 0 ? -0.68 : 0.68, -0.56, -1.0);
      car.localToWorld(worldPoint);
      if (ground) {
        groundOrigin.set(worldPoint.x, worldPoint.y + 2, worldPoint.z);
        groundRaycaster.set(groundOrigin, groundDirection);
        groundRaycaster.far = 5;
        const groundHit = groundRaycaster.intersectObject(ground, true)[0];
        if (groundHit) worldPoint.y = groundHit.point.y + 0.045;
      } else {
        worldPoint.y += 0.12;
      }
      parent.worldToLocal(worldPoint);
      const last = previous[side];
      if (last && last.distanceToSquared(worldPoint) > 0.0144) {
        const writeSegment = segmentCount < MAX_SEGMENTS
          ? (segmentStart + segmentCount) % MAX_SEGMENTS
          : segmentStart;
        if (segmentCount >= MAX_SEGMENTS) segmentStart = (segmentStart + 1) % MAX_SEGMENTS;
        else segmentCount += 1;
        sidePoint[side].copy(worldPoint).sub(last).setY(0).normalize();
        const halfWidth = MARK_WIDTH * 0.5;
        const offsetX = -sidePoint[side].z * halfWidth;
        const offsetZ = sidePoint[side].x * halfWidth;
        const base = writeSegment * 4;
        const coordinates = [
          last.x + offsetX, last.y, last.z + offsetZ,
          last.x - offsetX, last.y, last.z - offsetZ,
          worldPoint.x - offsetX, worldPoint.y, worldPoint.z - offsetZ,
          worldPoint.x + offsetX, worldPoint.y, worldPoint.z + offsetZ,
        ];
        positions.set(coordinates, base * 3);
        const indexOffset = writeSegment * 6;
        indices.set([
          base, base + 1, base + 2,
          base, base + 2, base + 3,
        ], indexOffset);
      }
      previous[side] = worldPoint.clone();
    }

    geometry.attributes.position.needsUpdate = true;
    geometry.index.needsUpdate = true;
    geometry.setDrawRange(0, segmentCount * 6);
  }

  function dispose() {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
    for (const particle of smokeParticles) {
      particle.sprite.removeFromParent();
      particle.sprite.material.dispose();
    }
    smokeTexture.dispose();
  }

  return { update, dispose };
}
