import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { TextLink } from "../ui/Button";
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
    <section id="decisions" aria-labelledby="decisions-h" className="pt-section-sm md:pt-section-md lg:pt-section-lg">
      <Container>
        <Grid className="gap-y-5 md:gap-y-8">
          <div className="col-span-12 lg:col-span-4">
            <Label>PolicyDecision codes · Lasna</Label>
            <h2 id="decisions-h" className="mt-3 mb-0 font-display text-h2 md:mt-4" data-reveal="heading">
              What the reactive contract decides
            </h2>
            <p className="mt-4 mb-0 max-w-measure text-text-muted md:mt-6" data-reveal="text">
              Every Sync from the pair produces exactly one <code className="num text-text">PolicyDecision(originTx, code, weightBps)</code> event
              on Lasna, so the policy is auditable on Reactscan
              {reactive && (
                <>
                  {" "}
                  (
                  <TextLink href={explorer.lasnaAddr(reactive)} target="_blank" rel="noreferrer">
                    contract events
                  </TextLink>
                  )
                </>
              )}
              .
            </p>
          </div>
          <dl className="col-span-12 m-0 border-t border-line lg:col-span-8">
            {CODES.map((x) => (
              <div key={x.c} className="grid grid-cols-12 gap-x-gutter gap-y-1 border-b border-line py-3 md:gap-y-2 md:py-5">
                <dt className="col-span-8 flex items-baseline gap-3 md:col-span-4">
                  <span className={`num text-lg ${x.c === 9 ? "text-accent" : "text-text"}`}>{x.c}</span>
                  <span className="label text-text-muted">{x.label}</span>
                </dt>
                <dd className="col-span-4 m-0 flex items-baseline justify-end gap-4 text-sm md:order-last md:col-span-2 md:flex-col md:items-end md:gap-1">
                  {seen.get(x.c) && (
                    <TextLink href={explorer.lasnaTx(seen.get(x.c)!)} target="_blank" rel="noreferrer">
                      example tx
                    </TextLink>
                  )}
                  <TextLink href={code(x.k)} target="_blank" rel="noreferrer" className="text-text-muted">
                    code
                  </TextLink>
                </dd>
                <dd className="col-span-12 m-0 text-[15px] text-text-muted md:col-span-6 md:text-body">{x.why}</dd>
              </div>
            ))}
          </dl>
        </Grid>
      </Container>
    </section>
  );
}
