import * as THREE from "three/webgpu";
import { getAudioVolume, subscribe } from "./audioState.js";

const ENGINE_URL = "/engine.mp3";
/** Louder than ambience tracks; Three.Audio allows gain > 1. */
const ENGINE_VOLUME_SCALE = 4.5;

/**
 * Diesel idle as PositionalAudio attached to the car.
 * Starts/stops with the global music toggle (same user-gesture gate).
 */
export async function createCarEngineAudio({ camera, car }) {
  const listener = new THREE.AudioListener();
  camera.add(listener);

  const sound = new THREE.PositionalAudio(listener);
  sound.name = "quadra-engine";
  sound.setRefDistance(3);
  sound.setRolloffFactor(3.4);
  sound.setDistanceModel("inverse");
  sound.setLoop(true);
  sound.setVolume(getAudioVolume() * ENGINE_VOLUME_SCALE);
  // Rough engine bay height in local car space.
  sound.position.set(0, 0.55, 0.4);

  car.add(sound);
  car.updateMatrixWorld(true);

  const buffer = await new THREE.AudioLoader().loadAsync(ENGINE_URL);
  sound.setBuffer(buffer);

  // Procedural tyre squeal: looped noise through a band-pass filter.
  // setTireSlip(0..1, speed m/s) opens the gain and raises the pitch with speed.
  const ctx = listener.context;
  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = Math.random() * 2 - 1;
  const squealSource = ctx.createBufferSource();
  squealSource.buffer = noiseBuffer;
  squealSource.loop = true;
  const squealFilter = ctx.createBiquadFilter();
  squealFilter.type = "bandpass";
  squealFilter.frequency.value = 1100;
  squealFilter.Q.value = 7;
  const squealGain = ctx.createGain();
  squealGain.gain.value = 0;
  squealSource.connect(squealFilter);
  squealFilter.connect(squealGain);
  squealGain.connect(ctx.destination);
  squealSource.start();
  let squealOn = false;
  let engineRequested = false;

  function setTireSlip(slip, speed) {
    const level = squealOn ? Math.min(1, slip) * Math.min(1, speed / 12) * 0.16 * getAudioVolume() : 0;
    squealGain.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
    squealFilter.frequency.setTargetAtTime(900 + Math.min(speed, 60) * 14 + slip * 300, ctx.currentTime, 0.1);
  }

  async function play() {
    engineRequested = true;
    if (sound.isPlaying) {
      squealOn = true;
      return;
    }

    const context = listener.context;
    if (context.state !== "running") {
      await context.resume();
    }

    sound.play();
    squealOn = true;
  }

  function pause() {
    engineRequested = false;
    if (sound.isPlaying) {
      sound.pause();
    }
    squealOn = false;
    squealGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }

  const unsubscribe = subscribe(({ audioVolume }) => {
    sound.setVolume(audioVolume * ENGINE_VOLUME_SCALE);
  });

  return {
    listener,
    sound,
    play,
    pause,
    setTireSlip,
    isRequested: () => engineRequested,
    dispose() {
      unsubscribe();
      pause();
      try { squealSource.stop(); } catch { /* already stopped */ }
      squealGain.disconnect();
      if (sound.source) {
        sound.disconnect();
      }
      car.remove(sound);
      camera.remove(listener);
    },
  };
}
