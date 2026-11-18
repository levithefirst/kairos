// Measures what a person sees: N guest taps in a phone-sized browser (360 px, touch) on the live site, each timed by
// the page itself (tap → vault swap on screen), with an independent test clock as a cross-check.
// Usage: node scripts/browser-taps.mjs <url> [taps=10]      Writes docs/data/browser-taps.json
import { writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

// CommonJS resolution honours NODE_PATH (the sandbox's preinstalled Playwright); fall back to web/node_modules.
const req = createRequire(import.meta.url);
let pw;
try { pw = req("playwright"); } catch { pw = createRequire(new URL("../web/package.json", import.meta.url))("playwright"); }
const { chromium } = pw;

const url = process.argv[2];
const N = Number(process.argv[3] || 10);
if (!url) throw new Error("usage: node scripts/browser-taps.mjs <url> [taps]");
const exe = existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
const b = await chromium.launch(exe ? { executablePath: exe } : {});
const taps = [];
for (let k = 0; k < N; k++) {
  const c = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await c.newPage();
  await p.goto(url);
  await p.waitForFunction(() => { const x = document.querySelector("button.btn-accent"); return x && !x.disabled && x.textContent.includes("Skew"); }, null, { timeout: 40000 });
  const before = await p.locator('ol[aria-label^="The loop"] li').nth(0).locator("a").getAttribute("href").catch(() => null);
  await p.getByRole("button", { name: "Skew the pool" }).tap();
  const t1 = Date.now();
  await p.waitForFunction((bf) => {
    const li = [...document.querySelectorAll('ol[aria-label^="The loop"] li')];
    const a0 = li[0]?.querySelector("a")?.href;
    const span = document.querySelector("[data-testid=full-ms] + span")?.textContent || "";
    return a0 && a0 !== bf && li[2]?.querySelector("a") && /timed by your browser/.test(span) && /\d/.test(document.querySelector("[data-testid=full-ms]").textContent);
  }, before, { timeout: 20000 });
  const testMs = Date.now() - t1;
  const pageMs = Number((await p.getByTestId("full-ms").textContent()).replace(/[^\d]/g, ""));
  const origin = await p.locator('ol[aria-label^="The loop"] li').nth(0).locator("a").getAttribute("href");
  const callback = await p.locator('ol[aria-label^="The loop"] li').nth(2).locator("a").getAttribute("href");
  taps.push({ tap: k + 1, at: new Date().toISOString(), pageMs, testMs, origin, callback });
  console.log(`tap ${k + 1}: page ${pageMs} ms, test clock ${testMs} ms`);
  await c.close();
  if (k < N - 1) await new Promise((r) => setTimeout(r, 16000));
}
await b.close();
writeFileSync("docs/data/browser-taps.json", JSON.stringify({ url, at: new Date().toISOString(), viewport: "360x780 touch", taps }, null, 2) + "\n");
