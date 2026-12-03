// One-off: renders scripts/og-template.html to public/og.png (1200x630) with Playwright. Run: node scripts/render-og.mjs
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
const url = new URL("./og-template.html", import.meta.url);
const out = fileURLToPath(new URL("../public/og.png", import.meta.url));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(url.href);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(300);
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
await b.close();
console.log("render-og:", out);
