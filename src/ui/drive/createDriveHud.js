import "./driveHud.css";
import { GEARS } from "../../controls/createDriveControls.js";

function mapWorldToMini(x, z, worldBounds) {
  const minX = worldBounds?.minX ?? -340;
  const maxX = worldBounds?.maxX ?? 320;
  const minZ = worldBounds?.minZ ?? -380;
  const maxZ = worldBounds?.maxZ ?? 380;
  const mx = 8 + ((x - minX) / (maxX - minX)) * 128;
  const my = 148 - ((z - minZ) / (maxZ - minZ)) * 140;
  return [mx, my];
}

/**
 * Malayalam Kerala Driving HUD:
 * - Holographic steering wheel + paddle glow + brake indicator
 * - Live district banner (കൊച്ചി / ആലപ്പുഴ / കോഴിക്കോട് / മൂന്നാർ ...)
 * - Live Kerala Highway Mini-Map
 * - Mirrored webcam PiP with palm tracking
 */
export function createDriveHud({
  gestureInput,
  driveControls,
  kerala = null,
  car = null,
  onToggleDriveMode,
}) {
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "drive-mode-toggle is-hidden";
  toggleBtn.setAttribute("data-ui-block-look", "true");
  toggleBtn.textContent = "ഡ്രൈവ് (V)";
  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    onToggleDriveMode?.();
  });
  document.body.appendChild(toggleBtn);

  // Build mini-map SVG paths from Kerala roads & towns
  const miniMapBounds = kerala?.projection?.worldBounds;
  let miniMapHtml = "";
  if (kerala) {
    const roadLines = kerala.roads
      .map((r) => {
        const [x1, y1] = mapWorldToMini(r.x1, r.z1, miniMapBounds);
        const [x2, y2] = mapWorldToMini(r.x2, r.z2, miniMapBounds);
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#ffd85e" stroke-width="2.6" stroke-linecap="round" opacity="0.82" />`;
      })
      .join("");
    const townDots = kerala.towns
      .map((t) => {
        const [tx, ty] = mapWorldToMini(t.x, t.z, miniMapBounds);
        return `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="2.8" fill="#ffffff" />`;
      })
      .join("");
    miniMapHtml = `
      <div class="drive-hud__location">
        <div class="drive-hud__location-ml">കൊച്ചി • കേരളം</div>
        <div class="drive-hud__location-sub">NH-66 • GOD'S OWN COUNTRY</div>
      </div>
      <div class="drive-hud__minimap">
        <div class="drive-hud__minimap-title">കേരള റോഡ് മാപ്പ്</div>
        <svg viewBox="0 0 144 156">
          <rect x="0" y="0" width="144" height="156" rx="8" fill="#136c7a" opacity="0.35" />
          <path d="M18 10 Q14 78 36 146 L128 146 Q138 78 118 10 Z" fill="#1e6f43" opacity="0.85" />
          ${roadLines}
          ${townDots}
          <circle class="drive-hud__car-dot" cx="50" cy="76" r="4.5" fill="#ff3b5c" stroke="#fff" stroke-width="1.5" />
        </svg>
      </div>
    `;
  }

  const root = document.createElement("div");
  root.className = "drive-hud";
  root.setAttribute("data-ui-block-look", "true");
  root.innerHTML = `
    ${miniMapHtml}
    <div class="drive-hud__pip">
      <div class="drive-hud__video-slot"></div>
      <canvas width="212" height="159"></canvas>
      <div class="drive-hud__status">സ്റ്റിയറിംഗ് പിടിക്കൂ</div>
    </div>
    <div class="drive-hud__cluster">
      <div class="drive-hud__wheel-wrap">
        <div class="drive-hud__brake-badge">ബ്രേക്ക്</div>
        <svg class="drive-hud__wheel" viewBox="0 0 200 200" fill="none">
          <circle class="drive-hud__rim" cx="100" cy="100" r="82" stroke-width="10" />
          <circle cx="100" cy="100" r="68" stroke="rgba(255,224,115,0.28)" stroke-width="1.5" stroke-dasharray="6 8" />
          <rect x="97" y="10" width="6" height="16" rx="3" fill="#ff5533" />
          <path class="drive-hud__paddle drive-hud__paddle--left" d="M22 86 L46 86 L46 114 L22 114 Z" />
          <path class="drive-hud__paddle drive-hud__paddle--right" d="M154 86 L178 86 L178 114 L154 114 Z" />
          <path d="M20 100 L68 100 M132 100 L180 100 M100 132 L100 180" stroke="rgba(255,224,115,0.58)" stroke-width="7" stroke-linecap="round" />
          <circle cx="100" cy="100" r="34" fill="rgba(8,56,36,0.82)" stroke="rgba(255,224,115,0.72)" stroke-width="2" />
        </svg>
        <div class="drive-hud__center">
          <div class="drive-hud__speed">0</div>
          <div class="drive-hud__unit">കി.മീ/മ</div>
        </div>
      </div>
      <div class="drive-hud__gears">
        ${GEARS.map((g) => `<span class="drive-hud__gear" data-gear="${g}">${g}</span>`).join("")}
      </div>
      <div class="drive-hud__telemetry">
        <span class="drive-hud__rpm">RPM 950</span>
        <span class="drive-hud__top-speed">TOP 300 KM/H</span>
        <span class="drive-hud__damage">BODY 100%</span>
      </div>
      <div class="drive-hud__controls-bar">
        <button type="button" class="drive-hud__btn" data-action="camera">ക്യാമറ ഓണാക്കുക</button>
        <button type="button" class="drive-hud__btn" data-action="calibrate">കാലിബ്രേറ്റ് (C)</button>
      </div>
      <div class="drive-hud__hint">
        W / ↑: ആക്സിലറേറ്റ് &nbsp;•&nbsp; A / ←: ഇടത്തോട്ട് &nbsp;•&nbsp; D / →: വലത്തോട്ട്<br />
        S: റിവേഴ്‌സ് &nbsp;•&nbsp; ↓ / Space: ബ്രേക്ക് &nbsp;•&nbsp; Q: ഗിയർ കുറയ്ക്കുക &nbsp;•&nbsp; E: ഗിയർ കൂട്ടുക &nbsp;•&nbsp; X: ഹാൻഡ്‌ബ്രേക്ക്
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const wheelSvg = root.querySelector(".drive-hud__wheel");
  const speedEl = root.querySelector(".drive-hud__speed");
  const leftPaddle = root.querySelector(".drive-hud__paddle--left");
  const rightPaddle = root.querySelector(".drive-hud__paddle--right");
  const gearEls = Array.from(root.querySelectorAll(".drive-hud__gear"));
  const camBtn = root.querySelector('[data-action="camera"]');
  const calibBtn = root.querySelector('[data-action="calibrate"]');
  const pipEl = root.querySelector(".drive-hud__pip");
  const videoSlot = root.querySelector(".drive-hud__video-slot");
  const canvas = pipEl.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const statusEl = pipEl.querySelector(".drive-hud__status");
  const locMlEl = root.querySelector(".drive-hud__location-ml");
  const locSubEl = root.querySelector(".drive-hud__location-sub");
  const carDotEl = root.querySelector(".drive-hud__car-dot");
  const rpmEl = root.querySelector(".drive-hud__rpm");
  const topSpeedEl = root.querySelector(".drive-hud__top-speed");
  const damageEl = root.querySelector(".drive-hud__damage");

  camBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const state = gestureInput.getState();
    if (state.cameraActive) {
      gestureInput.disableCamera();
    } else {
      gestureInput.enableCamera();
    }
  });

  calibBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    gestureInput.recalibrate();
  });

  let driveVisible = false;
  let mountedVideoEl = null;

  function setToggleVisible(visible) {
    toggleBtn.classList.toggle("is-hidden", !visible);
  }

  function setVisible(visible) {
    driveVisible = visible;
    root.classList.toggle("is-visible", visible);
    toggleBtn.classList.toggle("is-active", visible);
    toggleBtn.textContent = visible ? "നടക്കുക (V)" : "ഡ്രൈവ് (V)";
  }

  function syncVideoMount(videoEl) {
    if (videoEl === mountedVideoEl) {
      return;
    }
    videoSlot.innerHTML = "";
    mountedVideoEl = videoEl ?? null;
    if (mountedVideoEl) {
      mountedVideoEl.playsInline = true;
      mountedVideoEl.muted = true;
      mountedVideoEl.autoplay = true;
      videoSlot.appendChild(mountedVideoEl);
      mountedVideoEl.play?.().catch(() => {});
    }
  }

  function drawOverlay(gState) {
    const showPip =
      driveVisible &&
      (gState.cameraActive || gState.cameraLoading || Boolean(gState.cameraError));
    pipEl.classList.toggle("is-active", showPip);
    if (!showPip) {
      return;
    }

    syncVideoMount(gState.cameraActive ? gState.videoEl : null);

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const drawPalm = (hand, color) => {
      const px = hand.x * w;
      const py = hand.y * h;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    };

    if (gState.leftHand && gState.rightHand) {
      const lx = gState.leftHand.x * w;
      const ly = gState.leftHand.y * h;
      const rx = gState.rightHand.x * w;
      const ry = gState.rightHand.y * h;
      const cx = (lx + rx) * 0.5;
      const cy = (ly + ry) * 0.5;
      const radius = Math.hypot(rx - lx, ry - ly) * 0.5;

      ctx.strokeStyle = gState.brake
        ? "#ff3b5c"
        : gState.calibrated
          ? "#ffd85e"
          : "#7dffb3";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(12, radius), 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(rx, ry);
      ctx.stroke();

      drawPalm(gState.leftHand, "#7dffb3");
      drawPalm(gState.rightHand, "#ffd85e");
    } else if (gState.leftHand) {
      drawPalm(gState.leftHand, "#ffd85e");
    } else if (gState.rightHand) {
      drawPalm(gState.rightHand, "#ffd85e");
    }

    if (gState.cameraError) {
      statusEl.textContent = "ക്യാമറ പിശക് — കൺസോൾ കാണുക";
    } else if (gState.cameraLoading) {
      statusEl.textContent = "മോഡൽ ലോഡ് ചെയ്യുന്നു...";
    } else if (gState.calibrating) {
      const pct = Math.round(gState.calibrationProgress * 100);
      statusEl.textContent =
        gState.handsCount < 2
          ? "രണ്ട് കൈകളും കാണിക്കൂ"
          : `സ്റ്റിയറിംഗ് പിടിക്കൂ ${pct}%`;
    } else if (gState.handsCount < 2) {
      statusEl.textContent =
        gState.handsCount === 1
          ? "ഒരു കൈ മാത്രം — രണ്ടും കാണിക്കൂ"
          : "രണ്ട് കൈകളും കാണിക്കൂ";
    } else if (gState.brake) {
      statusEl.textContent = "ബ്രേക്ക്";
    } else if (gState.throttleActive) {
      statusEl.textContent = `ആക്സിലറേറ്റ് ${Math.round(gState.throttle * 100)}%`;
    } else if (gState.cameraLookActive) {
      statusEl.textContent = `ക്യാമറ • തിരിവ് ${Math.round(gState.steering * 65)}°`;
    } else {
      statusEl.textContent = `തിരിവ് ${Math.round(gState.steering * 65)}°`;
    }
  }

  function update() {
    if (!driveVisible) {
      return;
    }

    const hud = driveControls.getHudData();
    const gState = gestureInput.getState();

    wheelSvg.style.transform = `rotate(${hud.wheelAngleDeg.toFixed(1)}deg)`;
    speedEl.textContent = String(hud.speedKmh);
    root.classList.toggle("is-braking", hud.isBraking);
    root.classList.toggle("is-handbraking", hud.handbrake);
    root.classList.toggle("is-throttling", gState.throttleActive);
    root.classList.toggle("is-camera-looking", gState.cameraLookActive);
    root.classList.toggle("is-drifting", hud.driftActive);
    root.classList.toggle("is-damaged", hud.damage.body < 70);
    if (rpmEl) rpmEl.textContent = `RPM ${hud.rpm.toLocaleString()}`;
    if (topSpeedEl) topSpeedEl.textContent = `TOP ${hud.topSpeedKmh} KM/H`;
    if (damageEl) {
      const bodyHealth = Math.round(hud.damage.body);
      damageEl.textContent = hud.driftActive
        ? `DRIFT • BODY ${bodyHealth}%`
        : `BODY ${bodyHealth}%`;
    }
    leftPaddle.classList.toggle("is-flash", gState.shiftFlash === "down");
    rightPaddle.classList.toggle("is-flash", gState.shiftFlash === "up");

    for (const el of gearEls) {
      el.classList.toggle("is-active", el.dataset.gear === hud.gear);
    }

    if (gState.cameraLoading) {
      camBtn.textContent = "ലോഡ് ചെയ്യുന്നു...";
      camBtn.classList.remove("is-active");
    } else if (gState.cameraActive) {
      camBtn.textContent = "ക്യാമറ ഓൺ";
      camBtn.classList.add("is-active");
    } else if (gState.cameraError) {
      camBtn.textContent = "വീണ്ടും ശ്രമിക്കുക";
      camBtn.classList.remove("is-active");
    } else {
      camBtn.textContent = "ക്യാമറ ഓണാക്കുക";
      camBtn.classList.remove("is-active");
    }

    if (kerala && car) {
      const { town, distance } = kerala.getNearestTown(
        car.position.x,
        car.position.z,
      );
      if (locMlEl) {
        locMlEl.textContent = `${town.ml} • കേരളം`;
      }
      if (locSubEl) {
        locSubEl.textContent = `${town.en.toUpperCase()} • ${Math.round(distance)}M`;
      }
      if (carDotEl) {
        const [cx, cy] = mapWorldToMini(car.position.x, car.position.z, miniMapBounds);
        carDotEl.setAttribute("cx", cx.toFixed(1));
        carDotEl.setAttribute("cy", cy.toFixed(1));
      }
    }

    drawOverlay(gState);
  }

  function destroy() {
    toggleBtn.remove();
    root.remove();
  }

  return {
    setToggleVisible,
    setVisible,
    update,
    destroy,
  };
}
