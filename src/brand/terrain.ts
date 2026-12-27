export interface Dot { x: number; y: number; alpha: number; size: number }
export interface Pointer { x: number; y: number; /** 0 (away) to 1 (present) */ strength: number; /** how much nearby dots darken, 0 to 1 */ glow: number }

const RADIUS = 120; // px the cursor reaches
const PUSH = 30; // px a dot moves at most

const noise = (a: number, b: number) => {
  const n = Math.sin(a * 91.7 + b * 263.3) * 24634.6345;
  return n - Math.floor(n);
};
const bump = (x: number, z: number, cx: number, cz: number, w: number) =>
  Math.exp(-((x - cx) ** 2 + ((z - cz) * 0.8) ** 2) / (2 * w * w));

/** Height of the landscape, about 0 to 1. x and z run 0 to 1, z = 1 is nearest. */
const height = (x: number, z: number, t: number) =>
  0.85 * bump(x, z, 0.1 + 0.03 * Math.sin(t * 0.5), 0.35, 0.13) +
  0.6 * bump(x, z, 0.42, 0.75 + 0.05 * Math.sin(t * 0.4), 0.15) +
  bump(x, z, 0.88 + 0.03 * Math.cos(t * 0.45), 0.45, 0.14) +
  // Swells rolling across in three directions.
  0.16 * Math.sin(x * 13 + z * 9 + t * 1.3) +
  0.11 * Math.sin(x * 21 - z * 12 - t * 1.7) +
  0.07 * Math.cos(x * 6 + z * 26 + t * 1.1);

/** Dots of the landscape for a w × h canvas at time t, pushed away from the pointer. */
export function terrainDots(w: number, h: number, t: number, pointer: Pointer): Dot[] {
  const cols = Math.min(270, Math.round(w / 5.5));
  const rows = 84;
  const dots: Dot[] = [];
  for (let r = 0; r < rows; r++) {
    const z = r / (rows - 1);
    for (let c = 0; c <= cols; c++) {
      const u = (c + (noise(c, r) - 0.5) * 0.8) / cols;
      const up = height(u, z, t);
      let x = u * w;
      let y = h * (0.26 + 0.8 * z ** 1.2) - up * h * 0.26 + (noise(r, c) - 0.5) * 3;
      const dx = x - pointer.x;
      const dy = y - pointer.y;
      const near = pointer.strength * Math.exp(-(dx * dx + dy * dy) / (2 * RADIUS * RADIUS));
      if (near > 0.01) {
        const d = Math.hypot(dx, dy) || 1;
        // Rings travel outwards from the cursor, like a drop in water.
        const push = PUSH * near * (0.6 + 0.4 * Math.sin(d * 0.08 - t * 5));
        x += (dx / d) * push;
        y += (dy / d) * push;
      }
      dots.push({ x, y, alpha: Math.min(0.95, 0.12 + 0.5 * Math.max(0, up) + 0.45 * near * pointer.glow), size: 1.1 + 0.4 * z + near * pointer.glow });
    }
  }
  return dots;
}
