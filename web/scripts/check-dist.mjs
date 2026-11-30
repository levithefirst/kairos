// Post-build guard: the dev-only component preview must not ship, and no placeholder strings may reach production.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIST = "dist";
const PLACEHOLDER = /\[(REAL [^\]]*|TODO[^\]]*|PLACEHOLDER[^\]]*|live)\]/;
const problems = [];

if (existsSync(join(DIST, "preview.html"))) problems.push("dist/preview.html exists (dev-only page)");

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
for (const f of walk(DIST).filter((f) => /\.(html|js|css|json|txt|xml)$/.test(f))) {
  const m = readFileSync(f, "utf8").match(PLACEHOLDER);
  if (m) problems.push(`${f}: placeholder "${m[0]}"`);
}

if (problems.length) {
  console.error("check-dist failed:\n  " + problems.join("\n  "));
  process.exit(1);
}
console.log("check-dist: ok (no preview page, no placeholders)");
