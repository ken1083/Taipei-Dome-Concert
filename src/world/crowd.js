import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STAGE_SHIFT, STAGE_TARGET, fieldRadius } from "./layout.js";
import { STATIONS } from "./stations.js";
import { buildLightSticks } from "./lightsticks.js";
import { chunkedInstances, groupByChunk } from "./chunks.js";

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makePersonGeometry(lowDetail = false) {
  const parts = [];
  const add = (geometry, position, rotation = [0, 0, 0]) => {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(1, 1, 1)
    );
    geometry.applyMatrix4(matrix);
    parts.push(geometry);
  };
  // Far people are a few pixels tall: same silhouette, 144 triangles with the head instead of 902.
  const [cap, radial] = lowDetail ? [1, 6] : [5, 9];
  const [limbCap, limbRadial] = lowDetail ? [1, 3] : [4, 7];
  add(new THREE.CapsuleGeometry(.18, .48, cap, radial), [0, .94, 0]);
  add(new THREE.CapsuleGeometry(.085, .36, limbCap, limbRadial), [-.105, .31, 0]);
  add(new THREE.CapsuleGeometry(.085, .36, limbCap, limbRadial), [.105, .31, 0]);
  add(new THREE.CapsuleGeometry(.06, .38, limbCap, limbRadial), [-.235, .91, 0], [0, 0, -.12]);
  add(new THREE.CapsuleGeometry(.06, .38, limbCap, limbRadial), [.235, .91, 0], [0, 0, .12]);
  add(new THREE.CylinderGeometry(.07, .08, .13, lowDetail ? 4 : 8), [0, 1.38, 0]);
  const merged = mergeGeometries(parts, false);
  parts.forEach(part => part.dispose());
  return merged;
}

// Nobody stands where a viewing station puts the camera.
const clearOfStations = (x, z, y) => !STATIONS.some(s => Math.abs(s.y - y) < 1.5 && Math.hypot(s.x - x, s.z - z) < .75);

// Stand people are seen from tens of metres away: a 32-triangle figure (legs, torso, head) is enough.
function makeStandPersonGeometry(withHead = true) {
  const legs = new THREE.BoxGeometry(.3, .8, .2).translate(0, .4, 0);
  const torso = new THREE.BoxGeometry(.42, .62, .24).translate(0, 1.11, 0);
  const head = new THREE.OctahedronGeometry(.13).translate(0, 1.55, 0);
  const merged = mergeGeometries([legs.toNonIndexed(), torso.toNonIndexed(), ...(withHead ? [head] : [])], false);
  [legs, torso, head].forEach(g => g.dispose());
  return merged;
}

// Far fans are paper figures: one camera-facing card (2 triangles) with a drawn silhouette, as stadium games do
// with distant crowds. Red marks the body (tinted by the instance colour), black the head (tinted too in the stands,
// where fans are seen from behind; skin on the floor, seen from the stage).
const CARD = { width: .55, height: 1.75 };
let silhouette = null;
function silhouetteTexture() {
  if (silhouette) return silhouette;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 204;
  const ctx = canvas.getContext("2d");
  const px = 64 / CARD.width;                       // pixels per metre
  const y = metres => canvas.height - metres * px;  // canvas y of a height above the feet
  ctx.fillStyle = "#ff0000";
  ctx.beginPath();
  ctx.roundRect(32 - .21 * px, y(1.43), .42 * px, .65 * px, .09 * px);   // torso and shoulders
  ctx.roundRect(32 - .27 * px, y(1.36), .1 * px, .58 * px, .05 * px);    // arms
  ctx.roundRect(32 + .17 * px, y(1.36), .1 * px, .58 * px, .05 * px);
  ctx.roundRect(32 - .15 * px, y(.82), .13 * px, .82 * px, .04 * px);    // legs
  ctx.roundRect(32 + .02 * px, y(.82), .13 * px, .82 * px, .04 * px);
  ctx.fill();
  ctx.fillStyle = "#000000";
  ctx.beginPath();
  ctx.ellipse(32, y(1.56), .11 * px, .13 * px, 0, 0, Math.PI * 2);      // head
  ctx.fill();
  silhouette = new THREE.CanvasTexture(canvas);
  return silhouette;
}
function cardGeometry() {
  return new THREE.PlaneGeometry(CARD.width, CARD.height).translate(0, CARD.height / 2, 0);
}
// Lambert, so the cards take the same stage and house light as the 3D fans. The vertex shader turns each card to
// face the camera round its vertical axis (keeping the instance's width and height scale) and points its normal
// at the camera; the instance's own rotation is ignored.
function cardMaterial(color, head = null) {
  const material = new THREE.MeshLambertMaterial({ color, map: silhouetteTexture(), alphaTest: .5 });
  material.onBeforeCompile = shader => {
    shader.uniforms.uHead = { value: new THREE.Color(head ?? "#000000") };
    shader.uniforms.uHeadSkin = { value: head ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        vec3 cardCentre = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 cardFace = cameraPosition - cardCentre;
        cardFace.y = 0.0;
        cardFace = length(cardFace) > 1e-4 ? normalize(cardFace) : vec3(0.0, 0.0, 1.0);
        vec3 cardRight = vec3(cardFace.z, 0.0, -cardFace.x);
        vec2 cardScale = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));`)
      .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>
        transformedNormal = normalize((viewMatrix * vec4(cardFace, 0.0)).xyz);`)
      .replace("#include <project_vertex>", `
        vec4 mvPosition = viewMatrix * vec4(cardCentre + cardRight * position.x * cardScale.x + vec3(0.0, position.y * cardScale.y, 0.0), 1.0);
        gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = "uniform vec3 uHead;\nuniform float uHeadSkin;\n" + shader.fragmentShader
      .replace("#include <map_fragment>", `vec4 card = texture2D(map, vMapUv);
        diffuseColor.a *= card.a;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        diffuseColor.rgb = mix(uHeadSkin > .5 ? uHead : diffuseColor.rgb, diffuseColor.rgb, step(.5, card.r));`);
  };
  return material;
}

// audience: x, y, z of every sold seat (from seating.js). The whole house is full and every person holds a stick.
export function buildCrowd(scene, audience) {
  const random = randomSource(530942);
  const people = [];
  // Concert floor: from the stage lip to the home-plate end, clear of the runway and STAGE B.
  // Laid out in the stage frame (see layout STAGE_SHIFT), then moved with the stage.
  for (let z = -35; z < 76; z += .92) {
    for (let x = -56; x < 56; x += .86) {
      const xx = x + (random() - .5) * .35;
      const zz = z + (random() - .5) * .32;
      if (Math.hypot(xx, zz + STAGE_SHIFT) > fieldRadius(Math.atan2(zz + STAGE_SHIFT, xx)) - 3) continue;
      if (Math.abs(xx) < 5.2 && zz < 9) continue;
      if (Math.abs(xx) < 9 && Math.abs(zz - 8) < 9) continue;
      if (Math.abs(xx) < 6.5 && zz > -20 && zz < -16) continue;
      if (Math.abs(xx) < 7.5 && zz > 25 && zz < 35) continue;
      // Floor seating blocks: lengthwise aisles and one cross aisle, as in the show photos.
      if ([18, 40].some(ax => Math.abs(Math.abs(xx) - ax) < .9) || Math.abs(zz - 20) < 1.1) continue;
      if (!clearOfStations(xx, zz + STAGE_SHIFT, 0)) continue;
      people.push({ x: xx, z: zz + STAGE_SHIFT, scale: .82 + random() * .42, hue: random() });
    }
  }
  const bodyGeometry = makePersonGeometry();
  const headGeometry = new THREE.SphereGeometry(.115, 12, 8);
  // Middle distance: the 24-triangle box body of the stand figures; beyond that, paper cards.
  const midBodyGeometry = makeStandPersonGeometry(false);
  const midHeadGeometry = new THREE.IcosahedronGeometry(.115, 0);
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .93, metalness: 0 });
  const headMaterial = new THREE.MeshStandardMaterial({ color: "#d5b8a2", roughness: .88 });
  const body = new THREE.InstancedMesh(bodyGeometry, bodyMaterial, people.length);
  const head = new THREE.InstancedMesh(headGeometry, headMaterial, people.length);
  const midBody = new THREE.InstancedMesh(midBodyGeometry, bodyMaterial, people.length);
  const midHead = new THREE.InstancedMesh(midHeadGeometry, headMaterial, people.length);
  const bodyMatrices = [], headMatrices = [], bodyColors = [], headColors = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const outfits = ["#252b31", "#45474c", "#46433e", "#5c4944", "#676a68", "#263942", "#81766a", "#373941", "#8b867d"];
  const skinTones = ["#c99d80", "#d5b197", "#b98267", "#dfc0a4", "#ac785e"];
  for (let i = 0; i < people.length; i += 1) {
    const person = people[i];
    dummy.position.set(person.x, 0, person.z);
    dummy.scale.set(.82 + random() * .32, person.scale, .82 + random() * .32);
    dummy.rotation.y = Math.atan2(-person.x, -52 + STAGE_SHIFT - person.z);
    dummy.updateMatrix();
    bodyMatrices.push(dummy.matrix.clone());
    bodyColors.push(new THREE.Color(outfits[Math.floor(person.hue * outfits.length)]));
    dummy.position.set(person.x, 1.53 * person.scale, person.z);
    dummy.rotation.y = Math.atan2(-person.x, -52 + STAGE_SHIFT - person.z);
    dummy.scale.setScalar(.9 + random() * .2);
    dummy.updateMatrix();
    headMatrices.push(dummy.matrix.clone());
    headColors.push(new THREE.Color(skinTones[Math.floor(random() * skinTones.length)]));
  }
  scene.add(body, head, midBody, midHead);
  // Far floor fans: paper cards in chunks for frustum culling; splitDetail refills each chunk without the nearer ones.
  const floorGroups = groupByChunk(people.length, i => [people[i].x, people[i].z]);
  const floorCards = chunkedInstances(scene, cardGeometry(), cardMaterial("#ffffff", "#c9a088"), floorGroups, (mesh, slot, i) => {
    mesh.setMatrixAt(slot, bodyMatrices[i]);
    mesh.setColorAt(slot, bodyColors[i]);
  });

  // Stands: one simple figure per sold seat, facing the stage, in the dark outfit colours of the floor.
  const standPositions = [];
  for (let i = 0; i < audience.length; i += 3) {
    if (clearOfStations(audience[i], audience[i + 2], audience[i + 1])) standPositions.push(audience[i], audience[i + 1], audience[i + 2]);
  }
  const standCount = standPositions.length / 3;
  const standMatrices = [], standColors = [];
  for (let i = 0; i < standCount; i += 1) {
    const x = standPositions[i * 3], y = standPositions[i * 3 + 1], z = standPositions[i * 3 + 2];
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, Math.atan2(x - STAGE_TARGET.x, z - STAGE_TARGET.z), 0);
    dummy.scale.set(.9 + random() * .2, .88 + random() * .2, 1);
    dummy.updateMatrix();
    standMatrices.push(dummy.matrix.clone());
    standColors.push(new THREE.Color(outfits[Math.floor(random() * outfits.length)]));
  }
  const standMaterial = new THREE.MeshLambertMaterial({ color: "#5c5c66" });
  const standNear = new THREE.InstancedMesh(makeStandPersonGeometry(), standMaterial, standCount);
  scene.add(standNear);
  const standGroups = groupByChunk(standCount, i => [standPositions[i * 3], standPositions[i * 3 + 2]]);
  const standCards = chunkedInstances(scene, cardGeometry(), cardMaterial("#5c5c66"), standGroups, (mesh, slot, i) => {
    mesh.setMatrixAt(slot, standMatrices[i]);
    mesh.setColorAt(slot, standColors[i]);
  });

  // Level of detail by distance from the camera, re-split only after it moves 2 m (once per station, but every
  // ~0.5 s while walking or flying on the stage). Floor: full model within 10 m, box figure to 20 m, card beyond.
  // Stands: box figure within 20 m, card beyond. Only chunks within 20 m of the old or new eye are refilled, and
  // only the filled part of each buffer is uploaded: refilling and re-uploading all ~45,000 people (about 12 MB)
  // on every split made walking on the stage stutter.
  const FULL = 10, CARD_FROM = 20;
  const lastSplit = new THREE.Vector3(Infinity, 0, 0);
  const previousEye = new THREE.Vector3();
  const put = (mesh, slot, matrix, colour) => {
    mesh.setMatrixAt(slot, matrix);
    mesh.setColorAt(slot, colour);
  };
  // Ground distance from a point to a chunk's bounds, never more than to any person in it (so a skip is safe).
  const within = (mesh, point) => Math.hypot(mesh.boundingSphere.center.x - point.x, mesh.boundingSphere.center.z - point.z) - mesh.boundingSphere.radius < CARD_FROM;
  const touched = (mesh, eye) => within(mesh, eye) || within(mesh, previousEye);
  const upload = (mesh, count) => {
    if (!count) return;
    for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
      if (!attribute) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * size);
      attribute.needsUpdate = true;
    }
  };
  function splitDetail(camera) {
    const eye = camera.position;
    if (eye.distanceToSquared(lastSplit) < 4) return;
    previousEye.copy(lastSplit);
    lastSplit.copy(eye);
    let full = 0, mid = 0, near = 0;
    floorGroups.forEach((indices, g) => {
      if (!touched(floorCards[g], eye)) return; // all cards before and after: left as it is
      let far = 0;
      for (const i of indices) {
        const person = people[i];
        const d = Math.hypot(person.x - eye.x, person.z - eye.z);
        if (d >= CARD_FROM) { put(floorCards[g], far++, bodyMatrices[i], bodyColors[i]); continue; }
        const [b, h, n] = d < FULL ? [body, head, full++] : [midBody, midHead, mid++];
        put(b, n, bodyMatrices[i], bodyColors[i]);
        put(h, n, headMatrices[i], headColors[i]);
      }
      floorCards[g].count = far;
      upload(floorCards[g], far);
    });
    standGroups.forEach((indices, g) => {
      if (!touched(standCards[g], eye)) return;
      let far = 0;
      for (const i of indices) {
        const close = Math.hypot(standPositions[i * 3] - eye.x, standPositions[i * 3 + 1] - eye.y, standPositions[i * 3 + 2] - eye.z) < CARD_FROM;
        put(close ? standNear : standCards[g], close ? near++ : far++, standMatrices[i], standColors[i]);
      }
      standCards[g].count = far;
      upload(standCards[g], far);
    });
    body.count = head.count = full;
    midBody.count = midHead.count = mid;
    standNear.count = near;
    const unchunked = [body, head, midBody, midHead, standNear];
    for (const mesh of unchunked) upload(mesh, mesh.count);
    // These sets move with the camera: let the renderer recompute their bounds (null = compute on next cull).
    for (const mesh of unchunked) mesh.boundingSphere = null;
  }

  // Light sticks: one per person, held about 1.6 m up (floor people scale with their height).
  const holders = new Float32Array(people.length * 3 + standPositions.length);
  people.forEach((p, i) => holders.set([p.x + (random() - .5) * .35, 1.6 * p.scale / 1.03, p.z], i * 3));
  for (let i = 0; i < standCount; i += 1) {
    holders.set([standPositions[i * 3] + (random() - .5) * .3, standPositions[i * 3 + 1] + 1.55, standPositions[i * 3 + 2]], (people.length + i) * 3);
  }
  const lightSticks = buildLightSticks(scene, holders, random);

  const peopleMeshes = [body, head, midBody, midHead, standNear, ...floorCards, ...standCards];
  let showPeople = true;
  return {
    count: people.length + standCount,
    setPeopleVisible(on) {
      showPeople = on;
      for (const mesh of peopleMeshes) mesh.visible = on;
      lastSplit.set(Infinity, 0, 0); // the camera may have moved while hidden
    },
    lightSticks,
    setReactiveScale: lightSticks.setReactiveScale,
    animate(time, levels, camera) {
      if (camera && showPeople) splitDetail(camera);
      lightSticks.animate(time, levels);
    }
  };
}
