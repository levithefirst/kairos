# Demo video script (< 3:00, voice-over ≤ 380 words)

Record on the Pixel (Quick Settings → Screen record, microphone on) or by screen capture of the live site. Dark
mode. Before recording, open the site and wait until the hero shows three hashes. Keep each tab you'll need
(Basescan origin, Reactscan react, Basescan callback) ready to open by tapping the hero links.

## Numbers to say (generated, do not paraphrase)

<!-- kairos:pitch:start (generated) -->On the live site, a guest tap shows the vault's swap in **2,430 ms** (median of 10 taps). Over 50 scripted live loops the full loop has p50 **1,775 ms** / p95 **2,368 ms** (client-observed), and **1,400 ms** at p50 on-chain from the market move's block to the vault swap's block; 50/50 completed.<!-- kairos:pitch:end -->

Read the ms number on screen in the take. Say "about two seconds" only if that take shows 2.5 s or less (measured taps: see the browser row in the README table); never quote a number the take does not show.

## Shot list

| Time | Screen | On-screen caption | Voice-over |
|---|---|---|---|
| 0:00–0:10 | Live site, hero. Tap **Skew the pool**. The three nodes fill with hashes and the ms number lands. | "One tap. Two chains. About two seconds." | "That was a vault rebalancing itself in about two seconds. No keeper." |
| 0:10–0:30 | Scroll to the band chart: the hatched spike out of band, the citron dot back on target. | "Out of band → back on target" | "Keeping a portfolio at a target weight normally needs a bot or a person watching a chart. Bots cost money and stop when nobody's looking. Kairos makes rebalancing a reaction instead of a job." |
| 0:30–0:45 | Tap hash ①. Basescan: `skew()` tx, logs tab, pair `Sync`. | "① Origin: a real swap, pair emits Sync" | "Step one: something moves the market. Here, a swap on a real Uniswap V2 pair on Base Sepolia emits a Sync event." |
| 0:45–1:00 | Back, tap hash ②. Reactscan: `PolicyDecision` code 9 and `RebalanceRequested`. | "② React on Lasna: the policy decides" | "Step two: our reactive contract on Lasna picks up that Sync, prices the vault, sees it's out of band, and requests a callback. Every decision it makes is an event you can read." |
| 1:00–1:15 | Back, tap hash ③. Basescan: token transfers, pair `Swap`, vault `Rebalanced`. | "③ Callback: the vault swaps" | "Step three: the vault on Base receives the callback and actually swaps on the pair. Tokens move. Weight goes back to fifty percent." |
| 1:15–1:45 | GitHub: `KairosReactive.sol` `previewDecision` (band, pending, cooldown, dust), then `KairosVault.rebalance` modifiers. Then the site's Reserve health card. | "Policy in react() · two-check auth · coverDebt" | "The policy lives in react(): a band, a pending guard so the vault's own swap can't trigger a second rebalance, a cooldown measured in timestamps rather than blocks, and a dust gate. The vault checks both the callback proxy and the injected reactive address, re-reads live reserves, and sizes the trade itself. Both sides are funded, and both expose coverDebt." |
| 1:45–2:20 | Site Latency table, then the README "Kairos vs a keeper bot" table. Tap Skew once more. | "50 live runs · every hash published · vs a keeper bot" | "We ran fifty live loops and published every hash. We also ran a keeper bot on the same market moves. The bot is faster, because it sits on one chain next to the vault. Kairos needs no server, no hot key, and keeps the policy on-chain. Here's one more, live." |
| 2:20–2:50 | Site "How it works" + "What Kairos is not". | "Not a stop-loss · not a bridge · two-sided, continuous" | "Kairos isn't a stop-loss and it isn't a bridge. It's two-sided and continuous, and it always returns to the same target. It fits LP vaults, DAO treasuries and index baskets: anything that holds a ratio." |
| 2:50–3:00 | Hero again, wordmark. | "kairos · testnet · built during the event" | "Chronos is clock time. Kairos is the right second. Testnet, open source, all built during the buildathon." |

Word count of the voice-over column: 286 (limit 380).

## Captions file

Burn the captions above into the video, or upload them as subtitles. Keep the ms number on screen readable (≥ 2 s).

## After recording

Upload as **unlisted** (YouTube or Loom). Send the link to Claude Code for `SUBMISSION.md`. Do not publish until Fluid approves.
