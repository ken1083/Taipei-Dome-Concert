// Venue theme: the words on the LED panels, scoreboards and tier ribbon. Kept in memory only (nothing is stored).
export const THEMES = {
  mayday: { title: "MAYDAY", subtitle: "5525 · 回到那一天", board: "5525 LIVE TOUR · 回到那一天 · TAIPEI DOME", side: ["5525", "MAYDAY"] },
  venue: { title: "TAIPEI DOME", subtitle: "台北大巨蛋", board: "台北大巨蛋 · 場館影音播放", side: ["DOME", "台北大巨蛋"] }
};

export function customTheme(title, subtitle, color = null) {
  const t = title.trim() || "TAIPEI DOME";
  const s = subtitle.trim();
  return { title: t, subtitle: s, board: s, side: [t, s], color };
}

const surfaces = [];
const listeners = [];
export function onThemeChange(listener) {
  listeners.push(listener);
}
let current = THEMES.mayday;

// Register a material whose texture is drawn from the theme; it is redrawn whenever the theme changes.
export function themed(material, draw) {
  surfaces.push({ material, draw });
  material.map = draw(current);
  return material;
}

export function applyTheme(theme) {
  current = theme;
  for (const { material, draw } of surfaces) {
    material.map?.dispose();
    material.map = draw(theme);
    material.needsUpdate = true;
  }
  for (const listener of listeners) listener(theme);
}

// Shrink a font until the text fits the given width (custom titles can be any length).
export function fitFont(ctx, text, weight, size, family, maxWidth) {
  let px = size;
  ctx.font = `${weight} ${px}px ${family}`;
  while (px > 12 && ctx.measureText(text).width > maxWidth) {
    px -= 4;
    ctx.font = `${weight} ${px}px ${family}`;
  }
}
