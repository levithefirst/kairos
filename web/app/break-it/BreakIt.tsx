import { useEffect, useState } from "react";
import { Container, Grid } from "../../src/ui/layout";
import { Label, Tag } from "../../src/ui/Label";
import { ButtonLink, TextLink } from "../../src/ui/Button";
import { KMark } from "../../src/ui/KMark";
import { DialMark } from "../../src/ui/Dial";
import { Stat } from "../../src/ui/Stat";
import { REPO, doc } from "../../src/lib/links";

/** Shapes written by `npx tsx scripts/break-it.ts doc` into web/public/break-it.json. */
type Step = { label: string; tx: string | null; status: "success" | "reverted" | "not sent"; detail: string; link?: string };
type Row = { id: "a" | "b" | "c"; attack: string; expected: string; actual: string; verdict: "held" | "broke" | "differs"; steps: Step[] };
type Point = { run: number; pushedEthBps: number; afterEthBps: number; holdEthBps: number; onchainMs: number; callbackTx: string };
type Data = {
  fork: { forkBlock: number; at: string; rows: Row[] };
  live: { attacker: string; at: string; rows: Row[] } | null;
  drift: {
    method: string;
    summary: {
      runs: number;
      targetEthBps: number;
      bandBps: number;
      kairos: { medianBeyondBandAfterPushBps: number; medianBeyondBandAfterRebalanceBps: number; runsBackInBand: number; medianOnchainMsOutOfBand: number };
      holdOnly: { medianBeyondBandWhenOutBps: number; runsOutOfBand: number; medianMsOutOfBand: number };
    };
    points: Point[];
  };
  evidence: { lateCallback: { tx: string; link: string; what: string } };
};

const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;
const VERDICT = {
  held: { tone: "positive" as const, label: "Held" },
  broke: { tone: "negative" as const, label: "Attack worked" },
  differs: { tone: "muted" as const, label: "Differs from expected" },
};

function Header() {
  return (
    <header className="border-b border-line">
      <Container className="flex h-16 items-center justify-between gap-3 md:h-[72px]">
        <a href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 text-text no-underline" aria-label="Kairos Vault, home">
          <KMark size={20} />
          <span className="font-display text-[19px] leading-none tracking-[-0.01em] min-[420px]:text-xl md:text-2xl">Kairos Vault</span>
        </a>
        <nav aria-label="Main" className="flex items-center gap-3 md:gap-8">
          <TextLink variant="quiet" href="/#loop" className="hidden min-h-11 items-center text-[15px] sm:inline-flex">
            The live loop
          </TextLink>
          <ButtonLink href="/#skew" className="shrink-0 max-[419px]:px-3.5">
            Run a live loop
          </ButtonLink>
        </nav>
      </Container>
    </header>
  );
}

function AttackRows({ rows, onFork }: { rows: Row[]; onFork: boolean }) {
  return (
    <ol className="m-0 list-none border-t border-line p-0">
      {rows.map((r, i) => (
        <li key={i} className="grid grid-cols-12 gap-x-gutter gap-y-3 border-b border-line py-6">
          <div className="col-span-12 min-w-0 md:col-span-4">
            <div className="flex items-center gap-3">
              <span className="num text-lg text-text">({r.id})</span>
              <Tag tone={VERDICT[r.verdict].tone}>{VERDICT[r.verdict].label}</Tag>
              <Tag tone="muted">{onFork ? "Fork" : "Live"}</Tag>
            </div>
            <h3 className="mt-3 mb-0 text-body font-medium">{r.attack}</h3>
          </div>
          <dl className="col-span-12 m-0 grid min-w-0 gap-3 md:col-span-8">
            <div>
              <dt className="label text-text-faint">Expected</dt>
              <dd className="m-0 mt-1 text-text-muted">{r.expected}</dd>
            </div>
            <div>
              <dt className="label text-text-faint">Actual</dt>
              <dd className="m-0 mt-1 [overflow-wrap:anywhere]">{r.actual}</dd>
            </div>
            <div>
              <dt className="label text-text-faint">Transactions{onFork ? " (on the fork only)" : ""}</dt>
              <dd className="m-0 mt-1">
                <ul className="m-0 list-none p-0">
                  {r.steps.map((s, j) => (
                    <li key={j} className="flex flex-wrap items-baseline gap-x-3 py-0.5 text-sm">
                      <span className="text-text-muted">{s.label}</span>
                      {s.tx ? (
                        onFork ? (
                          <span className="num text-text-faint">{short(s.tx)}</span>
                        ) : (
                          <TextLink href={s.link ?? `https://sepolia.basescan.org/tx/${s.tx}`} external className="num">
                            {short(s.tx)}
                          </TextLink>
                        )
                      ) : (
                        <span className="text-text-faint">not sent</span>
                      )}
                      <span className={`label ${s.status === "reverted" ? "text-text" : "text-text-faint"}`}>{s.status}</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ol>
  );
}

/** Per run: where the push left the vault (top of each stroke) and where Kairos put it (dot), against hold-only. */
function DriftChart({ d }: { d: Data["drift"] }) {
  const pts = d.points;
  const W = 720;
  const H = 300;
  const P = { l: 52, r: 12, t: 16, b: 30 };
  const t = d.summary.targetEthBps;
  const b = d.summary.bandBps;
  const all = pts.flatMap((p) => [p.pushedEthBps, p.afterEthBps, p.holdEthBps]);
  const span = Math.max(500, ...all.map((w) => Math.abs(w - t))) + 50;
  const y = (w: number) => P.t + (1 - (w - (t - span)) / (2 * span)) * (H - P.t - P.b);
  const step = (W - P.l - P.r) / pts.length;
  const x = (i: number) => P.l + step * (i + 0.5);
  const ticks = [t - 2 * b, t - b, t, t + b, t + 2 * b];
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`kETH weight in ${pts.length} live loops: after each push, after Kairos, and for a hold-only copy of the same holdings. Band ${(t - b) / 100}% to ${(t + b) / 100}%.`}>
        <rect x={P.l} width={W - P.l - P.r} y={y(t + b)} height={y(t - b) - y(t + b)} fill="var(--surface-2)" />
        {[...new Set(ticks)].map((w) => (
          <g key={w}>
            <line x1={P.l} x2={W - P.r} y1={y(w)} y2={y(w)} stroke={w === t ? "var(--text-muted)" : "var(--line)"} strokeDasharray={w === t ? "4 4" : undefined} />
            <text x={P.l - 8} y={y(w) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)" fontFamily="var(--font-mono)">
              {(w / 100).toFixed(1)}%
            </text>
          </g>
        ))}
        {pts.map((p, i) => (
          <g key={p.run}>
            <line x1={x(i)} x2={x(i)} y1={y(p.pushedEthBps)} y2={y(p.afterEthBps)} stroke="var(--text-muted)" strokeWidth={1.5} />
            <circle cx={x(i)} cy={y(p.pushedEthBps)} r={2} fill="var(--text-muted)" />
            <circle cx={x(i)} cy={y(p.holdEthBps)} r={3.2} fill="none" stroke="var(--text-faint)" strokeWidth={1.2} />
            <circle cx={x(i)} cy={y(p.afterEthBps)} r={2.6} fill="var(--positive)" />
          </g>
        ))}
        <text x={P.l} y={H - 8} fontSize="11" fill="var(--text-muted)" fontFamily="var(--font-mono)">
          run 1
        </text>
        <text x={W - P.r} y={H - 8} textAnchor="end" fontSize="11" fill="var(--text-muted)" fontFamily="var(--font-mono)">
          run {pts.length}
        </text>
      </svg>
      <figcaption className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-text-muted">
        <span className="inline-flex items-center gap-2">
          <svg width="12" height="14" aria-hidden="true">
            <line x1="6" x2="6" y1="1" y2="13" stroke="var(--text-muted)" strokeWidth="1.5" />
          </svg>
          push, then Kairos (stroke from the pushed weight)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block size-2 rounded-full bg-positive" aria-hidden="true" />
          after Kairos
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block size-2.5 rounded-full border border-text-faint" aria-hidden="true" />
          hold-only, same starting holdings
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-2.5 w-4 bg-surface-2" aria-hidden="true" />
          target band ±{b} bps
        </span>
      </figcaption>
    </figure>
  );
}

export function BreakIt() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/break-it.json")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setErr(true));
  }, []);

  const rows = data ? [...data.fork.rows, ...(data.live?.rows ?? [])] : [];
  const broke = rows.filter((r) => r.verdict === "broke").length;
  // Accurate about the mechanism: the sandwich fails because the attacker loses money (the vault trades against the
  // push), not because the vault always skips.
  const title = !data
    ? "Try to break Kairos."
    : broke
      ? `${broke === 1 ? "One attack" : `${broke} attacks`} worked.`
      : "The sandwich loses money. Replays and forgeries fail.";
  const k = data?.drift.summary.kairos;
  const h = data?.drift.summary.holdOnly;

  return (
    <div className="min-h-dvh">
      <Header />
      <main>
        <section aria-labelledby="bi-title">
          <Container className="pt-12 pb-section-sm md:pt-section-sm">
            <Label>Kairos Vault / try to break it</Label>
            <h1 id="bi-title" className="mt-5 mb-0 max-w-[16ch] font-display text-h1">
              {title}
            </h1>
            <p className="mt-6 mb-0 max-w-measure text-body-l text-text-muted">
              We attacked the v2 vault on Base Sepolia three ways: a sandwich around a rebalance, a replayed callback and a forged callback. We ran them on the live chain and on a fork of it. The sandwich fails because the attacker loses money at every size we tried, not because the vault always refuses to trade. Every result is recorded as it happened, including any attack that works.
            </p>
            {err && <p className="mt-6 text-negative">The results file could not be loaded.</p>}
            {!data && !err && (
              <p className="mt-6 flex items-center gap-3 text-text-muted" role="status">
                <DialMark spinning label="Loading" /> Loading the results…
              </p>
            )}
          </Container>
        </section>

        {data && (
          <>
            <section aria-labelledby="bi-fork">
              <Container className="pb-section-sm">
                <Grid className="gap-y-6">
                  <div className="col-span-12 lg:col-span-4">
                    <Label>Fork of Base Sepolia · block {data.fork.forkBlock.toLocaleString("en-US")}</Label>
                    <h2 id="bi-fork" className="mt-4 mb-0 font-display text-h2">
                      On a fork of the live chain
                    </h2>
                    <p className="mt-5 mb-0 max-w-measure text-text-muted">
                      The fork runs the deployed code and state. On it, our script can act as the Reactive callback proxy, which nobody outside can do on the real chain, so this is the place to attack a delivered callback.
                    </p>
                  </div>
                  <div className="col-span-12 min-w-0 lg:col-span-8">
                    <AttackRows rows={data.fork.rows} onFork />
                  </div>
                </Grid>
              </Container>
            </section>

            <section aria-labelledby="bi-live">
              <Container className="pb-section-sm">
                <Grid className="gap-y-6">
                  <div className="col-span-12 lg:col-span-4">
                    <h2 id="bi-live" className="m-0 font-display text-h2">
                      On the live chain
                    </h2>
                  </div>
                  <div className="col-span-12 min-w-0 lg:col-span-8">
                    {data.live ? (
                      <>
                        <p className="mt-0 mb-4 text-text-muted">
                          These are real transactions from a throwaway wallet, <span className="num">{short(data.live.attacker)}</span>, on{" "}
                          {data.live.at.slice(0, 10)}, and every hash links to Basescan.
                        </p>
                        <AttackRows rows={data.live.rows} onFork={false} />
                      </>
                    ) : (
                      <p className="mt-0 text-text-muted">The live run has not been sent yet. These results are from the chain already:</p>
                    )}
                    {data.live && <p className="mt-8 mb-0 text-text-muted">Also on the live chain:</p>}
                    <ul className="m-0 mt-6 grid list-none gap-4 p-0">
                      <li className="border-l border-line pl-4">
                        <span className="font-medium">Duplicate delivery.</span>{" "}
                        <span className="text-text-muted">{data.evidence.lateCallback.what}</span>{" "}
                        <TextLink href={data.evidence.lateCallback.link} external className="num">
                          {short(data.evidence.lateCallback.tx)}
                        </TextLink>
                      </li>
                      <li className="border-l border-line pl-4">
                        <span className="font-medium">Forged callbacks.</span>{" "}
                        <span className="text-text-muted">
                          Against live state, a call from any address reverts with <code className="num text-text">NotAuthorized</code>, and a call
                          through the proxy with any other reactive sender reverts with <code className="num text-text">CallbackNotAuthorized</code>.
                        </span>
                      </li>
                    </ul>
                  </div>
                </Grid>
              </Container>
            </section>

            <section aria-labelledby="bi-why">
              <Container className="pb-section-sm">
                <Grid className="gap-y-6">
                  <div className="col-span-12 lg:col-span-4">
                    <h2 id="bi-why" className="m-0 font-display text-h2">
                      Why the sandwich fails
                    </h2>
                  </div>
                  <div className="col-span-12 grid max-w-measure gap-4 text-text-muted lg:col-span-8">
                    <p className="m-0">
                      The vault checks slippage against the live price at the moment it trades, so a push before the rebalance does not trip the check on its own. It changes the price the vault trades at.
                    </p>
                    <p className="m-0">
                      A rebalancer always trades against the push, so it buys what the attacker dumped cheaply, and the attacker then has to buy back at a worse price. The attacker lost at every size and in both directions, and the vault kept the difference.
                    </p>
                    <p className="m-0">
                      Only an extreme push, 80% of the kUSD reserve, makes the vault's own trade exceed its 1% slippage bound. Then it emits{" "}
                      <code className="num text-text">RebalanceSkipped("slippage")</code> and does not trade. What remains is the normal cost of any
                      rebalance: the pool fee plus the vault's own price impact, bounded by its slippage setting.
                    </p>
                  </div>
                </Grid>
              </Container>
            </section>

            <section aria-labelledby="bi-drift">
              <Container className="pb-section-md">
                <Grid className="gap-y-8">
                  <div className="col-span-12 lg:col-span-4">
                    <Label>Recorded batch, not live · {data.drift.summary.runs} loops</Label>
                    <h2 id="bi-drift" className="mt-4 mb-0 font-display text-h2">
                      Drift avoided
                    </h2>
                    <p className="mt-5 mb-0 max-w-measure text-text-muted">
                      For each push we measured how far the vault went past its ±{data.drift.summary.bandBps} bps band and how quickly Kairos pulled it back, next to a copy of the same holdings that did nothing.
                    </p>
                  </div>
                  <div className="col-span-12 min-w-0 lg:col-span-8">
                    <div className="grid grid-cols-2 gap-x-gutter gap-y-8 md:grid-cols-4">
                      <Stat size="lg-fluid" label="Kairos: past band, median" value={k!.medianBeyondBandAfterPushBps} unit="bps" />
                      <Stat size="lg-fluid" label="Kairos: back in band" value={`${(k!.medianOnchainMsOutOfBand / 1000).toLocaleString("en-US")}`} unit="s" />
                      <Stat size="lg-fluid" label="Hold-only: past band, median" value={h!.medianBeyondBandWhenOutBps} unit="bps" />
                      <Stat size="lg-fluid" label="Hold-only: out for" value={Math.round(h!.medianMsOutOfBand / 1000)} unit="s" />
                    </div>
                    <p className="mt-6 mb-8 max-w-measure text-sm text-text-muted">
                      Kairos was back in band in {k!.runsBackInBand} of {data.drift.summary.runs} runs, with a median of {(k!.medianOnchainMsOutOfBand / 1000).toLocaleString("en-US")} seconds out of band. The do-nothing copy was out of band in {h!.runsOutOfBand} runs and stayed out until the benchmark pushed the price the other way (median {Math.round(h!.medianMsOutOfBand / 1000)} seconds); in a real market it would stay out until the price came back by itself.
                    </p>
                    <DriftChart d={data.drift} />
                    <p className="mt-6 mb-0 max-w-measure text-sm text-text-faint">Method: {data.drift.method}</p>
                  </div>
                </Grid>
              </Container>
            </section>
          </>
        )}
      </main>
      <footer className="border-t border-line">
        <Container className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-10 text-sm text-text-faint">
          <p className="m-0 max-w-measure">Kairos has two kinds of deployment. The two vaults on Base and Arbitrum hold real WETH and USDC, a few dollars each, and have only been self-audited. Everything else on this site (the live demo, v3 and the Pilot) runs on Base Sepolia with demo tokens that have no value. This is not financial advice. Built for the Reactive Omni Buildathon, track Every Second Counts. MIT licence.</p>
          <p className="m-0 flex flex-wrap gap-x-6">
            <TextLink variant="quiet" href={doc("docs/BREAK-IT.md")} external className="inline-flex min-h-11 items-center">
              BREAK-IT.md
            </TextLink>
            <TextLink variant="quiet" href={doc("scripts/break-it.ts")} external className="inline-flex min-h-11 items-center">
              The script
            </TextLink>
            <TextLink variant="quiet" href={REPO} external className="inline-flex min-h-11 items-center">
              Source code
            </TextLink>
          </p>
        </Container>
      </footer>
    </div>
  );
}
