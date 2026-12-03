# What Kairos does for you

<p class="lede">If you put money in a two-token vault, you want it to stay at the mix you chose, say half ETH and half USDC, without paying someone to babysit it. Kairos does exactly that. When the market pushes your vault off its target, the chain itself notices and swaps it back, usually within a couple of seconds, and there is no keeper bot, server or hot key anywhere in the loop.</p>

<div class="k-stats">
<Stat v="2" l="real-money vaults on Base and Arbitrum mainnet" href="/reference/addresses" />
<Stat v="1 s" l="from the price move to the first Base mainnet rebalance" href="https://basescan.org/tx/0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5" />
<Stat v="50 / 50" l="live testnet loops completed, every hash published" />
<Stat v="258" l="tests passing on main today (200 Foundry, 58 unit)" href="/proof/tests" />
</div>

## Why this matters to you

Today, keeping a portfolio at a target weight means somebody runs a keeper bot or watches a chart. That bot costs money, holds a hot key, and can simply stop running, and when it does your vault drifts and nobody tells you. Kairos turns rebalancing from a job someone has to run into a reaction the chain performs on its own. If you are an LP, that means one less thing that can quietly fail. If you are a judge, it means every step of the loop is an on-chain event you can open and check.

## How it works, in one breath

A swap on the Uniswap pool emits a `Sync` event. A Reactive contract on the Reactive Network is subscribed to that event, prices the vault's holdings at the new reserves, and decides whether the vault has drifted out of its band. If it has, it asks the network to call the vault back, and the vault re-reads the live pool, sizes the trade itself and swaps on the real pair. The vault's new holdings flow back to the Reactive contract, which closes the loop.

<LoopDiagram />

The full walk-through, with the gates and the policy, is on [How the loop works](/concepts/how-it-works).

## Live with real money

Kairos is running on mainnet with real WETH and native USDC. The Base vault sits at [`0xc624…1be2`](https://basescan.org/address/0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2) and the Arbitrum vault at [`0x1b0b…fc0d`](https://arbiscan.io/address/0x1b0baa9c0dd74e973532fb64188d733892dafc0d), each driven by its own Reactive mainnet contract. On Base, the first live rebalance landed one second after the price move that caused it, taking the vault from 50.07% to 50.00% WETH ([callback tx](https://basescan.org/tx/0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5)). These are small vaults, seeded with about $4 each, because the point is to prove the loop on real money, not to raise deposits.

## What else is in the box

There is a v3 vault that is valued with the Chainlink ETH/USD price instead of the pool's own reserves, so a manipulated pool can't fool it into a bad trade. There is also Kairos Pilot, where an AI agent proposes the vault's policy but never gets the final word: an on-chain scorer caps what it can ask for, the owner can veto, a fallback policy takes over if the agent goes quiet, and a fixed twin vault runs alongside so you can compare the two honestly. Both are covered on [Security and guardrails](/security/guardrails), and every address is on [Contract addresses](/reference/addresses).

::: tip Check it yourself
Open the [live site](https://kairosvault.vercel.app) and tap **Skew the pool**. You don't need a wallet. Three transaction hashes fill in within about two seconds: the market move on Base, the decision on Reactive Lasna, and the vault's swap back on Base.
:::
