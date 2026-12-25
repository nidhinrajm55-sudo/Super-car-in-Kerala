/**
 * Runtime performance toggles. Defaults favor optimized settings; flip individual
 * flags in dev via `window.__app.perf` to A/B test FPS impact.
 */
import {
  isAppleMobile,
  isMobileDevice,
  isSafari,
} from "./deviceLayout.js";

export const performanceProfile = {
  qualityTier: "high",
  adaptiveDpr: true,
  maxPixelRatio: 1.5,
  textureAnisotropy: 8,
  ultraTextureAnisotropy: 16,

  carSurfaceRain: true,
  carSurfaceRainFadeStart: 20,
  carSurfaceRainFadeEnd: 32,

  groundReflection: true,
  groundResolutionScale: 0.5,
  groundReflectionFrameSkip: 1,

  bloom: true,
  bloomResolutionScale: 0.5,
  // Off by default on all devices — enable only via Development Mode inspector.
  dof: false,
  lensflare: true,
  lensflareResolutionScale: 0.5,
  smaa: true,

  // GTAO — half-res by default; toggle via inspector / __app.perf for FPS A/B.
  ao: true,
  aoResolutionScale: 0.5,
  aoSamples: 6,
  aoRadius: 0.4,
  aoScale: 1.7,
  aoThickness: 1,
  aoDistanceExponent: 1,
  aoDistanceFallOff: 1,

  lensflareBlurRadius: 4,

  smokeEnabled: true,
  exhaustCount: 50,
  ambientCount: 40,

  planeEnabled: true,

  billboardsEnabled: true,

  collisionRainResolution: 512,
  collisionRainFrameSkip: 1,
  collisionRainCount: 5000,

  roadSurfaceDetail: "high",
  roadDefectDensity: 1,
  roadPotholeGeometry: true,
  roadWetDetail: true,
  roadReflectionFrameSkip: 1,
  sceneryDensity: 1,
  sceneryNearDistance: 90,
  sceneryMidDistance: 220,
};

/**
 * Device-specific budgets. Call once at boot, before createRenderer().
 * - DoF stays off everywhere (see performanceProfile.dof); enable via inspector.
 * - All phones/tablets: lensflare + billboards off (too expensive / unstable on mobile GPUs).
 * - Apple mobile / Safari: cap DPR, disable adaptive resize and SMAA
 *   (resize + concurrent compile + extra passes freeze Safari WebGPU).
 */
export function setPerformanceQualityTier(tier) {
  const nextTier = tier === "ultra" || tier === "balanced" ? tier : "high";
  performanceProfile.qualityTier = nextTier;

  if (nextTier === "ultra" && !isMobileDevice() && !isSafari()) {
    performanceProfile.maxPixelRatio = 2;
    performanceProfile.textureAnisotropy = performanceProfile.ultraTextureAnisotropy;
    performanceProfile.groundResolutionScale = 0.75;
    performanceProfile.groundReflectionFrameSkip = 1;
    performanceProfile.bloomResolutionScale = 0.75;
    performanceProfile.lensflareResolutionScale = 0.75;
    performanceProfile.aoResolutionScale = 0.75;
    performanceProfile.aoSamples = 10;
    performanceProfile.roadSurfaceDetail = "ultra";
    performanceProfile.roadDefectDensity = 1.35;
    performanceProfile.roadPotholeGeometry = true;
    performanceProfile.roadWetDetail = true;
    performanceProfile.sceneryDensity = 1.35;
  } else if (nextTier === "balanced") {
    performanceProfile.maxPixelRatio = 1.25;
    performanceProfile.textureAnisotropy = 4;
    performanceProfile.groundResolutionScale = 0.35;
    performanceProfile.groundReflectionFrameSkip = 2;
    performanceProfile.bloomResolutionScale = 0.35;
    performanceProfile.lensflareResolutionScale = 0.35;
    performanceProfile.aoResolutionScale = 0.35;
    performanceProfile.aoSamples = 4;
    performanceProfile.roadSurfaceDetail = "balanced";
    performanceProfile.roadDefectDensity = 0.45;
    performanceProfile.roadPotholeGeometry = false;
    performanceProfile.roadWetDetail = false;
    performanceProfile.sceneryDensity = 0.6;
  } else {
    performanceProfile.maxPixelRatio = 1.5;
    performanceProfile.textureAnisotropy = 8;
    performanceProfile.groundResolutionScale = 0.5;
    performanceProfile.groundReflectionFrameSkip = 1;
    performanceProfile.bloomResolutionScale = 0.5;
    performanceProfile.lensflareResolutionScale = 0.5;
    performanceProfile.aoResolutionScale = 0.5;
    performanceProfile.aoSamples = 6;
    performanceProfile.roadSurfaceDetail = "high";
    performanceProfile.roadDefectDensity = 1;
    performanceProfile.roadPotholeGeometry = true;
    performanceProfile.roadWetDetail = true;
    performanceProfile.sceneryDensity = 1;
  }

  return performanceProfile;
}

export function applyDevicePerformanceDefaults() {
  if (!isMobileDevice()) {
    if (isSafari()) {
      performanceProfile.adaptiveDpr = false;
    }
    return;
  }

  performanceProfile.lensflare = false;
  performanceProfile.billboardsEnabled = false;
  performanceProfile.ao = false;

  if (isAppleMobile() || isSafari()) {
    performanceProfile.maxPixelRatio = 1.25;
    performanceProfile.adaptiveDpr = false;
    performanceProfile.smaa = true;
    performanceProfile.textureAnisotropy = 4;
  }
}

export function shouldCompileBeforeRenderLoop() {
  return isSafari();
}

export function getStaticPixelRatio() {
  return Math.min(window.devicePixelRatio, performanceProfile.maxPixelRatio);
}

export function applyPerformanceProfileToPipeline(pipeline) {
  if (!pipeline?.perf) {
    return;
  }

  const { perf, aoPass } = pipeline;
  perf.setBloomEnabled(performanceProfile.bloom);
  perf.setBloomResolutionScale(performanceProfile.bloomResolutionScale);
  perf.setDofEnabled(performanceProfile.dof);
  perf.setLensflareEnabled(performanceProfile.lensflare);
  perf.setLensflareResolutionScale(performanceProfile.lensflareResolutionScale);
  perf.setLensflareBlurRadius(performanceProfile.lensflareBlurRadius);
  perf.setSmaaEnabled(performanceProfile.smaa);
  perf.setAoEnabled?.(performanceProfile.ao);
  perf.setAoResolutionScale?.(performanceProfile.aoResolutionScale);
  perf.setAoSamples?.(performanceProfile.aoSamples);

  if (aoPass) {
    aoPass.radius.value = performanceProfile.aoRadius;
    aoPass.scale.value = performanceProfile.aoScale;
    aoPass.thickness.value = performanceProfile.aoThickness;
    aoPass.distanceExponent.value = performanceProfile.aoDistanceExponent;
    aoPass.distanceFallOff.value = performanceProfile.aoDistanceFallOff;
  }
}
