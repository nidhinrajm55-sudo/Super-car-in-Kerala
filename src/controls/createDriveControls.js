import * as THREE from "three/webgpu";
import { createTireMarks } from "./createTireMarks.js";

export const GEARS = ["R", "N", "1", "2", "3", "4"];

/* ------------------------------------------------------------------ */
/* TUNING — every number that shapes how the car drives is here.       */
/* Change these live from the console: window.__car.tuning.tire.grip   */
/* ------------------------------------------------------------------ */
const VEHICLE = {
  mass: 1480,
  wheelRadius: 0.34,
  wheelBase: 2.75,
  track: 1.62,
  cgHeight: 0.48,
  cgToFront: 1.595,          // mid-engine: 42 % front / 58 % rear weight
  yawInertia: 2000,          // kg·m² — lower = more agile
  finalDrive: 3.42,
  drivetrainEfficiency: 0.91,
  redline: 8200,
  idleRpm: 950,
  peakTorque: 720,           // N·m
  dragCoefficient: 0.29,
  frontalArea: 2.05,
  rollingResistance: 0.015,
  downforceCoefficient: 0.42,
  downforceFrontShare: 0.40,
  maxSpeed: 83.33,           // m/s speed limiter (300 km/h)
};

const TIRE = {
  grip: 1.30,                // peak friction coefficient (dry sport tyre). Rainy alley? try 1.05
  loadSensitivity: 0.10,     // more load -> slightly less grip per newton
  frontStiffness: 14,        // Pacejka B — higher = sharper, peaks at a smaller slip angle
  rearStiffness: 13,
  shape: 1.45,               // Pacejka C
  curvature: 0.2,            // Pacejka E — how gently grip falls after the peak
  relaxationLength: 0.35,    // m — tyres need to roll this far to build side force
  slidingGrip: 0.88,         // grip kept while wheels are spinning or locked
};

const BRAKES = {
  maxForce: 19500,           // N total (≈1.3 g)
  frontBias: 0.62,
  absSlip: 0.94,             // ABS holds each axle at this fraction of its grip limit
  handbrakeGrip: 0.85,       // fraction of rear grip the handbrake uses up
  heatPerJoule: 0.0000036,   // °C per joule of braking work
  cooling: 0.012,            // 1/s, scales with speed
  fadeStart: 450,            // °C where brakes start to fade
  fadeRange: 450,
};

const STEER = {
  lockLow: 0.50,             // rad of wheel angle at standstill
  lockHigh: 0.055,           // rad at very high speed
  fadeSpeed: 24,             // m/s where the lock has roughly halved
  rate: 3.8,                 // rad/s how fast the wheels move
};

const ASSIST = {
  traction: 0.40,            // 0 = off, 1 = strong traction control
  stability: 0.65,           // 0 = off, 1 = strong auto counter-steer
  abs: true,
  autoGearbox: false,
};

const BODY = {
  rollPerAccel: 0.0035,      // rad of body roll per m/s² of cornering
  pitchPerAccel: 0.0028,     // rad of pitch per m/s² of accel/brake
  springFreq: 8.2,           // rad/s body spring
  damping: 0.88,             // damping ratio
};

const GEARS_AUTO = {
  upshiftRpm: 7650,
  upshiftLiftRpm: 5600,
  downshiftRpm: 2900,
  kickdownRpm: 4300,
  minDwell: 0.55,            // s between automatic shifts
  manualHold: 5,             // s automatic stays off after you shift yourself
};

export const CAR_TUNING = { VEHICLE, TIRE, BRAKES, STEER, ASSIST, BODY, GEARS_AUTO };

const TORQUE_CURVE = [
  [900, 0.50], [2000, 0.70], [3000, 0.84], [4500, 1.0],
  [6500, 0.98], [7600, 0.88], [8200, 0.72],
];
const GEAR_RATIOS = [-3.1, 0, 3.15, 2.12, 1.46, 1.02];
const GEAR_SPEED_LIMITS = [
  18,
  VEHICLE.maxSpeed,
  27,
  40,
  58,
  VEHICLE.maxSpeed,
];
const GEAR_SHIFT_TIME = 0.14;
const REVERSE_SHIFT_SPEED = 0.65;
const REVERSE_COMPLETE_SPEED = 0.9;
const AIR_DENSITY = 1.225;
const GRAVITY = 9.81;
const FIXED_STEP = 1 / 120;
const MAX_SUBSTEPS = 8;
const MIN_SLIP_SPEED = 4;
// Positive input is left (A / ←); negative input is right (D / →).
const STEER_SIGN = 1;

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _hitNormal = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _cameraLookOffset = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const moveToward = (current, target, maxDelta) =>
  current < target
    ? Math.min(current + maxDelta, target)
    : Math.max(current - maxDelta, target);

const lerp = (a, b, t) => a + (b - a) * t;
const smoothFactor = (rate, dt) => 1 - Math.exp(-rate * dt);
const sign = (v) => (v < 0 ? -1 : 1);

function sampleCurve(curve, x) {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i += 1) {
    if (x <= curve[i][0]) {
      const [x0, y0] = curve[i - 1];
      const [x1, y1] = curve[i];
      return lerp(y0, y1, (x - x0) / (x1 - x0));
    }
  }
  return curve[curve.length - 1][1];
}

/** Pacejka "magic formula" shape, output in -1..1 (multiply by the grip limit). */
function magic(alpha, B, C, E) {
  const x = B * alpha;
  return Math.sin(C * Math.atan(x - E * (x - Math.atan(x))));
}

/** Damped spring for body motion (pitch, roll). */
function stepSpring(state, target, dt) {
  const w = BODY.springFreq;
  const accel = (target - state.pos) * w * w - state.vel * 2 * BODY.damping * w;
  state.vel += accel * dt;
  state.pos += state.vel * dt;
}

/**
 * Supercar controller.
 *
 * Physics (120 Hz fixed step):
 *  - dynamic bicycle model: forward speed, sideways speed and yaw rate, with
 *    per-axle tyres (Pacejka curve, friction ellipse, slip-angle relaxation)
 *  - weight transfer from acceleration and braking changes each axle's grip
 *  - aero: drag and speed² downforce
 *  - rear-wheel drive with a torque curve, rev limiter, dual-clutch shifting
 *    (automatic by default, Q/E take over for a few seconds), traction control
 *  - brakes with ABS, bias, heat and fade; handbrake locks the rear
 *  - body pitch and roll on damped springs, driven by real accelerations
 */
export function createDriveControls({
  car,
  carCollider = null,
  camera,
  colliders = [],
  boundsCollider = null,
  ground = null,
  roadMeshes = [],
  fallbackGroundY = null,
  baseFov = 65,
  getEngineAudio = () => null,
}) {
  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const tireMarks = createTireMarks({ car, ground });
  car.rotation.order = "YXZ"; // yaw first, then pitch/roll in the car's own frame

  // Realistic dual headlights & rear brake/reverse lights attached to car body.
  const headlightLeft = new THREE.SpotLight(0xfff1d6, 26, 68, Math.PI * 0.23, 0.45, 1.35);
  headlightLeft.position.set(-0.68, 0.58, 1.95);
  headlightLeft.target.position.set(-0.9, -0.35, 22);
  headlightLeft.castShadow = false;
  car.add(headlightLeft);
  car.add(headlightLeft.target);

  const headlightRight = new THREE.SpotLight(0xfff1d6, 26, 68, Math.PI * 0.23, 0.45, 1.35);
  headlightRight.position.set(0.68, 0.58, 1.95);
  headlightRight.target.position.set(0.9, -0.35, 22);
  headlightRight.castShadow = false;
  car.add(headlightRight);
  car.add(headlightRight.target);

  const tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e });
  const tailGeo = new THREE.BoxGeometry(0.28, 0.08, 0.04);
  const tailLeft = new THREE.Mesh(tailGeo, tailLightMat);
  tailLeft.position.set(-0.68, 0.64, -2.02);
  const tailRight = new THREE.Mesh(tailGeo, tailLightMat);
  tailRight.position.set(0.68, 0.64, -2.02);
  car.add(tailLeft, tailRight);

  const brakeGlow = new THREE.PointLight(0xff1e1e, 0.8, 7, 1.8);
  brakeGlow.position.set(0, 0.65, -2.2);
  car.add(brakeGlow);

  const worldColliders = [];
  if (boundsCollider) worldColliders.push(boundsCollider);
  for (const collider of colliders) {
    if (collider && collider !== carCollider && collider !== boundsCollider) {
      worldColliders.push(collider);
    }
  }

  const L = VEHICLE.wheelBase;
  const A = VEHICLE.cgToFront;         // CG to front axle
  const B_ = L - A;                    // CG to rear axle
  const staticFront = VEHICLE.mass * GRAVITY * B_ / L;
  const staticRear = VEHICLE.mass * GRAVITY * A / L;

  let active = false;
  let engineRunning = false;
  let gearIndex = 2;
  let requestedGear = gearIndex;
  let shiftTimer = 0;
  let accumulator = 0;
  let speed = 0;            // forward speed, m/s (negative = reversing)
  let reverseKeyHeld = false;
  let lateralSpeed = 0;     // sideways speed, m/s
  let yawRate = 0;
  let heading = car.rotation.y;
  let currentFov = baseFov;
  let wheelAngleDeg = 0;
  let steerAngle = 0;
  let isBraking = false;
  let handbrake = false;
  let driftActive = false;
  let throttleAmount = 0;
  let rpm = VEHICLE.idleRpm;
  let rpmNorm = 0.12;
  let impactAmount = 0;
  let lastImpactImpulse = 0;
  let collisionCooldown = 0;
  let damage = createDamageState();

  // pedals, drivetrain and tyre state
  let throttlePos = 0;
  let brakePos = 0;
  let handbrakePos = 0;
  let limiterCut = false;
  let manualHold = 0;
  let sinceShift = 1;
  let alphaFront = 0;        // relaxed slip angles (rad)
  let alphaRear = 0;
  let wheelspin = 0;         // 0..1
  let frontSlide = 0;        // 0..1 how far past peak grip
  let rearSlide = 0;
  let absActive = false;
  let tcActive = false;
  let brakeTemp = 80;
  let accelLong = 0;         // m/s², +forward
  let accelLat = 0;          // m/s², +toward the car's +X side
  let slipAmount = 0;
  const bodyPitch = { pos: 0, vel: 0 };
  const bodyRoll = { pos: 0, vel: 0 };
  let lastHitNormal = null;
  let shake = 0;

  const camPosSmooth = new THREE.Vector3();
  const camLookSmooth = new THREE.Vector3();
  let camAimYaw = 0;
  let camAimPitch = 0;
  let camSwing = 0;
  let cameraTime = 0;
  let camInitialized = false;

  function createDamageState() {
    return {
      body: 100,
      glass: 100,
      lights: 100,
      suspension: 100,
      drivetrain: 100,
      engine: 100,
    };
  }

  function setGear(nextIdx, fromAuto = false) {
    const target = clamp(nextIdx, 0, GEARS.length - 1);
    if (target === gearIndex || shiftTimer > 0) return;
    if (target >= 2 && speed > GEAR_SPEED_LIMITS[target] + 0.5) return;
    if (!fromAuto) manualHold = GEARS_AUTO.manualHold;
    requestedGear = target;
    shiftTimer = GEAR_SHIFT_TIME;
    sinceShift = 0;
  }

  function startEngine() {
    if (gearIndex === 1) {
      gearIndex = 2;
    }
    requestedGear = gearIndex;
    shiftTimer = 0;
    if (damage.engine <= 0) {
      engineRunning = false;
      return false;
    }
    engineRunning = true;
    rpm = VEHICLE.idleRpm;
    const audio = getEngineAudio?.();
    const playResult = audio?.play?.();
    playResult?.catch?.(() => {});
    return true;
  }

  function stopEngine() {
    engineRunning = false;
    throttlePos = 0;
    rpm = VEHICLE.idleRpm;
    const audio = getEngineAudio?.();
    audio?.pause?.();
    audio?.setTireSlip?.(0, 0);
  }

  function shiftUp() {
    if (gearIndex === 1) {
      setGear(2);
    } else if (gearIndex < GEARS.length - 1) {
      setGear(gearIndex + 1);
    }
  }

  function shiftDown() {
    setGear(gearIndex - 1);
  }

  function completeShift() {
    if (requestedGear === 0 && Math.abs(speed) > REVERSE_COMPLETE_SPEED) {
      if (speed > 0 && reverseKeyHeld) {
        shiftTimer = GEAR_SHIFT_TIME;
        return;
      }
      requestedGear = 1;
    }
    if (requestedGear > 1 && speed < -1.5) {
      requestedGear = 1;
    }
    gearIndex = requestedGear;
    shiftTimer = 0;
  }

  function syncColliderToCar() {
    if (!carCollider) return;
    car.updateWorldMatrix(true, true);
    carCollider.position.copy(car.position);
    carCollider.position.y += 1;
    carCollider.quaternion.copy(car.getWorldQuaternion(_quat));
    carCollider.updateMatrixWorld(true);
  }

  function setActive(nextActive) {
    active = nextActive;
    if (active) {
      car.traverse((obj) => {
        obj.matrixAutoUpdate = true;
      });
      heading = car.rotation.y;
      camInitialized = false;
      camAimYaw = 0;
      camAimPitch = 0;
      if (carCollider) carCollider.visible = false;
    } else {
      syncColliderToCar();
      const audio = getEngineAudio?.();
      audio?.sound?.setPlaybackRate?.(1);
      audio?.setTireSlip?.(0, 0);
    }
  }

  function probeWall(pos, dir, distance, heightOffset = 1.15) {
    _origin.set(pos.x, pos.y + heightOffset, pos.z);
    _rayDir.copy(dir).normalize();
    raycaster.set(_origin, _rayDir);
    raycaster.far = distance;

    let closest = null;
    for (const target of worldColliders) {
      const hits = raycaster.intersectObject(target, true);
      for (const hit of hits) {
        if (hit.distance < 0.05) continue;
        if (hit.face?.normal) {
          _hitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
          if (Math.abs(_hitNormal.y) > 0.55) continue;
          if (_hitNormal.dot(_rayDir) > 0) _hitNormal.negate();
        } else {
          _hitNormal.copy(_rayDir).negate();
        }
        if (!closest || hit.distance < closest.distance) {
          closest = {
            distance: hit.distance,
            point: hit.point.clone(),
            normal: _hitNormal.clone().setY(0).normalize(),
            object: hit.object,
          };
        }
      }
    }
    return closest;
  }

  /** Pushes the car out of walls. Returns the strongest wall normal it hit (or null). */
  function resolveWallCollisions(moveDir) {
    const diagonalLeft = _forward.clone().addScaledVector(_right, -0.55).normalize();
    const diagonalRight = _forward.clone().addScaledVector(_right, 0.55).normalize();
    const probes = [
      { dir: _forward, limit: 2.25 },
      { dir: _forward.clone().negate(), limit: 2.25 },
      { dir: _right.clone().negate(), limit: 1.1 },
      { dir: _right, limit: 1.1 },
      { dir: diagonalLeft, limit: 2.0 },
      { dir: diagonalRight, limit: 2.0 },
    ];
    let strongest = null;
    for (const height of [0.85, 1.45]) {
      for (const probe of probes) {
        const hit = probeWall(car.position, probe.dir, probe.limit, height);
        if (!hit || hit.distance >= probe.limit) continue;
        car.position.addScaledVector(hit.normal, probe.limit - hit.distance);
        const closing = moveDir ? -hit.normal.dot(moveDir) : 0;
        if (closing > 0.25 && (!strongest || closing > strongest.closing)) {
          strongest = { closing, normal: hit.normal.clone(), point: hit.point.clone() };
        }
      }
    }
    return strongest;
  }

  function probeGroundY(pos) {
    _origin.set(pos.x, Math.max(pos.y + 3, 12), pos.z);
    raycaster.set(_origin, _rayDir.set(0, -1, 0));
    raycaster.far = 64;

    let highestRoad = -Infinity;
    for (const roadMesh of roadMeshes) {
      const hit = raycaster.intersectObject(roadMesh, true)[0];
      if (hit && hit.point.y > highestRoad) highestRoad = hit.point.y;
    }
    if (highestRoad > -Infinity) return highestRoad;

    if (ground) {
      const hit = raycaster.intersectObject(ground, true)[0];
      if (hit) return hit.point.y;
    }

    if (Number.isFinite(fallbackGroundY)) return fallbackGroundY;
    if (highestRoad > -Infinity) return highestRoad;
    if (Number.isFinite(fallbackGroundY)) return fallbackGroundY;
    return pos.y;
  }

  function registerImpact(impulse, point, normal) {
    if (collisionCooldown > 0) return;
    collisionCooldown = 0.12;
    const severity = clamp(impulse / 42000, 0, 1);
    impactAmount = Math.max(impactAmount, severity);
    shake = Math.max(shake, severity);
    lastImpactImpulse = impulse;
    damage.body = clamp(damage.body - severity * 35, 0, 100);
    damage.glass = clamp(damage.glass - severity * 18, 0, 100);
    damage.lights = clamp(damage.lights - severity * 28, 0, 100);
    damage.suspension = clamp(damage.suspension - severity * 24, 0, 100);
    damage.drivetrain = clamp(damage.drivetrain - severity * 10, 0, 100);
    damage.engine = clamp(damage.engine - severity * 7, 0, 100);
    car.userData.damage = { ...damage, point: point.toArray(), normal: normal.toArray() };
  }

  /* ---------------- engine, gearbox ---------------- */

  function engineTorqueAt(rpmValue) {
    return VEHICLE.peakTorque * sampleCurve(TORQUE_CURVE, rpmValue);
  }

  function engineBrakeTorqueAt(rpmValue) {
    return 55 + rpmValue * 0.026; // pumping + friction losses, N·m
  }

  function updateRpm(dt, tcCut) {
    const ratio = Math.abs(GEAR_RATIOS[gearIndex] * VEHICLE.finalDrive);
    const engaged = engineRunning && gearIndex !== 1 && shiftTimer <= 0 && ratio > 0;
    let target;
    if (!engineRunning) {
      target = VEHICLE.idleRpm;
    } else if (gearIndex === 0) {
      target = VEHICLE.idleRpm + throttlePos * 3600;
    } else if (gearIndex === 1 || ratio === 0) {
      target = VEHICLE.idleRpm + throttlePos * 5200; // revving in neutral
    } else {
      const wheelRpm = Math.abs(speed) / (2 * Math.PI * VEHICLE.wheelRadius) * 60;
      target = wheelRpm * ratio;
      // clutch slip on launch: the engine can't fall below a launch rpm
      if (engaged) target = Math.max(target, throttlePos > 0.15 ? 2900 + throttlePos * 1200 : VEHICLE.idleRpm);
      target += wheelspin * 2600; // spinning tyres let the engine run away
    }
    target = clamp(target, VEHICLE.idleRpm, VEHICLE.redline + 150);
    const rate = rpm < target ? 11000 : 8000;
    rpm = moveToward(rpm, target, rate * dt);
    limiterCut = limiterCut ? rpm > VEHICLE.redline - 250 : rpm >= VEHICLE.redline;
    rpmNorm = clamp((rpm - VEHICLE.idleRpm) / (VEHICLE.redline - VEHICLE.idleRpm), 0, 1);
  }

  function runGearLogic(dt, throttleKey, reverseKey) {
    sinceShift += dt;
    manualHold = Math.max(0, manualHold - dt);

    // Reverse selection stays automatic for the S driving control; forward gears remain manual.
    if (shiftTimer <= 0 && gearIndex >= 1 && reverseKey && Math.abs(speed) <= REVERSE_SHIFT_SPEED) {
      setGear(0, true);
    }

    if (!ASSIST.autoGearbox || manualHold > 0 || shiftTimer > 0 || gearIndex < 2) return;
    if (sinceShift < GEARS_AUTO.minDwell) return;
    const g = GEAR_RATIOS;
    if (throttlePos > 0.5 ? rpm > GEARS_AUTO.upshiftRpm : rpm > GEARS_AUTO.upshiftLiftRpm && throttlePos < 0.15 && brakePos < 0.1) {
      if (gearIndex < GEARS.length - 1) setGear(gearIndex + 1, true);
    } else if (gearIndex > 2) {
      const projected = rpm * g[gearIndex - 1] / g[gearIndex];
      const kickdown = throttlePos > 0.85 && rpm < GEARS_AUTO.kickdownRpm && projected < VEHICLE.redline - 700;
      const lugging = rpm < GEARS_AUTO.downshiftRpm && projected < VEHICLE.redline - 900;
      const engineBraking = brakePos > 0.3 && rpm < 3600 && projected < VEHICLE.redline - 600;
      if (kickdown || lugging || engineBraking) setGear(gearIndex - 1, true);
    }
  }

  /* ---------------- one physics step ---------------- */

  function simulateStep(dt, input) {
    const steeringIn = clamp(input?.steering ?? 0, -1, 1);
    const brakeKey = Boolean(input?.brake);
    const reverseKey = Boolean(input?.reverse);
    const throttleKey = clamp(Number(input?.throttle ?? 0), 0, 1);
    reverseKeyHeld = reverseKey;
    handbrake = Boolean(input?.handbrake || input?.drift);
    if (
      !engineRunning &&
      damage.engine > 0 &&
      (throttleKey > 0.05 || reverseKey || (gearIndex === 0 && brakeKey))
    ) {
      startEngine();
    }
    collisionCooldown = Math.max(0, collisionCooldown - dt);
    impactAmount = Math.max(0, impactAmount - dt * 1.8);
    shake = Math.max(0, shake - dt * 2.2);

    if (shiftTimer > 0) {
      shiftTimer = Math.max(0, shiftTimer - dt);
      if (shiftTimer === 0) completeShift();
    }
    runGearLogic(dt, throttleKey, reverseKey);

    const reversing = gearIndex === 0;
    const throttleCmd = reversing ? (reverseKey ? 1 : 0) : throttleKey;
    const brakeCmd = reversing
      ? (brakeKey ? 1 : 0)
      : (brakeKey || (reverseKey && Math.abs(speed) > REVERSE_SHIFT_SPEED) ? 1 : 0);
    const launchThrottle = engineRunning && gearIndex === 2 && throttleKey > 0.02;

    // pedals have travel — keyboard presses ramp instead of snapping
    throttlePos = moveToward(throttlePos, throttleCmd, (throttleCmd > throttlePos ? 6.2 : 10.5) * dt);
    brakePos = moveToward(brakePos, brakeCmd, (brakeCmd > brakePos ? 7.5 : 11) * dt);
    handbrakePos = moveToward(handbrakePos, handbrake ? 1 : 0, 14 * dt);
    isBraking = brakePos > 0.08;
    throttleAmount = throttlePos;

    const speedMag = Math.abs(speed);
    const v2 = speed * speed;

    /* steering: lock shrinks with speed, plus auto counter-steer when the tail steps out */
    const lock = Math.max(STEER.lockHigh, STEER.lockLow / (1 + Math.pow(speedMag / STEER.fadeSpeed, 1.35)));
    let steerTarget = STEER_SIGN * steeringIn * lock;
    wheelAngleDeg = -steerTarget * 57.2958;
    if (ASSIST.stability > 0 && speedMag > 7 && !handbrake) {
      const beta = Math.atan2(lateralSpeed, Math.max(speedMag, 4)) * sign(speed);
      steerTarget += clamp(beta * 1.7 * ASSIST.stability, -0.32, 0.32) * (reversing ? 0 : 1);
    }
    steerAngle = moveToward(steerAngle, steerTarget, STEER.rate * dt);

    /* weight on each axle: static + aero + transfer from the last acceleration */
    const downforce = 0.5 * AIR_DENSITY * VEHICLE.downforceCoefficient * VEHICLE.frontalArea * v2;
    const transfer = VEHICLE.mass * accelLong * VEHICLE.cgHeight / L;
    const loadFront = Math.max(400, staticFront - transfer + downforce * VEHICLE.downforceFrontShare);
    const loadRear = Math.max(400, staticRear + transfer + downforce * (1 - VEHICLE.downforceFrontShare));
    const latTransfer = clamp(Math.abs(accelLat) * VEHICLE.cgHeight / (GRAVITY * VEHICLE.track), 0, 0.6);
    const baseGrip = TIRE.grip * (1 - 0.28 * latTransfer * latTransfer) * (0.88 + 0.12 * damage.suspension / 100);
    const muFront = baseGrip * Math.pow(loadFront / staticFront, -TIRE.loadSensitivity);
    const muRear = baseGrip * Math.pow(loadRear / staticRear, -TIRE.loadSensitivity);
    const limitFront = muFront * loadFront;
    const limitRear = muRear * loadRear;

    /* drivetrain force at the rear axle */
    const ratio = GEAR_RATIOS[gearIndex] * VEHICLE.finalDrive;
    const engaged = engineRunning && gearIndex !== 1 && shiftTimer <= 0;
    let tcCut = 1;
    if (ASSIST.traction > 0 && wheelspin > 0.08) {
      tcCut = 1 - clamp(wheelspin * 2.2, 0, 0.85) * ASSIST.traction;
    }
    if (ASSIST.stability > 0 && !handbrake && speedMag > 4) {
      // tail stepping out: ease the throttle so the car can be caught
      const sideslip = Math.abs(Math.atan2(lateralSpeed, speedMag));
      tcCut *= 1 - clamp((sideslip - 0.12) / 0.25, 0, 0.75) * ASSIST.stability;
    }
    tcActive = tcCut < 0.97;
    const torqueNow = engineRunning && limiterCut ? 0 : engineRunning ? engineTorqueAt(Math.max(rpm, 2000)) * (0.55 + damage.engine / 220) : 0;
    let driveForce = 0;
    if (engaged) {
      const gearLimit = GEAR_SPEED_LIMITS[gearIndex] ?? VEHICLE.maxSpeed;
      const speedRoom = Math.max(0, gearLimit - Math.abs(speed));
      const speedLimiter = speedRoom < 1.5 ? clamp(speedRoom / 1.5, 0, 1) : 1;
      const launchAssist = launchThrottle && speedMag < 1.2 ? 1.18 : 1;
      const availableTorque = Math.max(torqueNow, engineRunning && launchThrottle ? 180 : 0);
      const wheelTorque = (throttlePos * tcCut * availableTorque * speedLimiter * launchAssist - Math.max(0, 1 - throttlePos * 5) * engineBrakeTorqueAt(rpm)) * ratio;
      driveForce = wheelTorque * VEHICLE.drivetrainEfficiency / VEHICLE.wheelRadius;
      // keep the sign consistent with the gear when coasting to a stop
      if (throttlePos < 0.02 && Math.abs(speed) < 1.2) driveForce *= Math.abs(speed) / 1.2;
    }

    /* brakes */
    brakeTemp = Math.max(60, brakeTemp - (brakeTemp - 60) * (0.02 + speedMag * BRAKES.cooling * 0.1) * dt);
    const fade = 1 - 0.5 * clamp((brakeTemp - BRAKES.fadeStart) / BRAKES.fadeRange, 0, 1);
    const brakeDir = -sign(speed);
    const brakeDemand = brakePos * BRAKES.maxForce * fade * (speedMag > 0.2 ? 1 : speedMag / 0.2);
    let brakeFront = brakeDemand * BRAKES.frontBias;
    let brakeRear = brakeDemand * (1 - BRAKES.frontBias);
    absActive = false;
    if (ASSIST.abs) {
      const capF = limitFront * BRAKES.absSlip;
      const capR = limitRear * BRAKES.absSlip;
      if (brakeFront > capF) { brakeFront = capF; absActive = true; }
      if (brakeRear > capR) { brakeRear = capR; absActive = true; }
    } else {
      // no ABS: over-braking locks the wheel and it slides with less grip
      if (brakeFront > limitFront) brakeFront = limitFront * TIRE.slidingGrip;
      if (brakeRear > limitRear) brakeRear = limitRear * TIRE.slidingGrip;
    }
    brakeTemp += (brakeFront + brakeRear) * speedMag * dt * BRAKES.heatPerJoule * 100;

    /* longitudinal force at each axle (body frame, +forward) */
    let fxFront = brakeDir * brakeFront;
    let fxRear = driveForce + brakeDir * brakeRear;
    const hb = handbrakePos * limitRear * BRAKES.handbrakeGrip;
    fxRear += brakeDir * hb;

    // traction limit: past it the rear tyres spin and grip less
    const rearReq = Math.abs(fxRear);
    const spinning = rearReq > limitRear * 0.985;
    if (spinning) {
      fxRear = sign(fxRear) * limitRear * (driveForce !== 0 && Math.sign(driveForce) === Math.sign(fxRear) ? TIRE.slidingGrip + 0.1 : 0.985);
    }
    const spinTarget = clamp((Math.abs(driveForce) * Math.max(throttlePos * tcCut, 0.0001) / Math.max(throttlePos, 0.0001) - limitRear * 0.95) / (limitRear * 0.5), 0, 1);
    wheelspin += (clamp(spinTarget * (throttlePos > 0.05 ? 1 : 0), 0, 1) - wheelspin) * Math.min(1, dt * 14);
    if (Math.abs(fxFront) > limitFront * 0.985) fxFront = sign(fxFront) * limitFront * 0.985;

    /* lateral tyre forces: slip angles with relaxation, Pacejka curve, friction ellipse */
    const vFront = lateralSpeed + A * yawRate;
    const vRear = lateralSpeed - B_ * yawRate;
    const cosD = Math.cos(steerAngle);
    const sinD = Math.sin(steerAngle);
    const longFront = speed * cosD + vFront * sinD;
    const latFront = -speed * sinD + vFront * cosD;
    const slipDenom = Math.max(Math.abs(longFront), MIN_SLIP_SPEED);
    const rawFront = Math.atan2(latFront, slipDenom);
    const rawRear = Math.atan2(vRear, Math.max(speedMag, MIN_SLIP_SPEED));
    const relax = 1 - Math.exp(-Math.max(speedMag, 3) * dt / TIRE.relaxationLength);
    alphaFront += (rawFront - alphaFront) * relax;
    alphaRear += (rawRear - alphaRear) * relax;

    const ellipse = (fx, limit) => {
      const used = clamp(Math.abs(fx) / limit, 0, 1);
      return limit * Math.max(0.12, Math.sqrt(1 - used * used));
    };
    const capFront = ellipse(fxFront, limitFront);
    const capRear = ellipse(fxRear, limitRear);
    const shapeF = magic(alphaFront, TIRE.frontStiffness, TIRE.shape, TIRE.curvature);
    const shapeR = magic(alphaRear, TIRE.rearStiffness, TIRE.shape, TIRE.curvature);
    const lowSpeed = clamp(speedMag / 2.2, 0, 1);
    const fyFrontWheel = -capFront * shapeF * lowSpeed;
    const fyRearBody = -capRear * shapeR * lowSpeed;
    frontSlide = clamp((Math.abs(alphaFront) - 0.14) / 0.18, 0, 1);
    rearSlide = clamp((Math.abs(alphaRear) - 0.14) / 0.18, 0, 1);

    // rotate the front tyre force back into the body frame
    const fxFrontBody = fxFront * cosD - fyFrontWheel * sinD;
    const fyFrontBody = fxFront * sinD + fyFrontWheel * cosD;

    /* resistances */
    const drag = 0.5 * AIR_DENSITY * VEHICLE.dragCoefficient * VEHICLE.frontalArea * v2 * sign(speed);
    const rolling = VEHICLE.mass * GRAVITY * VEHICLE.rollingResistance * clamp(speed, -1, 1);

    const fxTotal = fxFrontBody + fxRear - drag - rolling;
    const fyTotal = fyFrontBody + fyRearBody;
    const yawMoment = A * fyFrontBody - B_ * fyRearBody;

    accelLong += ((fxTotal / VEHICLE.mass) - accelLong) * Math.min(1, dt * 18);
    accelLat += ((fyTotal / VEHICLE.mass) - accelLat) * Math.min(1, dt * 18);

    speed += (fxTotal / VEHICLE.mass + yawRate * lateralSpeed) * dt;
    lateralSpeed += (fyTotal / VEHICLE.mass - yawRate * speed) * dt;
    yawRate += (yawMoment / VEHICLE.yawInertia) * dt;

    // below walking-pace the tyre model has nothing to grip on, so blend in simple steering geometry
    if (speedMag < 3.5) {
      const k = 1 - speedMag / 3.5;
      const kinematicYaw = speed / L * Math.tan(steerAngle);
      yawRate += (kinematicYaw - yawRate) * Math.min(1, k * dt * 12);
      lateralSpeed *= 1 - Math.min(1, k * dt * 9);
    }
    if (speedMag < 0.05 && throttlePos < 0.02 && brakePos > 0.05) speed = 0;
    if (!throttlePos && !brakePos && !handbrakePos && gearIndex <= 1) {
      speed = moveToward(speed, 0, (1.2 + speedMag * 0.03) * dt);
    }
    const currentGearLimit = gearIndex === 0
      ? -GEAR_SPEED_LIMITS[0]
      : gearIndex >= 2
        ? GEAR_SPEED_LIMITS[gearIndex]
        : VEHICLE.maxSpeed;
    if (gearIndex === 0) {
      speed = clamp(speed, currentGearLimit, 0);
    } else {
      speed = clamp(speed, -9, currentGearLimit);
    }
    if (gearIndex > 1 && speed >= currentGearLimit - 0.01 && fxTotal > 0) {
      accelLong = Math.min(accelLong, 0);
    }

    updateRpm(dt, tcCut);

    heading += yawRate * dt;
    driftActive = Math.abs(lateralSpeed) > 2.2 && speedMag > 8;
    slipAmount = clamp(
      Math.max(frontSlide * 0.8, rearSlide, wheelspin, absActive ? 0.45 : 0, handbrakePos * (speedMag > 3 ? 0.8 : 0)),
      0, 1,
    ) * clamp(speedMag / 4, 0, 1);

    /* move the car */
    _forward.set(Math.sin(heading), 0, Math.cos(heading));
    _right.set(_forward.z, 0, -_forward.x);
    const velocity = _forward.clone().multiplyScalar(speed).addScaledVector(_right, lateralSpeed);
    const stepDistance = velocity.length() * dt;
    const subSteps = Math.max(1, Math.ceil(stepDistance / 0.5));
    for (let index = 0; index < subSteps; index += 1) {
      car.position.addScaledVector(velocity, dt / subSteps);
      const hit = resolveWallCollisions(velocity.clone().normalize());
      if (hit) {
        lastHitNormal = hit.normal;
        const vWorld = _forward.clone().multiplyScalar(speed).addScaledVector(_right, lateralSpeed);
        const closing = -vWorld.dot(hit.normal);
        if (closing > 0) {
          // bounce a little, scrub the sliding part, and spin the car if it hit off-centre
          vWorld.addScaledVector(hit.normal, closing * 1.14);
          const tangent = vWorld.clone().addScaledVector(hit.normal, -vWorld.dot(hit.normal));
          vWorld.addScaledVector(tangent, -0.22);
          speed = vWorld.dot(_forward);
          lateralSpeed = vWorld.dot(_right);
          const lever = (hit.point.x - car.position.x) * hit.normal.z - (hit.point.z - car.position.z) * hit.normal.x;
          yawRate = yawRate * 0.5 + clamp(lever * closing * 0.09, -2.2, 2.2);
          registerImpact(closing * VEHICLE.mass * 0.35, hit.point, hit.normal);
        }
        break;
      }
    }

    /* ride height, pitch, roll and bumps */
    const targetGroundY = probeGroundY(car.position) - 0.07;
    const dy = targetGroundY - car.position.y;
    car.position.y += dy * Math.min(1, dt * 12);
    stepSpring(bodyPitch, -accelLong * BODY.pitchPerAccel, dt);
    stepSpring(bodyRoll, accelLat * BODY.rollPerAccel, dt);
    car.rotation.y = heading;
    car.rotation.x = bodyPitch.pos;
    car.rotation.z = bodyRoll.pos;
    car.updateMatrix();
    car.updateMatrixWorld(true);
  }

  function updateCamera(delta, input) {
    cameraTime += delta;
    const speedMag = Math.abs(speed);
    let camBack = 5.8 + Math.min(1.3, speedMag * 0.012);
    const camHeight = 2.05 - Math.min(0.25, speedMag * 0.003);
    const cameraAim = input?.cameraLook;
    camAimYaw += ((cameraAim?.yaw ?? 0) - camAimYaw) * smoothFactor(5.5, delta);
    camAimPitch += ((cameraAim?.pitch ?? 0) - camAimPitch) * smoothFactor(5.5, delta);
    // look slightly into the slide so drifts feel dramatic
    camSwing += ((-lateralSpeed * 0.05) - camSwing) * smoothFactor(3, delta);
    _lookTarget.copy(car.position).addScaledVector(_forward, 4.5).addScaledVector(_up, 1.15);
    _cameraLookOffset.copy(_right)
      .multiplyScalar(Math.sin(camAimYaw * 0.5) * 4.5 + camSwing * 3)
      .addScaledVector(_forward, (Math.cos(camAimYaw * 0.5) - 1) * 2.5)
      .addScaledVector(_up, camAimPitch * 1.1);
    _lookTarget.add(_cameraLookOffset);

    const camHit = probeWall(car.position, _forward.clone().negate(), camBack + 0.6);
    if (camHit) camBack = Math.max(2.6, camHit.distance - 0.65);
    _targetCamPos.copy(car.position).addScaledVector(_forward, -camBack).addScaledVector(_up, camHeight);
    _targetCamPos.addScaledVector(_right, camSwing * 1.2);
    if (!camInitialized) {
      camPosSmooth.copy(_targetCamPos);
      camLookSmooth.copy(_lookTarget);
      camInitialized = true;
    } else {
      camPosSmooth.lerp(_targetCamPos, smoothFactor(6.5, delta));
      camLookSmooth.lerp(_lookTarget, smoothFactor(10, delta));
    }
    camera.position.copy(camPosSmooth);
    // Low-amplitude, deterministic vibration keeps the road feel without jitter.
    const rumble = Math.min(1, speedMag / 70) * 0.006 + shake * 0.12;
    if (rumble > 0.0005) {
      const roadPhase = cameraTime * (9 + Math.min(1, speedMag / 35) * 7);
      camera.position.x += (Math.sin(roadPhase) * 0.7 + Math.sin(roadPhase * 1.73) * 0.3) * rumble;
      camera.position.y += (Math.sin(roadPhase * 1.31 + 0.8) * 0.7 + Math.sin(roadPhase * 2.17) * 0.3) * rumble * 0.55;
    }
    camera.lookAt(camLookSmooth);
    const targetFov = baseFov + Math.min(20, speedMag * 0.15) + (driftActive ? 2 : 0) - (isBraking ? 2.5 : 0) + Math.max(0, accelLong) * 0.1;
    currentFov += (targetFov - currentFov) * smoothFactor(5, delta);
    if (Math.abs(camera.fov - currentFov) > 0.05) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }
  }

  function update(delta, input) {
    if (!active) return;
    const frameDelta = Math.min(delta, 0.1);
    accumulator += frameDelta;
    let steps = 0;
    while (accumulator >= FIXED_STEP && steps < MAX_SUBSTEPS) {
      simulateStep(FIXED_STEP, input);
      accumulator -= FIXED_STEP;
      steps += 1;
    }
    if (steps === MAX_SUBSTEPS) accumulator = 0;
    const brakingNow = isBraking || handbrakePos > 0.1;
    const reversingNow = gearIndex === 0;
    tailLightMat.color.setHex(reversingNow ? 0xf5f8ff : brakingNow ? 0xff3b2f : 0x7a0b0b);
    brakeGlow.color.setHex(reversingNow ? 0xdbe8ff : 0xff1e1e);
    brakeGlow.intensity = reversingNow ? 2.4 : brakingNow ? 3.8 : 0.45;
    updateCamera(frameDelta, input);
    tireMarks.update(
      Math.abs(speed) > 3 && (driftActive || handbrakePos > 0.12 || rearSlide > 0.3),
      frameDelta,
    );
    const audio = getEngineAudio?.();
    if (engineRunning) {
      audio?.sound?.setPlaybackRate?.(0.68 + rpmNorm * 1.35);
    }
    audio?.setTireSlip?.(engineRunning ? slipAmount : 0, Math.abs(speed));
  }

  function getHudData() {
    return {
      gear: GEARS[gearIndex],
      gearIndex,
      engineRunning,
      speedKmh: Math.round(Math.abs(speed) * 3.6),
      wheelAngleDeg,
      isBraking,
      handbrake,
      driftActive,
      throttle: throttleAmount,
      rpmNorm,
      rpm: Math.round(rpm),
      heading,
      impactAmount,
      lastImpactImpulse,
      damage: { ...damage },
      topSpeedKmh: Math.round(VEHICLE.maxSpeed * 3.6),
      // extras (the HUD can use these if it wants)
      gLong: accelLong / GRAVITY,
      gLat: accelLat / GRAVITY,
      wheelspin,
      tractionControlActive: tcActive,
      absActive,
      brakeTempC: Math.round(brakeTemp),
      autoGearbox: ASSIST.autoGearbox && manualHold <= 0,
      slideAmount: slipAmount,
    };
  }

  function repair() {
    damage = createDamageState();
    stopEngine();
    impactAmount = 0;
    lastImpactImpulse = 0;
    brakeTemp = 80;
    car.userData.damage = { ...damage };
  }

  return {
    isActive: () => active,
    setActive,
    setBaseFov: (fov) => { baseFov = fov; },
    shiftUp,
    shiftDown,
    setGear,
    startEngine,
    stopEngine,
    repair,
    update,
    dispose: () => tireMarks.dispose(),
    getHudData,
    tuning: CAR_TUNING,
    // headless test hooks
    _debug: () => ({ speed, lateralSpeed, yawRate, heading, rpm, gearIndex, steerAngle, alphaFront, alphaRear, wheelspin, brakeTemp }),
  };
}
