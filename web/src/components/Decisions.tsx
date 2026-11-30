import { Card } from "./Card";
import { code, explorer } from "../lib/links";
import type { LoopStatus } from "../lib/types";

const CODES: { c: number; label: string; why: string; k: "policy" | "pendingGate" | "cooldownGate" | "dustGate" | "requestCallback" }[] = [
  { c: 0, label: "in band", why: "|weight − target| ≤ band. Nothing to do.", k: "policy" },
  { c: 1, label: "pending", why: "A callback is in flight and under 20 s old. This stops the vault's own swap, whose Sync arrives before its Holdings, from triggering a second request.", k: "pendingGate" },
  { c: 2, label: "cooldown", why: "Less than 3 s (Lasna block.timestamp) since the last request.", k: "cooldownGate" },
  { c: 3, label: "dust", why: "The estimated trade is worth less than ~10 kUSD, not worth a callback.", k: "dustGate" },
  { c: 4, label: "paused", why: "The owner paused the policy.", k: "policy" },
  { c: 9, label: "rebalance requested", why: "Out of band and every gate passed: requestCallbackV_1_0 to the vault.", k: "requestCallback" },
];

export function Decisions({ reactive, loops }: { reactive?: string; loops: LoopStatus[] }) {
  const seen = new Map<number, string>();
  for (const l of loops) if (l.react && !seen.has(l.react.code)) seen.set(l.react.code, l.react.tx);
  return (
    <Card title="What the reactive contract decides" id="decisions">
      <p className="mb-3 text-sm text-text-muted">
        Every Sync from the pair produces exactly one <code className="num">PolicyDecision(originTx, code, weightBps)</code> event on Lasna, so the policy is auditable
        on Reactscan{reactive && (
          <>
            {" "}
            (<a className="underline" href={explorer.lasnaAddr(reactive)} target="_blank" rel="noreferrer">contract events</a>)
          </>
        )}
        .
      </p>
      <dl className="m-0 grid gap-2 sm:grid-cols-2">
        {CODES.map((x) => (
          <div key={x.c} className="rounded-lg border border-line p-3">
            <dt className="flex items-baseline justify-between gap-2">
              <span>
                <span className="num mr-2 rounded bg-surface-2 px-1.5 py-0.5 text-xs">{x.c}</span>
                <span className="font-medium">{x.label}</span>
              </span>
              <span className="flex gap-2 text-xs">
                {seen.get(x.c) && (
                  <a className="underline" href={explorer.lasnaTx(seen.get(x.c)!)} target="_blank" rel="noreferrer">
                    example tx
                  </a>
                )}
                <a className="underline text-text-muted" href={code(x.k)} target="_blank" rel="noreferrer">
                  code
                </a>
              </span>
            </dt>
            <dd className="m-0 mt-1 text-sm text-text-muted">{x.why}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
