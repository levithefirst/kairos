import { Container, Grid, Section, Rule } from "../ui/layout";
import { Label } from "../ui/Label";
import { Stat } from "../ui/Stat";
import { Card } from "../ui/Card";
import { ButtonLink, TextLink } from "../ui/Button";
import { KMark } from "../ui/KMark";
import { explorer, REPO, doc } from "../lib/links";
import data from "./value.gen.json";
import { DriftChart, Legend, PriceChart, RecoveryStrip, VsHoldChart } from "./charts";

const D = data;
const usd = (n: number, dp = 0) => `$${n.toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: dp })}`;
const sgn = (n: number, dp = 1) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(dp)}%`;
const pc = (n: number, dp = 1) => `${(n * 100).toFixed(dp)}%`;
const n2 = (n: number, dp = 2) => n.toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: dp });
/** UTC ISO string to "3 Dec 2026, 08:22 WAT" (Africa/Lagos, UTC+1, no DST). */
const wat = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 3600_000);
  return `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} WAT`;
};

function ValueHeader() {
  return (
    <header className="site-header fixed inset-x-0 top-0 z-50" data-scrolled="true">
      <Container className="flex h-16 items-center justify-between gap-3 md:h-[72px]">
        <a href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 text-text no-underline" aria-label="Kairos Vault, home">
          <KMark size={20} />
          <span className="font-display text-[19px] leading-none tracking-[-0.01em] min-[420px]:text-xl md:text-2xl">Kairos Vault</span>
        </a>
        <nav aria-label="Main" className="flex min-w-0 items-center gap-4 md:gap-8">
          <TextLink variant="quiet" href={doc("docs/VALUE.md")} external className="hidden min-h-11 items-center text-[15px] sm:inline-flex">
            Method
          </TextLink>
          <ButtonLink href="/" className="shrink-0 max-[419px]:px-3.5">
            Live vault
          </ButtonLink>
        </nav>
      </Container>
    </header>
  );
}

function Para({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`m-0 max-w-measure text-text-muted ${className}`}>{children}</p>;
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mt-0 mb-6 max-w-[22ch] font-display text-h2 md:mb-8">
      {children}
    </h2>
  );
}

export function ValuePage() {
  const { meta, drift, driftWindow, driftSeries, perPush, value, valueSeries, model, clSeries, pushLedger } = D;
  const p = value.pool;
  const c = value.chainlink;
  const kHoldShare = driftWindow.kairos.share;
  const hHoldShare = driftWindow.hold.share;
  const lateNote = pushLedger.noResponse;
  const poolDots = valueSeries.map((v) => ({ t: v.t, p: v.pool }));
  const snap = wat(meta.snapshotUtc);
  const pol = meta.policy;
  const VIEWS = [
    { k: "Kairos pool (demo)", v: p },
    { k: "Chainlink ETH/USD", v: c },
  ];

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <ValueHeader />
      <main id="main">
        {/* Hero */}
        <Section space="md" className="pt-[calc(72px+3rem)] md:pt-[calc(72px+5rem)]">
          <Container>
            <Label>Evidence · Base Sepolia · pinned at block {meta.snapshotBlock.toLocaleString("en-US")}</Label>
            <h1 className="mt-5 mb-6 max-w-[20ch] font-display text-h1">Does rebalancing actually help? Here is the measured answer.</h1>
            <Para className="text-body-l">
              Every number on this page is replayed from the on-chain events of the live v2 vault on Base Sepolia and frozen at one block ({snap}). The only modelled figure is labelled <strong className="font-medium text-text">modelled</strong>, and wherever the demo flatters Kairos, we say so.
            </Para>
            <Grid className="mt-12 gap-y-10 md:mt-16">
              <Stat className="col-span-12 sm:col-span-6 lg:col-span-3" size="lg-fluid" value={`${drift.recoverMedianS.toFixed(1)}`} unit="s" label="Median time back in band" />
              <Stat className="col-span-12 sm:col-span-6 lg:col-span-3" size="lg-fluid" value={pc(kHoldShare, 0)} unit={`vs ${pc(hHoldShare, 0)}`} label="Time out of band, Kairos vs unmanaged (10-min batch)" />
              <Stat className="col-span-12 sm:col-span-6 lg:col-span-3" size="lg-fluid" value={sgn(p.vsHoldPct)} label="Vault against holding, on the demo pool (a demo figure, not a market return)" />
              <Stat className="col-span-12 sm:col-span-6 lg:col-span-3" size="lg-fluid" value={sgn(model.policy.vsHoldPct, 2)} label="Modelled on real Chainlink prices, after fees and gas" />
            </Grid>
          </Container>
        </Section>

        {/* 1. Drift */}
        <Section space="sm" aria-labelledby="drift-h">
          <Container>
            <Rule label="1 · Drift" className="mb-10" />
            <H2 id="drift-h">Pushed out of band, back in {drift.recoverMedianS.toFixed(1)} seconds.</H2>
            <Para>
              The skew button swaps the pool price by about 8%, which pushes the vault's token weight out of its ±{pol.bandBps / 100} pp band around{" "}
              {pol.targetWeightBps / 100}%. The hold-only baseline is the same deposit, never traded, priced at the same pool prices. Below, the 50-loop batch of 18 Nov:{" "}
              Kairos was out of band for <strong className="font-medium text-text">{pc(kHoldShare)}</strong> of the {Math.round(driftWindow.seconds / 60)}-minute window, the unmanaged vault for{" "}
              <strong className="font-medium text-text">{pc(hHoldShare)}</strong>.
            </Para>

            <div className="mt-10 grid gap-10 lg:grid-cols-2">
              <Card>
                <Label>The 50-loop batch · {Math.round(driftWindow.seconds / 60)} minutes · bps outside the band</Label>
                <div className="mt-4">
                  <Legend items={[{ color: "var(--negative)", label: "Unmanaged (hold only)" }, { color: "var(--accent)", label: "Kairos vault" }]} />
                  <DriftChart
                    series={driftSeries}
                    from={0}
                    to={driftWindow.seconds}
                    yMax={260}
                    label={`Basis points out of the ±150 band over a ${Math.round(driftWindow.seconds / 60)}-minute window. The unmanaged vault is out of band ${pc(hHoldShare, 0)} of the time; Kairos ${pc(kHoldShare, 0)}.`}
                  />
                </div>
              </Card>
              <Card>
                <Label>Zoom · first 40 seconds · bps outside the band</Label>
                <div className="mt-4">
                  <Legend items={[{ color: "var(--negative)", label: "Unmanaged (hold only)" }, { color: "var(--accent)", label: "Kairos vault" }]} />
                  <DriftChart
                    series={driftSeries}
                    from={0}
                    to={40}
                    yMax={260}
                    label="The first 40 seconds of the batch. Each market move pushes both vaults out of band; Kairos returns to zero in about a second and a half while the unmanaged vault stays out until the price itself moves back."
                  />
                </div>
              </Card>
            </div>

            <Card className="mt-10">
              <Label>Time to back in band · all {drift.n} rebalances</Label>
              <div className="mt-4">
                <RecoveryStrip
                  values={perPush.map((x) => x.recoverS)}
                  median={drift.recoverMedianS}
                  label={`Seconds from the market move to the vault being back in band, for ${drift.n} rebalances. Median ${drift.recoverMedianS.toFixed(1)}, 95th percentile ${drift.recoverP95S.toFixed(1)}, maximum ${drift.recoverMaxS.toFixed(1)}.`}
                />
              </div>
              <p className="num mt-4 mb-0 text-sm text-text-muted">
                median {drift.recoverMedianS.toFixed(1)} s · p95 {drift.recoverP95S.toFixed(1)} s · max {drift.recoverMaxS.toFixed(1)} s · {drift.inBandAfter}/{drift.n} back inside the band (block delta × 200 ms, exact)
              </p>
            </Card>

            <Grid className="mt-10 gap-y-6">
              <Card className="col-span-12 lg:col-span-6">
                <Label tone="muted">What this does not show</Label>
                <ul className="mt-3 mb-0 list-disc space-y-2 pl-5 text-text-muted">
                  <li>
                    {pushLedger.pushes} pushes were sent. {pushLedger.rebalanced} ended in a rebalance, {pushLedger.skippedInBand} in an "in-band" skip, and {pushLedger.noResponse.length} have no vault response in the snapshot. The skip was the{" "}
                    <strong className="font-medium text-text">70-minute-late callback of 19 Nov</strong> (Reactive's Base delivery stalled): Kairos did not correct that push, and when the callback arrived the vault was already back in band from a later pool move. It is not in the {pc(kHoldShare, 0)} or the {drift.recoverMedianS.toFixed(1)} s above, which cover rebalances that were delivered.
                  </li>
                  <li>
                    The two without a response: {lateNote.map((o, i) => (
                      <span key={o.tx}>
                        {i > 0 && " and "}
                        <a className="link link-inline num" href={o.tx} target="_blank" rel="noreferrer">
                          {o.tx.split("/tx/")[1].slice(0, 10)}…
                        </a>{" "}
                        ({wat(o.utc)})
                      </span>
                    ))}
                    . One falls inside the 19 Nov delivery stall; the other was sent 7 blocks before the snapshot, so it is probably still in flight.
                  </li>
                </ul>
              </Card>
              <Card className="col-span-12 lg:col-span-6">
                <Label tone="muted">Is the baseline fair?</Label>
                <p className="mt-3 mb-0 text-text-muted">
                  The unmanaged line uses the pool prices that actually happened, including the vault's own swaps. Those moved the pool price by at most {meta.maxVaultImpactBps.toFixed(0)} bps (the pool holds about 3.1 million kUSD against a vault worth 60,000 to 80,000), so
                  the counterfactual would look the same to within that. Pushes come from our own skewer, so the unmanaged vault's out-of-band share depends on how often we press: here every ~12 s. The per-event figure is the stable one: a push puts either vault about {drift.oobBeforeMedian} bps out of band, and only one of them comes back.
                </p>
              </Card>
            </Grid>
          </Container>
        </Section>

        {/* 2. Value vs hold */}
        <Section space="sm" aria-labelledby="value-h">
          <Container>
            <Rule label="2 · Value vs hold" className="mb-10" />
            <H2 id="value-h">Up {sgn(p.vsHoldPct, 0).slice(1)} on the demo pool. That is not a market return.</H2>
            <Para>
              The vault was funded once, on {wat(meta.depositUtc)}, with {n2(value.deposit.h0, 0)} kUSD and {n2(value.deposit.h1, 0)} kETH. Holding that deposit is the benchmark. At the snapshot the vault holds{" "}
              {n2(value.finalHoldings.kUSD, 0)} kUSD and {n2(value.finalHoldings.kETH, 2)} kETH after {value.rebalances} rebalances: more of both tokens. Swap fees (0.3% of each swap's input, {usd(value.feesKusdTotal)} in total) are already inside those balances. Gas is subtracted below. kUSD is counted at $1.
            </Para>

            <div className="mt-10 hidden md:block">
              <table className="num w-full border-collapse text-left text-base">
                <caption className="sr-only">Vault value against holding the deposit, priced at the pool and at Chainlink ETH/USD</caption>
                <thead>
                  <tr className="border-b border-line">
                    {["Priced at", "kETH price", "Hold the deposit", "Vault, after gas", "vs hold"].map((h, i) => (
                      <th key={h} scope="col" className={`label py-3 font-normal text-text-faint ${i === 0 ? "pr-4 text-left" : i === 4 ? "text-right" : "pr-4 text-right"}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {VIEWS.map(({ k, v }) => (
                    <tr key={k} className="border-b border-line">
                      <th scope="row" className="py-4 pr-4 text-left font-normal text-text">
                        {k}
                      </th>
                      <td className="py-4 pr-4 text-right">{usd(v.price, 2)}</td>
                      <td className="py-4 pr-4 text-right">{usd(v.depositValue)}</td>
                      <td className="py-4 pr-4 text-right">{usd(v.netVaultValue)}</td>
                      <td className="py-4 text-right text-text">
                        {sgn(v.vsHoldPct, 2)} <span className="text-text-faint">({v.deltaUsd >= 0 ? "+" : "−"}{usd(Math.abs(v.deltaUsd))})</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-10 grid gap-4 md:hidden">
              {VIEWS.map(({ k, v }) => (
                <Card key={k}>
                  <Label tone="text">Priced at {k}</Label>
                  <dl className="num m-0 mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm text-text-muted">
                    <dt>kETH price</dt>
                    <dd className="m-0 text-right text-text">{usd(v.price, 2)}</dd>
                    <dt>Hold the deposit</dt>
                    <dd className="m-0 text-right text-text">{usd(v.depositValue)}</dd>
                    <dt>Vault, after gas</dt>
                    <dd className="m-0 text-right text-text">{usd(v.netVaultValue)}</dd>
                    <dt>vs hold</dt>
                    <dd className="m-0 text-right text-text">
                      {sgn(v.vsHoldPct, 2)} ({v.deltaUsd >= 0 ? "+" : "−"}
                      {usd(Math.abs(v.deltaUsd))})
                    </dd>
                  </dl>
                </Card>
              ))}
            </div>
            <Para className="mt-4 text-sm">
              Chainlink ETH/USD is the Base Sepolia feed (<a className="link link-inline num" href={explorer.baseAddr(meta.chainlink.aggregator)} target="_blank" rel="noreferrer">aggregator {meta.chainlink.aggregator.slice(0, 8)}…</a>), the answer at the snapshot block. The pool prices kETH at{" "}
              <strong className="font-medium text-text">{meta.poolOverOracle.toFixed(2)}×</strong> the Chainlink price. The pool's price is a demo anchor of $3,000, moved ±8% by the skewer; Chainlink says {usd(c.price)}. Both columns agree on the sign, because the vault gained tokens, not price.
            </Para>

            <div className="mt-10 grid gap-10 lg:grid-cols-2">
              <Card>
                <Label>Two prices for one ETH</Label>
                <p className="mt-2 mb-4 text-sm text-text-muted">The pool price at each of the {value.rebalances} rebalances against the Chainlink line, {wat(meta.depositUtc).split(",")[0]} to {wat(meta.snapshotUtc).split(",")[0]}.</p>
                <Legend items={[{ color: "var(--text)", label: "Chainlink ETH/USD" }, { color: "var(--accent)", label: "Kairos pool price", dot: true }]} />
                <PriceChart
                  cl={clSeries as [number, number][]}
                  pool={poolDots}
                  label={`The Kairos pool prices kETH between $${Math.round(meta.poolRange.min).toLocaleString("en-US")} and $${Math.round(meta.poolRange.max).toLocaleString("en-US")} while Chainlink ETH/USD moves from $${Math.round(model.priceStart).toLocaleString("en-US")} to $${Math.round(model.priceEnd).toLocaleString("en-US")}.`}
                />
              </Card>
              <Card>
                <Label>Vault vs hold, after gas</Label>
                <p className="mt-2 mb-4 text-sm text-text-muted">At each rebalance, valued at that moment's price. It climbs in steps, one per push.</p>
                <Legend items={[{ color: "var(--accent)", label: "At the pool price" }, { color: "var(--text-muted)", label: "At Chainlink", dash: true }]} />
                <VsHoldChart
                  series={valueSeries}
                  label={`Vault value against holding the deposit, rising from near zero to ${sgn(p.vsHoldPct, 0)} over ${value.rebalances} rebalances, priced at the pool and at Chainlink.`}
                />
              </Card>
            </div>

            <Grid className="mt-10 gap-y-6">
              <Card className="col-span-12 lg:col-span-6">
                <Label tone="muted">Why the gain is not alpha</Label>
                <p className="mt-3 mb-0 text-text-muted">
                  Every push is our own <a className="link link-inline" href={explorer.baseAddr(meta.skewer)} target="_blank" rel="noreferrer">skewer</a> moving the price ±8% around a fixed anchor, between {usd(meta.poolRange.min)} and {usd(meta.poolRange.max)}. The vault buys kETH after each push down and sells after each push up, so it harvests a swing that is
                  mean-reverting by construction. The other side of those trades is demo tokens our faucet mints for free. In a real market nobody moves the price back and forth on a schedule. Treat {sgn(p.vsHoldPct, 0)} as a test of the plumbing, not of the strategy.
                </p>
              </Card>
              <Card className="col-span-12 lg:col-span-6">
                <Label tone="muted">What it costs to run</Label>
                <dl className="num m-0 mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm text-text-muted">
                  <dt>Swap fees (in the balances already)</dt>
                  <dd className="m-0 text-right text-text">{usd(value.feesKusdTotal)}</dd>
                  <dt>Base gas, {value.rebalances} rebalances</dt>
                  <dd className="m-0 text-right text-text">
                    {value.gasEthTotal.toFixed(6)} ETH ≈ {usd(c.gasUsd, 2)}
                  </dd>
                  <dt>Reactive (Lasna) gas</dt>
                  <dd className="m-0 text-right text-text">{n2(value.lreactTotal, 2)} lREACT</dd>
                </dl>
                <p className="mt-3 mb-0 text-sm text-text-muted">
                  Gas: {value.gasBenchLoops} loops measured (docs/data/bench-runs.csv), {value.gasEstimatedLoops} estimated at their median of {(value.gasEthPerLoop * 1e6).toFixed(2)} millionths of an ETH per loop. At the pool price the gas is {usd(p.gasUsd, 2)}. lREACT is a free testnet token; at today's REACT price (~$0.0017) the same
                  usage would be about {usd(value.lreactTotal * value.reactUsd, 3)} if mainnet charged alike, which we have not checked.
                </p>
              </Card>
            </Grid>

            <Card className="mt-10 border-accent">
              <Label tone="text">Modelled · not on-chain · real prices</Label>
              <h3 className="mt-3 mb-3 font-display text-h3">The same policy on the real market: {sgn(model.policy.vsHoldPct, 2)} vs hold.</h3>
              <p className="m-0 max-w-measure text-text-muted">
                We re-ran the policy (50/50, ±1.5 pp band, 25% max trade, 0.3% fee, gas at the measured rate) on the {model.points.toLocaleString("en-US")} Chainlink ETH/USD updates from {wat(model.from).split(",")[0]} to {wat(model.to).split(",")[0]}, assuming a deep pool that tracks Chainlink. ETH moved from {usd(model.priceStart)} to {usd(model.priceEnd)} ({sgn(model.ethChangePct)}).
              </p>
              <Grid className="mt-8 items-end gap-y-8">
                <Stat className="col-span-6 lg:col-span-3" size="md" value={`${model.policy.trades}`} label="Rebalances in 15 days" />
                <Stat className="col-span-6 lg:col-span-3" size="md" value={`${sgn(model.policy.vsHoldPct, 2)}`} label={`vs hold, after fees and gas (${sgn(model.noGasNoFee.vsHoldPct, 2)} before)`} />
                <Stat className="col-span-6 lg:col-span-3" size="md" value={`${pc(model.policy.holdOutOfBandShare, 0)}`} label="Time the unmanaged 50/50 spent out of band" />
                <Stat className="col-span-6 lg:col-span-3" size="md" value={`${pc(model.policy.vaultOutOfBandShare, 1)}`} label="Time the vault spent out of band" />
              </Grid>
              <p className="mt-8 mb-0 max-w-measure text-text-muted">
                On a real path the edge over holding is a rounding error: the {sgn(model.ethChangePct, 0)} market move dominates both. What the vault changes is the drift. An unmanaged 50/50 ended at a {(model.policy.endWeightHoldBps / 100).toFixed(1)}% stable weight and spent most of the fortnight outside the band;
                the vault never went further than {Math.round(model.policy.vaultMaxOobBps)} bps beyond it (unmanaged: {Math.round(model.policy.holdMaxOobBps)} bps). It also shows the limit of the pitch: with a ±5% band the policy would have made no trades at all. The model ignores delivery latency and price impact.
              </p>
            </Card>
          </Container>
        </Section>

        {/* 3. Who uses this */}
        <Section space="sm" aria-labelledby="who-h">
          <Container>
            <Rule label="3 · Who uses this" className="mb-10" />
            <H2 id="who-h">A small DAO treasury that wants a rule, not a bot.</H2>
            <Grid className="gap-y-8">
              <div className="col-span-12 lg:col-span-7">
                <Para>
                  <strong className="font-medium text-text">The person:</strong> a treasury steward at a small DAO or grants program holding roughly half its runway in ETH and half in a stable. The board has voted a target (50/50) and a tolerance (±1.5 pp), and wants it held between meetings.
                  Today that means either someone rebalances by hand when they remember, or the DAO pays for a keeper bot: a server, a funded hot key and an uptime pager that somebody has to own.
                </Para>
                <Para className="mt-4">
                  <strong className="font-medium text-text">What Kairos gives them:</strong> the rule lives on-chain. A Reactive contract watches the pool and decides; the vault only accepts the callback from that contract through Reactive's proxy. Each rebalance is capped at {pol.maxSlippageBps / 100}% slippage and {pol.maxTradeBps / 100}% of vault value
                  ({pol.cooldownSec} s cooldown in this demo). Policy limits are hard-coded bounds, and withdrawals are never blocked, even when paused. No server to babysit.
                </Para>
                <Para className="mt-4">
                  <strong className="font-medium text-text">This is a profile, not a customer.</strong> Nobody uses Kairos in production. It is a testnet demo with demo tokens, built for a hackathon.
                </Para>
              </div>
              <Card className="col-span-12 lg:col-span-5">
                <Label tone="muted">Not ready for real funds</Label>
                <ul className="mt-3 mb-0 list-disc space-y-2 pl-5 text-text-muted">
                  <li>It values itself at the pool's own price, not an oracle, so an attacker with enough capital could still move the number it trades on. The slippage cap bounds the loss per rebalance; it does not remove the problem.</li>
                  <li>Reactive delivery can stall. It did, for 70 minutes, on 19 Nov (see above).</li>
                  <li>A keeper bot is faster in our own test. The case for Kairos is who has to run it, not speed.</li>
                  <li>Unaudited. Self-audit only: <TextLink href={doc("docs/SELF-AUDIT.md")} external>SELF-AUDIT.md</TextLink>.</li>
                </ul>
              </Card>
            </Grid>
          </Container>
        </Section>

        {/* 4. Method */}
        <Section space="sm" aria-labelledby="method-h">
          <Container>
            <Rule label="4 · Method and sources" className="mb-10" />
            <h2 id="method-h" className="sr-only">
              Method and sources
            </h2>
            <Grid className="gap-y-8">
              <div className="col-span-12 lg:col-span-7">
                <ol className="m-0 list-decimal space-y-3 pl-5 text-text-muted">
                  <li>
                    <strong className="font-medium text-text">Events.</strong> <code className="num">scripts/value-fetch.ts</code> reads every log of the vault, the keeper vault, the kETH/kUSD pair (Sync), the skewer and the Chainlink aggregator (AnswerUpdated) from the vault's deploy block to block {meta.snapshotBlock.toLocaleString("en-US")}, over a public Base Sepolia RPC, and the vault's live balances at that block (the replay matches them to 1 part in a million).
                  </li>
                  <li>
                    <strong className="font-medium text-text">Replay.</strong> <code className="num">scripts/value-analyze.ts</code> orders the logs by block and log index and recomputes the weight at every state change: kUSD value ÷ (kUSD + kETH × price). Out of band = distance beyond ±150 bps of 5,000. Time uses 200 ms blocks.
                  </li>
                  <li>
                    <strong className="font-medium text-text">Hold-only.</strong> The first and only deposit ({n2(value.deposit.h0, 0)} kUSD, {n2(value.deposit.h1, 0)} kETH), never traded, at the same prices. No deposits or withdrawals happened after it.
                  </li>
                  <li>
                    <strong className="font-medium text-text">Model.</strong> Same script, section "modelled": the policy on the Chainlink updates, no price impact, no latency.
                  </li>
                </ol>
                <p className="mt-6 mb-0 text-sm text-text-muted">
                  Reproduce: <code className="num">npx tsx scripts/value-fetch.ts && npx tsx scripts/value-analyze.ts</code>. Full write-up and every caveat:{" "}
                  <TextLink href={doc("docs/VALUE.md")} external>
                    docs/VALUE.md
                  </TextLink>
                  .
                </p>
              </div>
              <Card className="col-span-12 lg:col-span-5">
                <Label tone="muted">Sources</Label>
                <ul className="num mt-3 mb-0 list-none space-y-1 p-0 text-sm text-text-muted">
                  {[
                    ["KairosVault", explorer.baseAddr(meta.vault)],
                    ["Pair (kETH/kUSD)", explorer.baseAddr(meta.pair)],
                    ["KairosSkewer", explorer.baseAddr(meta.skewer)],
                    ["Chainlink ETH/USD aggregator", explorer.baseAddr(meta.chainlink.aggregator)],
                    ["Raw events (JSON)", `${REPO}/blob/main/docs/data/value-raw.json`],
                    ["50-loop batch (CSV)", `${REPO}/blob/main/docs/data/bench-runs.csv`],
                  ].map(([l, h]) => (
                    <li key={l}>
                      <TextLink variant="quiet" href={h} external className="inline-flex min-h-11 items-center">
                        {l}
                      </TextLink>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 mb-0 text-xs text-text-faint">REACT price: CoinGecko, 3 Dec 2026. Rebalance count and balances move on if anyone sends more loops; this page stays at the pinned block.</p>
              </Card>
            </Grid>
          </Container>
        </Section>
      </main>
      <footer className="border-t border-line py-10">
        <Container className="flex flex-wrap items-center justify-between gap-4">
          <p className="m-0 font-display text-h3">Chronos is clock time. Kairos is the right second.</p>
          <TextLink variant="quiet" href="/" className="inline-flex min-h-11 items-center">
            Back to the live vault
          </TextLink>
        </Container>
      </footer>
    </div>
  );
}
