import * as THREE from "three";
import { materials, makeCanvasTexture } from "./materials.js";
import { themed, fitFont } from "./theme.js";
import { bowlPoint, dirPoint, polarBand, polarRing, tubeThrough } from "./helpers.js";
import { buildSeating } from "./seating.js";
import {
  AISLES, FIELD_WALL, LOWER, MIDDLE, SUITE_TOP, SUITE_WALK, UPPER, UPPER_STAIR_STARTS, upperLandingAngle,
  backTopY, concourseInner, concourseY, middleY0, concourseOuter, eaveRadius, eaveY, fieldRadius, hasSuites, outerRadius, profile, rowCount
} from "./layout.js";

// Every other aisle gets a stair from the concourse up to the middle tier; the rest are vomitory portals.
const hasMiddle = a => MIDDLE.inner(a) > 0;
export const MIDDLE_STAIR_AISLES = AISLES.filter((a, i) => i % 2 === 0 && hasMiddle(a));
const PORTAL_AISLES = AISLES.filter((a, i) => i % 2 === 1 && hasMiddle(a));
// Field stairs on the infield sides, where the lower tier's front row sits just above the field-wall aisle.
export const FIELD_STAIR_ANGLES = [35, 70, 110, 145].map(d => d * Math.PI / 180);
const lowerFrontY = a => LOWER.rowY(a, Math.ceil(rowCount(LOWER, a)) - 1);
const suiteWalkY = a => MIDDLE.topY(a);
const SUITE_ARCS = [[16.8, 163.2], [-121.2, -58.8]].map(([s, e]) => [s * Math.PI / 180, e * Math.PI / 180]);

function polarRail(r, y, radius, material, start = -Math.PI, end = Math.PI, segments = 360) {
  const points = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = start + (end - start) * i / segments;
    points.push(dirPoint(a, typeof r === "function" ? r(a) : r, typeof y === "function" ? y(a) : y));
  }
  return tubeThrough(points, radius, material, segments * 2, 6);
}

function radialQuad(angle, r0, r1, y0, y1, material) {
  const corners = [dirPoint(angle, r0, y0), dirPoint(angle, r1, y0), dirPoint(angle, r1, y1), dirPoint(angle, r0, y1)];
  const geometry = new THREE.BufferGeometry().setFromPoints(corners);
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

// Flat panel at radius r in direction angle, facing the building centre.
function polarPanel(angle, r, y, width, height, material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.copy(dirPoint(angle, r, y));
  mesh.rotation.y = Math.atan2(-Math.cos(angle), -Math.sin(angle));
  return mesh;
}

function ribbonTexture(text) {
  return makeCanvasTexture((ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, "#0a1830");
    gradient.addColorStop(.5, "#173a66");
    gradient.addColorStop(1, "#0a1830");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e9f3ff";
    ctx.font = "bold 44px Arial, sans-serif";
    ctx.textBaseline = "middle";
    const step = ctx.measureText(text).width + 120;
    for (let x = 20; x < w; x += step) ctx.fillText(text, x, h / 2);
  }, 2048, 64);
}

function boardTexture(title, subtitle) {
  return makeCanvasTexture((ctx, w, h) => {
    const gradient = ctx.createRadialGradient(w / 2, h * .45, 10, w / 2, h / 2, w * .6);
    gradient.addColorStop(0, "#27406b");
    gradient.addColorStop(.6, "#0d1530");
    gradient.addColorStop(1, "#05070f");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 220; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * .7})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    fitFont(ctx, title, "bold", Math.floor(h * .26), "Arial, sans-serif", w * .9);
    ctx.fillText(title, w / 2, h * .52);
    ctx.fillStyle = "#9fd2ff";
    fitFont(ctx, subtitle, "", Math.floor(h * .09), "Arial, sans-serif", w * .9);
    ctx.fillText(subtitle, w / 2, h * .72);
  }, 1024, 576);
}

export function buildDome(scene) {
  const structure = new THREE.Group();
  const walkables = [];
  const colliders = [];

  // Field, covered with dark floor protection for concert mode.
  const outline = [];
  for (let i = 0; i < 360; i += 1) {
    const p = bowlPoint(i * Math.PI * 2 / 360, .1);
    outline.push(new THREE.Vector2(p.x, -p.z));
  }
  const floorTexture = makeCanvasTexture((ctx, w, h) => {
    ctx.fillStyle = "#1b1d20";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    ctx.lineWidth = 3;
    for (let x = 0; x <= w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  }, 256, 256);
  floorTexture.repeat.set(.5, .5);
  const floorGeometry = new THREE.ShapeGeometry(new THREE.Shape(outline));
  floorGeometry.rotateX(-Math.PI / 2);
  const uvs = floorGeometry.attributes.position.array;
  const uv = [];
  for (let i = 0; i < uvs.length; i += 3) uv.push(uvs[i] / 2, uvs[i + 2] / 2);
  floorGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const floor = new THREE.Mesh(floorGeometry, new THREE.MeshStandardMaterial({ map: floorTexture, color: "#ffffff", roughness: .82, metalness: .05 }));
  floor.receiveShadow = true;
  floor.userData.walkable = true;
  structure.add(floor);
  walkables.push(floor);

  const addWalk = geometry => {
    const mesh = new THREE.Mesh(geometry, materials.deck);
    mesh.userData.walkable = true;
    mesh.receiveShadow = true;
    structure.add(mesh);
    walkables.push(mesh);
  };
  const fascia = new THREE.MeshStandardMaterial({ color: "#2a2d30", roughness: .75, side: THREE.DoubleSide });
  // Light-grey wall; the show photos have it washed lavender by the stage lights, so a faint emissive stands in.
  const shell = new THREE.MeshStandardMaterial({ color: "#c9c6bf", roughness: .88, emissive: "#6e5f9e", emissiveIntensity: .3, side: THREE.DoubleSide });

  // Padded field wall with a glass rail, the front aisle, and the lower tier's front wall where it starts higher.
  const padding = new THREE.MeshStandardMaterial({ color: "#1d2a3a", roughness: .8, side: THREE.DoubleSide });
  structure.add(polarBand(fieldRadius, 0, FIELD_WALL, padding));
  colliders.push({ type: "polar", radius: fieldRadius, thickness: .3, minY: -.1, maxY: FIELD_WALL, gaps: FIELD_STAIR_ANGLES, gapWidth: .025 });
  addWalk(polarRing(fieldRadius, LOWER.inner, FIELD_WALL));
  structure.add(polarBand(a => fieldRadius(a) + .08, FIELD_WALL, FIELD_WALL + 1, materials.glass));
  structure.add(polarRail(a => fieldRadius(a) + .08, FIELD_WALL + 1, .04, materials.steel));
  colliders.push({ type: "polar", radius: a => fieldRadius(a) + .08, thickness: .12, minY: FIELD_WALL - .1, maxY: FIELD_WALL + 1, gaps: FIELD_STAIR_ANGLES, gapWidth: .025 });
  structure.add(polarBand(LOWER.inner, FIELD_WALL, lowerFrontY, padding));

  // Main concourse behind the lower bowl, with the middle-tier fascia, LED ribbon and vomitory portals above it.
  addWalk(polarRing(concourseInner, concourseOuter, concourseY));
  const fasciaR = a => hasMiddle(a) ? concourseOuter(a) + .2 : 0;
  structure.add(polarBand(fasciaR, concourseY, a => middleY0(a) - .3, fascia));
  // The same line carries on up as a 1 m glass parapet in front of the middle tier's first row.
  structure.add(polarBand(fasciaR, a => middleY0(a) - .3, a => middleY0(a) + 1, materials.glass));
  colliders.push({ type: "polar", radius: a => concourseOuter(a) + .2, where: hasMiddle, thickness: .3, minY: 6.5, maxY: 16, bottom: concourseY, top: a => middleY0(a) + 1, gaps: MIDDLE_STAIR_AISLES, gapWidth: .012 });
  const ribbon = polarBand(a => fasciaR(a) && fasciaR(a) - .06, a => middleY0(a) - 1.25, a => middleY0(a) - .45, themed(new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide }), t => ribbonTexture(t.subtitle ? `${t.title} · ${t.subtitle}` : t.title)));
  ribbon.material.map.repeat.set(8, 1);
  structure.add(ribbon);
  const portalMaterial = new THREE.MeshBasicMaterial({ color: "#020304" });
  const exitMaterial = new THREE.MeshBasicMaterial({ color: "#3dff8a", toneMapped: false });
  for (const angle of PORTAL_AISLES) {
    structure.add(polarPanel(angle, fasciaR(angle) - .04, concourseY(angle) + 1.25, 2.6, 2.5, portalMaterial));
    structure.add(polarPanel(angle, fasciaR(angle) - .07, concourseY(angle) + 2.25, .7, .24, exitMaterial));
  }

  // Home side: suite walkway behind the VIP rows, glazed suites (36 in the real building), fascia under the upper deck.
  const suiteGlass = new THREE.MeshStandardMaterial({ color: "#1a2228", roughness: .12, metalness: .6, emissive: "#3a2a16", emissiveIntensity: .45, side: THREE.DoubleSide });
  const mullion = new THREE.MeshStandardMaterial({ color: "#3a3f42", roughness: .5, metalness: .5 });
  const vip = a => profile("vip", a);
  for (const [start, end] of SUITE_ARCS) {
    addWalk(polarRing(a => vip(a) - SUITE_WALK, vip, suiteWalkY, start, end, 360));
    structure.add(polarRail(a => vip(a) - SUITE_WALK + .05, a => suiteWalkY(a) + 1, .035, materials.steel, start, end, 180));
    structure.add(polarBand(vip, suiteWalkY, SUITE_TOP, suiteGlass, start, end, 360));
    structure.add(polarBand(vip, SUITE_TOP, UPPER.y0 - .02, fascia, start, end, 360));
    for (let i = 0; i <= 36; i += 1) {
      const angle = start + (end - start) * i / 36;
      const bottom = suiteWalkY(angle);
      const post = new THREE.Mesh(new THREE.BoxGeometry(.16, SUITE_TOP - bottom, .16), mullion);
      post.position.copy(dirPoint(angle, vip(angle) - .08, (bottom + SUITE_TOP) / 2));
      structure.add(post);
    }
    // Close the ends of the upper deck where it stops at the foul lines.
    for (const angle of [start, end]) {
      structure.add(radialQuad(angle, vip(angle) - SUITE_WALK, eaveRadius(angle), suiteWalkY(angle), eaveY(angle) + .5, shell));
    }
  }
  colliders.push({ type: "polar", radius: vip, where: hasSuites, thickness: .3, minY: 15, maxY: SUITE_TOP });
  // Glass parapet along the upper deck's front edge, open where the stair landings come in.
  const upperFront = a => profile("upper", a) ? vip(a) - .05 : 0;
  structure.add(polarBand(upperFront, UPPER.y0 - .1, UPPER.y0 + 1, materials.glass));
  colliders.push({ type: "polar", radius: a => vip(a) - .05, where: a => profile("upper", a) > 0, thickness: .12, minY: UPPER.y0 - .3, maxY: UPPER.y0 + 1, gaps: UPPER_STAIR_STARTS.map(upperLandingAngle), gapWidth: .016 });

  // Deck between the back row and the outer wall, then the light-grey wall up to the roof edge (opening-day photos).
  structure.add(new THREE.Mesh(polarRing(a => Math.max(outerRadius(a), hasMiddle(a) ? 0 : concourseOuter(a)), eaveRadius, a => backTopY(a) - .02), fascia));
  structure.add(polarBand(eaveRadius, 6.5, a => eaveY(a) + .5, shell));
  colliders.push({ type: "polar", radius: eaveRadius, thickness: .35, minY: 6.5, maxY: 70 });
  colliders.push({ type: "polar", radius: a => concourseOuter(a) + .3, where: a => !hasMiddle(a), thickness: .3, minY: 6.5, maxY: 30, bottom: concourseY });

  // Delta main LED board 30.72 x 17.28 m on the centre-field wall, about 35-52 m up (photo); two 11 x 6 m boards hang
  // low over the outfield lower blocks, either side of centre field.
  const cf = -Math.PI / 2;
  structure.add(polarPanel(cf, eaveRadius(cf) - 2.2, 43.8, 30.72, 17.28, themed(new THREE.MeshBasicMaterial({ toneMapped: false }), t => boardTexture(t.title, t.board))));
  structure.add(polarPanel(cf, eaveRadius(cf) - 2, 43.8, 31.6, 18.1, materials.black));
  for (const side of [-1, 1]) {
    const angle = cf + side * .78;
    const r = concourseInner(angle) - .6;
    structure.add(polarPanel(angle, r, 12.4, 11, 6, themed(new THREE.MeshBasicMaterial({ toneMapped: false }), t => boardTexture(t.side[0], t.side[1]))));
    structure.add(polarPanel(angle, r + .2, 12.4, 11.6, 6.6, materials.black));
  }

  scene.add(structure);
  const seating = buildSeating(scene);
  walkables.push(...seating.walkables);
  return { walkables, colliders, seating };
}
