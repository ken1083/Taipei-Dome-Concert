import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { materials } from "./materials.js";
import { polarBand, polarRing } from "./helpers.js";
import { AISLES, TIERS, behindStage, behindY, maxRows, rowAt } from "./layout.js";

const SEAT_PITCH = .5;
const AISLE_WIDTH = 1.15;

function compositeBox(parts) {
  const geometries = parts.map(part => {
    const geometry = new THREE.BoxGeometry(...part.size);
    geometry.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(...part.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rotation || [0, 0, 0]))),
      new THREE.Vector3(1, 1, 1)
    ));
    return geometry;
  });
  const merged = mergeGeometries(geometries, false);
  geometries.forEach(geometry => geometry.dispose());
  return merged;
}

// Moulded stadium chair without armrests, ~0.47 m wide on a 0.5 m pitch; front faces +z.
function seatModels() {
  const shell = compositeBox([
    { size: [.45, .07, .4], position: [0, .44, .03], rotation: [-.06, 0, 0] },
    { size: [.45, .42, .06], position: [0, .7, -.19], rotation: [-.16, 0, 0] }
  ]);
  const frame = compositeBox([
    { size: [.04, .4, .05], position: [-.18, .2, -.06] },
    { size: [.04, .4, .05], position: [.18, .2, -.06] },
    { size: [.4, .04, .05], position: [0, .38, -.06] }
  ]);
  return { shell, frame };
}

// Smooth value noise over (arc metres, row) so the KOTOBUKI black / grey / white mosaic forms soft patches.
function mosaic(s, row, seed) {
  return .5 + .12 * Math.sin(s * .043 + seed) * Math.cos(row * .29 + s * .017)
    + .08 * Math.sin(s * .13 - row * .47 + seed * 2.1);
}

// Seats of row j, laid out block by block: in each block between two aisles the seats sit on an exact pitch,
// centred in the block, and face square to the row, so seats line up row over row like the real sections.
function placeRow(tier, j, visit) {
  const steps = 160;
  for (let k = 0; k < AISLES.length; k += 1) {
    const start = AISLES[k];
    const end = k + 1 < AISLES.length ? AISLES[k + 1] : AISLES[0] + Math.PI * 2;
    let run = [];
    const flush = () => {
      if (run.length > 1) seatRun(run, visit);
      run = [];
    };
    for (let i = 0; i <= steps; i += 1) {
      const angle = start + (end - start) * i / steps;
      const row = rowAt(tier, angle, j);
      if (!row || row.r1 - row.r0 < tier.tread * .9) { flush(); continue; }
      const r = row.r0 + (row.r1 - row.r0) * .55;
      run.push({ x: Math.cos(angle) * r, z: Math.sin(angle) * r, y: row.y, angle, aisleEnd: i === 0 || i === steps });
    }
    flush();
  }
}

function seatRun(points, visit) {
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  const total = lengths[lengths.length - 1];
  const from = points[0].aisleEnd ? AISLE_WIDTH / 2 : 0;
  const to = total - (points[points.length - 1].aisleEnd ? AISLE_WIDTH / 2 : 0);
  const count = Math.floor((to - from) / SEAT_PITCH);
  if (count < 1) return;
  const first = from + (to - from - count * SEAT_PITCH) / 2 + SEAT_PITCH / 2;
  let i = 1;
  for (let n = 0; n < count; n += 1) {
    const s = first + n * SEAT_PITCH;
    while (i < points.length - 1 && lengths[i] < s) i += 1;
    const p = points[i - 1];
    const q = points[i];
    const t = (s - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
    const x = p.x + (q.x - p.x) * t;
    const z = p.z + (q.z - p.z) * t;
    // Inward normal of the row: the seat faces square to its row, not to the building centre.
    let nx = -(q.z - p.z), nz = q.x - p.x;
    if (nx * x + nz * z > 0) { nx = -nx; nz = -nz; }
    visit(x, z, p.y + (q.y - p.y) * t, p.angle + (q.angle - p.angle) * t, Math.atan2(nx, nz));
  }
}

// Splits a geometry into grid cells by triangle centroid, as unrendered meshes whose bounding spheres cull rays.
function chunkForRaycast(geometry, cell) {
  const position = geometry.toNonIndexed().attributes.position.array;
  const cells = new Map();
  for (let i = 0; i < position.length; i += 9) {
    const key = Math.floor((position[i] + position[i + 3] + position[i + 6]) / 3 / cell) + "," + Math.floor((position[i + 2] + position[i + 5] + position[i + 8]) / 3 / cell);
    if (!cells.has(key)) cells.set(key, []);
    const list = cells.get(key);
    for (let k = 0; k < 9; k += 1) list.push(position[i + k]);
  }
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  return [...cells.values()].map(list => {
    const chunk = new THREE.BufferGeometry();
    chunk.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
    chunk.computeBoundingSphere();
    const mesh = new THREE.Mesh(chunk, material);
    mesh.userData.walkable = true;
    return mesh;
  });
}

export function buildSeating(scene) {
  const models = seatModels();
  const matrices = [];
  const colors = [];
  const audience = []; // x, y, z of every sold seat, for the crowd and light sticks
  const emptyMatrices = []; // unsold seats; only these show their legs and frame
  const aisleMatrices = [];
  const platformGeometries = [];
  const riserGeometries = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const palette = {
    white: new THREE.Color("#e9e8e3"),
    light: new THREE.Color("#b9babb"),
    grey: new THREE.Color("#77797c"),
    black: new THREE.Color("#2a2c2f"),
    covered: new THREE.Color("#111214")
  };
  let seed = 7;

  for (const tier of TIERS) {
    seed += 1.7;
    const rows = maxRows(tier);
    for (let j = 0; j < rows; j += 1) {
      placeRow(tier, j, (x, z, y, angle, facing) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, facing, 0);
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());
        if (behindStage(angle)) {
          emptyMatrices.push(dummy.matrix);
          colors.push(palette.covered);
          return;
        }
        audience.push(x, y, z);
        // Mostly white with scattered grey and black, denser in soft drifts (about 55 / 25 / 13 / 7 %).
        const n = mosaic(angle * 80, j, seed) + (Math.random() - .5) * .5;
        colors.push(n > .78 ? palette.black : n > .68 ? palette.grey : n > .55 ? palette.light : palette.white);
      });
      const span = (a, key) => { const row = rowAt(tier, a, j); return row ? row[key] : 0; };
      const height = a => { const row = rowAt(tier, a, j); return row ? row.y - .02 : 0; };
      platformGeometries.push(polarRing(a => span(a, "r0") && span(a, "r0") - .02, a => span(a, "r1") + .02, height));
      // Riser on the front edge of each row, down to the row (or aisle) in front of it.
      riserGeometries.push(polarBand(a => span(a, "r0"), a => {
        const row = rowAt(tier, a, j);
        if (!row) return 0;
        const inFront = tier.backAnchored ? rowAt(tier, a, j + 1) : j > 0 ? rowAt(tier, a, j - 1) : null;
        return inFront ? inFront.y - .02 : row.y - 1.4;
      }, height, null).geometry);
      // One half-height aisle step on the back of each tread, so every climb is under the walker's 0.38 m step.
      for (const aisle of AISLES) {
        const row = rowAt(tier, aisle, j);
        if (!row) continue;
        const lift = behindY(tier, aisle, j) - row.y;
        if (lift <= .05) continue;
        const depth = Math.min(tier.tread, row.r1 - row.r0) / 2;
        const r = row.r1 - depth / 2;
        dummy.position.set(Math.cos(aisle) * r, row.y - .02 + lift / 4, Math.sin(aisle) * r);
        dummy.rotation.set(0, Math.atan2(Math.cos(aisle), Math.sin(aisle)), 0);
        dummy.scale.set(AISLE_WIDTH, lift / 2, depth);
        dummy.updateMatrix();
        aisleMatrices.push(dummy.matrix.clone());
        dummy.scale.set(1, 1, 1);
      }
    }
  }

  const seatShell = new THREE.InstancedMesh(models.shell, materials.seat, matrices.length);
  // A fan stands in every sold seat and hides its frame: drawing those frames cost about a million triangles a frame.
  const seatFrame = new THREE.InstancedMesh(models.frame, materials.seatFrame, emptyMatrices.length);
  emptyMatrices.forEach((matrix, i) => seatFrame.setMatrixAt(i, matrix));
  matrices.forEach((matrix, i) => {
    seatShell.setMatrixAt(i, matrix);
    seatShell.setColorAt(i, color.copy(colors[i]));
  });
  seatShell.instanceMatrix.needsUpdate = true;
  seatFrame.instanceMatrix.needsUpdate = true;
  seatShell.instanceColor.needsUpdate = true;
  scene.add(seatShell, seatFrame);

  const concreteMaterial = new THREE.MeshStandardMaterial({ color: "#5d5f5f", roughness: .9, side: THREE.DoubleSide });
  const platformMesh = new THREE.Mesh(mergeGeometries(platformGeometries, false), concreteMaterial);
  platformMesh.receiveShadow = true;
  platformMesh.userData.walkable = true;
  scene.add(platformMesh);
  const riserMesh = new THREE.Mesh(mergeGeometries(riserGeometries, false), new THREE.MeshStandardMaterial({ color: "#3b3d3e", roughness: .92, side: THREE.DoubleSide }));
  scene.add(riserMesh);

  const aisleSteps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: "#6f7171", roughness: .88 }), aisleMatrices.length);
  aisleMatrices.forEach((matrix, i) => aisleSteps.setMatrixAt(i, matrix));
  aisleSteps.instanceMatrix.needsUpdate = true;
  aisleSteps.userData.walkable = true;
  scene.add(aisleSteps);

  // The walker ray-casts down every frame; one stadium-wide mesh made that ~1.7 ms, so it gets small invisible chunks.
  return { seatCount: matrices.length, audience: new Float32Array(audience), walkables: [...chunkForRaycast(platformMesh.geometry, 16), aisleSteps] };
}
