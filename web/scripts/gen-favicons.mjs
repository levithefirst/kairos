// Renders public/favicon.svg to the PNG favicon set. Run: node scripts/gen-favicons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const svg = readFileSync("public/favicon.svg", "utf8");
for (const [file, size] of [["public/favicon-32.png", 32], ["public/apple-touch-icon.png", 180], ["public/favicon-16.png", 16]]) {
  // The apple-touch icon is shown on a square tile: give it a square vault-black background.
  const src = size === 180 ? svg.replace('<rect width="32" height="32" rx="7" fill="#0C0D0B"/>', '<rect width="32" height="32" fill="#0C0D0B"/>') : svg;
  writeFileSync(file, new Resvg(src, { fitTo: { mode: "width", value: size } }).render().asPng());
  console.log("wrote", file);
}
