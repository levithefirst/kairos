import { useEffect, useState } from "react";
import { Container } from "../../src/ui/layout";
import { Tag } from "../../src/ui/Label";
import { ButtonLink, TextLink } from "../../src/ui/Button";
import { KMark } from "../../src/ui/KMark";
import { Stat } from "../../src/ui/Stat";
import { REPO } from "../../src/lib/links";
import { explorer } from "../../shared/chains";
import { short } from "../../src/lib/format";

/** GET /api/v3 (live, read-only). */
type Live = {
  ok: boolean;
  deployed?: boolean;
  oracle?: { answer: number; roundId: string; updatedAt: number; now: number };
  vault?: {
    address: string;
    targetWeightBps: number;
    bandBps: number;
    maxPriceAgeSec: number;
    maxDeviationBps: number;
    weightBps: number;
    rebalanceCount: number;
    lastRebalanceAt: number;
    ethBal: number;
    usdBal: number;
  };
  lastRebalance?: {
    callbackTx: string;
    originTx: string;
    soldEth: boolean;
    weightBeforeBps: number;
    weightAfterBps: number;
    price: number;
    timestamp: number;
  } | null;
};

/** web/public/v3.json, written by scripts/v3-loops.ts. */
type Loop = {
  originTx: string;
  lasnaTx: string | null;
  callbackTx: string;
  outcome: string;
  chainlinkAnswer: number;
  weightBeforeBps: number | null;
  weightAfterBps: number | null;
  totalSec: number;
  originToLasnaSec: number | null;
  lasnaToCallbackSec: number | null;
  baseBlocks: number;
  callbackTs: number;
};
type Recorded = {
  deployed?: false;
  generatedAt?: string;
  contracts?: Record<string, string>;
  callbacks?: number;
  executed: number;
  skipped?: number;
  chainlinkUpdatesSeen?: number;
  stats?: {
    totalSec: { p50: number | null; p95: number | null; min: number | null; max: number | null };
    baseBlocks: { p50: number | null; p95: number | null };
    originToLasnaSec: { p50: number | null; p95: number | null };
    lasnaToCallbackSec: { p50: number | null; p95: number | null };
  };
  loops: Loop[];
};

const usd = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const sec = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n} s`);

function useLive(): Live | null {
  const [d, setD] = useState<Live | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/v3", { cache: "no-store" });
        const j = (await r.json()) as Live;
        if (alive) setD(j);
      } catch {
        if (alive) setD({ ok: false });
      }
    };
    load();
    const id = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return d;
}

function useRecorded(): Recorded | null {
  const [d, setD] = useState<Recorded | null>(null);
  useEffect(() => {
    fetch("/v3.json")
      .then((r) => r.json())
      .then(setD)
      .catch(() => setD({ executed: 0, loops: [] }));
  }, []);
  return d;
}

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
            v2 live loop
          </TextLink>
          <ButtonLink href="#loops" className="shrink-0 max-[419px]:px-3.5">
            Loop timings
          </ButtonLink>
        </nav>
      </Container>
    </header>
  );
}

/** Horizontal band gauge: the band around the target, the target tick, and the vault's weight at the live price. */
function BandGauge({ target, band, weight }: { target: number; band: number; weight: number }) {
  const span = Math.max(band * 4, Math.abs(weight - target) + band);
  const x = (w: number) => Math.min(100, Math.max(0, 50 + ((w - target) / span) * 50));
  const inBand = Math.abs(weight - target) <= band;
  return (
    <figure className="m-0">
      <div
        className="relative h-10 border border-line"
        role="img"
        aria-label={`ETH weight ${pct(weight)} against a band of ${pct(target - band)} to ${pct(target + band)}. ${inBand ? "In band." : "Out of band."}`}
      >
        <div className="absolute inset-y-0 bg-surface-2" style={{ left: `${x(target - band)}%`, right: `${100 - x(target + band)}%` }} />
        <div className="absolute inset-y-0 w-px bg-text-muted" style={{ left: `${x(target)}%` }} />
        <div className={`absolute inset-y-1 w-1 ${inBand ? "bg-positive" : "bg-accent"}`} style={{ left: `calc(${x(weight)}% - 2px)` }} />
      </div>
      <figcaption className="num mt-2 flex justify-between gap-3 text-sm text-text-muted">
        <span>{pct(target - band)}</span>
        <span>target {pct(target)}</span>
        <span>{pct(target + band)}</span>
      </figcaption>
    </figure>
  );
}

function TxLink({ hash, chain }: { hash: string | null; chain: "base" | "lasna" }) {
  if (!hash) return <span className="text-text-faint">not found</span>;
  return (
    <TextLink href={chain === "base" ? explorer.baseTx(hash) : explorer.lasnaTx(hash)} external className="num [overflow-wrap:anywhere]">
      {short(hash, 8, 6)}
    </TextLink>
  );
}

export function V3() {
  const live = useLive();
  const rec = useRecorded();
  const deployed = live?.deployed ?? false;
  const v = live?.vault;
  const o = live?.oracle;
  const loops = rec?.loops ?? [];
  const done = loops.filter((l) => l.outcome === "rebalanced");
  const lastRecorded = done.at(-1);
  const last = live?.lastRebalance;
  const lastLoop = last ? loops.find((l) => l.callbackTx === last.callbackTx) : lastRecorded;

  return (
    <>
      <Header />
      <main id="main" className="overflow-x-clip">
        <Container className="pt-12 pb-10 md:pt-section-md">
          <p className="label m-0 text-text-faint">Kairos v3 · testnet</p>
          <h1 className="mt-4 mb-0 max-w-[18ch] font-display text-h1 leading-[1.05]">Rebalanced by the Chainlink price, with no keeper.</h1>
          <p className="mt-6 mb-0 max-w-measure text-text-muted">
            The v3 vault values its position with the Chainlink ETH/USD feed on Base Sepolia. A Reactive contract on Lasna
            listens to the feed&apos;s aggregator. When a new price moves the vault out of its band, it calls the vault back. Nobody
            runs a bot. v2 keeps running next to it, unchanged.
          </p>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="live-h">
          <h2 id="live-h" className="label m-0 font-normal text-text-faint">
            Live
          </h2>
          <div className="mt-6 grid grid-cols-12 gap-x-gutter gap-y-10">
            <div className="col-span-12 min-w-0 md:col-span-5">
              <Stat
                size="xl"
                label="Chainlink ETH / USD"
                value={o ? `$${usd(o.answer)}` : live ? "-" : "…"}
                data-testid="v3-price"
              />
              {o && (
                <p className="num mt-3 mb-0 text-sm text-text-muted">
                  Round {short(o.roundId, 6, 4)} · updated {Math.max(0, o.now - o.updatedAt)} s ago
                </p>
              )}
              {live && !live.ok && <p className="mt-3 mb-0 text-sm text-text-muted">Could not read Base Sepolia just now. Retrying every 10 s.</p>}
            </div>
            <div className="col-span-12 min-w-0 md:col-span-7">
              {deployed && v ? (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <Stat size="lg-fluid" label="Vault ETH weight at this price" value={pct(v.weightBps)} />
                    <Tag tone={Math.abs(v.weightBps - v.targetWeightBps) <= v.bandBps ? "positive" : "accent"}>
                      {Math.abs(v.weightBps - v.targetWeightBps) <= v.bandBps ? "In band" : "Out of band"}
                    </Tag>
                  </div>
                  <div className="mt-6">
                    <BandGauge target={v.targetWeightBps} band={v.bandBps} weight={v.weightBps} />
                  </div>
                  <p className="mt-4 mb-0 text-sm text-text-muted">
                    Band ±{pct(v.bandBps)} around {pct(v.targetWeightBps)}. Holdings {v.ethBal.toFixed(4)} k3ETH and {usd(v.usdBal)} k3USD.
                    Rebalances so far: <span className="num text-text">{v.rebalanceCount}</span>.
                  </p>
                </>
              ) : (
                <p className="m-0 max-w-measure text-text-muted" data-testid="v3-not-deployed">
                  {live ? "The v3 contracts are not deployed yet. The price on the left is the real feed the vault will use." : "Loading…"}
                </p>
              )}
            </div>
          </div>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="last-h">
          <h2 id="last-h" className="label m-0 font-normal text-text-faint">
            Last rebalance
          </h2>
          {last || lastRecorded ? (
            <dl className="mt-6 grid grid-cols-12 gap-x-gutter gap-y-6">
              <div className="col-span-6 md:col-span-3">
                <dt className="label text-text-faint">Weight</dt>
                <dd className="num m-0 mt-1">
                  {pct((last ?? lastRecorded)!.weightBeforeBps ?? 0)} → {pct((last ?? lastRecorded)!.weightAfterBps ?? 0)}
                </dd>
              </div>
              <div className="col-span-6 md:col-span-3">
                <dt className="label text-text-faint">Price used</dt>
                <dd className="num m-0 mt-1">${usd(last ? last.price : lastRecorded!.chainlinkAnswer)}</dd>
              </div>
              <div className="col-span-12 min-w-0 md:col-span-6">
                <dt className="label text-text-faint">Transactions</dt>
                <dd className="m-0 mt-1">
                  <ul className="m-0 list-none p-0 text-sm">
                    <li className="flex flex-wrap gap-x-3 py-0.5">
                      <span className="text-text-muted">Chainlink update (Base)</span>
                      <TxLink hash={last ? last.originTx : lastRecorded!.originTx} chain="base" />
                    </li>
                    <li className="flex flex-wrap gap-x-3 py-0.5">
                      <span className="text-text-muted">Decision (Lasna)</span>
                      <TxLink hash={lastLoop?.lasnaTx ?? null} chain="lasna" />
                    </li>
                    <li className="flex flex-wrap gap-x-3 py-0.5">
                      <span className="text-text-muted">Rebalance callback (Base)</span>
                      <TxLink hash={last ? last.callbackTx : lastRecorded!.callbackTx} chain="base" />
                    </li>
                  </ul>
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-6 mb-0 text-text-muted">No rebalance recorded yet.</p>
          )}
        </Container>

        <Container id="loops" className="scroll-mt-4 border-t border-line py-10 md:py-16" aria-labelledby="loops-h">
          <h2 id="loops-h" className="label m-0 font-normal text-text-faint">
            Loop timings
          </h2>
          {done.length ? (
            <>
              <div className="mt-6 grid grid-cols-2 gap-x-gutter gap-y-8 md:grid-cols-4">
                <Stat size="lg-fluid" label="p50, price to rebalance" value={sec(rec?.stats?.totalSec.p50)} />
                <Stat size="lg-fluid" label="p95" value={sec(rec?.stats?.totalSec.p95)} />
                <Stat size="lg-fluid" label="Loops recorded" value={done.length} />
                <Stat size="lg-fluid" label="Skipped by a guard" value={rec?.skipped ?? 0} />
              </div>
              <p className="mt-6 mb-0 max-w-measure text-sm text-text-muted">
                From the block of the Chainlink update to the block of the rebalance callback, by block timestamp (1 s steps).
                Percentiles are nearest-rank. Recorded {rec?.generatedAt ? new Date(rec.generatedAt).toUTCString() : ""}.
              </p>
              <div className="mt-8 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line">
                      <th scope="col" className="label py-2 pr-3 font-normal text-text-faint">#</th>
                      <th scope="col" className="label py-2 pr-3 font-normal text-text-faint">Chainlink</th>
                      <th scope="col" className="label py-2 pr-3 font-normal text-text-faint">Lasna</th>
                      <th scope="col" className="label py-2 pr-3 font-normal text-text-faint">Callback</th>
                      <th scope="col" className="label py-2 pr-3 text-right font-normal text-text-faint">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {done.map((l, i) => (
                      <tr key={l.callbackTx} className="border-b border-line">
                        <td className="num py-2 pr-3 text-text-muted">{i + 1}</td>
                        <td className="py-2 pr-3"><TxLink hash={l.originTx} chain="base" /></td>
                        <td className="py-2 pr-3"><TxLink hash={l.lasnaTx} chain="lasna" /></td>
                        <td className="py-2 pr-3"><TxLink hash={l.callbackTx} chain="base" /></td>
                        <td className="num py-2 pr-3 text-right">{l.totalSec} s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="mt-6 mb-0 text-text-muted">No live loops recorded yet. They appear here once the recorder has seen them.</p>
          )}
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="guards-h">
          <h2 id="guards-h" className="label m-0 font-normal text-text-faint">
            Guards
          </h2>
          <ul className="m-0 mt-6 grid list-none gap-6 p-0 md:grid-cols-2">
            {[
              ["Stale price", "Both sides refuse a Chainlink answer older than the policy's max age. The vault skips; it never trades on it."],
              ["Price spike", "A jump from the previous round larger than the max deviation is refused, on Lasna and again on Base."],
              ["Moved since decision", "If the live price has moved too far from the one Lasna decided on, the vault skips instead of trading."],
              ["Forged callback", "Only the Reactive callback proxy, carrying this vault's own Reactive contract as sender, can call rebalance()."],
              ["Replay", "A replayed callback hits the cooldown, then finds the vault already in band. It trades nothing."],
              ["Withdrawals", "Never depend on the oracle. You can always take your share out, even if the feed is stale."],
            ].map(([h, t]) => (
              <li key={h} className="border-t border-line pt-4">
                <h3 className="m-0 text-body font-medium">{h}</h3>
                <p className="mt-2 mb-0 text-text-muted">{t}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 mb-0 max-w-measure text-sm text-text-faint">
            Trades execute on a demo venue that swaps the v3 demo tokens at the Chainlink price minus 0.3%. No testnet pool
            follows Chainlink, and keeping one aligned would need a bot. On mainnet the vault would trade on a real pool and
            use the oracle as the guard. Demo tokens have no value.{" "}
            <TextLink href={`${REPO}/tree/main/contracts/src/v3`} external>
              Read the contracts
            </TextLink>
          </p>
        </Container>

        {rec?.contracts && (
          <Container className="border-t border-line py-10 md:py-16" aria-labelledby="contracts-h">
            <h2 id="contracts-h" className="label m-0 font-normal text-text-faint">
              Contracts · verified on Sourcify
            </h2>
            <dl className="m-0 mt-6 border-t border-line">
              {Object.entries(rec.contracts).map(([name, addr]) => {
                const lasna = name === "reactive";
                return (
                  <div key={name} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line py-1">
                    <dt className="text-sm text-text-muted">{name}</dt>
                    <dd className="m-0 flex min-w-0 items-center gap-3">
                      <TextLink href={lasna ? explorer.lasnaAddr(addr) : explorer.baseAddr(addr)} external className="num inline-flex min-h-11 items-center text-sm">
                        {short(addr, 6, 4)}
                      </TextLink>
                      {!name.startsWith("chainlink") && (
                        <a className="label inline-flex min-h-11 items-center text-text-faint hover:text-text" href={explorer.sourcify(lasna ? 5318007 : 84532, addr)} target="_blank" rel="noreferrer">
                          Sourcify
                        </a>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Container>
        )}
      </main>
      <footer className="border-t border-line">
        <Container className="py-10">
          <p className="m-0 max-w-measure text-sm text-text-faint">
            Testnet demo on Base Sepolia and Reactive Lasna. Demo tokens have no value. Not financial advice.{" "}
            <TextLink variant="quiet" href="/">
              Back to Kairos Vault
            </TextLink>
          </p>
        </Container>
      </footer>
    </>
  );
}
