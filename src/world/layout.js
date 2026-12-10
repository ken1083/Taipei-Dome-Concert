// Taipei Dome plan in metres. Field level = y 0, building centre = origin, centre field (stage end) = -z,
// home plate = +z. Angles `a` follow the old convention: direction (cos a, sin a) in (x, z), so a = -PI/2 is
// centre field and a = PI/2 is home plate.
//
// PROFILE is measured by ray-casting the official seat map (farglorydome.com.tw/park-detail/map, "臺北大巨蛋體育館
// 座位圖"; drawn to scale, 168 x 227 m like the OpenStreetMap outline). Every 3 degrees from centre field (0) round
// to home plate (180) it gives the radius of the field wall and of the outer edge of the lower (blue), middle
// (green), VIP (pink) and upper (orange) seating; 0 = tier absent. The other half is the mirror image.
// Heights are estimates except the 74.5 m roof (WBSC).

// deg, field, lower, middle, vip, upper
const PROFILE = [
  [0, 85.1, 92.3, 106.9, 113.6, 0], [3, 85.1, 92.3, 106.8, 113.6, 0], [6, 85.1, 92.3, 106.7, 113.5, 0],
  [9, 85.2, 92.3, 106.5, 113.5, 0], [12, 85.1, 92.2, 106.6, 113.5, 0], [15, 84.8, 92.1, 106.4, 113.3, 0],
  [18, 84.9, 92.2, 106.2, 113, 0], [21, 84.8, 92, 106.1, 113.1, 0], [24, 84.8, 91.9, 105.7, 112.7, 0],
  [27, 84.7, 92.1, 105.8, 112.6, 0], [30, 84.9, 91.9, 105.4, 112.2, 0], [33, 84.6, 91.7, 105, 0, 0],
  [36, 84.4, 91.6, 104.9, 0, 0], [39, 84.5, 91.8, 104.5, 0, 0], [42, 84.3, 92, 104.1, 0, 0],
  [45, 84.2, 91.6, 102, 0, 0], [48, 84.2, 91.5, 98.3, 0, 0], [51, 84, 95, 0, 0, 0],
  [54, 83.9, 94.9, 0, 0, 0], [57, 83.8, 93.8, 0, 0, 0], [60, 83.5, 91.2, 0, 0, 0],
  [63, 83.4, 88.3, 0, 0, 0], [66, 83.4, 86.1, 0, 0, 0], [69, 83, 85.5, 87.1, 0, 0],
  [72, 79.3, 82, 86.5, 0, 0], [75, 72, 76, 85.2, 0, 0], [78, 66, 71, 84.5, 0, 0],
  [81, 61.3, 71, 84.1, 0, 0], [84, 57.9, 69.5, 83, 0, 0], [87, 57.2, 68.2, 84, 0, 0],
  [90, 53.6, 67.2, 83, 0, 0], [93, 51.8, 66.6, 82.8, 0, 0], [96, 50.4, 66, 82.3, 0, 0],
  [99, 49.1, 66, 82, 0, 0], [102, 48, 65.7, 81.8, 0, 0], [105, 47.2, 65.4, 81.5, 0, 0],
  [108, 46.4, 65.4, 72.1, 79.1, 85.6], [111, 45.8, 65.5, 72, 78.8, 85.2], [114, 45.4, 65.6, 72.1, 78.9, 85.3],
  [117, 45, 65.7, 72.1, 78.9, 85.3], [120, 45.2, 66.1, 72.3, 79.2, 89.9], [123, 45.4, 66.7, 72.6, 79.3, 92.2],
  [126, 46.1, 67.6, 73.3, 80.1, 94.9], [129, 46.7, 68.1, 73.6, 80.5, 96.2], [132, 47.1, 68.6, 74.2, 81, 97.6],
  [135, 49.5, 69.6, 74.8, 81.7, 99.5], [138, 52, 70.5, 75.6, 82.7, 101], [141, 54, 71.5, 76.7, 83.5, 102.6],
  [144, 55.5, 72.8, 77.2, 84, 104.3], [147, 56.6, 74, 78.4, 84.8, 105.6], [150, 58, 74.8, 80.7, 85.5, 106.8],
  [153, 58.8, 75.9, 80.9, 86, 108.1], [156, 59.9, 76.9, 81.7, 86.5, 109.2], [159, 60.8, 77.7, 82.3, 87.1, 110.2],
  [162, 61.6, 78.4, 82.7, 87.4, 111], [165, 62.4, 78.8, 83, 87.7, 111.7], [168, 62.8, 79.4, 83.4, 88, 112.2],
  [171, 63.5, 79.6, 83.4, 88.1, 112.9], [174, 63.6, 79.8, 83.7, 88.4, 113.1], [177, 63.6, 80.2, 83.8, 88.6, 113.5],
  [180, 63.5, 80.1, 83.7, 88.6, 113.5]
];
const COLUMN = { field: 1, lower: 2, middle: 3, vip: 4, upper: 5 };

// Map bearing in degrees, 0 = centre field, 180 = home plate, folded onto the measured half.
export function bearing(a) {
  const d = (((a + Math.PI / 2) * 180 / Math.PI) % 360 + 360) % 360;
  return d > 180 ? 360 - d : d;
}

export function profile(key, a) {
  const column = COLUMN[key];
  const d = bearing(a);
  const i = Math.min(PROFILE.length - 2, Math.floor(d / 3));
  const t = (d - PROFILE[i][0]) / 3;
  const p = PROFILE[i][column];
  const q = PROFILE[i + 1][column];
  if (!p || !q) return t < .5 ? p : q;
  return p + (q - p) * t;
}

export const polarAngle = (x, z) => Math.atan2(z, x);
export const fieldRadius = a => profile("field", a);
export const FIELD_WALL = 3.2;
export const FRONT_AISLE = 1.2;
// Field is 10.5 m below street level (CNA 2023-11-18); the lower bowl rises to the street-level concourse.
export const CONCOURSE = { y: 10.5, width: 3 };
export const SUITE_WALK = 2.4;
export const SUITE_TOP = 24.4;
export const ROOF = { peakY: 74.5 };
const LOWER_FRONT_Y = 3.5;

// Concourse height: 10.5 m (street level) round the infield; the 2023-11-18 Commons photo from behind home shows
// the centre-field lower block only about six rows deep, its walkway about 7 m up and the middle tier starting
// about 9.5 m up (scaled from the 30.72 x 17.28 m main board), so the concourse ramps down between bearings 84 and 60.
const smooth = t => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
export const concourseY = a => 7 + (CONCOURSE.y - 7) * smooth((bearing(a) - 60) / 24);
export const middleY0 = a => concourseY(a) + 2.6 + .4 * smooth((bearing(a) - 60) / 24);

// Main concourse: on the infield it takes the back of the blue band; in the outfield, where the blue band is only
// 2-7 m deep, it runs behind it (under the front of the middle tier) so the lower rows keep their depth.
// Blended over 78-84 degrees so the walkway bends instead of stepping sideways.
export const concourseInner = a => profile("lower", a) - CONCOURSE.width * Math.min(1, Math.max(0, (bearing(a) - 78) / 6));
export const concourseOuter = a => concourseInner(a) + CONCOURSE.width;

// Outer edge of the seating (last tier present).
export const outerRadius = a => profile("upper", a) || profile("vip", a) || profile("middle", a) || profile("lower", a);
// Pink bands: behind home the VIP rows end at the suite walkway; at centre field the band is the walkway and
// glazed lounge under the main board (photo).
export const hasSuites = a => profile("vip", a) > 0;

// Tiers. rowCount is continuous; row j spans [r0, r1] at height y. The lower tier is anchored to the flat main
// concourse behind it (its riser varies so the front row meets the field-wall aisle); the others rise from the front.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const LOWER = {
  name: "lower", tread: .82, backAnchored: true,
  inner: a => fieldRadius(a) + FRONT_AISLE,
  outer: concourseInner,
  rise: a => clamp((concourseY(a) - LOWER_FRONT_Y) / Math.max(rowCount(LOWER, a), .5), .3, .65),
  rowY: (a, j) => concourseY(a) - Math.min(j + 1, rowCount(LOWER, a)) * LOWER.rise(a),
  topY: concourseY
};
// Middle tier; on the home side the VIP rows continue it up to the suite walkway, at centre field the pink
// back blocks are merged in (they sit behind the stage and are not sold for the show).
export const MIDDLE = {
  name: "middle", tread: .82, riseValue: .5,
  inner: a => (profile("middle", a) || profile("vip", a)) ? concourseOuter(a) + .3 : 0,
  outer: a => {
    const vip = profile("vip", a);
    if (vip) return vip - SUITE_WALK;
    return profile("middle", a);
  },
  rise: () => .5,
  rowY: (a, j) => middleY0(a) + j * MIDDLE.riseValue,
  topY: a => middleY0(a) + rowCount(MIDDLE, a) * MIDDLE.riseValue
};
export const UPPER = {
  name: "upper", tread: .82, y0: SUITE_TOP + .8, riseValue: .6,
  inner: a => profile("upper", a) ? profile("vip", a) : 0,
  outer: a => profile("upper", a),
  rise: () => .6,
  rowY: (a, j) => UPPER.y0 + j * UPPER.riseValue,
  topY: a => UPPER.y0 + rowCount(UPPER, a) * UPPER.riseValue
};
export const TIERS = [LOWER, MIDDLE, UPPER];
// Where the suite walkway climbs to the upper deck (home side); each flight spans UPPER_STAIR_SPAN and lands on the deck.
export const UPPER_STAIR_STARTS = [24, 60, 113, 149].map(d => d * Math.PI / 180);
export const UPPER_STAIR_SPAN = .1;
export const UPPER_LANDING_WIDTH = 2.4;
// The landing starts where the flight ends (not centred on it, which would bury the top steps under the slab).
export const upperLandingAngle = start => {
  const end = start + UPPER_STAIR_SPAN;
  return end + (UPPER_LANDING_WIDTH / 2) / (profile("vip", end) - SUITE_WALK / 2);
};

export function rowCount(tier, a) {
  const inner = tier.inner(a);
  const outer = tier.outer(a);
  if (!inner || !outer) return 0;
  return Math.max(0, (outer - inner) / tier.tread);
}
export const rowsAt = (tier, a) => Math.ceil(rowCount(tier, a) - 1e-6);

// Plan span and height of row j in direction a, or null if the row does not exist there.
export function rowAt(tier, a, j) {
  if (j >= rowsAt(tier, a)) return null;
  const inner = tier.inner(a);
  const outer = tier.outer(a);
  let r0, r1;
  if (tier.backAnchored) {
    r1 = outer - j * tier.tread;
    r0 = Math.max(inner, r1 - tier.tread);
  } else {
    r0 = inner + j * tier.tread;
    r1 = Math.min(outer, r0 + tier.tread);
  }
  return { r0, r1, y: tier.rowY(a, j) };
}

// Height of whatever is directly behind row j (next row, concourse or suite walkway), for aisle half-steps.
export function behindY(tier, a, j) {
  if (tier.backAnchored) return j === 0 ? tier.topY(a) : tier.rowY(a, j - 1);
  return j + 1 < rowsAt(tier, a) ? tier.rowY(a, j + 1) : tier.topY(a);
}
export const maxRows = tier => {
  let max = 0;
  for (let i = 0; i < 360; i += 1) max = Math.max(max, rowsAt(tier, i * Math.PI / 180));
  return max;
};

// Building outline: the seating outline dilated by 12 degrees and averaged over 8, so the wall and roof edge
// run smoothly round the stepped tier ends while never cutting into a seat.
const EAVE_TABLE = (() => {
  const step = Math.PI / 180;
  const dilated = Array.from({ length: 360 }, (_, i) => {
    let max = 0;
    for (let k = -12; k <= 12; k += 1) max = Math.max(max, outerRadius((i + k) * step), concourseOuter((i + k) * step) + .5);
    return max;
  });
  return dilated.map((_, i) => {
    let sum = 0;
    for (let k = -8; k <= 8; k += 1) sum += dilated[(i + k + 360) % 360];
    return sum / 17 + .6;
  });
})();
export function eaveRadius(a) {
  const f = ((a * 180 / Math.PI) % 360 + 360) % 360;
  const i = Math.floor(f);
  const t = f - i;
  return EAVE_TABLE[i] * (1 - t) + EAVE_TABLE[(i + 1) % 360] * t;
}
// Roof edge: the same photo puts the roof ring about 60 m up over centre field (about 8 m above the 52 m top of
// the main board); the ring reads nearly level all round, so only a slight saddle down to 54 m over the sides.
export const eaveY = a => 54 + 6 * Math.pow(Math.abs(Math.cos((bearing(a)) * Math.PI / 180)), 1.5);
// Top of the outermost tier, for the deck between the back row and the outer wall.
export const backTopY = a => profile("upper", a) ? UPPER.topY(a)
  : (profile("middle", a) || profile("vip", a)) ? MIDDLE.topY(a) : concourseY(a);

// Concert mode: blocks directly behind the 5525 stage are not sold.
export const behindStage = a => bearing(a) < 42;

// Aisles every 7.5 degrees, offset half a step from the axes.
export const AISLES = Array.from({ length: 48 }, (_, i) => -Math.PI + (i + .5) * Math.PI * 2 / 48);

// The stage set is modelled in its own frame and slid back toward the centre-field wall (85 m from the centre),
// leaving about 11 m of backstage behind the screens.
export const STAGE_SHIFT = -12;
// Where visitors look from: the centre of the main stage.
export const STAGE_TARGET = { x: 0, z: -50 + STAGE_SHIFT };
