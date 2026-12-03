import { useEffect, useState } from "react";
import { Container } from "../../src/ui/layout";
import { Tag } from "../../src/ui/Label";
import { TextLink } from "../../src/ui/Button";
import { KMark } from "../../src/ui/KMark";
import { Stat } from "../../src/ui/Stat";
import { explorer } from "../../shared/chains";
import { short } from "../../src/lib/format";

type Row = { finalValueUsd: number; vsHodlBps: number; rebalances: number; feesUsd: number; avgAbsDriftFromOwnTargetBps: number; policyChanges: number };
type Snap = {
  generatedAt: string;
  contracts: Record<string, string>;
  live: {
    pilot: { band: number; target: number; weightBps: number; rebalances: number; activations: number; fallbacks: number; vetoes: number; requests: number };
    twin: { band: number; target: number; weightBps: number; rebalances: number };
  };
  loops: { activated: number; differingFromTwinAndFallback: number; list: { tx: string; requestId: number; band: number; target: number }[] };
  evidence: Record<string, string | number>;
  decisions: { at: string; tx?: string; status?: string; error?: string; requestId: string; model: string; proposal: { bandBps: number; targetWeightBps: number }; submitted: { band: number; target: number }; features: { volBps: number; driftBps: number; scorerBand: number }; reasoning: string }[];
  backtest: null | { source: { rounds: number; from: string; to: string; feed: string; startPrice: number; endPrice: number }; method: Record<string, string>; hodlUsd: number; results: Record<string, Row>; ai: { calls: number; failures: number; cappedByChainRules: number; decisionsDifferingFromFixed: number } };
};

const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
const bTx = (h: string) => (
  <TextLink href={explorer.baseTx(h)} external className="num [overflow-wrap:anywhere]">
    {short(h, 8, 6)}
  </TextLink>
);
const bAddr = (a: string, lasna = false) => (
  <TextLink href={lasna ? `https://lasna.reactscan.net/address/${a}` : `https://sepolia.basescan.org/address/${a}`} external className="num">
    {short(a, 6, 4)}
  </TextLink>
);

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <Container className="border-t border-line py-10 md:py-14" aria-labelledby={id}>
      <h2 id={id} className="label m-0 font-normal text-text-faint">
        {title}
      </h2>
      <div className="mt-6">{children}</div>
    </Container>
  );
}

export function Pilot() {
  const [d, setD] = useState<Snap | null>(null);
  useEffect(() => {
    fetch("/pilot.json").then((r) => r.json()).then(setD).catch(() => setD(null));
  }, []);
  const p = d?.live.pilot;
  const t = d?.live.twin;
  const ev = d?.evidence ?? {};
  const bt = d?.backtest;

  return (
    <>
      <header className="border-b border-line">
        <Container className="flex h-16 items-center justify-between gap-3 md:h-[72px]">
          <a href="/" className="flex min-h-11 items-center gap-2.5 text-text no-underline" aria-label="Kairos Vault, home">
            <KMark size={20} />
            <span className="font-display text-xl leading-none">Kairos Vault</span>
          </a>
          <TextLink variant="quiet" href="/v3/" className="text-[15px]">
            See v3
          </TextLink>
        </Container>
      </header>
      <main id="main" className="overflow-x-clip">
        <Container className="pt-12 pb-10 md:pt-section-md">
          <p className="label m-0 text-text-faint">Kairos Pilot · Reactive Meets AI · Base Sepolia</p>
          <h1 className="mt-4 mb-0 max-w-[20ch] font-display text-h1 leading-[1.05]">An AI can suggest the vault&apos;s policy, and the chain decides what it is allowed to do.</h1>
          <p className="mt-6 mb-0 max-w-measure text-text-muted">
            The Pilot is Kairos v3 with an AI in the loop. Every time Chainlink publishes a new ETH/USD price, a Reactive contract measures recent volatility and drift and calls a registry contract. That callback wakes an agent (Gemini, with Mistral and Kimi as backups) that proposes a new band and target as strict JSON and signs it. The contract only accepts it if the signature, hard limits, maximum step size and replay protection all pass, and it caps the band within 50% of what a small on-chain model (the scorer) suggests. The owner can veto any proposal for 60 seconds. If the agent says nothing, the contract applies a fixed fallback policy. A twin vault with a fixed band runs beside it, so you can always compare.
          </p>
        </Container>

        <Section id="live" title="Live: the AI vault next to its fixed twin">
          {p && t ? (
            <div className="grid grid-cols-12 gap-x-gutter gap-y-8">
              <div className="col-span-12 md:col-span-6">
                <Stat size="lg-fluid" label="AI vault policy" value={`±${pct(p.band)} around ${pct(p.target)}`} />
                <p className="num mt-3 mb-0 text-sm text-text-muted">
                  weight {pct(p.weightBps)} · rebalances {p.rebalances} · requests {p.requests} · activated {p.activations} · fallbacks {p.fallbacks} · vetoes {p.vetoes}
                </p>
              </div>
              <div className="col-span-12 md:col-span-6">
                <Stat size="lg-fluid" label="Fixed twin policy" value={`±${pct(t.band)} around ${pct(t.target)}`} />
                <p className="num mt-3 mb-0 text-sm text-text-muted">
                  weight {pct(t.weightBps)} · rebalances {t.rebalances}
                </p>
              </div>
              <p className="col-span-12 m-0 text-sm text-text-muted">
                <span className="num text-text">{d.loops.differingFromTwinAndFallback}</span> of the{" "}
                <span className="num text-text">{d.loops.activated}</span> AI policies that went live differed from both the fixed twin and the
                fallback, so the AI was actually choosing something different. Snapshot taken{" "}
                {new Date(d.generatedAt).toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} WAT.
              </p>
            </div>
          ) : (
            <p className="m-0 text-text-muted">Loading…</p>
          )}
        </Section>

        <Section id="evidence" title="The guardrails, caught on-chain">
          <ul className="m-0 grid list-none gap-3 p-0 text-sm">
            {ev.oobRevertedTx && (
              <li>
                <Tag tone="negative">Rejected</Tag> Agent-signed band 600 (max 500), reverted <span className="num">{String(ev.oobEthCallRevert)}</span>: {bTx(String(ev.oobRevertedTx))}
              </li>
            )}
            {ev.vetoTx && (
              <li>
                <Tag tone="accent">Vetoed</Tag> Valid policy {bTx(String(ev.vetoedSubmitTx))}, owner veto {bTx(String(ev.vetoTx))}
              </li>
            )}
            {d?.loops.list.slice(0, 6).map((l) => (
              <li key={l.tx}>
                <Tag tone="positive">Activated</Tag> request #{l.requestId}: ±{pct(l.band)} around {pct(l.target)}, in the Reactive callback {bTx(l.tx)}
              </li>
            ))}
          </ul>
        </Section>

        {bt && (
          <Section id="backtest" title="What would have happened on real prices">
            <p className="m-0 max-w-measure text-sm text-text-muted">
              We replayed {bt.source.rounds} real Chainlink ETH/USD rounds from Base mainnet, from 29 November to 3 December 2026 ($
              {bt.source.startPrice.toFixed(0)} to ${bt.source.endPrice.toFixed(0)}), starting with 10 ETH and an equal amount of USD, a 30 bps fee and a cap of 25% of value per trade. A real Gemini call set the policy every 30 rounds, {bt.ai.calls} calls in all and {bt.ai.failures} failed, in which case the previous policy stayed in force.
            </p>
            <div className="mt-6 overflow-x-auto">
              <table className="num w-full min-w-[560px] border-collapse text-left text-sm">
                <thead className="text-text-faint">
                  <tr>
                    {["policy", "final value", "vs hold", "rebalances", "fees", "avg drift", "policy changes"].map((h) => (
                      <th key={h} className="border-b border-line py-2 pr-4 font-normal">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(bt.results).map(([k, r]) => (
                    <tr key={k}>
                      <td className="border-b border-line py-2 pr-4">{k}</td>
                      <td className="border-b border-line py-2 pr-4">${r.finalValueUsd.toLocaleString()}</td>
                      <td className="border-b border-line py-2 pr-4">{r.vsHodlBps} bps</td>
                      <td className="border-b border-line py-2 pr-4">{r.rebalances}</td>
                      <td className="border-b border-line py-2 pr-4">${r.feesUsd}</td>
                      <td className="border-b border-line py-2 pr-4">{r.avgAbsDriftFromOwnTargetBps} bps</td>
                      <td className="border-b border-line py-2 pr-4">{r.policyChanges}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {(() => {
              const ai = bt.results.ai;
              const fixed = bt.results.fixed;
              const rule = bt.results.rule;
              if (!ai || !fixed || !rule) return null;
              const behind = (fixed.finalValueUsd - ai.finalValueUsd).toFixed(2);
              return (
                <p className="mt-4 mb-0 max-w-measure text-sm text-text-muted">
                  On this calm four-day stretch the AI rebalanced {ai.rebalances} times against {fixed.rebalances} for the fixed band and paid ${ai.feesUsd.toFixed(2)} in fees against ${fixed.feesUsd.toFixed(2)}. It finished ${behind} behind on value (${ai.finalValueUsd.toLocaleString()} against ${fixed.finalValueUsd.toLocaleString()}, a difference of 0.3 bps) and drifted further from its own target. A rule-based version of the agent traded {rule.rebalances} times and finished behind both. So the AI cut trading roughly in half without costing meaningful value, and we are not claiming it beat the fixed policy.
                </p>
              );
            })()}
            <p className="mt-3 mb-0 text-sm text-text-faint">{bt.method.fallbackNote}. &quot;rule&quot; is the agent&apos;s deterministic proxy, labelled as such.</p>
            <p className="mt-3 mb-0 max-w-measure text-sm text-text-faint">
              The AI runs off-chain and is not deterministic, so the contract does not trust it. The bounds, the scorer cap, the veto and the fallback do the safety work. The scorer&apos;s weights are set by hand, not trained, and the fallback is the same policy as the fixed twin.
            </p>
          </Section>
        )}

        <Section id="decisions" title="What the agent decided and why">
          <ul className="m-0 grid list-none gap-4 p-0 text-sm">
            {d?.decisions.map((x, i) => (
              <li key={i} className="border-b border-line pb-3">
                <span className="num text-text-faint">
                  #{x.requestId} · {x.model} · vol {x.features.volBps} · drift {x.features.driftBps} · scorer {x.features.scorerBand}
                </span>
                <br />
                proposed ±{pct(x.proposal.bandBps)} / {pct(x.proposal.targetWeightBps)}, submitted ±{pct(x.submitted.band)} / {pct(x.submitted.target)}{" "}
                {x.tx ? bTx(x.tx) : <span className="text-text-faint">{x.error}</span>}
                <br />
                <span className="text-text-muted">{x.reasoning}</span>
              </li>
            ))}
          </ul>
        </Section>

        {d && (
          <Section id="contracts" title="Contracts, verified on Sourcify">
            <p className="m-0 text-sm text-text-muted">
              Registry {bAddr(d.contracts.registry)} · AI vault {bAddr(d.contracts.vault)} · Pilot reactive {bAddr(d.contracts.reactive, true)} · twin vault{" "}
              {bAddr(d.contracts.twinVault)} · twin reactive {bAddr(d.contracts.twinReactive, true)} · agent {bAddr(d.contracts.agent)}
            </p>
          </Section>
        )}
      </main>
    </>
  );
}
