import * as THREE from "three";
import { materials } from "./materials.js";
import { bowlPoint, dirPoint } from "./helpers.js";
import { FIELD_WALL, MIDDLE, SUITE_WALK, UPPER, UPPER_LANDING_WIDTH, UPPER_STAIR_SPAN, UPPER_STAIR_STARTS, upperLandingAngle, concourseInner, concourseOuter, concourseY, middleY0, profile } from "./layout.js";
import { FIELD_STAIR_ANGLES, MIDDLE_STAIR_AISLES } from "./dome.js";

export { UPPER_STAIR_STARTS };

// Straight flight between two plan points; each step top rises evenly from y0 to y1.
function addFlight(scene, walkables, from, to, y0, y1, width, steps) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const run = Math.hypot(dx, dz);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(width, .25, run / steps + .08), materials.concrete, steps);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < steps; i += 1) {
    const t = (i + .5) / steps;
    const top = steps === 1 ? y1 : y0 + (y1 - y0) * (i + 1) / steps;
    dummy.position.set(from.x + dx * t, top - .125, from.z + dz * t);
    dummy.rotation.set(0, Math.atan2(dx, dz), 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.userData.walkable = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  walkables.push(mesh);
}

export function buildStairs(scene, walkables) {
  // Field to the lower bowl's front aisle.
  for (const angle of FIELD_STAIR_ANGLES) {
    addFlight(scene, walkables, bowlPoint(angle, -6), bowlPoint(angle, .4), 0, FIELD_WALL, 2.2, 12);
  }
  // Main concourse up to the first row of the middle tier.
  for (const angle of MIDDLE_STAIR_AISLES) {
    addFlight(scene, walkables, dirPoint(angle, concourseInner(angle) + .4), dirPoint(angle, concourseOuter(angle) + .5), concourseY(angle), middleY0(angle) - .02, 1.1, 12);
  }
  // Suite walkway to the upper deck: a flight running along the walkway, then a landing over the suite roofs.
  const span = UPPER_STAIR_SPAN;
  for (const start of UPPER_STAIR_STARTS) {
    const end = start + span;
    const r = a => profile("vip", a) - SUITE_WALK / 2;
    const y0 = MIDDLE.topY(start);
    addFlight(scene, walkables, dirPoint(start, r(start)), dirPoint(end, r(end)), y0, UPPER.y0 - .02, 2, Math.ceil((UPPER.y0 - y0) / .3));
    const landing = upperLandingAngle(start);
    addFlight(scene, walkables, dirPoint(landing, profile("vip", landing) - SUITE_WALK + .4), dirPoint(landing, profile("vip", landing) + .5), UPPER.y0 - .02, UPPER.y0 - .02, UPPER_LANDING_WIDTH, 1);
  }
}
