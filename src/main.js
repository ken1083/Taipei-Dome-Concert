import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { buildDome } from "./world/dome.js";
import { buildRoof } from "./world/roof.js";
import { buildStage } from "./world/stage.js";
import { buildCrowd } from "./world/crowd.js";
import { buildStairs } from "./world/stairs.js";
import { Viewer } from "./controls/viewer.js";
import { ArenaAudio } from "./audio.js";
import { setupMediaUI } from "./media.js";
import { setupUI } from "./ui.js";
import { STAGE_SHIFT } from "./world/layout.js";

const canvas = document.querySelector("#scene");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
  alpha: false
});
// Phones and tablets: pixel ratio 1 (a third of the pixels at DPR 1.7). Frame-time-based scaling was tried and
// misfires on throttled tabs and 30 fps low-power modes, so the tier is fixed by device type.
const PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, matchMedia("(pointer: coarse)").matches ? 1 : 1.7);
renderer.setPixelRatio(PIXEL_RATIO);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
// Show lighting: the house is near-dark so stage, screens and light sticks carry the scene.
scene.background = new THREE.Color("#030406");
// Purple haze: the show photos read through stage smoke lit by the wash lights.
scene.fog = new THREE.FogExp2("#15112a", .0024);
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, .1, 600);
// Keep at least ~75 degrees across in portrait (a fixed 68-degree vertical FOV leaves a narrow slit), capped at 100.
let cinema = false;
function fitFov() {
  camera.aspect = window.innerWidth / window.innerHeight;
  if (cinema) {
    // Cinema seat is 89 m from the main panel (22.6 x 10.75 m, x1.75 in the big layout): ~20% margin either way.
    const s = stage.mainScreen().scale;
    const across = 2 * Math.atan(Math.tan(Math.atan(13.6 * s / 89)) / camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(Math.max(2 * Math.atan(6.7 * s / 89), across));
    camera.updateProjectionMatrix();
    return;
  }
  const minHorizontal = 75 * Math.PI / 180;
  const vertical = 2 * Math.atan(Math.tan(minHorizontal / 2) / camera.aspect) * 180 / Math.PI;
  camera.fov = Math.min(100, Math.max(68, vertical));
  camera.updateProjectionMatrix();
}
fitFov();
camera.position.set(18, 1.72, 8);

// House lights: dim while a song plays, come back up between songs.
const houseLight = new THREE.HemisphereLight("#6f6fc4", "#2a2018", .65);
scene.add(houseLight);
scene.add(new THREE.AmbientLight("#8a96b0", .05));
const keyLight = new THREE.DirectionalLight("#9fb3d6", .14);
keyLight.position.set(-28, 55, 36);
keyLight.castShadow = false;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -95;
keyLight.shadow.camera.right = 95;
keyLight.shadow.camera.top = 90;
keyLight.shadow.camera.bottom = -90;
keyLight.shadow.bias = -.00018;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight("#8ec7e4", .05);
fillLight.position.set(40, 35, -30);
scene.add(fillLight);

// Walkable and collider lists are left over from the free-roam version; the fixed-station viewer ignores them.
const walkables = [];
const { seating } = buildDome(scene);
buildStairs(scene, walkables);
const roof = buildRoof(scene);
const climbables = [];
const stageRoot = new THREE.Group();
stageRoot.position.z = STAGE_SHIFT;
scene.add(stageRoot);
const stage = buildStage(stageRoot, walkables, climbables, roof.lattice);
stageRoot.updateMatrixWorld(true);
const { beams } = stage;
const crowd = buildCrowd(scene, seating.audience);

const walker = new Viewer(camera, canvas);
const audio = new ArenaAudio();
setupMediaUI(walker, audio, stage, crowd, on => {
  cinema = on;
  if (on) {
    // Aim at the main panel's centre, which rises in the big-screen layout.
    walker.pitch = Math.atan2(stage.mainScreen().y - camera.position.y, 89);
    walker.apply();
  }
  fitFov();
});
setupUI(walker, audio);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// Threshold 1: only emitters pushed past white (sticks, lamps, lasers) glow; LED screens and reflections stay crisp.
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), .7, .45, 1);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const loading = document.querySelector("#loading");
window.setTimeout(() => loading.classList.add("done"), 650);

// Dynamic resolution: when frames run slow (a weaker GPU, a big fullscreen window), render fewer pixels so
// the scene and the video on its screens stay smooth. Each change reallocates the bloom targets (a visible hitch),
// so it must settle: drop after two slow windows, and a ratio that proved too slow becomes the new ceiling, so it
// never climbs back into it and flip-flops.
let frames = 0, windowStart = performance.now(), ratio = PIXEL_RATIO, ceiling = PIXEL_RATIO, slow = 0, fast = 0;
const setRatio = value => {
  ratio = value;
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  composer.setSize(window.innerWidth, window.innerHeight);
};
// Video guard: the video decoder shares the GPU with the scene. When a playing video decodes under 80% of its best
// rate (a hot laptop mid-film: the screens stutter while the scene looks fine), the scene gives way: fewer frames
// (60 -> 44 -> 33 -> 30 fps cap, while a video plays), then fewer pixels. The learnt cap stays for this tab.
const sourceVideo = document.querySelector("#local-video-source");
let videoFrames = 0, videoPeak = 0, videoFrameMs = 1000 / 60;
sourceVideo.addEventListener("loadedmetadata", () => { videoPeak = 0; });
let forcedFrameMs = 0; // ?fps only: window.domeDebug.cap(fps) pins the cap for A/B tests on real machines
const frameCap = () => forcedFrameMs || (sourceVideo.paused ? 1000 / 60 : videoFrameMs);
function guardVideo(span) {
  const decoded = sourceVideo.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
  const rate = (decoded - videoFrames) * 1000 / span;
  videoFrames = decoded;
  if (sourceVideo.paused || sourceVideo.seeking || sourceVideo.readyState < 3) return;
  videoPeak = Math.max(videoPeak, rate);
  if (videoPeak < 10 || rate >= videoPeak * .8) return;
  if (videoFrameMs < 1000 / 30 - .5) videoFrameMs = Math.min(1000 / 30, videoFrameMs * 1.35);
  else if (ratio > .6) { ceiling = Math.max(.6, ratio - .15); setRatio(Math.max(.6, ratio - .25)); }
}
function adaptResolution(now) {
  // Only judge frames inside the venue: loading and the intro hitch would otherwise pin a fast GPU at the minimum.
  if (!walker.active) { frames = 0; windowStart = now; return; }
  frames += 1;
  if (now - windowStart < 1500) return;
  const fps = frames * 1000 / (now - windowStart);
  const span = now - windowStart;
  frames = 0;
  windowStart = now;
  if (document.hidden) return;
  guardVideo(span);
  const target = 1000 / frameCap();
  slow = fps < target * .83 ? slow + 1 : 0;
  fast = fps > target * .97 ? fast + 1 : 0;
  if (slow >= 2 && ratio > .6) {
    ceiling = Math.max(.6, ratio - .15);
    setRatio(Math.max(.6, ratio - .25));
    slow = 0;
  } else if (fast >= 6 && ratio < ceiling) {
    setRatio(Math.min(ceiling, ratio + .1));
    fast = 0;
  }
}

// Performance readout for real-device reports: open the page with ?fps.
if (new URLSearchParams(location.search).has("fps")) window.domeDebug = { cap: fps => { forcedFrameMs = fps ? 1000 / fps : 0; }, ratio: value => { ceiling = value; setRatio(value); } };
const perf = new URLSearchParams(location.search).has("fps") && document.body.appendChild(Object.assign(document.createElement("div"), { className: "perf-readout" }));
let perfFrames = 0, perfStart = performance.now(), perfWorst = 0, perfLast = performance.now(), videoSeen = { dropped: 0, total: 0 };
const gpuName = (() => {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL).replace(/^ANGLE \(|\)$/g, "") : "";
})();
function updatePerf(now) {
  perfFrames += 1;
  perfWorst = Math.max(perfWorst, now - perfLast);
  perfLast = now;
  if (now - perfStart < 500) return;
  const quality = document.querySelector("#local-video-source").getVideoPlaybackQuality?.();
  const dropped = quality ? quality.droppedVideoFrames - videoSeen.dropped : 0;
  const total = quality ? quality.totalVideoFrames - videoSeen.total : 0;
  if (quality) videoSeen = { dropped: quality.droppedVideoFrames, total: quality.totalVideoFrames };
  const canvas = renderer.domElement;
  perf.textContent = `${(perfFrames * 1000 / (now - perfStart)).toFixed(0)} fps · 最慢 ${perfWorst.toFixed(0)} ms · ` +
    `上限 ${Math.round(1000 / frameCap())} · 解析度 ${canvas.width}×${canvas.height} (×${ratio.toFixed(2)})` + (total ? ` · 影片掉格 ${dropped}/${total}` : "") + `\n${gpuName}`;
  perfFrames = 0;
  perfWorst = 0;
  perfStart = now;
}

let previousTime = performance.now();
let elapsed = 0;
// Cap at 60 fps: a 120-165 Hz screen would otherwise draw the scene 2-3x as often for no visible gain, and that GPU
// load starved Chrome's video pipeline on a 165 Hz laptop (most video frames dropped, decoding down to ~4 fps).
let nextFrame = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  if (now < nextFrame - 2) return; // 2 ms slack so a 60 Hz screen never skips its own vsync
  nextFrame = Math.max(nextFrame + frameCap(), now);
  const delta = Math.min((now - previousTime) / 1000, .05);
  previousTime = now;
  elapsed += delta;
  walker.update(delta);
  audio.updateListener(camera);
  const levels = audio.getLevels(delta);
  crowd.animate(elapsed, levels, camera);
  stage.setEnergy(levels, elapsed);
  houseLight.intensity = .65 - .25 * stage.showLevel();
  stage.drawNowPlaying(audio.spectrum(), elapsed);
  beams.rotation.y = Math.sin(elapsed * .17) * .075;
  composer.render(delta);
  adaptResolution(now);
  if (perf) updatePerf(now);
}
frame();

window.addEventListener("resize", () => {
  fitFov();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio()); // keeps the dynamic ratio
  composer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener("error", event => {
  if (event.message) console.error("Scene error:", event.message);
});
