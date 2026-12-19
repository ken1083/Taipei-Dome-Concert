import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fieldRadius } from "./layout.js";

export function tubeThrough(points, radius, material, tubularSegments = 120, radialSegments = 6) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function makeBox(group, size, position, material, rotationY = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.rotation.y = rotationY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

export function makeCylinder(group, radiusTop, radiusBottom, height, position, material, radialSegments = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments), material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

// The parts of a group that never move on their own, as one mesh per material: each separate part costs a draw call.
export function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const parts = new Map();
  group.traverse(({ isMesh, geometry, material, matrixWorld }) => {
    if (!isMesh) return;
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(geometry.clone().applyMatrix4(matrixWorld));
  });
  const merged = new THREE.Group();
  for (const [material, geometries] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
    mesh.castShadow = mesh.receiveShadow = true;
    merged.add(mesh);
  }
  return merged;
}

export const dirPoint = (angle, r, y = 0) => new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
const at = (f, a) => typeof f === "function" ? f(a) : f;

// Point on the bowl `d` metres outside the field wall.
export const bowlPoint = (angle, d, y = 0) => dirPoint(angle, fieldRadius(angle) + d, y);

// Vertical band at radius r(a) between heights bottom(a) and top(a) (numbers or functions of the angle).
export function polarBand(r, bottom, top, material, start = -Math.PI, end = Math.PI, segments = 720) {
  const positions = [];
  const uv = [];
  const indices = [];
  const open = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = start + (end - start) * i / segments;
    const p = dirPoint(a, at(r, a));
    positions.push(p.x, at(bottom, a), p.z, p.x, at(top, a), p.z);
    uv.push(i / segments * 24, 0, i / segments * 24, 1);
    open.push(at(r, a) > 0);
    if (i > 0 && open[i] && open[i - 1]) {
      const k = (i - 1) * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

// Flat (or height-varying) ring between radii r0(a) and r1(a); segments where r1 <= r0 are left out.
export function polarRing(r0, r1, y, start = -Math.PI, end = Math.PI, segments = 720) {
  const positions = [];
  const indices = [];
  const open = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = start + (end - start) * i / segments;
    const inner = at(r0, a);
    const outer = at(r1, a);
    const h = at(y, a);
    open.push(inner > 0 && outer - inner > .01);
    positions.push(Math.cos(a) * inner, h, Math.sin(a) * inner, Math.cos(a) * outer, h, Math.sin(a) * outer);
    if (i > 0 && open[i] && open[i - 1]) {
      const k = (i - 1) * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
