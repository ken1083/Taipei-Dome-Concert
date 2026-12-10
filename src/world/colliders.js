function verticalOverlap(feetY, height, collider) {
  return feetY < collider.maxY && feetY + height > collider.minY;
}

function hitsBox(x, z, radius, collider) {
  const closestX = Math.max(collider.minX, Math.min(collider.maxX, x));
  const closestZ = Math.max(collider.minZ, Math.min(collider.maxZ, z));
  return (x - closestX) ** 2 + (z - closestZ) ** 2 < radius ** 2;
}

function hitsCylinder(x, z, radius, collider) {
  return Math.hypot(x - collider.x, z - collider.z) < radius + collider.radius;
}

function angleInGap(angle, gaps, width) {
  return gaps.some(gap => Math.abs(Math.atan2(Math.sin(angle - gap), Math.cos(angle - gap))) < width);
}

// Wall following radius(a) round the bowl (a = atan2(z, x)), optionally limited by where(a) and pierced by gaps.
function hitsPolarWall(x, z, radius, collider, feetY) {
  const angle = Math.atan2(z, x);
  // Optional height range that follows the angle.
  if (collider.bottom && feetY + 1.7 <= collider.bottom(angle)) return false;
  if (collider.top && feetY >= collider.top(angle)) return false;
  if (Math.abs(Math.hypot(x, z) - collider.radius(angle)) > radius + (collider.thickness || 0)) return false;
  if (collider.where && !collider.where(angle)) return false;
  return !angleInGap(angle, collider.gaps || [], collider.gapWidth || 0);
}

export function collidesAt(x, z, feetY, height, radius, colliders, ignored = null) {
  for (const collider of colliders) {
    if (collider === ignored || !verticalOverlap(feetY, height, collider)) continue;
    if (collider.type === "box" && hitsBox(x, z, radius, collider)) return collider;
    if (collider.type === "cylinder" && hitsCylinder(x, z, radius, collider)) return collider;
    if (collider.type === "polar" && hitsPolarWall(x, z, radius, collider, feetY)) return collider;
  }
  return null;
}

export function boxCollider(x, y, z, width, height, depth) {
  return {
    type: "box",
    minX: x - width / 2, maxX: x + width / 2,
    minY: y - height / 2, maxY: y + height / 2,
    minZ: z - depth / 2, maxZ: z + depth / 2
  };
}
