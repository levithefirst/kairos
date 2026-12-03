// Vite writes an HTML entry at the path of its source. The /break-it/ page lives in app/break-it/ in the source tree,
// so move its built HTML to dist/break-it/index.html (asset URLs are absolute, so nothing else changes).
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";

const from = "dist/app/break-it/index.html";
if (!existsSync(from)) throw new Error(`${from} missing: is app/break-it/index.html a build input?`);
mkdirSync("dist/break-it", { recursive: true });
renameSync(from, "dist/break-it/index.html");
rmSync("dist/app", { recursive: true, force: true });
console.log("place-pages: dist/break-it/index.html");
