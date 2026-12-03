import type { ReactNode } from "react";
import type { RunsFile, StateResponse } from "../lib/types";
import type { Deployments } from "../../shared/loops";
import { explorer } from "../lib/links";
import { ago, fmtMs, pct, short } from "../lib/format";
import { Container } from "../ui/layout";
import { CopyButton } from "../ui/CopyButton";
import { CountUp } from "../ui/CountUp";

type S = Extract<StateResponse, { ok: true }>;

/** One row of real facts in mono. A fact without real data is left out, never shown as a placeholder. */
export function ProofStrip({ s, d, runs, ethIsToken0 }: { s: S | null; d: Deployments | null; runs: RunsFile | null; ethIsToken0: boolean }) {
  const toEth = (w: number) => (ethIsToken0 ? w : 10_000 - w);
  const facts: { k: string; v: ReactNode; note?: string }[] = [];
  const vault = d?.baseSepolia.vault;
  if (vault)
    facts.push({
      k: "Demo vault on Base Sepolia",
      v: (
        <span className="inline-flex items-center">
          <a className="link link-inline" href={explorer.baseAddr(vault)} target="_blank" rel="noreferrer" aria-label={`KairosVault on Basescan: ${vault}`}>
            {short(vault, 6, 4)}
          </a>
          <CopyButton value={vault} name="KairosVault" />
        </span>
      ),
    });
  if (s)
    facts.push({
      k: "Target ± band",
      v: `${pct(toEth(s.vault.policy.targetWeightBps))} ± ${pct(s.vault.policy.bandBps)}`,
      note: "The mix the owner asked for, and how far it may drift before the vault trades. Read live from the contract.",
    });
  if (s)
    facts.push({
      k: "Rebalances executed",
      v: s.vault.rebalanceCount.toLocaleString("en-US"),
      // "Last loop" is the vault's own lastRebalanceAt (block timestamp of its latest swap), never a client-side guess.
      note: s.vault.lastRebalanceAt ? `Counted by the vault itself, last one ${ago(Math.max(0, s.now - s.vault.lastRebalanceAt))}.` : "Counted by the vault itself.",
    });
  const p50 = runs?.summary?.full?.p50;
  if (p50 != null)
    facts.push({
      k: "Full loop, p50",
      v: (
        <>
          <CountUp value={p50} /> ms
        </>
      ),
      note: `Half of ${runs?.summary?.total ?? runs?.summary?.passed ?? ""} recorded runs finished faster than this, from the price move to the vault's swap.`,
    });
  if (!facts.length) return null;
  return (
    <section aria-label="Facts">
      <Container>
        <dl className="m-0 grid grid-cols-2 border-y border-line lg:grid-cols-4">
          {facts.map((f, i) => (
            <div
              key={f.k}
              className={`min-w-0 py-5 pr-4 ${i % 2 === 1 ? "border-l border-line pl-4 lg:pl-6" : ""} ${i >= 2 ? "max-lg:border-t max-lg:border-line" : ""} ${
                i >= 1 ? "lg:border-l lg:border-line lg:pl-6" : ""
              }`}
            >
              <dt className="label text-text-faint">{f.k}</dt>
              <dd className="num m-0 mt-2 flex min-h-11 items-center text-lg">{f.v}</dd>
              {f.note && <dd className="m-0 text-sm text-text-muted">{f.note}</dd>}
            </div>
          ))}
        </dl>
      </Container>
    </section>
  );
}
