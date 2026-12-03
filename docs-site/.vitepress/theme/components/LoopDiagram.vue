<template>
  <figure class="kl" aria-label="The Kairos loop: the market moves on Base, the Reactive Network decides, the vault swaps on Base, and its new holdings flow back.">
    <ol class="kl-row">
      <li class="kl-node">
        <span class="kl-n">1</span>
        <span class="kl-chain">Base · the pool</span>
        <strong>The market moves</strong>
        <span class="kl-sub">a swap on the Uniswap V2 pair emits <code>Sync</code></span>
      </li>
      <li class="kl-wire" aria-hidden="true"><span class="kl-pulse"></span><em>942 ms p50</em></li>
      <li class="kl-node kl-brain">
        <span class="kl-n">2</span>
        <span class="kl-chain">Reactive Network · the brain</span>
        <strong><code>react()</code> decides</strong>
        <span class="kl-sub">band, pending, cooldown and dust gates, then a callback request</span>
      </li>
      <li class="kl-wire" aria-hidden="true"><span class="kl-pulse kl-d2"></span><em>435 ms p50</em></li>
      <li class="kl-node">
        <span class="kl-n">3</span>
        <span class="kl-chain">Base · the vault</span>
        <strong>The vault swaps</strong>
        <span class="kl-sub"><code>rebalance()</code> re-reads live reserves, sizes the trade and swaps on the pair</span>
      </li>
    </ol>
    <figcaption class="kl-back"><span aria-hidden="true">↺</span> The vault's <code>Holdings</code> event flows back to the brain and clears the pending flag. Nobody runs a server in this loop. Leg times are the client-observed medians of 50 live testnet runs.</figcaption>
  </figure>
</template>
<style scoped>
.kl { margin: 28px 0 32px; padding: 22px; border: 1px solid var(--k-line); border-radius: 12px; background: #10110f; }
.kl-row { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 72px 1fr 72px 1fr; align-items: stretch; }
.kl-row li { margin: 0; }
.kl-node { display: flex; flex-direction: column; gap: 6px; padding: 16px; border: 1px solid var(--k-line); border-radius: 10px; background: var(--k-surface); }
.kl-brain { border-color: rgba(242,179,61,.55); }
.kl-n { font-family: var(--vp-font-family-mono); font-size: 12px; color: var(--k-accent-ink); background: var(--k-accent); width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; }
.kl-chain { font-family: var(--vp-font-family-mono); font-size: 11.5px; letter-spacing: .08em; text-transform: uppercase; color: var(--k-faint); }
.kl-node strong { font-size: 17px; font-weight: 500; color: var(--k-text); }
.kl-sub { font-size: 13.5px; line-height: 1.45; color: var(--k-muted); }
.kl-wire { position: relative; display: flex; align-items: center; justify-content: center; }
.kl-wire::before { content: ""; position: absolute; left: 6px; right: 6px; top: 50%; height: 1px; background: var(--k-line); }
.kl-wire em { position: relative; top: 18px; font-style: normal; font-family: var(--vp-font-family-mono); font-size: 11px; color: var(--k-muted); background: #10110f; padding: 0 4px; }
.kl-pulse { position: absolute; left: 6px; top: calc(50% - 3px); width: 7px; height: 7px; border-radius: 50%; background: var(--k-accent); animation: kl-x 2.4s var(--k-ease) infinite; }
.kl-d2 { animation-delay: 1.2s; }
@keyframes kl-x { 0% { transform: translateX(0); opacity: 0; } 15% { opacity: 1; } 70% { opacity: 1; } 100% { transform: translateX(54px); opacity: 0; } }
.kl-back { margin-top: 16px; font-size: 13.5px; line-height: 1.5; color: var(--k-muted); }
.kl-back span { color: var(--k-accent); margin-right: 4px; }
@media (max-width: 760px) {
  .kl { padding: 16px; }
  .kl-row { grid-template-columns: 1fr; grid-template-rows: auto 52px auto 52px auto; }
  .kl-wire::before { left: 50%; right: auto; top: 4px; bottom: 4px; width: 1px; height: auto; }
  .kl-wire em { top: 0; left: 40px; }
  .kl-pulse { left: calc(50% - 3px); top: 4px; animation-name: kl-y; }
  @keyframes kl-y { 0% { transform: translateY(0); opacity: 0; } 15% { opacity: 1; } 70% { opacity: 1; } 100% { transform: translateY(38px); opacity: 0; } }
}
@media (prefers-reduced-motion: reduce) { .kl-pulse { animation: none; opacity: 1; left: calc(50% - 3px); } }
</style>
