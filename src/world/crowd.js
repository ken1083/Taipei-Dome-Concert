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
  // Beyond NEAR_LOD a fan is a few pixels tall: the 24-triangle box body of the stand figures (the 124-triangle
  // capsule body cost a million triangles a frame across the floor).
  const farBodyGeometry = makeStandPersonGeometry(false);
  const farHeadGeometry = new THREE.IcosahedronGeometry(.115, 0);
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .93, metalness: 0 });
  const headMaterial = new THREE.MeshStandardMaterial({ color: "#d5b8a2", roughness: .88 });
  const body = new THREE.InstancedMesh(bodyGeometry, bodyMaterial, people.length);
  const head = new THREE.InstancedMesh(headGeometry, headMaterial, people.length);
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
  scene.add(body, head);
  // Far people in chunks for frustum culling; splitDetail refills each chunk without its near people.
  const floorGroups = groupByChunk(people.length, i => [people[i].x, people[i].z]);
  const farBodies = chunkedInstances(scene, farBodyGeometry, bodyMaterial, floorGroups, (mesh, slot, i) => {
    mesh.setMatrixAt(slot, bodyMatrices[i]);
    mesh.setColorAt(slot, bodyColors[i]);
  });
  const farHeads = chunkedInstances(scene, farHeadGeometry, headMaterial, floorGroups, (mesh, slot, i) => {
    mesh.setMatrixAt(slot, headMatrices[i]);
    mesh.setColorAt(slot, headColors[i]);
  });

  // Level of detail: people within NEAR_LOD of the camera get the full model. Re-split only after the camera moves.
  const NEAR_LOD = 15;
  const lastSplit = new THREE.Vector3(Infinity, 0, 0);
  function splitDetail(camera) {
    if (camera.position.distanceToSquared(lastSplit) < 4) return;
    lastSplit.copy(camera.position);
    let near = 0;
    floorGroups.forEach((indices, g) => {
      let far = 0;
      for (const i of indices) {
        const person = people[i];
        const close = Math.hypot(person.x - camera.position.x, person.z - camera.position.z) < NEAR_LOD;
        const [b, h, n] = close ? [body, head, near++] : [farBodies[g], farHeads[g], far++];
        b.setMatrixAt(n, bodyMatrices[i]);
        b.setColorAt(n, bodyColors[i]);
        h.setMatrixAt(n, headMatrices[i]);
        h.setColorAt(n, headColors[i]);
      }
      farBodies[g].count = farHeads[g].count = far;
    });
    body.count = head.count = near;
    for (const mesh of [body, head, ...farBodies, ...farHeads]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    // The near set moves with the camera: let the renderer recompute its bounds (null = compute on next cull).
    body.boundingSphere = head.boundingSphere = null;
  }

  // Stands: one simple figure per sold seat, facing the stage, in the dark outfit colours of the floor.
  const standPositions = [];
  for (let i = 0; i < audience.length; i += 3) {
    if (clearOfStations(audience[i], audience[i + 2], audience[i + 1])) standPositions.push(audience[i], audience[i + 1], audience[i + 2]);
  }
  const standCount = standPositions.length / 3;
  const standGroups = groupByChunk(standCount, i => [standPositions[i * 3], standPositions[i * 3 + 2]]);
  chunkedInstances(scene, makeStandPersonGeometry(), new THREE.MeshLambertMaterial({ color: "#5c5c66" }), standGroups, (mesh, slot, i) => {
    const x = standPositions[i * 3], y = standPositions[i * 3 + 1], z = standPositions[i * 3 + 2];
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, Math.atan2(x - STAGE_TARGET.x, z - STAGE_TARGET.z), 0);
    dummy.scale.set(.9 + random() * .2, .88 + random() * .2, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(slot, dummy.matrix);
    mesh.setColorAt(slot, color.set(outfits[Math.floor(random() * outfits.length)]));
  });

  // Light sticks: one per person, held about 1.6 m up (floor people scale with their height).
  const holders = new Float32Array(people.length * 3 + standPositions.length);
  people.forEach((p, i) => holders.set([p.x + (random() - .5) * .35, 1.6 * p.scale / 1.03, p.z], i * 3));
  for (let i = 0; i < standCount; i += 1) {
    holders.set([standPositions[i * 3] + (random() - .5) * .3, standPositions[i * 3 + 1] + 1.55, standPositions[i * 3 + 2]], (people.length + i) * 3);
  }
  const lightSticks = buildLightSticks(scene, holders, random);

  return {
    count: people.length + standCount,
    lightSticks,
    setReactiveScale: lightSticks.setReactiveScale,
    animate(time, levels, camera) {
      if (camera) splitDetail(camera);
      lightSticks.animate(time, levels);
    }
  };
}
