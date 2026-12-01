# Kairos Vault redesign: final self-review

Branch `ccr-9935e1cd-njz1w0`, checked on the local production build (`vite preview` with the API served
locally from public RPCs) and on the Vercel preview of commit `f0c125d`
(kairos-b1y9dd4cm-levithefirst-1227s-projects.vercel.app). Date: 2026-12-01.

| # | Question (from the brief) | Answer | Evidence |
|---|---|---|---|
| 1 | Does every feature listed in AUDIT.md still work? | **Yes** | Playwright suite on the Vercel preview: **16/16 passed**, including the live one-click loop (real skew, react, callback in under 10 s), the 3 tx links in "The loop", status line vs `/api/state`, policy line, shares, recorded runs, no sideways scroll, skip link, 44 px buttons, no placeholders. Locally 14/16 (the 2 failures are the live loop, which needs the relayer key only Vercel has). Theme toggle removed on purpose (your Step 2 decision). |
| 2 | Zero use of Inter, Geist, Poppins or Instrument Serif? | **Yes** | Packages uninstalled; grep of `src`, `index.html`, built CSS and `404.html` finds none. Fonts: Gambarino, Switzer, IBM Plex Mono, all self-hosted. |
| 3 | Zero gradient, glass effect or glow anywhere? | **Yes** | No `linear/radial-gradient`, `backdrop-filter`, `blur()` or `drop-shadow` in the built CSS or 404 page; no element on the page has a computed `box-shadow`. The legend hatch is an SVG pattern. Note: Tailwind emits an unused `.ring` rule (picked up from a word in the source); no element uses it. |
| 4 | Accent used only for main actions, active states and live data? | **Yes** | Amber uses: primary buttons, focus outline, text selection, live kETH weight and live point on the band chart, dial hand, in-progress loop legs, the active pinned step, the "Rebalancing" tag, the latency median line (your request). Removed from the decision code 9 and the money-diagram callback in the last pass. |
| 5 | Every section has a real specific; zero invented numbers or testimonials? | **Yes** | Every figure is read from `/api/state`, `runs.json`, `deployments.gen.ts` or quoted from the README (gas medians, 0.3% pool fee from `KairosMath.sol`, owner bounds). No testimonials, logos, partners or user counts. OG image has no numbers. |
| 6 | Zero banned phrase and zero em dash in all copy? | **Yes** | grep for the Step 6 list and for "—" in `src`, `index.html` and the 404 template finds none. |
| 7 | Hero is NOT the centered badge-H1-two-buttons layout? | **Yes** | Asymmetric 7/5 grid: label, H1, body, one button, one quiet link on the left; the dial with the loop figure on the right. |
| 8 | Icons custom, consistent, readable at 16 px? | **Yes** | 8 icons drawn to `ICONS.md` (24 grid, 1.5 stroke, square caps, snapped for 16 px); sheets in `audit/step3/`. The last unicode stand-ins (circled digits, ▲) were replaced in this pass. Text arrows in prose (→) are typography, not icons. |
| 9 | Dial motif in the hero, loader, favicon and 404? | **Yes** | Hero dial; `DialMark` spinner for loading states; dial favicon set; 404 dial whose hand stops at the wrong time; also the OG image. |
| 10 | All figures in mono with tabular numbers? | **Yes** | `tabular-nums` on `html`; every data figure (stats, tables, hashes, addresses, readouts) is Plex Mono. Numbers inside running prose stay in the body face by design. |
| 11 | Layout intentional at 390, 768, 1024, 1440, no overflow? | **Yes** | Overflow 0 at 360, 390, 768, 1024 and 1440, also with every disclosure open. Screens in `audit/after/`. |
| 12 | Works with prefers-reduced-motion and keyboard only? | **Yes** | Reduced motion: no Lenis, no pin, no counters, no transforms, dial at final position (checked). Keyboard: 80 tab stops at 1440 and 49 at 390, all with the amber 2 px outline and scrolled into view; 8 / 17 disclosures open with Enter; judge drawer opens with Enter, closes with Escape and returns focus to its button (fixed in this pass). |
| 13 | Lighthouse mobile: Performance 90+, Accessibility 100, Best Practices 100, SEO 100? | **Yes** | Final build, 3 runs: Performance **91, 91, 90**; Accessibility **100, 100, 100**; Best Practices **100, 100, 100**; SEO **100, 100, 100**. LCP 0.8 to 1.6 s, CLS 0.008, TBT 360 to 390 ms. Local build, Lighthouse 13.6 simulated mobile throttling. |
| 14 | OG image, favicon, 404 and meta tags work in the production build? | **Yes** | On the Vercel preview: unknown paths return **404** with the 404 page; `/og.png` image/png 55.6 KB; favicon `.ico`, `.svg`, 32 px png and apple-touch icon with image types; `robots.txt` text/plain, `sitemap.xml` application/xml; title, description, canonical, OG and Twitter tags served. |
| 15 | Would a designer with no context guess it was made by AI? | **Less likely; three generic parts were addressed, two remain** | Redone in this pass: eyebrow labels that carried no information removed (Impeccable bans the reflex), glyph stand-ins replaced by drawn icons, one-sided alert bar replaced. Still generic, kept on purpose: the same "label + heading left, content right" section rhythm (the brief's 12-column plan), and one reveal style on every section heading (the brief's motion spec). |

## Contrast

axe-core `color-contrast` on the final build, every disclosure open, home at 1440 and 390 and the 404 at
1440 and 390: **0 violations**. Items axe marks "needs review" are text over SVG (dial readout, chart axis
labels, diagram labels); they use these token pairs, all checked:

| Text | on bg | on surface | on surface-2 |
|---|---|---|---|
| text #ECE9E1 | 16.06 | 15.01 | 13.73 |
| text-muted #9A978D | 6.67 | 6.23 | 5.70 |
| text-faint #89867C | 5.35 | 5.00 | 4.57 |
| accent #F2B33D | 10.47 | 9.79 | 8.96 |
| positive #5FD3A6 | 10.53 | 9.85 | 9.01 |
| negative #F06A5B | 6.42 | 6.00 | 5.49 |

Paper section: ink #12130F on paper #E7E5DF 14.81:1. Accent ink on the amber button 9.85:1. The amber
button on paper is only 1.48:1 as a shape, so it carries a 1 px ink border (14.81:1). Nothing is under 4.5:1.

## Impeccable (written guides only, the program was not run)

Fixed: eyebrows without information, unicode glyphs as icons, one-sided border on the overdue panel,
untheme'd browser surfaces (selection, caret, scrollbars), focus outline fading in from grey.

Not fixed, on purpose:
- Mono uppercase labels above some headings: the brief asks for them (hero label, recorded-batch label
  with its date, "6 QUESTIONS"). Kept only where they carry a fact or you asked for them.
- 6 px card radius (guide suggests 12 to 16 px) and display sizes above 6rem: the brief sets these.
- One reveal style for every section heading: the brief's motion spec.
- The guide's detector and report storage (`impeccable detect`, `audit-storage`): they run a downloaded
  binary, which this project does not trust.

## Not verifiable here

- Text scaling to 200% was not tested.
- Lighthouse numbers are from a local build; the Vercel preview was checked for routing and content types,
  not re-scored.
