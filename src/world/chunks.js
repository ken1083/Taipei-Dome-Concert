import * as THREE from "three";

// The crowd, seats and light sticks are tens of thousands of instances spread round the whole bowl. As one
// InstancedMesh each, their bounds cover the venue, so the renderer draws all of them even when half sit behind the
// camera. Split into wedges (16 sectors round the bowl centre, inside and outside 45 m), each chunk has tight bounds
// and frustum culling skips the ones out of view. 32 chunks keep the extra draw calls cheap.
const SECTORS = 16;
const INNER = 45;
const chunkOf = (x, z) => Math.floor((Math.atan2(z, x) + Math.PI) / (2 * Math.PI) * SECTORS) % SECTORS + (Math.hypot(x, z) < INNER ? 0 : SECTORS);

// Instance indices grouped by chunk; positionOf(i) returns [x, z].
export function groupByChunk(count, positionOf) {
  const groups = new Map();
  for (let i = 0; i < count; i += 1) {
    const key = chunkOf(...positionOf(i));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return [...groups.values()];
}

// One InstancedMesh per group. fill(mesh, slot, index) writes one instance; geometry may be a function of the
// group's indices (for per-instance attributes). pad widens the bounds for shaders that move vertices.
export function chunkedInstances(parent, geometry, material, groups, fill, pad = 0) {
  return groups.map(indices => {
    const mesh = new THREE.InstancedMesh(typeof geometry === "function" ? geometry(indices) : geometry, material, indices.length);
    indices.forEach((index, slot) => fill(mesh, slot, index));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere(); // over every instance; a later lower count stays inside it
    mesh.boundingSphere.radius += pad;
    parent.add(mesh);
    return mesh;
  });
}
