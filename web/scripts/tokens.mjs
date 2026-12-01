// Reads the color tokens from the :root block of src/index.css, so build-time assets (OG image, 404 page)
// use the same values as the site without copying them.
import { readFileSync } from "node:fs";

export const CSS = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const root = CSS.slice(CSS.indexOf(":root {"), CSS.indexOf("}", CSS.indexOf(":root {")) + 1);
export const ROOT_BLOCK = root;
export const T = Object.fromEntries([...root.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));

/** The signature dial as an SVG string: 60 ticks, inner ring, one amber hand at `turn` (0..1). */
export function dialSvg(size, turn, { ring = T["line"], major = T["text-muted"], minor = T["text-faint"], hand = T["accent"] } = {}) {
  const C = 100;
  const p = (deg, r) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
  };
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const big = i % 5 === 0;
    const [x1, y1] = p(i * 6, 95);
    const [x2, y2] = p(i * 6, big ? 84 : 89);
    return `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${big ? major : minor}" stroke-opacity="${big ? 1 : 0.55}" stroke-width="0.8"/>`;
  }).join("");
  const [hx, hy] = p(turn * 360, 88);
  const [tx, ty] = p(turn * 360 + 180, 12);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${size}" height="${size}"><circle cx="100" cy="100" r="99" fill="none" stroke="${ring}" stroke-width="0.8"/><circle cx="100" cy="100" r="70" fill="none" stroke="${ring}" stroke-width="0.8"/>${ticks}<line x1="${tx.toFixed(2)}" y1="${ty.toFixed(2)}" x2="${hx.toFixed(2)}" y2="${hy.toFixed(2)}" stroke="${hand}" stroke-width="1.2"/><circle cx="100" cy="100" r="2.5" fill="${hand}"/></svg>`;
}
