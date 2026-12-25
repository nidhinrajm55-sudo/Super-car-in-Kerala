/**
 * Camera-based 2-hand air steering wheel + keyboard fallback.
 *
 * Gesture vocabulary (calibrated to the player's natural 9-and-3 grip):
 *   - Steer:      tilt both hands like holding a wheel (smooth + deadzone)
 *   - Shift UP:   quick right-hand fist close (paddle-shifter flick)
 *   - Shift DOWN: quick left-hand fist close
 *   - Throttle:   raise both hands above the calibrated wheel center
 *   - Look:       move the two-hand midpoint to look around
 *   - Brake:      both hands open flat ("stop palms") OR both squeezed >= 180ms
 *   - Drift:      both hands squeezed while the wheel is held turned
 *
 * Keyboard fallback is always live:
 *   A/Left: steer left | D/Right: steer right | W/Up: throttle | S: reverse
 *   Down/Space: brake | E: shift up | Q: shift down | C: recalibrate wheel
 */

const MEDIAPIPE_WASM_URL = "/libs/mediapipe";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const STEER_DEADZONE_RAD = (6 * Math.PI) / 180;
const STEER_MAX_RAD = (58 * Math.PI) / 180;
const STEER_SMOOTH = 0.22;
const SHIFT_LOCK_STEER_MS = 160;
const SHIFT_COOLDOWN_MS = 450;
const BRAKE_SQUEEZE_HOLD_MS = 180;
const DROPOUT_HOLD_MS = 300;
const CALIBRATION_DURATION_MS = 1500;
const DETECT_INTERVAL_MS = 50; // ~20 Hz to avoid fighting WebGPU
const THROTTLE_DEADZONE = 0.035;
const THROTTLE_MAX_LIFT = 0.2;
const THROTTLE_SMOOTH = 0.18;
const CAMERA_AIM_SMOOTH = 0.2;
const CAMERA_AIM_DEADZONE = 0.06;

const CURL_CLOSE_DELTA = 0.24;
const CURL_OPEN_DELTA = 0.26;
const CURL_REARM_DELTA = 0.1;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist2(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Compute palm center (mirrored X so screen-left is 0, screen-right is 1)
 * and a scale-invariant finger curl metric (higher = flatter/more open).
 */
function analyzeHand(landmarks) {
  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  const cx = 1 - (wrist.x + indexMcp.x + pinkyMcp.x) / 3;
  const cy = (wrist.y + indexMcp.y + pinkyMcp.y) / 3;
  const palmCenter = { x: (wrist.x + indexMcp.x + pinkyMcp.x) / 3, y: cy };
  const palmSize = Math.max(0.02, dist2(wrist, middleMcp));

  const tips = [8, 12, 16, 20];
  let tipDistSum = 0;
  for (const idx of tips) {
    tipDistSum += dist2(landmarks[idx], palmCenter);
  }
  const openness = tipDistSum / (tips.length * palmSize);

  return { x: cx, y: cy, openness, landmarks };
}

function isInputBlocked(target) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function createGestureInput({ onShiftUp, onShiftDown, onRecalibrate } = {}) {
  const keys = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    reverse: false,
    handbrake: false,
  };

  let cameraActive = false;
  let cameraLoading = false;
  let cameraError = null;
  let videoEl = null;
  let stream = null;
  let handLandmarker = null;
  let lastDetectTime = 0;
  let lastVideoTime = -1;

  // Calibration state
  let calibrated = false;
  let calibrating = false;
  let calibStartMs = 0;
  let calibSamples = [];
  let baselineAngle = 0;
  let baselineLeftOpen = 1.45;
  let baselineRightOpen = 1.45;
  let baselineSpan = 0.32;
  let baselineCenterX = 0.5;
  let baselineCenterY = 0.5;

  // Tracking & smoothing state
  let lastTwoHandsMs = 0;
  let smoothedSteer = 0;
  let smoothedThrottle = 0;
  let smoothedCameraYaw = 0;
  let smoothedCameraPitch = 0;
  let steerLockUntilMs = 0;
  let keySteer = 0;

  // Gesture triggers
  let rightClosedArmed = true;
  let leftClosedArmed = true;
  let lastShiftMs = 0;
  let bothClosedSinceMs = 0;
  let gestureBrake = false;
  let gestureDrift = false;
  let shiftFlash = null; // "up" | "down" | null
  let shiftFlashUntilMs = 0;

  // Live preview data for HUD
  let leftHand = null;
  let rightHand = null;
  let rawAngleDeg = 0;
  let handsCount = 0;
  let calibrationProgress = 0;

  function triggerShift(dir, now) {
    if (now - lastShiftMs < SHIFT_COOLDOWN_MS) {
      return;
    }
    lastShiftMs = now;
    steerLockUntilMs = now + SHIFT_LOCK_STEER_MS;
    shiftFlash = dir;
    shiftFlashUntilMs = now + 380;
    if (dir === "up") {
      onShiftUp?.();
    } else {
      onShiftDown?.();
    }
  }

  function startCalibration() {
    calibrated = false;
    calibrating = true;
    calibStartMs = 0;
    calibSamples = [];
    calibrationProgress = 0;
    rightClosedArmed = true;
    leftClosedArmed = true;
    bothClosedSinceMs = 0;
    gestureBrake = false;
    gestureDrift = false;
    smoothedThrottle = 0;
    smoothedCameraYaw = 0;
    smoothedCameraPitch = 0;
    onRecalibrate?.();
  }

  function onKeyDown(event) {
    if (isInputBlocked(event.target)) {
      return;
    }
    const code = event.code;
    const driveCode =
      code === "KeyA" || code === "KeyD" || code === "KeyW" ||
      code === "KeyS" || code === "ArrowLeft" || code === "ArrowRight" ||
      code === "ArrowUp" || code === "ArrowDown" || code === "Space" ||
      code === "KeyQ" || code === "KeyE" || code === "KeyC" || code === "KeyX";
    if (driveCode) event.preventDefault();
    if (code === "KeyA" || code === "ArrowLeft") keys.left = true;
    else if (code === "KeyD" || code === "ArrowRight") keys.right = true;
    else if (code === "KeyW" || code === "ArrowUp") keys.throttle = true;
    else if (code === "KeyS") {
      keys.reverse = true;
    } else if (code === "ArrowDown" || code === "Space") {
      keys.brake = true;
    } else if (code === "KeyE" && !event.repeat) {
      triggerShift("up", performance.now());
    } else if (code === "KeyQ" && !event.repeat) {
      triggerShift("down", performance.now());
    } else if (code === "KeyC" && !event.repeat) {
      startCalibration();
    } else if (code === "KeyX") {
      keys.handbrake = true;
    }
  }

  function onKeyUp(event) {
    const code = event.code;
    if (code === "KeyA" || code === "ArrowLeft") keys.left = false;
    else if (code === "KeyD" || code === "ArrowRight") keys.right = false;
    else if (code === "KeyW" || code === "ArrowUp") keys.throttle = false;
    else if (code === "KeyS") {
      keys.reverse = false;
    } else if (code === "ArrowDown" || code === "Space") {
      keys.brake = false;
    } else if (code === "KeyX") {
      keys.handbrake = false;
    }
  }

  function clearHeldKeys() {
    keys.left = false;
    keys.right = false;
    keys.throttle = false;
    keys.brake = false;
    keys.reverse = false;
    keys.handbrake = false;
  }

  function onWindowBlur() {
    clearHeldKeys();
  }

  function onVisibilityChange() {
    if (document.hidden) clearHeldKeys();
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);

  async function ensureModel() {
    if (handLandmarker) {
      return handLandmarker;
    }
    const { FilesetResolver, HandLandmarker } = await import(
      "@mediapipe/tasks-vision"
    );
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    try {
      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.45,
      });
    } catch (gpuErr) {
      console.warn(
        "[gesture] GPU delegate failed, falling back to CPU:",
        gpuErr,
      );
      handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_URL,
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.45,
      });
    }
    return handLandmarker;
  }

  async function enableCamera() {
    if (cameraActive || cameraLoading) {
      return;
    }
    cameraLoading = true;
    cameraError = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Webcam API unavailable (requires HTTPS)");
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 480 },
          height: { ideal: 360 },
        },
        audio: false,
      });

      videoEl = document.createElement("video");
      videoEl.srcObject = stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      await videoEl.play();

      cameraActive = true;
      console.info("[gesture] Camera live, loading hand model...");
      await ensureModel();
      console.info("[gesture] HandLandmarker ready.");
      startCalibration();
    } catch (err) {
      console.error("[gesture] Failed to enable camera/tracking:", err);
      cameraError = err?.message ?? "Camera unavailable";
      // Only tear down the stream if getUserMedia itself failed.
      if (!videoEl) {
        disableCamera();
      }
    } finally {
      cameraLoading = false;
    }
  }

  function disableCamera() {
    cameraActive = false;
    calibrated = false;
    calibrating = false;
    calibrationProgress = 0;
    leftHand = null;
    rightHand = null;
    handsCount = 0;
    gestureBrake = false;
    gestureDrift = false;
    smoothedThrottle = 0;
    smoothedCameraYaw = 0;
    smoothedCameraPitch = 0;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
      videoEl = null;
    }
  }

  function processHands(now) {
    if (!cameraActive || !videoEl || !handLandmarker) {
      return;
    }
    if (
      videoEl.readyState < 2 ||
      videoEl.currentTime === lastVideoTime ||
      now - lastDetectTime < DETECT_INTERVAL_MS
    ) {
      return;
    }
    lastVideoTime = videoEl.currentTime;
    lastDetectTime = now;

    let results;
    try {
      results = handLandmarker.detectForVideo(videoEl, now);
    } catch (err) {
      console.error("[gesture] detectForVideo error:", err);
      cameraError = "Hand detect error";
      return;
    }
    const detected = results?.landmarks ?? [];
    handsCount = detected.length;

    if (detected.length < 2) {
      leftHand = detected[0] ? analyzeHand(detected[0]) : null;
      rightHand = null;
      bothClosedSinceMs = 0;
      gestureBrake = false;
      if (now - lastTwoHandsMs > DROPOUT_HOLD_MS) {
        smoothedSteer *= 0.88;
        smoothedCameraYaw *= 0.8;
        smoothedCameraPitch *= 0.8;
      }
      smoothedThrottle = 0;
      return;
    }

    lastTwoHandsMs = now;
    const h0 = analyzeHand(detected[0]);
    const h1 = analyzeHand(detected[1]);
    // Sort by mirrored X so screen-left is always leftHand.
    if (h0.x <= h1.x) {
      leftHand = h0;
      rightHand = h1;
    } else {
      leftHand = h1;
      rightHand = h0;
    }

    const dx = rightHand.x - leftHand.x;
    const dy = rightHand.y - leftHand.y;
    const angle = Math.atan2(dy, dx);
    const span = Math.hypot(dx, dy);
    rawAngleDeg = (angle * 180) / Math.PI;

    // Auto-calibration phase: average natural 9-and-3 pose.
    if (calibrating) {
      if (Math.abs(rawAngleDeg) < 28 && span > 0.14) {
        if (!calibStartMs) {
          calibStartMs = now;
        }
        calibSamples.push({
          angle,
          span,
          leftOpen: leftHand.openness,
          rightOpen: rightHand.openness,
          centerX: (leftHand.x + rightHand.x) * 0.5,
          centerY: (leftHand.y + rightHand.y) * 0.5,
        });
        calibrationProgress = clamp(
          (now - calibStartMs) / CALIBRATION_DURATION_MS,
          0,
          1,
        );
        if (calibrationProgress >= 1 && calibSamples.length >= 6) {
          const n = calibSamples.length;
          baselineAngle =
            calibSamples.reduce((s, p) => s + p.angle, 0) / n;
          baselineSpan =
            calibSamples.reduce((s, p) => s + p.span, 0) / n;
          baselineLeftOpen =
            calibSamples.reduce((s, p) => s + p.leftOpen, 0) / n;
          baselineRightOpen =
            calibSamples.reduce((s, p) => s + p.rightOpen, 0) / n;
          baselineCenterX =
            calibSamples.reduce((s, p) => s + p.centerX, 0) / n;
          baselineCenterY =
            calibSamples.reduce((s, p) => s + p.centerY, 0) / n;
          smoothedThrottle = 0;
          smoothedCameraYaw = 0;
          smoothedCameraPitch = 0;
          calibrating = false;
          calibrated = true;
          calibrationProgress = 1;
        }
      } else {
        calibStartMs = 0;
        calibSamples = [];
        calibrationProgress = 0;
      }
      smoothedSteer = 0;
      return;
    }

    if (!calibrated) {
      smoothedThrottle = 0;
      smoothedCameraYaw = 0;
      smoothedCameraPitch = 0;
      return;
    }

    const centerX = (leftHand.x + rightHand.x) * 0.5;
    const centerY = (leftHand.y + rightHand.y) * 0.5;
    const aimX = clamp(
      (centerX - baselineCenterX) / 0.28,
      -1,
      1,
    );
    const aimY = clamp(
      (baselineCenterY - centerY) / 0.24,
      -1,
      1,
    );
    const aimYaw = Math.abs(aimX) > CAMERA_AIM_DEADZONE
      ? Math.sign(aimX) * ((Math.abs(aimX) - CAMERA_AIM_DEADZONE) / (1 - CAMERA_AIM_DEADZONE))
      : 0;
    const aimPitch = Math.abs(aimY) > CAMERA_AIM_DEADZONE
      ? Math.sign(aimY) * ((Math.abs(aimY) - CAMERA_AIM_DEADZONE) / (1 - CAMERA_AIM_DEADZONE))
      : 0;
    smoothedCameraYaw += (aimYaw - smoothedCameraYaw) * CAMERA_AIM_SMOOTH;
    smoothedCameraPitch += (aimPitch - smoothedCameraPitch) * CAMERA_AIM_SMOOTH;

    const lift = baselineCenterY - centerY;
    const raisedAmount = clamp(
      (lift - THROTTLE_DEADZONE) / (THROTTLE_MAX_LIFT - THROTTLE_DEADZONE),
      0,
      1,
    );

    // Steering (frozen briefly during shift pulse to prevent jerk).
    if (now >= steerLockUntilMs) {
      const rel = angle - baselineAngle;
      const absRel = Math.abs(rel);
      let targetSteer = 0;
      if (absRel > STEER_DEADZONE_RAD) {
        const mag = clamp(
          (absRel - STEER_DEADZONE_RAD) / (STEER_MAX_RAD - STEER_DEADZONE_RAD),
          0,
          1,
        );
        targetSteer = Math.sign(rel) * mag;
      }
      smoothedSteer += (targetSteer - smoothedSteer) * STEER_SMOOTH;
    }

    const leftClosed = leftHand.openness < baselineLeftOpen - CURL_CLOSE_DELTA;
    const rightClosed = rightHand.openness < baselineRightOpen - CURL_CLOSE_DELTA;
    const leftOpenFlat = leftHand.openness > baselineLeftOpen + CURL_OPEN_DELTA;
    const rightOpenFlat = rightHand.openness > baselineRightOpen + CURL_OPEN_DELTA;

    // Brake only on an intentional stop-palm pose or a held double fist.
    // A normal open steering grip must remain available for throttle.
    const stopPalmPose =
      leftOpenFlat &&
      rightOpenFlat &&
      Math.abs(rawAngleDeg) > 42;
    if (stopPalmPose) {
      gestureBrake = true;
      gestureDrift = false;
      bothClosedSinceMs = 0;
    } else if (leftClosed && rightClosed) {
      if (!bothClosedSinceMs) {
        bothClosedSinceMs = now;
      }
      gestureBrake = now - bothClosedSinceMs >= BRAKE_SQUEEZE_HOLD_MS;
      gestureDrift = !gestureBrake && Math.abs(rawAngleDeg - baselineAngle * 57.2958) > 24;
    } else {
      bothClosedSinceMs = 0;
      gestureBrake = false;
      gestureDrift = false;
    }

    const targetThrottle = gestureBrake ? 0 : raisedAmount;
    smoothedThrottle += (targetThrottle - smoothedThrottle) * THROTTLE_SMOOTH;
    if (gestureBrake) {
      smoothedThrottle = 0;
    }

    // Only allow single-hand gear shifts when NOT braking with both hands.
    if (!gestureBrake) {
      if (rightClosed && !leftClosed && rightClosedArmed) {
        rightClosedArmed = false;
        triggerShift("up", now);
      } else if (rightHand.openness > baselineRightOpen - CURL_REARM_DELTA) {
        rightClosedArmed = true;
      }

      if (leftClosed && !rightClosed && leftClosedArmed) {
        leftClosedArmed = false;
        triggerShift("down", now);
      } else if (leftHand.openness > baselineLeftOpen - CURL_REARM_DELTA) {
        leftClosedArmed = true;
      }
    }
  }

  function update(delta) {
    const now = performance.now();
    processHands(now);

    const keyTarget = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const blend = Math.min(1, delta * 9);
    keySteer += (keyTarget - keySteer) * blend;

    if (shiftFlash && now > shiftFlashUntilMs) {
      shiftFlash = null;
    }
  }

  function getState() {
    const usingKeys = keys.left || keys.right;
    const steering = usingKeys
      ? keySteer
      : cameraActive && calibrated
        ? smoothedSteer
        : keySteer;
    const brake = keys.brake || gestureBrake;
    const handbrake = keys.handbrake || gestureDrift;
    const throttle = keys.throttle
      ? 1
      : cameraActive && calibrated && handsCount >= 2 && !brake
        ? smoothedThrottle
        : 0;

    return {
      steering,
      brake,
      reverse: keys.reverse,
      handbrake,
      drift: handbrake && !brake,
      inputConfidence: cameraActive && calibrated ? Math.min(1, handsCount / 2) : 0,
      throttle,
      cameraLook: {
        yaw: cameraActive && calibrated && handsCount >= 2 ? smoothedCameraYaw : 0,
        pitch: cameraActive && calibrated && handsCount >= 2 ? smoothedCameraPitch : 0,
      },
      cameraLookActive: cameraActive && calibrated && handsCount >= 2,
      throttleActive: throttle > 0.05,
      cameraActive,
      cameraLoading,
      cameraError,
      calibrated,
      calibrating,
      calibrationProgress,
      handsCount,
      leftHand,
      rightHand,
      baselineSpan,
      rawAngleDeg,
      shiftFlash,
      videoEl,
    };
  }

  function destroy() {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    clearHeldKeys();
    disableCamera();
    handLandmarker?.close?.();
    handLandmarker = null;
  }

  return {
    update,
    getState,
    enableCamera,
    disableCamera,
    recalibrate: startCalibration,
    destroy,
  };
}
