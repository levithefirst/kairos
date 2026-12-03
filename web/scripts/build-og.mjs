// Renders the 1200x630 Open Graph image at build time (satori -> SVG -> resvg -> PNG) into dist/og.png.
// Text only from the site: the wordmark, the H1 and the two chain names. No numbers.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { T, dialSvg } from "./tokens.mjs";

const out = process.argv[2] || "dist/og.png";
// public/og.png (rendered from scripts/og-template.html by scripts/render-og.mjs) is copied into dist by Vite and wins.
if (!process.argv[2] && existsSync(new URL("../public/og.png", import.meta.url))) {
  console.log("build-og: using public/og.png");
  process.exit(0);
}
const gambarino = readFileSync(new URL("./og-fonts/gambarino-400.ttf", import.meta.url));
const plex = readFileSync(new URL("../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff", import.meta.url));

const h = (type, style, children) => ({ type, props: { style, children } });
const kMark = "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="343 358 598 539"><g fill="${T.accent}"><rect x="343" y="358" width="165" height="539"/><polygon points="755,358 938,358 693,593 527,593"/><polygon points="527,653 700,653 941,897 757,897"/></g></svg>`).toString("base64");
const dial = "data:image/svg+xml;base64," + Buffer.from(dialSvg(400, 0.3)).toString("base64");

const tree = h("div", { width: 1200, height: 630, display: "flex", background: T.bg, padding: "64px 72px", position: "relative" }, [
  h("div", { display: "flex", flexDirection: "column", justifyContent: "space-between", width: 620, height: 630 - 128 }, [
    h("div", { display: "flex", alignItems: "center", gap: 16 }, [
      { type: "img", props: { src: kMark, width: 49, height: 44 } },
      h("div", { display: "flex", fontFamily: "Gambarino", fontSize: 40, color: T.text, letterSpacing: "-0.01em" }, "Kairos Vault"),
    ]),
    h("div", { display: "flex", flexDirection: "column", fontFamily: "Gambarino", fontSize: 84, lineHeight: 1, color: T.text, letterSpacing: "-0.02em" }, [
      h("div", { display: "flex" }, "The right second,"),
      h("div", { display: "flex" }, "every time."),
    ]),
    h("div", { display: "flex", fontFamily: "Plex", fontSize: 20, color: T["text-faint"], letterSpacing: "0.08em" }, "BASE SEPOLIA · REACTIVE LASNA"),
  ]),
  { type: "img", props: { src: dial, width: 400, height: 400, style: { position: "absolute", left: 1200 - 72 - 400, top: 115 } } },
]);

const svg = await satori(tree, {
  width: 1200,
  height: 630,
  fonts: [
    { name: "Gambarino", data: gambarino, weight: 400, style: "normal" },
    { name: "Plex", data: plex, weight: 400, style: "normal" },
  ],
});
const png = new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
mkdirSync(out.split("/").slice(0, -1).join("/") || ".", { recursive: true });
writeFileSync(out, png);
console.log(`build-og: ${out} ${png.length} bytes`);
