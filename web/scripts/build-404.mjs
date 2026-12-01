// Writes dist/404.html: a static page (no React bundle) with the same tokens, fonts, header and footer.
// Vercel serves it with status 404 for any path that is not a real file.
import { writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { toSvgString } from "trazo-stickers/core";
import { questionMarkDef } from "trazo-stickers/catalog/symbols";
import { ROOT_BLOCK } from "./tokens.mjs";

const out = process.argv[2] || "dist/404.html";
// Plex Mono for the label: the app bundles it under a hashed name, so give the static page its own copy.
const fontsDir = out.split("/").slice(0, -1).concat("fonts").join("/");
mkdirSync(fontsDir, { recursive: true });
copyFileSync(new URL("../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2", import.meta.url), `${fontsDir}/plex-mono-400.woff2`);
const sticker = toSvgString(questionMarkDef, { size: 72, color: "currentColor" });

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="dark" />
<meta name="theme-color" content="#0C0D0B" />
<meta name="robots" content="noindex" />
<title>Page not found | Kairos Vault</title>
<link rel="icon" href="/favicon.ico" sizes="32x32" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="preload" href="/fonts/gambarino-400.woff2" as="font" type="font/woff2" crossorigin />
<style>
@font-face{font-family:"Gambarino";src:url("/fonts/gambarino-400.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url("/fonts/plex-mono-400.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Switzer";src:url("/fonts/switzer-400.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Switzer";src:url("/fonts/switzer-500.woff2") format("woff2");font-weight:500;font-display:swap}
/* Tokens copied at build time from src/index.css */
${ROOT_BLOCK}
*{box-sizing:border-box}
::selection{background:var(--accent);color:var(--accent-ink)}
html{scrollbar-color:var(--line) var(--bg);caret-color:var(--accent)}
html,body{margin:0;background:var(--bg);color:var(--text);font:400 1.0625rem/1.6 "Switzer",ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:var(--radius-control,2px)}
.wrap{max-width:1320px;margin:0 auto;padding:0 24px}
@media(min-width:768px){.wrap{padding:0 48px}}@media(min-width:1024px){.wrap{padding:0 64px}}
header .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;height:72px}
.brand{display:inline-flex;align-items:center;gap:10px;min-height:44px;text-decoration:none;font-family:"Gambarino",Georgia,serif;font-size:1.5rem;letter-spacing:-.01em}
.btn{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:2px;background:var(--accent);color:var(--accent-ink);font-weight:500;text-decoration:none}
main .wrap{padding-top:64px;padding-bottom:128px}
.label{font-family:"IBM Plex Mono",ui-monospace,monospace;font-size:.75rem;letter-spacing:.08em;text-transform:uppercase;color:var(--text-faint)}
.row{display:flex;align-items:center;gap:32px;flex-wrap:wrap;margin-top:16px}
h1{margin:0;font:400 clamp(7rem,22vw,16rem)/.9 "Gambarino",Georgia,serif;letter-spacing:-.03em}
.sticker{color:var(--accent)}
p.lead{margin:24px 0 0;font-size:1.25rem;color:var(--text-muted);max-width:40ch}
.home{display:inline-flex;align-items:center;gap:8px;min-height:44px;margin-top:24px;text-decoration:underline;text-decoration-color:var(--text-faint);text-underline-offset:4px}
.home:hover{text-decoration-color:var(--text)}
footer{border-top:1px solid var(--line)}
footer .wrap{padding-top:48px;padding-bottom:48px;color:var(--text-faint);font-size:.875rem}
footer .line{font-family:"Gambarino",Georgia,serif;font-size:1.5rem;line-height:1.25;color:var(--text);margin:0 0 16px}
.hand{transform-origin:12px 12px;transform:rotate(127deg);animation:wrong 3.2s cubic-bezier(.2,.7,.1,1) both}
@keyframes wrong{from{transform:rotate(0deg)}to{transform:rotate(847deg)}}
@media (prefers-reduced-motion:reduce){.hand{animation:none}}
</style>
</head>
<body>
<header><div class="wrap">
  <a class="brand" href="/" aria-label="Kairos Vault, home">
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.25" fill="none" stroke="var(--text-faint)" stroke-width="1.5"/><line x1="12" y1="13.5" x2="12" y2="4.5" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="square" transform="rotate(43 12 12)"/></svg>
    Kairos Vault
  </a>
  <a class="btn" href="/#skew">Run a live loop</a>
</div></header>
<main><div class="wrap">
  <div class="row">
    <h1>404</h1>
    <svg width="140" height="140" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.4" fill="none" stroke="var(--text-faint)" stroke-width=".3"/><g class="hand"><line x1="12" y1="13.5" x2="12" y2="3" stroke="var(--accent)" stroke-width=".45" stroke-linecap="square"/></g><circle cx="12" cy="12" r=".6" fill="var(--accent)"/></svg>
    <span class="sticker">${sticker}</span>
  </div>
  <p class="lead">Wrong moment. This page does not exist.</p>
  <a class="home" href="/#loop">Go to the live loop <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"><path d="M3.75 11.25H18.75"/><path d="M13.5 5.25L19.5 11.25L13.5 17.25"/></svg></a>
</div></main>
<footer><div class="wrap">
  <p class="line">Chronos is clock time. Kairos is the right second.</p>
  <p style="margin:0">Testnet demo on Base Sepolia and Reactive Lasna. Demo tokens have no value. <a href="https://github.com/levithefirst/kairos">Source code</a>.</p>
</div></footer>
</body>
</html>
`;
writeFileSync(out, html);
console.log(`build-404: ${out} ${html.length} bytes`);
