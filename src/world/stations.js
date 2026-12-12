import { LOWER, MIDDLE, UPPER, STAGE_SHIFT, STAGE_TARGET, rowAt, rowsAt } from "./layout.js";

// Fixed viewing stations. Only "stage" can move (inside STAGE_AREAS); everywhere else the view only turns.
// Feet height y; the eye sits EYE above it. Seat zones are named as seen from the seats facing the stage.
export const EYE = 1.68;
const S = STAGE_SHIFT;
// Main deck, runway and STAGE B in world metres (stage frame + STAGE_SHIFT), kept 0.6 m inside the edges and clear
// of the LED wall at the back.
export const STAGE_AREAS = [
  { minX: -37.4, maxX: 37.4, minZ: -56 + S, maxZ: -38.6 + S, y: 2.2 },
  { minX: -2.9, maxX: 2.9, minZ: -38.6 + S, maxZ: 1.5 + S, y: 1.6 },
  { minX: -5.9, maxX: 5.9, minZ: 1.5 + S, maxZ: 13.9 + S, y: 1.6 }
];
export const stageAreaAt = (x, z) => STAGE_AREAS.find(a => x >= a.minX && x <= a.maxX && z >= a.minZ && z <= a.maxZ);

const facing = (x, y, z) => ({
  yaw: Math.atan2(x - STAGE_TARGET.x, z - STAGE_TARGET.z),
  pitch: Math.atan2(9 - (y + EYE), Math.hypot(x - STAGE_TARGET.x, z - STAGE_TARGET.z))
});
const at = (id, group, label, x, y, z) => ({ id, group, label, x, y, z, ...facing(x, y, z) });

// Seat zones: angle offsets from behind home plate (a = PI/2), positive toward the left (-x) side.
const ZONES = [["l", "左", 70], ["cl", "中左", 35], ["c", "中", 0], ["cr", "中右", -35], ["r", "右", -70]];
const seat = (tier, group, name) => ZONES.map(([key, zone, offset]) => {
  const a = Math.PI / 2 + offset * Math.PI / 180;
  const row = rowAt(tier, a, Math.floor(rowsAt(tier, a) / 2));
  const r = (row.r0 + row.r1) / 2;
  return at(`${group}-${key}`, group, `${name} · ${zone}`, Math.cos(a) * r, row.y, Math.sin(a) * r);
});

export const STATIONS = [
  // Front edge of the main stage, centre, facing the LED screens (centre 9.975 m up, at z -58 + S).
  { id: "stage", group: "stage", label: "舞台上", x: 0, y: 2.2, z: -39.4 + S, yaw: 0, pitch: Math.atan2(9.975 - (2.2 + EYE), -39.4 - -58) },
  // Rock zone: seven metres from the stage lip; the centre-left / centre-right spots stand either side of the runway.
  at("rock-l", "rock", "搖滾區 · 左", -22, 0, -31 + S),
  at("rock-cl", "rock", "搖滾區 · 中左", -6.2, 0, -31 + S),
  // Centre: back of the front-of-house platform (deck top 1 m), centred on the main LED panel, where the mix is set
  // and the whole stage fits the view (the old 最佳觀影位).
  { id: "rock-c", group: "rock", label: "搖滾區 · 中", x: 0, y: 1, z: 31 + S, yaw: 0, pitch: Math.atan2(9.975 - (1 + EYE), 31 + S - (-58 + S)) },
  at("rock-cr", "rock", "搖滾區 · 中右", 6.2, 0, -31 + S),
  at("rock-r", "rock", "搖滾區 · 右", 22, 0, -31 + S),
  ...seat(LOWER, "lower", "下層"),
  ...seat(MIDDLE, "middle", "中層"),
  ...seat(UPPER, "upper", "上層")
];
export const stationById = id => STATIONS.find(station => station.id === id);
