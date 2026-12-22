import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { materials, makeCanvasTexture } from "./materials.js";
import { themed, fitFont, onThemeChange } from "./theme.js";
import { makeBox, mergeByMaterial } from "./helpers.js";
import { boxCollider } from "./colliders.js";

// Mayday "5525 回到那一天" Taipei Dome set (2025-06-27 onward), at the centre-field end.
// Matched to two Wikimedia Commons photos of the 2025-06-28 show ("Mayday Taipei Dome Concert.jpg",
// "Mayday 5525 Taipei Dome - Party Animal 20250628.jpg") and the B'in Music fact sheet: a ~125 m front of five
// wide LED screens, a row of warm bulbs above them with five coloured LED balls set into it, five more 3 m LED
// balls hung high over the floor (ten in total), a big rigging frame and delay PA hung from the roof centre,
// lasers, and a STAGE B. Deck depth, rig height and runway length are not published: estimates scaled to the field.

// Fitted inside the field outline, which narrows toward the centre-field wall.
const DECK = { x: 38, front: -38, back: -60, height: 2.2 };
// 125 m wall of five screens (B'in Music). The 2025-06-28 Commons photo gives each screen about 2.1 : 1 and gaps of
// about 0.135 x the screen width: 5w + 4g = 125 -> w 22.6, g 3.05, h 10.75 m, i.e. 1,215 m2, or 0.37 m2 for each
// of the 3,322 panels (about a 0.6 m cabinet).
// The show's panels were ~2.1:1; here they are 16:9 so the usual video fills them (22.4 x 12.6 m each).
const LED = { radius: 120, centerZ: 62, length: 125, panelWidth: 22.4, panelHeight: 12.6, panelBottom: 4.6, gap: 3.25 };
const LED_HALF = LED.length / 2 / LED.radius;
const PANEL_STEP = (LED.panelWidth + LED.gap) / LED.radius;
const RIG_Y = 25;
// Photo: the bulb row and coloured balls sit about 0.37 screen heights above the screens.
const BULB_Y = 18.8;
// STAGE B: square platform with a lit edge, as in the 2025-06-28 "Party Animal" Commons photo.
const B_STAGE = { z: 8, size: 13, height: 1.6 };

const ledPoint = (phi, y = 0) => new THREE.Vector3(LED.radius * Math.sin(phi), y, LED.centerZ - LED.radius * Math.cos(phi));

// Original placeholder artwork for the five screens: logo in the centre, starry "IMAG" panels either side.
function panelTexture(center, seed, theme = null) {
  return makeCanvasTexture((ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, w, h);
    sky.addColorStop(0, center ? "#2a0d3a" : "#071a3a");
    sky.addColorStop(1, center ? "#0d1d4a" : "#2b1650");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * .8})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (center) {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "#ff5fa8");
      g.addColorStop(.5, "#ffd36b");
      g.addColorStop(1, "#5fd8ff");
      ctx.fillStyle = g;
      fitFont(ctx, theme.title, "bold", 190, "Arial, sans-serif", w * .9);
      ctx.fillText(theme.title, w / 2, h * .46);
      ctx.fillStyle = "#ffffff";
      fitFont(ctx, theme.subtitle, "", 54, "Arial, sans-serif", w * .9);
      ctx.fillText(theme.subtitle, w / 2, h * .8);
    } else {
      const g = ctx.createRadialGradient(w * (.3 + seed * .1), h * .5, 10, w * .5, h * .5, w * .55);
      g.addColorStop(0, "rgba(120,200,255,.55)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(255,255,255,.85)";
      ctx.lineWidth = 9;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * .55 + Math.sin(x * .012 + seed) * h * .18);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(0,0,0,.25)";
    for (let x = 0; x < w; x += 12) ctx.fillRect(x, 0, 1.5, h);
    for (let y = 0; y < h; y += 12) ctx.fillRect(0, y, w, 1.5);
  }, 1024, 512);
}

function ledBallTexture(base) {
  return makeCanvasTexture((ctx, w, h) => {
    ctx.fillStyle = "#05060a";
    ctx.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 8) {
      for (let x = 4; x < w; x += 8) {
        ctx.fillStyle = `rgba(255,255,255,${.7 + Math.random() * .3})`;
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
      }
    }
    if (base) {
      ctx.strokeStyle = base;
      ctx.lineWidth = 10;
      for (let x = 0; x < w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      ctx.lineWidth = 6;
      for (let y = 32; y < h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }
  }, 512, 256);
}

function lineArray(group, x, z, toward, top = RIG_Y) {
  const box = new THREE.BoxGeometry(1.35, .42, .85);
  for (let i = 0; i < 14; i += 1) {
    const cabinet = new THREE.Mesh(box, materials.black);
    cabinet.position.set(x, top - 2 - i * .44, z);
    cabinet.rotation.set(-i * i * .0016, toward, 0);
    group.add(cabinet);
  }
  makeBox(group, [1.6, .2, 1.1], [x, top - 1.6, z], materials.darkSteel, toward);
}

function redCar(group, x, z) {
  const paint = new THREE.MeshStandardMaterial({ color: "#c4161c", roughness: .25, metalness: .6 });
  const car = new THREE.Group();
  makeBox(car, [1.9, .55, 4.4], [0, .55, 0], paint);
  makeBox(car, [1.6, .5, 2], [0, 1.05, -.2], paint);
  makeBox(car, [1.5, .42, 1.85], [0, 1.06, -.2], materials.glass);
  const wheel = new THREE.CylinderGeometry(.36, .36, .26, 16);
  for (const [wx, wz] of [[-.95, 1.35], [.95, 1.35], [-.95, -1.35], [.95, -1.35]]) {
    const w = new THREE.Mesh(wheel, materials.black);
    w.rotation.z = Math.PI / 2;
    w.position.set(wx, .36, wz);
    car.add(w);
  }
  const lamp = new THREE.MeshBasicMaterial({ color: "#fff4d6", toneMapped: false });
  for (const lx of [-.65, .65]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(.35, .14, .05), lamp);
    head.position.set(lx, .65, 2.21);
    car.add(head);
  }
  car.position.set(x, DECK.height, z);
  car.rotation.y = .5;
  group.add(car);
}

export function buildStage(scene, walkables, climbables, roofLattice = null, renderer) {
  const stage = new THREE.Group();
  const still = new THREE.Group(); // everything that never moves, hides or changes: merged at the end
  const colliders = [];
  // Matte: any gloss mirrors the FOH follow spot, skimming the runway, straight into the stage view.
  const deckMat = new THREE.MeshStandardMaterial({ color: "#0e1013", roughness: .92, metalness: 0 });
  // Brushed, not polished: at .4 roughness the FOH roof mirrored the stage wash into a white blot over the stage.
  const trussMat = new THREE.MeshStandardMaterial({ color: "#2b2e31", roughness: .78, metalness: .35 });

  const addDeck = (width, height, depth, x, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), deckMat);
    mesh.position.set(x, height / 2, z);
    mesh.receiveShadow = true;
    mesh.userData.walkable = true;
    still.add(mesh);
    walkables.push(mesh);
    // Collider stops 0.4 m short of the top so the side steps can lead onto the deck.
    colliders.push(boxCollider(x, (height - .4) / 2, z, width, height - .4, depth));
    return mesh;
  };
  addDeck(DECK.x * 2, DECK.height, DECK.front - DECK.back, 0, (DECK.front + DECK.back) / 2);
  const runwayLength = B_STAGE.z - DECK.front;
  addDeck(7, B_STAGE.height, runwayLength, 0, DECK.front + runwayLength / 2);
  const bStage = new THREE.Mesh(new THREE.BoxGeometry(B_STAGE.size, B_STAGE.height, B_STAGE.size), deckMat);
  bStage.position.set(0, B_STAGE.height / 2, B_STAGE.z);
  bStage.userData.walkable = true;
  still.add(bStage);
  walkables.push(bStage);
  colliders.push(boxCollider(0, (B_STAGE.height - .4) / 2, B_STAGE.z, B_STAGE.size, B_STAGE.height - .4, B_STAGE.size));
  // Steps from the floor onto the runway sides and the back corners of the deck.
  const stairsUp = (edgeX, z, outward, height, count, width) => {
    for (let i = 0; i < count; i += 1) {
      const h = height * (i + 1) / count;
      const step = makeBox(still, [.34, h, width], [edgeX + outward * (.34 * (count - i) - .17), h / 2, z], materials.darkSteel);
      step.userData.walkable = true;
      walkables.push(step);
    }
  };
  for (const side of [-1, 1]) {
    stairsUp(side * 3.5, -18, side, B_STAGE.height, 6, 2);
    stairsUp(side * DECK.x, DECK.back + 3, side, DECK.height, 8, 2.4);
  }
  // Warm LED lip along the deck, runway and B stage edges.
  const lipMat = new THREE.MeshBasicMaterial({ color: "#ffc77a", toneMapped: false });
  makeBox(still, [DECK.x * 2, .1, .12], [0, DECK.height - .05, DECK.front + .02], lipMat);
  for (const side of [-1, 1]) makeBox(still, [.1, .1, runwayLength], [side * 3.52, B_STAGE.height - .05, DECK.front + runwayLength / 2], lipMat);
  const half = B_STAGE.size / 2 + .03;
  for (const side of [-1, 1]) {
    makeBox(still, [B_STAGE.size, .1, .12], [0, B_STAGE.height - .05, B_STAGE.z + side * half], lipMat);
    makeBox(still, [.12, .1, B_STAGE.size], [side * half, B_STAGE.height - .05, B_STAGE.z], lipMat);
  }

  // Five wide LED screens on a gentle arc, with a black scenic wall behind and below them.
  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(LED.radius + .6, LED.radius + .6, RIG_Y - 6, 120, 1, true, Math.PI - LED_HALF, LED_HALF * 2),
    new THREE.MeshStandardMaterial({ color: "#07080a", roughness: .9, side: THREE.DoubleSide })
  );
  backdrop.position.set(0, (RIG_Y - 6) / 2, LED.centerZ);
  stage.add(backdrop);
  for (let i = 0; i <= 24; i += 1) {
    const p = ledPoint(-LED_HALF + i * LED_HALF * 2 / 24).add(new THREE.Vector3(0, 0, -.6));
    colliders.push(boxCollider(p.x, 9, p.z, 5.6, 18, 1.2));
  }
  const videoScreens = [];
  for (let k = -2; k <= 2; k += 1) {
    const phi = k * PANEL_STEP;
    const material = k === 0
      ? themed(new THREE.MeshBasicMaterial({ toneMapped: false }), t => panelTexture(true, k, t))
      : new THREE.MeshBasicMaterial({ map: panelTexture(false, k), toneMapped: false });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(LED.panelWidth, LED.panelHeight), material);
    panel.position.copy(ledPoint(phi, LED.panelBottom + LED.panelHeight / 2));
    panel.rotation.y = -phi;
    panel.userData.aspect = LED.panelWidth / LED.panelHeight;
    stage.add(panel);
    const frame = makeBox(stage, [LED.panelWidth + .6, LED.panelHeight + .6, .4], [0, 0, 0], materials.black);
    frame.position.copy(ledPoint(phi, LED.panelBottom + LED.panelHeight / 2)).add(new THREE.Vector3(0, 0, -.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), -phi));
    frame.rotation.y = -phi;
    videoScreens.push({ mesh: panel, frame, k, originalMaterial: material, group: k === 0 ? "main" : "side" });
  }
  // Giant layout: one screen in the middle of the LED wall, as big as fits between the deck and the lighting rig,
  // resized to the video's own aspect so the picture fills it with no black bars. In that layout the front truss
  // and everything hung on it rise by `lift`, so the screen runs on up past the rig (16:9: about 59 x 33 m).
  // Curved on the wall's arc, in front of the black backdrop: a flat screen that wide sat behind the backdrop's
  // forward-bowing sides (3.7 m at 16:9), which hid both its edges below the rig.
  const GIANT = { bottom: DECK.height + .4, top: RIG_Y - 1.2, lift: 12, radius: LED.radius - .5 };
  const arc = (radius, width, tiles = 1) => {
    const half = width / 2 / radius;
    const geometry = new THREE.CylinderGeometry(radius, radius, 1, Math.max(8, Math.ceil(80 * half / LED_HALF)), 1, true, Math.PI - half, half * 2);
    geometry.scale(-1, 1, 1); // mirrored so its front faces (and the picture) read from inside the arc
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * tiles);
    return geometry;
  };
  const giant = {
    mesh: new THREE.Mesh(arc(GIANT.radius, 1), videoScreens.find(({ k }) => k === 0).originalMaterial),
    frame: new THREE.Mesh(arc(GIANT.radius + .3, 1), materials.black),
    group: "giant"
  };
  giant.originalMaterial = giant.mesh.material;
  stage.add(giant.mesh, giant.frame);
  giant.mesh.visible = giant.frame.visible = false;
  // tiles > 1 repeats the picture across the screen (the 2:1 idle logo on the 32:9 screen).
  const fitGiant = (aspect, tiles = 1) => {
    const height = Math.min(GIANT.top + GIANT.lift - GIANT.bottom, LED.length / aspect);
    const width = height * aspect;
    giant.mesh.geometry.dispose();
    giant.mesh.geometry = arc(GIANT.radius, width, tiles);
    giant.mesh.scale.y = height;
    giant.mesh.position.set(0, GIANT.bottom + height / 2, LED.centerZ);
    giant.frame.geometry.dispose();
    giant.frame.geometry = arc(GIANT.radius + .3, width + .6);
    giant.frame.scale.y = height + .6;
    giant.frame.position.copy(giant.mesh.position);
    giant.mesh.userData.aspect = aspect;
  };
  fitGiant(LED.panelWidth / LED.panelHeight);
  // Fixed-shape giant layouts (2.39:1, 32:9, 16:9 over the LED floor); null follows the video's own shape.
  let giantShape = null;

  // LED floor layout: the whole deck top is a screen, seen from the stands above. The picture repeats on its two
  // halves (38 x 22 m each, close to 16:9), so it fills the floor; a little dimmed, as floors run.
  const floorGeometry = new THREE.PlaneGeometry(DECK.x * 2, DECK.front - DECK.back);
  const floorUv = floorGeometry.attributes.uv;
  for (let i = 0; i < floorUv.count; i += 1) floorUv.setX(i, floorUv.getX(i) * 2);
  const floorIdle = videoScreens.find(({ k }) => k === 1).originalMaterial; // starry side-panel art
  floorIdle.map.wrapS = THREE.RepeatWrapping;
  const ledFloor = { mesh: new THREE.Mesh(floorGeometry, floorIdle), group: "giant" };
  ledFloor.originalMaterial = ledFloor.mesh.material;
  ledFloor.mesh.rotation.x = -Math.PI / 2; // picture's top toward the back of the stage
  ledFloor.mesh.position.set(0, DECK.height + .02, (DECK.front + DECK.back) / 2);
  ledFloor.mesh.userData.aspect = DECK.x / (DECK.front - DECK.back);
  ledFloor.mesh.userData.tiles = 2;
  ledFloor.mesh.userData.gain = .75;
  ledFloor.mesh.visible = false;
  stage.add(ledFloor.mesh);

  // Wall layout: the whole LED arc, deck to rig, as one curved screen (~125 x 21 m). One 16:9 picture would leave
  // most of it black, so the picture repeats across three tiles (UVs run 0-3); the idle logo repeats the same way.
  const WALL_TILES = 3;
  const wallHeight = GIANT.top - GIANT.bottom;
  const wallGeometry = new THREE.CylinderGeometry(GIANT.radius, GIANT.radius, wallHeight, 160, 1, true, Math.PI - LED_HALF, LED_HALF * 2);
  wallGeometry.scale(-1, 1, 1); // mirrored so its front faces (and the picture) read from inside the arc
  const wallUv = wallGeometry.attributes.uv;
  for (let i = 0; i < wallUv.count; i += 1) wallUv.setX(i, wallUv.getX(i) * WALL_TILES);
  const wall = { mesh: new THREE.Mesh(wallGeometry, giant.originalMaterial), group: "giant" };
  wall.originalMaterial = wall.mesh.material;
  wall.mesh.position.set(0, GIANT.bottom + wallHeight / 2, LED.centerZ);
  wall.mesh.userData.aspect = LED.length / WALL_TILES / wallHeight;
  wall.mesh.userData.tiles = WALL_TILES;
  wall.mesh.visible = false;
  stage.add(wall.mesh);

  // Close-up towers: a 9 x 16 m portrait screen either side of the stage, turned to the floor's centre.
  // Each shows the middle of a main-panel-shaped picture (UV crop), so it shares the panels' video material: a
  // portrait video fills it exactly, a landscape one shows its middle third.
  const TOWER = { width: 9, height: 16, bottom: 3 };
  const towerCrop = (TOWER.width / TOWER.height) / (LED.panelWidth / LED.panelHeight);
  const towers = [-1, 1].map(side => {
    const geometry = new THREE.PlaneGeometry(TOWER.width, TOWER.height);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, .5 + (uv.getX(i) - .5) * towerCrop);
    const material = videoScreens.find(({ k }) => k === side).originalMaterial; // starry side-panel art when idle
    const mesh = new THREE.Mesh(geometry, material);
    // Out past the outer side panels (they end ~61 m out), so from the floor neither covers the other.
    const centre = new THREE.Vector3(side * 56, TOWER.bottom + TOWER.height / 2, -24);
    mesh.position.copy(centre);
    mesh.lookAt(0, centre.y, 40);
    mesh.userData.aspect = LED.panelWidth / LED.panelHeight;
    const frame = makeBox(stage, [TOWER.width + .6, TOWER.height + .6, .4], [0, 0, 0], materials.black);
    frame.position.copy(centre);
    frame.quaternion.copy(mesh.quaternion);
    frame.translateZ(-.3);
    const leg = makeBox(stage, [1.2, TOWER.bottom, .8], [centre.x, TOWER.bottom / 2, centre.z], materials.black);
    stage.add(mesh);
    return { mesh, frame, leg, originalMaterial: material, group: "tower" };
  });
  // On in every layout; in front of the wall's ends they hide part of it, which the switch leaves to the viewer.
  let towersOn = true;
  const showTowers = () => { for (const { mesh, frame, leg } of towers) mesh.visible = frame.visible = leg.visible = towersOn; };
  const setTowers = on => { towersOn = on; showTowers(); };

  // Overhead rig: towers behind the LED, a curved front truss above it and two straight trusses behind.
  for (const x of [-36, -26, -12, 12, 26, 36]) {
    makeBox(still, [.6, RIG_Y, .6], [x, RIG_Y / 2, -59.5], trussMat);
    colliders.push(boxCollider(x, RIG_Y / 2, -59.5, .6, RIG_Y, .6));
  }
  const rigParts = new THREE.Group(); // the front truss and its lamps, merged below
  const frontTruss = [];
  for (let i = 0; i <= 60; i += 1) frontTruss.push(ledPoint(-LED_HALF * .92 + i * LED_HALF * 1.84 / 60, RIG_Y).add(new THREE.Vector3(0, 0, 1.5)));
  rigParts.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(frontTruss), 120, .45, 6), trussMat));
  makeBox(rigParts, [76, .7, .7], [0, RIG_Y, -52], trussMat);
  const backBeam = makeBox(still, [76, .7, .7], [0, RIG_Y, -59.5], trussMat);
  backBeam.userData.walkable = true;
  walkables.push(backBeam);
  for (let i = 0; i <= 6; i += 1) makeBox(rigParts, [.5, .5, 7.5], [-36 + i * 12, RIG_Y, -55.75], trussMat);
  lineArray(still, -60, -34, .55);
  lineArray(still, 60, -34, -.55);
  lineArray(still, -34, -40, .25);
  lineArray(still, 34, -40, -.25);

  // Climbable ladders on the outer rig towers, with a landing on the back truss.
  const ladderTexture = makeCanvasTexture((ctx, width, height) => {
    ctx.fillStyle = "#30383b";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#7d8584";
    ctx.fillRect(23, 0, 9, height);
    ctx.fillRect(width - 32, 0, 9, height);
    for (let y = 28; y < height; y += 29) {
      ctx.fillStyle = y % 58 < 29 ? "#dbb76c" : "#a9b1b0";
      ctx.fillRect(30, y, width - 60, 6);
    }
  }, 256, 1024);
  const ladderMaterial = new THREE.MeshStandardMaterial({ map: ladderTexture, color: "#c7cecb", roughness: .66, metalness: .34, side: THREE.DoubleSide });
  for (const x of [-26, 26]) {
    const ladder = new THREE.Mesh(new THREE.PlaneGeometry(2.2, RIG_Y - DECK.height), ladderMaterial);
    ladder.position.set(x, DECK.height + (RIG_Y - DECK.height) / 2, -59.1);
    ladder.userData.climbable = true;
    ladder.userData.climbBounds = { minY: DECK.height, maxY: RIG_Y + 1.85, halfWidth: 1.1 };
    still.add(ladder);
    climbables.push(ladder);
    colliders.push(boxCollider(x, DECK.height + (RIG_Y - DECK.height) / 2, -59.1, 2.2, RIG_Y - DECK.height, .14));
    const landing = makeBox(still, [2.6, .28, 1.6], [x, RIG_Y, -58.3], trussMat);
    landing.userData.walkable = true;
    walkables.push(landing);
  }

  // Moving-head fixtures along the front truss; each throws a haze beam.
  const lamps = []; // every lamp and bulb flashes together, so one material per colour
  const lampMaterial = color => {
    const material = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    lamps.push({ material, base: material.color.clone() });
    return material;
  };
  const [warmLamp, coolLamp] = [lampMaterial("#ffcf7b"), lampMaterial("#ccecff")];
  const lampBox = new THREE.BoxGeometry(.7, .6, .6);
  const beams = new THREE.Group();
  const beamFade = makeCanvasTexture((ctx, width, height) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#fff");
    gradient.addColorStop(.45, "#777");
    gradient.addColorStop(1, "#000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }, 4, 128);
  const beamColors = ["#65d9ff", "#f4ca7b", "#c274ff", "#4bc8c3", "#ff765e", "#72a9ff"];
  const fixtureCount = 24;
  for (let i = 0; i < fixtureCount; i += 1) {
    const phi = -LED_HALF * .85 + i * LED_HALF * 1.7 / (fixtureCount - 1);
    const p = ledPoint(phi, RIG_Y - .6).add(new THREE.Vector3(0, 0, 1.5));
    const lamp = new THREE.Mesh(lampBox, i % 3 === 0 ? warmLamp : coolLamp);
    lamp.position.copy(p);
    rigParts.add(lamp);
    const length = 34;
    const geometry = new THREE.CylinderGeometry(.18, 4.2, length, 20, 1, true);
    geometry.translate(0, -length / 2, 0);
    const cone = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: beamColors[i % beamColors.length], alphaMap: beamFade, transparent: true, opacity: .07, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    }));
    // Beams hang from the fixture and lean toward the audience.
    cone.position.copy(p);
    cone.userData.baseX = -.35 - (i % 3) * .08;
    cone.userData.baseZ = (i - fixtureCount / 2) * .025;
    cone.rotation.set(cone.userData.baseX, 0, cone.userData.baseZ);
    beams.add(cone);
  }
  stage.add(beams);

  // Lasers (427 at the real show): thin additive rods fanned from the rig, shown on loud passages.
  const lasers = new THREE.Group();
  const laserGeometry = new THREE.CylinderGeometry(.03, .03, 120, 4, 1, true);
  laserGeometry.translate(0, 60, 0);
  for (let i = 0; i < 28; i += 1) {
    const laser = new THREE.Mesh(laserGeometry, new THREE.MeshBasicMaterial({ color: i % 2 ? "#3dff7a" : "#45d2ff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    const x = (i - 13.5) * 2.6;
    laser.position.set(x, RIG_Y + .4, -48);
    laser.userData.spread = (i - 13.5) * .06;
    laser.rotation.set(1.25, 0, laser.userData.spread);
    lasers.add(laser);
  }
  stage.add(lasers);
  const rig = mergeByMaterial(rigParts);
  stage.add(rig);
  const frontRig = [rig, beams, lasers]; // lifted above the giant screen (see GIANT.lift)

  // The row of warm bulbs above the screens, with the five coloured "神的孩子都在跳5球" set into it.
  const bulbGeometry = new THREE.SphereGeometry(.42, 12, 8);
  const bulbMaterial = lampMaterial("#ffcf86");
  const bulbs = new THREE.Group();
  const overScreens = [];  // bulbs and the five fixed balls above the screens; the big-screen layout hides them
  for (let i = 0; i <= 44; i += 1) {
    const phi = -LED_HALF * .98 + i * LED_HALF * 1.96 / 44;
    if ([-2, -1, 0, 1, 2].some(k => Math.abs(phi - k * PANEL_STEP) < .035)) continue;
    const bulb = new THREE.Mesh(bulbGeometry, bulbMaterial);
    bulb.position.copy(ledPoint(phi, BULB_Y)).add(new THREE.Vector3(0, 0, .8));
    bulbs.add(bulb);
  }
  overScreens.push(mergeByMaterial(bulbs));
  stage.add(overScreens[0]);
  const balls = [];
  const addBall = (radius, position, color, fixed) => {
    const material = new THREE.MeshBasicMaterial({ map: ledBallTexture(null), color, toneMapped: false });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 20), material);
    ball.position.copy(position);
    stage.add(ball);
    balls.push({ ball, phase: balls.length * 1.3, home: new THREE.Color(color), fixed });
    const top = fixed ? RIG_Y : 70;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, top - position.y), materials.darkSteel);
    cable.position.set(position.x, (top + position.y) / 2, position.z);
    (fixed ? stage : still).add(cable);
    if (fixed) overScreens.push(ball, cable);
  };
  ["#ff4d5e", "#ffd84a", "#ff5ad1", "#3fd0ff", "#4dff9a"].forEach((color, index) => {
    addBall(1.7, ledPoint((index - 2) * PANEL_STEP, BULB_Y + .3).add(new THREE.Vector3(0, 0, 1)), color, true);
  });
  // Five 3 m balls (600 LED panels each) hung high over the floor, glowing blue between songs.
  for (const [x, y, z] of [[-30, 34, -14], [24, 38, -24], [-6, 31, 12], [32, 30, 22], [-26, 36, 34]]) {
    addBall(1.5, new THREE.Vector3(x, y, z), "#3aa0ff", false);
  }

  // Rigging frame and delay PA hung from the roof centre.
  const frame = new THREE.Group();
  for (const [w, d, x, z] of [[34, .9, 0, 5], [34, .9, 0, -5], [.9, 10, 17, 0], [.9, 10, -17, 0]]) makeBox(frame, [w, 1.2, d], [x, 0, z], trussMat);
  frame.position.set(0, 46, -6);
  frame.rotation.y = .45;
  still.add(frame);
  for (const [x, z] of [[-14, -14], [14, 2]]) {
    const hang = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 24), materials.darkSteel);
    hang.position.set(x, 58, z);
    still.add(hang);
  }
  for (const [x, z, toward] of [[-36, 6, .9], [36, 6, -.9], [-30, 34, 2.4], [30, 34, -2.4]]) lineArray(still, x, z, toward, 40);

  // Props on the deck block the walker: a box round each (the stage group is not yet placed, so local = world).
  const solid = object => {
    const box = new THREE.Box3().setFromObject(object);
    colliders.push({ type: "box", minX: box.min.x, maxX: box.max.x, minY: box.min.y, maxY: box.max.y, minZ: box.min.z, maxZ: box.max.z });
  };
  redCar(still, -14, -43);
  solid(still.children[still.children.length - 1]);

  // Front-of-house mixing platform in the middle of the floor.
  const foh = makeBox(still, [12, 1, 8], [0, .5, 30], deckMat);
  foh.userData.walkable = true;
  walkables.push(foh);
  solid(makeBox(still, [10, .9, 1.2], [0, 1.45, 28.5], materials.black)); // no posts or roof: they framed the stage view
  // Stops short of the top like the decks, so a jump (about 1.1 m) lands on it.
  colliders.push(boxCollider(0, .3, 30, 12, .6, 8));
  stage.add(mergeByMaterial(still));

  const stageLights = [[-30, RIG_Y - 1, -50], [30, RIG_Y - 1, -50], [-12, RIG_Y - 1, -50], [12, RIG_Y - 1, -50]];
  const fixtures = [];
  for (const [x, y, z] of stageLights) {
    const light = new THREE.SpotLight("#f5dbab", 260, 90, Math.PI / 5, .55, 1.3);
    light.position.set(x, y, z);
    light.target.position.set(x * .4, DECK.height, -43);
    fixtures.push({ light, baseIntensity: 260 });
    scene.add(light, light.target);
  }
  // Wash lights thrown up onto the roof lattice: in the show photos the whole roof glows blue-purple.
  const washes = [];
  for (const [x, tx, tz] of [[-30, -45, 10], [0, 0, -5], [30, 45, 10]]) {
    const wash = new THREE.SpotLight("#5a4dff", 2600, 220, Math.PI / 4.5, .9, 1.2);
    wash.position.set(x, RIG_Y + 1, -50);
    wash.target.position.set(tx, 70, tz);
    washes.push(wash);
    scene.add(wash, wash.target);
  }
  // Audience wash from the front truss: the show photos have the floor crowd and lower stands lit lavender-white.
  // Mostly onto the side stands; a softer one onto the back of the floor so the crowd near the stage is not blown out.
  // Intensities matched by comparing band brightness of a 100-degree render with the Commons concert photo.
  for (const [x, tx, ty, tz, intensity] of [[-24, -58, 8, 20, 3800], [0, 0, 0, 45, 2000], [24, 58, 8, 20, 3800]]) {
    const wash = new THREE.SpotLight("#c8b8e8", intensity, 200, Math.PI / 4, 1, 1.2);
    wash.position.set(x, RIG_Y - 2, -40);
    wash.target.position.set(tx, ty, tz);
    scene.add(wash, wash.target);
  }
  scene.add(stage);

  const activeVideoMaterials = [];
  const ledLook = { value: 0 }; // shared by every video material: 1 draws the LED dot grid and lifts highlights into bloom
  // Screen glow: a playing video washes the whole house in its own average colour, as LED walls do at a real show
  // (a dark scene leaves the house dark). Sampled ~8 times a second: one pixel averaging 32 x 18 spots of the
  // screens' video texture, read back without waiting. (Reading it through a 2D canvas copied each full frame off the
  // GPU and stopped the page for 7-22 ms every time.)
  const GLOW = 4; // concert video averages dark (~20% grey), so its linear colour is small
  const glow = new THREE.HemisphereLight("#000000", "#000000", GLOW);
  scene.add(glow);
  const glowPixel = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const glowQuad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { map: { value: null } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0., 1.); }",
    fragmentShader: `uniform sampler2D map;
      void main() {
        vec3 sum = vec3(0.);
        for (int y = 0; y < 18; y++) for (int x = 0; x < 32; x++) sum += texture2D(map, (vec2(x, y) + .5) / vec2(32., 18.)).rgb;
        gl_FragColor = vec4(sum / 576., 1.);
      }`
  }));
  const glowBytes = new Uint8Array(4);
  let glowPending = false;
  const glowTarget = new THREE.Color();
  let glowVideo = null;
  let glowSampled = -1;
  const updateGlow = (time, delta) => {
    if (!glowVideo || glowVideo.paused) glowTarget.setRGB(0, 0, 0);
    else if (!glowPending && time - glowSampled > .12 && glowVideo.readyState >= glowVideo.HAVE_CURRENT_DATA) {
      glowSampled = time;
      glowPending = true;
      glowQuad.material.uniforms.map.value = activeVideoMaterials[0].texture;
      renderer.setRenderTarget(glowPixel);
      glowQuad.render(renderer);
      renderer.setRenderTarget(null);
      renderer.readRenderTargetPixelsAsync(glowPixel, 0, 0, 1, 1, glowBytes).then(([r, g, b]) => {
        glowTarget.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
        // Very dark footage gets up to 1.6x so the house still reads its colour; average concert video (~20% grey,
        // linear luminance ~0.03) is left as it is.
        const luminance = glowTarget.r * .2126 + glowTarget.g * .7152 + glowTarget.b * .0722;
        glowTarget.multiplyScalar(THREE.MathUtils.clamp(.03 / Math.max(luminance, 1e-4), 1, 1.6));
      }).catch(() => {}).finally(() => { glowPending = false; }); // a lost context just skips this sample
    }
    glow.color.lerp(glowTarget, Math.min(1, delta * 4)); // ~1/4 s: follows cuts without flicker
    glow.groundColor.copy(glow.color).multiplyScalar(.35);
  };
  // Music-only playback: the centre panel shows the track title over a live spectrum (redrawn ~20 times a second).
  const centre = videoScreens.find(({ group }) => group === "main");
  const nowCanvas = document.createElement("canvas");
  nowCanvas.width = 1024;
  nowCanvas.height = 512;
  const nowContext = nowCanvas.getContext("2d");
  const nowTexture = new THREE.CanvasTexture(nowCanvas);
  nowTexture.colorSpace = THREE.SRGBColorSpace;
  const nowMaterial = new THREE.MeshBasicMaterial({ map: nowTexture, toneMapped: false });
  let nowTitle = null;
  let nowDrawn = -1;
  const centreHasVideo = () => activeVideoMaterials.some(({ screenMesh }) => screenMesh === centre.mesh);
  const refreshCentre = () => {
    if (!centreHasVideo()) centre.mesh.material = nowTitle ? nowMaterial : centre.originalMaterial;
    // The giant screen and the wall mirror the centre panel (logo or now-playing) whenever they have no video.
    if (!activeVideoMaterials.some(({ screenMesh }) => screenMesh === giant.mesh)) {
      giant.mesh.material = centre.mesh.material;
      const aspect = giantShape ?? LED.panelWidth / LED.panelHeight;
      const tiles = Math.max(1, Math.round(aspect / 2)); // the logo is drawn 2:1
      fitGiant(aspect, tiles);
      const map = giant.mesh.material.map;
      if (tiles > 1 && map && map.wrapS !== THREE.RepeatWrapping) { map.wrapS = THREE.RepeatWrapping; map.needsUpdate = true; }
    }
    if (!activeVideoMaterials.some(({ screenMesh }) => screenMesh === wall.mesh)) {
      wall.mesh.material = centre.mesh.material;
      const map = wall.mesh.material.map; // the wall's UVs run 0-3: the picture must repeat, not smear its edge
      if (map && map.wrapS !== THREE.RepeatWrapping) { map.wrapS = THREE.RepeatWrapping; map.needsUpdate = true; }
    }
  };
  onThemeChange(() => refreshCentre()); // a new theme draws a new logo texture
  const showNowPlaying = title => {
    nowTitle = title || null;
    nowDrawn = -1;
    refreshCentre();
  };
  const drawNowPlaying = (spectrum, time) => {
    if (!nowTitle || centre.mesh.material !== nowMaterial || time - nowDrawn < .05) return;
    nowDrawn = time;
    const ctx = nowContext, w = nowCanvas.width, h = nowCanvas.height;
    const sky = ctx.createLinearGradient(0, 0, w, h);
    sky.addColorStop(0, "#160a2c");
    sky.addColorStop(1, "#08183a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // 48 bars over ~40 Hz-12 kHz on a log scale; the spectrum array is the analyser's byte data.
    const bars = 48, barWidth = w / bars;
    for (let i = 0; i < bars; i += 1) {
      let value = 0;
      if (spectrum) {
        const index = Math.min(spectrum.length - 1, Math.floor(2 * Math.pow(spectrum.length / 4, i / bars)));
        value = spectrum[index] / 255;
      }
      const barHeight = Math.max(4, value * h * .55);
      const hue = 190 + i * 2.6;
      ctx.fillStyle = `hsla(${hue},90%,${55 + value * 20}%,.9)`;
      ctx.fillRect(i * barWidth + 3, h - barHeight - 18, barWidth - 6, barHeight);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.font = "500 30px Arial, sans-serif";
    ctx.fillText("NOW PLAYING", w / 2, h * .17);
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "#8fd8ff";
    ctx.shadowBlur = 18;
    const title = nowTitle.replace(/\.[a-z0-9]{2,5}$/i, "");
    fitFont(ctx, title, "bold", 96, "Arial, sans-serif", w * .9);
    ctx.fillText(title, w / 2, h * .36);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(0,0,0,.25)";
    for (let x = 0; x < w; x += 12) ctx.fillRect(x, 0, 1.5, h);
    for (let y = 0; y < h; y += 12) ctx.fillRect(0, y, w, 1.5);
    nowTexture.needsUpdate = true;
  };
  const clearVideo = () => {
    for (const { screenMesh, originalMaterial, material, texture } of activeVideoMaterials) {
      screenMesh.material = originalMaterial;
      material.dispose();  // shared by screens of one shape; a second dispose is a no-op
      texture.dispose();
    }
    activeVideoMaterials.length = 0;
    glowVideo = null;
    refreshCentre();
  };
  const setVideo = (video, target = "all") => {
    clearVideo();
    // The giant screen and the wall take the video whatever the target: each is the only main screen in its layout.
    // The towers count as side screens.
    const groupOf = group => group === "tower" ? "side" : group;
    const targets = [...videoScreens, giant, wall, ledFloor, ...towers].filter(({ group, mesh }) => mesh.visible && (target === "all" || groupOf(group) === target || group === "giant"));
    if (!video.videoWidth || !video.videoHeight || !targets.length) return false;
    // One texture for every screen: each VideoTexture re-uploads the full frame, so five of them cost five uploads
    // per video frame (the stutter on long 1080p films). One material per screen shape (aspect and tiles).
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    // Mipmaps give the bar fill its blur for free (one small mip level) and steady the picture on far screens.
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    // VideoTexture refreshes on requestVideoFrameCallback, which only fires for frames Chrome presents on the page;
    // when it drops most of them (seen: 11 of 12 on a 165 Hz laptop) the screens update twice a second. Also upload
    // whenever a new frame has been decoded (once per video frame, not per render frame).
    // Black bars baked into the file (a 2.39:1 film inside a 16:9 frame) are cropped off, so the picture fills the
    // screens. Measured on a few frames over the first ~20 s, keeping the thinnest bars seen: a dark shot is never
    // mistaken for bars. crop = left, bottom, width, height of the picture inside the frame (UV).
    const crop = { value: new THREE.Vector4(0, 0, 1, 1) };
    const probe = document.createElement("canvas");
    probe.width = probe.height = 64;
    const probeContext = probe.getContext("2d", { willReadFrequently: true });
    let bars = [32, 32], probes = 0, probed = -Infinity;
    const findBars = () => {
      probeContext.drawImage(video, 0, 0, 64, 64);
      const px = probeContext.getImageData(0, 0, 64, 64).data;
      const dark = (x, y) => Math.max(px[(y * 64 + x) * 4], px[(y * 64 + x) * 4 + 1], px[(y * 64 + x) * 4 + 2]) < 28;
      const run = (line, from, step) => { let n = 0; while (n < 32 && line(from + n * step)) n += 1; return n; };
      const row = y => { for (let x = 0; x < 64; x += 1) if (!dark(x, y)) return false; return true; };
      const col = x => { for (let y = 0; y < 64; y += 1) if (!dark(x, y)) return false; return true; };
      const top = run(row, 0, 1);
      if (top === 32) return; // an all-black frame says nothing
      const found = [Math.min(run(col, 0, 1), run(col, 63, -1)), Math.min(top, run(row, 63, -1))];
      bars = bars.map((b, i) => Math.min(b, found[i]));
      const [bx, by] = bars.map(b => b >= 3 ? b / 64 : 0); // under ~5% is a soft edge, not a bar
      if (bx === crop.value.x && by === crop.value.y) return;
      crop.value.set(bx, by, 1 - 2 * bx, 1 - 2 * by);
      refit();
    };
    let decoded = -1;
    texture.update = () => {
      const count = video.getVideoPlaybackQuality?.().totalVideoFrames ?? Math.floor(video.currentTime * 30);
      if (count !== decoded && video.readyState >= video.HAVE_CURRENT_DATA) {
        decoded = count;
        texture.needsUpdate = true;
        const now = performance.now();
        if (probes < 8 && !video.paused && now - probed > 2500) {
          probes += 1;
          probed = now;
          try { findBars(); } catch { probes = 8; } // a cross-origin video can't be read: keep the full frame
        }
      }
    };
    const byShape = new Map();
    const contentAspect = () => video.videoWidth * crop.value.z / (video.videoHeight * crop.value.w);
    // Letterbox: the whole picture fits the screen; where the shapes differ, the bars get a blurred fill.
    const refit = () => {
      const aspect = contentAspect();
      lastAspect = aspect;
      for (const { screenAspect, letterbox } of byShape.values()) {
        letterbox.value.set(Math.max(1, screenAspect / aspect), Math.max(1, aspect / screenAspect));
      }
      if (giant.mesh.visible) fitGiant(giantShape ?? aspect);
    };
    const materialFor = (screenAspect, tiles, gain) => {
      const key = `${screenAspect}:${tiles}:${gain}`;
      if (byShape.has(key)) return byShape.get(key).material;
      const letterbox = { value: new THREE.Vector2(1, 1) };
      const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
      material.onBeforeCompile = shader => {
        shader.uniforms.uLetterbox = letterbox;
        shader.uniforms.uCrop = crop;
        shader.uniforms.uTiles = { value: tiles };
        shader.uniforms.uGain = { value: gain };
        shader.uniforms.uLed = ledLook;
        shader.uniforms.uCells = { value: new THREE.Vector2(270 * screenAspect, 270) }; // 270 LED rows per screen
        shader.fragmentShader = "uniform vec2 uLetterbox;\nuniform vec4 uCrop;\nuniform float uTiles;\nuniform float uGain;\nuniform float uLed;\nuniform vec2 uCells;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
          vec2 tileUv = vec2(uTiles > 1. ? fract(vMapUv.x) : vMapUv.x, vMapUv.y);
          vec2 boxUv = (tileUv - .5) * uLetterbox + .5;
          bool outside = any(lessThan(boxUv, vec2(0.))) || any(greaterThan(boxUv, vec2(1.)));
          vec2 uvScale = uLetterbox * uCrop.zw;
          // Explicit gradients: fract() above jumps at the wall's tile seams, which would pick the smallest mip there.
          vec4 texel = textureGrad(map, uCrop.xy + boxUv * uCrop.zw, dFdx(vMapUv) * uvScale, dFdy(vMapUv) * uvScale);
          if (outside) {
            // Bars: a dimmed, heavily blurred close-up of the same picture (as TV does around portrait clips).
            vec2 coverUv = uCrop.xy + ((tileUv - .5) * uLetterbox / max(uLetterbox.x, uLetterbox.y) + .5) * uCrop.zw;
            texel = vec4(0.);
            for (int i = 0; i < 5; i++) texel += textureLod(map, coverUv + .03 * vec2(i == 1 ? 1. : i == 2 ? -1. : 0., i == 3 ? 1. : i == 4 ? -1. : 0.), 5.);
            texel *= .2;
          }
          // Three leaves video textures sRGB-encoded; undecoded, the picture is washed out.
          #ifdef DECODE_VIDEO_TEXTURE
          texel = sRGBTransferEOTF(texel);
          #endif
          texel.rgb *= outside ? uGain * .45 : uGain;
          if (uLed > .5) {
            vec2 cell = vMapUv * uCells;
            // Round LEDs once a cell spans more than ~2 screen pixels; fades to the plain picture further away (no moire).
            float near = 1. - smoothstep(.25, .6, max(fwidth(cell.x), fwidth(cell.y)));
            // Gaps stay dim, not black (averages ~1, so the picture keeps its brightness); dot centres peak at 1.3,
            // so only highlights cross the bloom threshold (1.0).
            float dots = mix(.4, 1.3, smoothstep(.5, .2, length(fract(cell) - .5)));
            texel.rgb *= mix(1.08, dots, near);
          }
          diffuseColor *= texel;`);
      };
      byShape.set(key, { material, screenAspect, letterbox });
      return material;
    };
    for (const { mesh, originalMaterial } of targets) {
      const material = materialFor(mesh.userData.aspect, mesh.userData.tiles || 1, mesh.userData.gain ?? 1);
      mesh.material = material;
      activeVideoMaterials.push({ screenMesh: mesh, originalMaterial, material, texture });
    }
    refit();
    glowVideo = video;
    refreshCentre();
    return targets.length > 0;
  };

  let reactiveScale = .55;
  // Palettes by mood: warm and soft for ballads, saturated for big songs. A custom theme colour replaces them.
  const CALM = [["#ffb347", "#ff8a5c", "#ffd98a"], ["#f4ca7b", "#ff9e7a", "#ffe6b0"], ["#ffffff", "#f4ca7b", "#9fd8ff"]];
  const BRIGHT = [["#65d9ff", "#4f7dff", "#b06bff"], ["#ff4fa3", "#9b5cff", "#56e0ff"], ["#5dffb4", "#3ac8ff", "#f4ff7a"], ["#ff3d5a", "#ffb347", "#ffffff"]];
  let themePalette = null;
  let fixedColor = null; // 燈光顏色 set to one colour: every light holds it, playing or not
  let beamLevel = 1;     // 光束亮度: 0 hides the haze beams and lasers
  onThemeChange(theme => {
    if (!theme.color) { themePalette = null; return; }
    const base = new THREE.Color(theme.color);
    const hsl = {};
    base.getHSL(hsl);
    const shade = (h, l) => `#${new THREE.Color().setHSL((hsl.h + h + 1) % 1, Math.max(.5, hsl.s), l).getHexString()}`;
    themePalette = [[theme.color, shade(.08, .62), shade(-.08, .45)], [shade(0, .7), theme.color, shade(.5, .55)]];
  });
  const showColor = new THREE.Color();
  let palette = CALM[0];
  let pulse = 0;
  let swing = 0;
  let phase = 0;
  let lastTime = 0;
  let show = 0;     // 0 idle (house look) .. 1 a song is playing; fades in over ~1.5 s, out over ~3 s
  let strobe = 0;
  const pickPalette = mood => {
    if (fixedColor) { palette = [fixedColor]; return; }
    const pool = themePalette || (mood < .35 ? CALM : mood > .65 ? BRIGHT : [...CALM, ...BRIGHT]);
    palette = pool[Math.floor(Math.random() * pool.length)];
  };
  const setEnergy = ({ energy = 0, low = 0, high = 0, beat = false, mood = 0, playing = false } = {}, time) => {
    const delta = Math.min(.1, Math.max(0, time - lastTime));
    lastTime = time;
    const r = reactiveScale;
    show += ((playing && r > 0 ? 1 : 0) - show) * Math.min(1, delta * (playing ? 1.4 : .7));
    const level = THREE.MathUtils.clamp(energy * r, 0, 1) * show;
    const live = show > .05;
    const colored = live || fixedColor;
    if (beat && r > 0) {
      pulse = 1;
      swing += .4 + low * (.5 + mood);
      // Calm songs change colour now and then, intense songs on most beats.
      if (Math.random() < .08 + mood * .5) pickPalette(mood);
      // Strobe hit on strong beats in intense songs (beats are already at least .34 s apart: under 3 per second).
      if (mood > .7 && low > .45) strobe = 1;
    }
    pulse = Math.max(0, pulse - delta * 2.7);
    strobe = Math.max(0, strobe - delta * 9);
    updateGlow(time, delta);
    const kick = pulse * r * show;
    const flashWhite = strobe * r * show;
    // Accumulated phase so the sway speed can follow the mood without jumping.
    phase += delta * (.35 + mood * .9 + level * .6);
    beams.children.forEach((beam, index) => {
      const side = index % 2 ? 1 : -1;
      const sway = .08 + level * .3;
      beam.rotation.z = beam.userData.baseZ + side * sway * Math.sin(phase + index * .7 + swing);
      beam.rotation.x = beam.userData.baseX + .15 * Math.sin(phase * .7 + index * .4 + swing * .5) * (.3 + level);
      if (colored) beam.material.color.lerp(showColor.set(palette[index % palette.length]), .08);
      beam.material.opacity = (.045 + .02 * Math.sin(time * 1.25 + index * .9) + level * .1 + kick * .08) * beamLevel;
      beam.visible = beamLevel > 0;
    });
    // Lasers only for livelier songs.
    const laserGate = THREE.MathUtils.clamp((mood - .45) * 4, 0, 1) * show;
    const laserOpacity = beamLevel * laserGate * (high * r > .2 ? Math.min(.85, (high * r - .2) * 2.4 + kick * .4) : 0);
    lasers.visible = laserOpacity > 0; // 28 draw calls
    lasers.children.forEach((laser, index) => {
      laser.rotation.z = laser.userData.spread + Math.sin(phase * 1.6 + index * .5 + swing) * .25 * level;
      laser.rotation.x = 1.15 + Math.sin(time * .9 + index * .3) * .12;
      laser.material.opacity = laserOpacity;
    });
    fixtures.forEach(({ light, baseIntensity }, index) => {
      light.intensity = baseIntensity * (1 + level * .8 + kick * 1.1 + flashWhite * 2);
      if (index < 4) {
        light.color.lerp(showColor.set(colored ? palette[index % palette.length] : "#f5dbab"), .05);
        if (flashWhite > .5) light.color.set("#ffffff");
      }
    });
    // The five stage balls keep their own colours and pulse; the floating balls follow the show palette.
    for (const { ball, phase: ballPhase, home, fixed } of balls) {
      if (fixed) ball.material.color.copy(home).multiplyScalar(1 + kick * .8);
      else ball.material.color.lerp(colored ? showColor.set(palette[Math.floor(ballPhase) % palette.length]) : home, .06);
      ball.rotation.y = time * .12 + ballPhase;
    }
    for (const wash of washes) {
      wash.intensity = 2600 * (1 + level * .6 + kick * .5);
      wash.color.lerp(colored ? showColor.set(palette[0]) : showColor.set("#5a4dff"), .03);
    }
    if (roofLattice) {
      roofLattice.emissive.lerp(colored ? showColor.set(palette[0]) : showColor.set("#4a3dff"), .03);
      roofLattice.emissiveIntensity = .32 + level * .2 + kick * .15;
    }
    // Lamp row flashes on the beat and shimmers with the highs.
    const flash = 1 + kick * 2.2 + high * r * .6 * show + flashWhite * 2;
    for (const { material, base } of lamps) material.color.copy(base).multiplyScalar(flash);
  };
  const setGlowLevel = value => { glow.intensity = GLOW * value; };
  const setLedLook = on => { ledLook.value = on ? 1 : 0; };
  const setReactiveScale = value => { reactiveScale = THREE.MathUtils.clamp(value, 0, 1); };
  const setBeamLevel = value => { beamLevel = THREE.MathUtils.clamp(value, 0, 1.5); };
  const setLightColor = color => { fixedColor = color; if (color) palette = [color]; else pickPalette(0); };
  // "five": the 5525 concert layout. "big": three panels 1.75x larger across the same arc (bulbs and balls above
  // are hidden to make room). Returns the main panel's centre height and scale for the cinema framing.
  const BIG = 1.49; // 33.4 x 18.8 m panels, as tall as fits under the rig
  let screenScale = 1;
  // Big and giant screens rise above the 19 m black backdrop; stretch it so the screens' edges stay on black
  // (otherwise black letterbox bars show against the lit wall above 19 m and the screen reads as a T).
  const backdropHeight = RIG_Y - 6;
  const GIANT_SHAPES = { giant: null, giant239: 2.39, giant329: 32 / 9, floor: 16 / 9 };
  let lastAspect = null; // the playing video's shape, crop included
  const setScreenLayout = layout => {
    const big = layout === "big";
    const giantOn = layout in GIANT_SHAPES;
    const wallOn = layout === "wall";
    giantShape = GIANT_SHAPES[layout] ?? null;
    giant.mesh.visible = giant.frame.visible = giantOn;
    wall.mesh.visible = wallOn;
    ledFloor.mesh.visible = layout === "floor";
    if (giantOn) fitGiant(giantShape ?? lastAspect ?? LED.panelWidth / LED.panelHeight);
    const tall = big || giantOn || wallOn;
    // The giant screen brings its own black frame above the rig, so the backdrop stops at the rig in every tall layout.
    backdrop.scale.y = tall ? RIG_Y / backdropHeight : 1;
    backdrop.position.y = (tall ? RIG_Y : backdropHeight) / 2;
    for (const object of frontRig) object.position.y = (object.userData.baseY ??= object.position.y) + (giantOn ? GIANT.lift : 0);
    screenScale = big ? BIG : 1;
    const step = big ? (LED.panelWidth * BIG + LED.gap) / LED.radius : PANEL_STEP;
    const y = LED.panelBottom + LED.panelHeight * screenScale / 2;
    for (const { mesh, frame, k } of videoScreens) {
      const shown = !giantOn && !wallOn && (!big || Math.abs(k) < 2);
      mesh.visible = frame.visible = shown;
      if (!shown) continue;
      const phi = k * step;
      mesh.scale.set(screenScale, screenScale, 1);
      mesh.position.copy(ledPoint(phi, y));
      mesh.rotation.y = -phi;
      frame.scale.set(screenScale, screenScale, 1);
      frame.position.copy(ledPoint(phi, y)).add(new THREE.Vector3(0, 0, -.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), -phi));
      frame.rotation.y = -phi;
    }
    for (const object of overScreens) object.visible = !tall;
    showTowers();
    refreshCentre();
  };
  // Cinema frames the main picture: the giant screen, the wall's middle tile, or the centre panel.
  const mainScreen = () => giant.mesh.visible ? { y: giant.mesh.position.y, scale: giant.mesh.scale.y / LED.panelHeight }
    : wall.mesh.visible ? { y: wall.mesh.position.y, scale: wallHeight / LED.panelHeight }
    : { y: LED.panelBottom + LED.panelHeight * screenScale / 2, scale: screenScale };

  return { stage, beams, colliders, setVideo, clearVideo, hasVideo: () => activeVideoMaterials.length > 0, setScreenLayout, setTowers, mainScreen, setEnergy, setReactiveScale, setGlowLevel, setLedLook, setBeamLevel, setLightColor, showNowPlaying, drawNowPlaying, showLevel: () => show };
}
