import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STAGE_SHIFT, fieldRadius } from "./layout.js";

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

export function buildCrowd(scene) {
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
      people.push({ x: xx, z: zz + STAGE_SHIFT, scale: .82 + random() * .42, hue: random() });
    }
  }
  const bodyGeometry = makePersonGeometry();
  const headGeometry = new THREE.SphereGeometry(.115, 12, 8);
  const farBodyGeometry = makePersonGeometry(true);
  const farHeadGeometry = new THREE.IcosahedronGeometry(.115, 0);
  const bodyMaterial = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: .93, metalness: 0 });
  const headMaterial = new THREE.MeshStandardMaterial({ color: "#d5b8a2", roughness: .88 });
  const body = new THREE.InstancedMesh(bodyGeometry, bodyMaterial, people.length);
  const head = new THREE.InstancedMesh(headGeometry, headMaterial, people.length);
  const farBody = new THREE.InstancedMesh(farBodyGeometry, bodyMaterial, people.length);
  const farHead = new THREE.InstancedMesh(farHeadGeometry, headMaterial, people.length);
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
  scene.add(body, head, farBody, farHead);

  // Level of detail: people within NEAR_LOD of the camera get the full model. Re-split only after the camera moves.
  const NEAR_LOD = 15;
  const lastSplit = new THREE.Vector3(Infinity, 0, 0);
  function splitDetail(camera) {
    if (camera.position.distanceToSquared(lastSplit) < 4) return;
    lastSplit.copy(camera.position);
    let near = 0, far = 0;
    for (let i = 0; i < people.length; i += 1) {
      const person = people[i];
      const close = Math.hypot(person.x - camera.position.x, person.z - camera.position.z) < NEAR_LOD;
      const [b, h, n] = close ? [body, head, near++] : [farBody, farHead, far++];
      b.setMatrixAt(n, bodyMatrices[i]);
      b.setColorAt(n, bodyColors[i]);
      h.setMatrixAt(n, headMatrices[i]);
      h.setColorAt(n, headColors[i]);
    }
    body.count = head.count = near;
    farBody.count = farHead.count = far;
    for (const mesh of [body, head, farBody, farHead]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  let reactiveScale = .45;
  const showColors = ["#7fe6ff", "#ff5fa8", "#ffd36b", "#a77bff", "#6dffb8", "#ffffff"];
  const currentColor = new THREE.Color(showColors[0]);
  const previousColor = currentColor.clone();
  let showIndex = 0;
  let beatTime = -10;
  const sticks = [];
  for (let i = 0; i < people.length; i += 3) {
    const p = people[i];
    if (random() > .88) continue;
    sticks.push({ x: p.x + (random() - .5) * .35, z: p.z, distance: Math.hypot(p.x, p.z - STAGE_SHIFT + 46), color: random(), phase: random(), scale: .84 + random() * .5 });
  }
  // The official 5525 stick: a thick white tube, about 25 cm long.
  const stickGeometry = new THREE.CylinderGeometry(.022, .022, .26, 6, 1);
  // Unlit so per-instance colour is the glow itself; values above 1 feed the bloom pass.
  const stickMaterial = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
  const lightSticks = new THREE.InstancedMesh(stickGeometry, stickMaterial, sticks.length);
  const colors = ["#9fe4ff", "#b8ecff", "#8fd8ff"];
  for (let i = 0; i < sticks.length; i += 1) {
    const stick = sticks[i];
    dummy.position.set(stick.x, 1.6, stick.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(stick.scale);
    dummy.updateMatrix();
    lightSticks.setMatrixAt(i, dummy.matrix);
    color.set(colors[Math.floor(stick.color * colors.length)]);
    lightSticks.setColorAt(i, color);
  }
  lightSticks.instanceMatrix.needsUpdate = true;
  if (lightSticks.instanceColor) lightSticks.instanceColor.needsUpdate = true;
  scene.add(lightSticks);
  return {
    count: people.length,
    lightSticks,
    setReactiveScale(value) { reactiveScale = Math.max(0, Math.min(1, value)); },
    animate(time, { energy = 0, beat = false } = {}, camera) {
      if (camera) splitDetail(camera);
      const response = energy * reactiveScale;
      const synced = reactiveScale > 0 && energy > .02;
      if (beat && synced) {
        previousColor.copy(currentColor);
        currentColor.set(showColors[(showIndex = (showIndex + 1) % showColors.length)]);
        beatTime = time;
      }
      // Each beat ripples a new colour outward from the stage, like centrally controlled light sticks.
      const front = (time - beatTime) * 38;
      const glow = 1.3 + response * 1.2 + Math.max(0, 1 - (time - beatTime) * 3) * reactiveScale;
      for (let i = 0; i < sticks.length; i += 1) {
        const stick = sticks[i];
        const wave = time * 2.1 + stick.phase * Math.PI * 2;
        dummy.position.set(stick.x, 1.6 + (.12 + response * .15) * Math.sin(wave), stick.z);
        dummy.rotation.set(.08 * Math.sin(wave * .7), 0, (.3 + response * .2) * Math.sin(wave));
        dummy.scale.setScalar(stick.scale);
        dummy.updateMatrix();
        lightSticks.setMatrixAt(i, dummy.matrix);
        if (synced) {
          color.copy(stick.distance < front ? currentColor : previousColor);
        } else {
          // Idle: centrally controlled sticks hold one cyan, with a slow breathing wave across the floor.
          color.set(colors[Math.floor(stick.color * colors.length)]).multiplyScalar(.8 + .2 * Math.sin(time * 1.4 - stick.distance * .08));
        }
        lightSticks.setColorAt(i, color.multiplyScalar(glow));
      }
      lightSticks.instanceMatrix.needsUpdate = true;
      lightSticks.instanceColor.needsUpdate = true;
    }
  };
}
