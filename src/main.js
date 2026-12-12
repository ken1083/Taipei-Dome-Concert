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
// the scene and the video on its screens stay smooth; climb back when there is headroom.
let frames = 0, windowStart = performance.now(), ratio = PIXEL_RATIO;
function adaptResolution(now) {
  frames += 1;
  if (now - windowStart < 1500) return;
  const fps = frames * 1000 / (now - windowStart);
  frames = 0;
  windowStart = now;
  if (document.hidden) return;
  const next = fps < 45 ? Math.max(.6, ratio - .2) : fps > 57 ? Math.min(PIXEL_RATIO, ratio + .1) : ratio;
  if (Math.abs(next - ratio) < .01) return;
  ratio = next;
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  composer.setSize(window.innerWidth, window.innerHeight);
}

let previousTime = performance.now();
let elapsed = 0;
function frame() {
  const now = performance.now();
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
  requestAnimationFrame(frame);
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
