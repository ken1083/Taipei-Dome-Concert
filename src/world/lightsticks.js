import * as THREE from "three";
import { STAGE_SHIFT } from "./layout.js";
import { chunkedInstances, groupByChunk } from "./chunks.js";

// One light stick per audience member, animated entirely on the GPU: tens of thousands of sticks cost one draw call
// and no per-frame CPU work. Colour and motion come from the mode below; values above 1 feed the bloom pass.
export const STICK_MODES = ["off", "solid", "cycle", "music", "rainbow", "sections", "sparkle", "wave"];
const PALETTE = ["#7fe6ff", "#ff5fa8", "#ffd36b", "#a77bff", "#6dffb8", "#ffffff"];

// How far a stick is raised right now. The arms of the fans near the camera (crowd.js) follow the same movement.
export const STICK_RISE = /* glsl */ `
uniform float uTime, uMode, uEnergy, uResponse;
// Mexican wave: a crest runs round the bowl, raising the sticks it passes.
float waveCrest(float angle) {
  float d = mod(angle - uTime * 0.9 + 3.1416, 6.2832) - 3.1416;
  return exp(-d * d * 18.0);
}
float stickRise(float angle, float phase) {
  float bob = (0.12 + uEnergy * uResponse * 0.15) * sin(uTime * 2.1 + phase * 6.2832);
  return int(uMode + 0.5) == 7 ? bob + waveCrest(angle) * 0.45 : bob;
}`;

const vertexShader = /* glsl */ `
attribute vec4 aData; // angle round the bowl, distance from the stage, phase, random
${STICK_RISE}
uniform float uBeatTime, uBeatCount, uSynced;
uniform vec3 uColor;
uniform vec3 uPalette[6];
varying vec3 vColor;

vec3 pal(float i) { return uPalette[int(mod(i, 6.0))]; }
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }

void main() {
  float angle = aData.x, dist = aData.y, phase = aData.z, rnd = aData.w;
  int mode = int(uMode + 0.5);
  float response = uEnergy * uResponse;
  float wave = uTime * 2.1 + phase * 6.2832;
  float breathe = 0.8 + 0.2 * sin(uTime * 1.4 - dist * 0.08);
  float tick = uSynced > 0.5 ? uBeatCount : floor(uTime / 2.5);
  vec3 c;
  if (mode == 1) c = uColor * breathe;
  else if (mode == 2) c = pal(tick);
  else if (mode == 3) {
    // Each beat ripples a new colour out from the stage, like centrally controlled sticks; idle: cyan breathing.
    c = uSynced > 0.5 ? (dist < (uTime - uBeatTime) * 38.0 ? pal(uBeatCount) : pal(uBeatCount - 1.0)) : vec3(0.62, 0.89, 1.0) * breathe;
  }
  else if (mode == 4) c = hue(fract(angle / 6.2832 - uTime * 0.12));
  else if (mode == 5) c = mod(floor(angle / 6.2832 * 12.0) + tick, 2.0) < 1.0 ? uColor : vec3(0.95);
  else if (mode == 6) c = mix(uColor * 0.22, vec3(1.0), pow(max(0.0, sin(uTime * 2.3 + rnd * 91.0)), 24.0));
  else c = mix(uColor * 0.3, vec3(1.0), waveCrest(angle));
  float glow = 1.1 + response * 1.2 + max(0.0, 1.0 - (uTime - uBeatTime) * 3.0) * uResponse * uSynced;
  vColor = c * glow;

  vec3 p = position;
  // Far sticks would be thinner than a pixel and shimmer: widen them with distance to stay a dot or two across.
  vec4 origin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  p.xz *= clamp(distance(origin.xyz, cameraPosition) / 30.0, 1.0, 5.0);
  float sway = (0.3 + response * 0.2) * sin(wave) * (mode == 7 ? 0.3 : 1.0);
  p.y += 0.13;
  p.xy = mat2(cos(sway), sin(sway), -sin(sway), cos(sway)) * p.xy;
  p.y += -0.13 + stickRise(angle, phase);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
}`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
void main() { gl_FragColor = vec4(vColor, 1.0); }`;

// holders: x, y, z of each hand (flat Float32Array).
export function buildLightSticks(scene, holders, random) {
  const count = holders.length / 3;
  // The official 5525 stick: a thick white tube about 25 cm long (open-ended: the caps are never seen).
  const geometry = new THREE.CylinderGeometry(.022, .022, .26, 6, 1, true);
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    uniforms: {
      uTime: { value: 0 }, uMode: { value: STICK_MODES.indexOf("music") }, uBeatTime: { value: -10 }, uBeatCount: { value: 0 },
      uEnergy: { value: 0 }, uSynced: { value: 0 }, uResponse: { value: .55 },
      uColor: { value: new THREE.Color("#7fe6ff") },
      uPalette: { value: PALETTE.map(hex => new THREE.Color(hex)) }
    }
  });
  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const data = new Float32Array(count * 4);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = holders[i * 3], z = holders[i * 3 + 2];
    data.set([Math.atan2(z, x), Math.hypot(x, z - STAGE_SHIFT + 46), random(), random()], i * 4);
  }
  // Chunked for frustum culling, each chunk with its own copy of the per-stick data. The shader sways, raises
  // and widens sticks, so the bounds get a 3 m margin.
  const meshes = chunkedInstances(scene, indices => {
    const chunkGeometry = geometry.clone();
    const chunkData = new Float32Array(indices.length * 4);
    indices.forEach((i, slot) => chunkData.set(data.subarray(i * 4, i * 4 + 4), slot * 4));
    chunkGeometry.setAttribute("aData", new THREE.InstancedBufferAttribute(chunkData, 4));
    return chunkGeometry;
  }, material, groupByChunk(count, i => [holders[i * 3], holders[i * 3 + 2]]), (mesh, slot, i) => {
    position.set(holders[i * 3], holders[i * 3 + 1], holders[i * 3 + 2]);
    sizes[i] = .84 + random() * .5;
    scale.setScalar(sizes[i]);
    mesh.setMatrixAt(slot, matrix.compose(position, rotation, scale));
  }, 3);

  const u = material.uniforms;
  return {
    count,
    uniforms: u,
    holdOf: i => [data[i * 4 + 2], sizes[i]], // phase and size of stick i, for the arm that holds it
    setMode(name) {
      for (const mesh of meshes) mesh.visible = name !== "off";
      u.uMode.value = Math.max(0, STICK_MODES.indexOf(name));
    },
    setColor(hex) { u.uColor.value.set(hex); },
    setReactiveScale(value) { u.uResponse.value = Math.max(0, Math.min(1, value)); },
    animate(time, { energy = 0, beat = false } = {}) {
      u.uTime.value = time;
      u.uSynced.value = u.uResponse.value > 0 && energy > .02 ? 1 : 0;
      u.uEnergy.value = energy;
      if (beat && u.uSynced.value) {
        u.uBeatCount.value += 1;
        u.uBeatTime.value = time;
      }
    }
  };
}
