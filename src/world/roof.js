import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { dirPoint } from "./helpers.js";
import { ROOF, eaveRadius, eaveY } from "./layout.js";

// Shallow dome over the saddle-shaped eave: cosine section, flat at the crown and about 40 degrees at the edge.
const capHeight = (t, a) => eaveY(a) + (ROOF.peakY - eaveY(a)) * Math.cos(Math.min(1, t) * Math.PI / 2);
const planT = (x, z) => {
  const a = Math.atan2(z, x);
  return { a, t: Math.hypot(x, z) / eaveRadius(a) };
};
export const roofHeightAt = (x, z) => {
  const { a, t } = planT(x, z);
  return capHeight(t, a);
};

function capGeometry(offset) {
  const rings = 40;
  const segments = 160;
  const positions = [];
  const indices = [];
  positions.push(0, ROOF.peakY + offset, 0);
  for (let r = 1; r <= rings; r += 1) {
    const t = r / rings;
    for (let s = 0; s < segments; s += 1) {
      const a = s * Math.PI * 2 / segments;
      const p = dirPoint(a, eaveRadius(a) * t);
      positions.push(p.x, capHeight(t, a) + offset, p.z);
    }
  }
  for (let s = 0; s < segments; s += 1) indices.push(0, 1 + (s + 1) % segments, 1 + s);
  for (let r = 1; r < rings; r += 1) {
    const a = 1 + (r - 1) * segments;
    const b = 1 + r * segments;
    for (let s = 0; s < segments; s += 1) {
      const n = (s + 1) % segments;
      indices.push(a + s, a + n, b + s, a + n, b + n, b + s);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Bidirectional diagonal lattice: two families of straight plan lines at +/-45 degrees, draped on the cap.
function latticeGeometry(spacing, radius, drop = .4) {
  const tubes = [];
  const reach = 120;
  for (const sign of [1, -1]) {
    for (let u = -reach; u <= reach; u += spacing) {
      let run = [];
      const flush = () => {
        if (run.length > 3) tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(run), run.length * 2, radius, 5, false));
        run = [];
      };
      for (let v = -reach; v <= reach; v += 2) {
        const x = (u + v) / Math.SQRT2;
        const z = sign * (u - v) / Math.SQRT2;
        const { a, t } = planT(x, z);
        if (t > .985) { flush(); continue; }
        run.push(new THREE.Vector3(x, capHeight(t, a) - drop, z));
      }
      flush();
    }
  }
  const merged = mergeGeometries(tubes, false);
  tubes.forEach(tube => tube.dispose());
  return merged;
}

export function buildRoof(scene) {
  const roof = new THREE.Group();
  const panels = new THREE.Mesh(capGeometry(0), new THREE.MeshStandardMaterial({ color: "#3a3e42", roughness: .92, metalness: .05, side: THREE.DoubleSide }));
  roof.add(panels);

  // Emissive stands in for the show's roof wash; the stage drives its colour (see stage.setEnergy).
  const steel = new THREE.MeshStandardMaterial({ color: "#e6e7e3", roughness: .42, metalness: .35, emissive: "#4a3dff", emissiveIntensity: .32 });
  // Two chords of the space truss, as the photos show the grid doubled in depth.
  roof.add(new THREE.Mesh(latticeGeometry(5.6, .26), steel));
  roof.add(new THREE.Mesh(latticeGeometry(5.6, .14, 2.4), steel));

  // Saddle-shaped tension ring along the eave.
  const ringPoints = [];
  for (let i = 0; i < 240; i += 1) {
    const a = i * Math.PI * 2 / 240;
    ringPoints.push(dirPoint(a, eaveRadius(a) - .8, eaveY(a) + .6));
  }
  roof.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPoints, true), 480, 1.1, 8, true), steel));

  // Catwalk ring with the arena's sports-lighting fixtures (456 in the building), switched off for the show.
  const fixtureCount = 228;
  const fixtures = new THREE.InstancedMesh(new THREE.BoxGeometry(.9, .55, .7), new THREE.MeshStandardMaterial({ color: "#8b8f92", roughness: .5, metalness: .6, emissive: "#40464c", emissiveIntensity: .25 }), fixtureCount * 2);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < fixtureCount * 2; i += 1) {
    const t = i < fixtureCount ? .955 : .9;
    const angle = (i % fixtureCount) * Math.PI * 2 / fixtureCount;
    const p = dirPoint(angle, eaveRadius(angle) * t);
    dummy.position.set(p.x, capHeight(t, angle) - 1.6, p.z);
    dummy.lookAt(0, 0, 0);
    dummy.updateMatrix();
    fixtures.setMatrixAt(i, dummy.matrix);
  }
  fixtures.instanceMatrix.needsUpdate = true;
  roof.add(fixtures);
  scene.add(roof);

  // Faint blue work light so the bowl never reads as a void during the show.
  for (const angle of [Math.PI * .25, Math.PI * .75, Math.PI * 1.25, Math.PI * 1.75]) {
    const p = dirPoint(angle, eaveRadius(angle) * .9);
    const light = new THREE.SpotLight("#9fb4ff", 60, 190, Math.PI / 3.2, .7, 1.1);
    light.position.set(p.x, capHeight(.9, angle) - 2, p.z);
    light.target.position.set(p.x * .2, 0, p.z * .2);
    scene.add(light, light.target);
  }
  return { lattice: steel };
}
