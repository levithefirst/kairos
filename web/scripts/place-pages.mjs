// Vite writes an HTML entry at the path of its source. Extra pages live in app/<page>/ in the source tree, so move
// each built HTML to dist/<page>/index.html (asset URLs are absolute, so nothing else changes).
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";

const PAGES = ["break-it", "v3", "pilot", "mainnet"];
for (const page of PAGES) {
  const from = `dist/app/${page}/index.html`;
  if (!existsSync(from)) throw new Error(`${from} missing: is app/${page}/index.html a build input?`);
  mkdirSync(`dist/${page}`, { recursive: true });
  renameSync(from, `dist/${page}/index.html`);
  console.log(`place-pages: dist/${page}/index.html`);
}
rmSync("dist/app", { recursive: true, force: true });
