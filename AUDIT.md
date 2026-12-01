# Kairos Vault: redesign audit (Step 0)

Audited 2026-11-30 against `main` at `1a1efbb` and the live site https://kairosvault.vercel.app.
Before screenshots: `audit/before/` (390, 768, 1440 px, fold and full page, plus the 404 case).

## Stack

| | |
|---|---|
| Framework | **Vite 6 + React 18 SPA** (`web/`), not Next.js. One page, no router. |
| Styling | Tailwind v4 via `@tailwindcss/vite`, tokens in `web/src/index.css` (`@theme inline`), light and dark themes. |
| Fonts | `@fontsource/geist-sans`, `@fontsource/geist-mono`, `@fontsource/instrument-serif` (bundled, not render-blocking). |
| Icons | None from a pack. Unicode glyphs only (①②③, ●, ▲, ↻, →). |
| Chain code | `viem` in the API functions. **No wallet connection in the browser.** |
| Backend | Vercel functions in `web/api/`: `state.ts`, `skew.ts`, `run.ts`, `retry.ts`, `_lib.ts`. |
| Chains | Base Sepolia (84532) and Reactive Lasna (5318007). Public RPCs by default. |
| Env vars | `RELAYER_PRIVATE_KEY`, `BASE_SEPOLIA_RPC`, `BASE_SEPOLIA_LOGS_RPC`, `BASE_SEPOLIA_LOGS_MAX_RANGE`, `LASNA_RPC`, `ALLOWED_ORIGINS`, `GUEST_EXTRA_SEC`, `GUEST_LREACT_FLOOR`, `SKEW_IP_WINDOW_MS`. |
| Static data | `web/public/runs.json` (50 recorded loops, generated 2026-11-18), `web/shared/deployments.gen.ts`, `web/shared/lines.gen.ts` (code line links). |
| Tests | `web/e2e/judge.spec.ts` (Playwright, 360 px and 1280 px). CI in `.github/workflows/ci.yml`. |
| Contracts | `KairosVault`, `KairosReactive`, `KairosSkewer`, `KeeperVault`, `KairosFaucet`, demo tokens, Uniswap V2 core. Sourcify verified. |

Brief items that do not map 1:1 to this stack (decisions needed, see end):
`next/font` and `next/og` do not exist here; there is no wallet connect, no router, no forms, no app pages beyond the one page.

## a) What Kairos Vault is

Kairos is a two-token vault (kETH / kUSD) on Base Sepolia that holds a target weight, set by its owner, and trades
back into its band on a real Uniswap V2 pair when the market pushes it out.
The decision is made on-chain by a Reactive contract on Lasna, which watches the pool's `Sync` events and calls the
vault back, so no keeper bot or server has to stay online.
It is a testnet demo built for the Reactive Omni Buildathon: anyone can press one button to move the pool and watch
the three linked transactions (market move, decision, vault swap) land in about 1.4 to 2.4 seconds.

## b) Pages and sections

There is one route (`/`). Vercel rewrites every non-asset path to `index.html`.

| Section | Component | What it does |
|---|---|---|
| Header | `Chrome.tsx` `Header` | Logo + "kairos", "Judge guide" button (opens drawer), Light/Dark toggle. Publishes `--header-h`. |
| Hero / live loop | `Hero.tsx` | Serif tagline, intro paragraph (the H1), "Skew the pool" button with cooldown, loading, busy and resting states, guest limits copy, Basescan fallback link, three loop nodes (origin, react, callback) with tx links and leg timings, big full-loop ms readout, status line, callback-overdue panel with "Retry the callback". |
| Status | `App.tsx` | Only shown when contracts are not deployed. |
| Band chart | `BandView.tsx` | Live kETH weight over the last 5 min vs target band, breach hatching, rebalance markers, hover readout, pulse on a fresh rebalance, IN BAND / OUT OF BAND / REBALANCING chip, policy line. |
| Vault | `VaultCard.tsx` | Holdings, pool price, weight, target and band, last rebalance trade, rebalance count, kVS shares, last swap age, vault policy, deposit and withdraw instructions (via Basescan). |
| Reserve health | `HealthCard.tsx` | Callback funds and debt on both chains, relayer gas, latest callback status, pending flag, requests vs swaps, last loop age, `coverDebt()` links. |
| Latency | `LatencyTable.tsx` | p50 / p95 header, this session's live runs plus 50 recorded runs with all hashes and leg timings, keeper comparison line, method notes. |
| How it works | `HowItWorks.tsx` | Four steps with links to exact source lines, plus "What Kairos is not". |
| Decisions | `Decisions.tsx` | The six `PolicyDecision` codes (0 to 4, 9), why each happens, example tx and code links. |
| Footer | `Chrome.tsx` `Footer` | Testnet disclaimer, seven contract addresses with explorer and Sourcify links, source link, buildathon credit, MIT. |
| Judge guide | `JudgeDrawer.tsx` | Non-modal `<dialog>` with evidence links per judging criterion. Esc closes. |

## c) Working features that must survive

1. `GET /api/state` poll every 5 s, keeping the last good state on a failed poll.
2. "Skew the pool": `POST /api/skew`, then poll `/api/run` every 150 ms for up to 20 s, timing each leg in the browser.
3. Button states: Loading, Loop running, Guest button resting (with reason), Ready in N s (chain-clock corrected cooldown), Skew the pool.
4. Error and rate-limit messages from the API, with the Basescan `skew()` fallback link.
5. Callback-overdue panel, "Retry the callback" (`POST /api/retry`), status line for undelivered callbacks, relay-stalled note.
6. Hero loop selection logic: live run, else unfinished newest on-chain loop, else latest completed loop, else latest recorded run (labelled).
7. Three loop nodes with tx links (Basescan / Reactscan), decision labels, weights, leg ms, same-tick handling, late-callback label.
8. Live band chart with hover, breach segments, rebalance markers and the success pulse.
9. Band state chip, policy line ("Both chains agree" vs "Lasna is catching up").
10. Vault details, reserve health, all live figures and explorer links.
11. Latency table: session runs prepended, recorded runs, p50 / p95, keeper line.
12. How it works with source links, decision codes with example tx links.
13. Footer contract list with explorer and Sourcify links.
14. Judge guide drawer (open, close, Esc, stays below header).
15. Theme toggle with `localStorage` persistence and no-flash inline script.
16. Skip link to the loop.
17. Every e2e contract in `judge.spec.ts`: list named "The loop" with 3 items each holding a tx link, button names "Skew the pool" / "Ready in" / "Guest button resting" / "Loop running", test ids `full-ms`, `status-line`, `policy-line`, `guest-limits`, `guest-status`, `callback-overdue`, `recorded-badge`, `keeper-line`, heading matching "Latency", texts "Shares outstanding (kVS)", "Anyone can deposit and withdraw", "set by the vault owner", "loading the live loop…", link "trigger it yourself on Basescan", text `target NN.NN% ± N.NN%`, no horizontal scroll at 360 px, status line above the fold on a phone.

## d) Slop list (honest)

The current site is better than most. It has no gradient blobs, no glass, no glow, no fake stats, no testimonials,
no logo marquee, no filler marketing words, and every number is real and sourced. The problems are type, color,
structure and finish.

**Fonts**
- Geist Sans and Geist Mono everywhere (`index.css`), and Instrument Serif for the tagline. All three are on the banned list.

**Color**
- Citron `#c4dc48` accent: reads as neon lime. Used on the button, node borders, chart band fill (`--band-fill`), rebalance dots.
- Five extra signal colors (blue in-band, pink out-of-band, warning orange, success green, danger red). Too many lights.
- `--band-fill` is the accent at 10 to 22 percent as a background wash.
- `shadow-xl` on the judge drawer.

**Layout**
- Everything sits in one centered `max-w-5xl` column of identical `rounded-xl` cards, each with the same small uppercase grey title. Same padding, same alignment, top to bottom. It reads as a dashboard template.
- `Decisions` is a 2 x 3 grid of identical bordered cards. `HowItWorks` is a 2 x 2 grid with numbers in circles. Both are the generic feature-grid pattern.
- Hero: the serif line is a `<p>` and the H1 is a 3-line paragraph. Big tagline, grey paragraph, then a wall of 12 px helper text under the button.
- Hero nodes are three equal boxes with full accent borders (all three lit once done, so the accent loses meaning).
- `rounded-full` pills for the status chip and step numbers.

**Copy**
- No banned phrases found. Em dashes appear only as an empty-value glyph ("—") in 4 places; will become a mono "–" or "n/a".
- "The right second, every time." is decent but the Kairos meaning is never said on the page (it is in the README).
- A lot of small grey explanatory text (guest limits, payload note, method notes) competes with the action. Accurate, but dense.

**Missing finish**
- Favicon is a JPEG of the logo (`/brand/kairos-logo-small.jpg`), plus a legacy `favicon.ico`. No SVG favicon, no apple-touch-icon, no `theme-color`.
- OG: one JPEG, no `og:url`, `og:type`, no Twitter card, no canonical.
- `/robots.txt` and `/sitemap.xml` return the HTML page with 200 (SPA rewrite catches them).
- No real 404: any path returns the home page with status 200.
- No JSON-LD.
- Title uses "·" format, not "Page | Kairos Vault".

**Mobile (390 px)**
- No horizontal overflow (checked at 390, 768, 1440).
- Hero is dense: button, two 12 px paragraphs, link, then three stacked nodes before the main number. The full ms readout is below the fold.
- Latency table needs sideways scroll inside its card (`min-w-[720px]`). Acceptable, but could collapse.
- Header buttons are about 36 px tall, under the 44 px tap target.

**Contrast check for the new tokens**
- `--text-muted #9A978D`: 6.67:1 on `--bg`, 6.23:1 on `--surface`, 5.70:1 on `--surface-2`. Passes AA.
- `--text-faint #63615A`: 3.14:1 on `--bg`, 2.94:1 on `--surface`. **Fails AA for body text.** Use only for 18 px+ text, disabled states or decoration, or lift it to about `#7D7A72`.
- `--accent-ink` on `--accent`: 9.85:1. `--paper` text: 14.81:1. Accent, positive and negative on `--bg` all pass.

## Decisions needed before Step 2 (conflicts between the brief and the code)

1. **Framework.** It is Vite, not Next.js. Plan: stay on Vite. Fonts self-hosted as woff2 via `@font-face`; OG images rendered at build time (satori or Playwright) to static PNGs.
2. **Light theme.** The site ships a working light/dark toggle. The brief says dark first, light later. Plan: keep the toggle working but drop it from the header (or keep it, if the owner wants it).
3. **No wallet, no app pages.** The "real action" is the guest "Skew the pool" button, not wallet connect. Primary header button becomes "Run a live loop" (scrolls to and focuses the button). Deposit stays as Basescan instructions; no new deposit form (that would be new product).
4. **Home structure.** The live loop is the product. Brief section 4 ("the product itself") becomes the real live loop module, not a screenshot. Proof strip, pinned how-it-works, honesty section (fees, gas, keeper comparison, who holds what, debt) and FAQ can all be filled from real data in the repo.
5. **Judge guide.** It is buildathon-specific. Plan: keep it, as a header link.
