import type { LiveRun, RunsFile } from "../lib/types";
import { explorer, doc } from "../lib/links";
import { fmtMs, short, percentile } from "../lib/format";
import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { Stat } from "../ui/Stat";
import { TextLink } from "../ui/Button";
import { Disclosure } from "../ui/Disclosure";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";

type Row = { key: string; label: string; origin: string; react: string | null; callback: string | null; a?: number | null; b?: number | null; full?: number | null; chainMs?: number | null; keeperMs?: number | null; ok: boolean };

/** The recorded batch as thin bars, one per run in run order, with the median as an amber line. */
function RunStrip({ fulls, p50, W = 640, H = 132, className = "" }: { fulls: { run: number; ms: number; ok: boolean }[]; p50: number; W?: number; H?: number; className?: string }) {
  const PAD = { l: 44, r: 8, t: 14, b: 20 };
  const max = Math.max(...fulls.map((f) => f.ms), p50) * 1.08;
  const step = (W - PAD.l - PAD.r) / fulls.length;
  const bw = Math.max(1.5, step * 0.55);
  const y = (ms: number) => PAD.t + (1 - ms / max) * (H - PAD.t - PAD.b);
  const lo = Math.min(...fulls.map((f) => f.ms));
  const hi = Math.max(...fulls.map((f) => f.ms));
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label={`${fulls.length} recorded runs, full loop from ${fmtMs(lo)} to ${fmtMs(hi)} ms, median ${fmtMs(p50)} ms.`}
    >
      <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="var(--line)" />
      {Array.from({ length: Math.floor(max / 1000) + 1 }, (_, i) => i * 1000).map((t) => (
        <g key={t}>
          {t > 0 && <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray="2 4" />}
          <text x={PAD.l - 8} y={y(t) + 3} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
            {fmtMs(t)}
          </text>
        </g>
      ))}
      {fulls.map((f, i) => (
        <rect key={f.run} x={PAD.l + i * step + (step - bw) / 2} width={bw} y={y(f.ms)} height={y(0) - y(f.ms)} fill={f.ok ? "var(--text-muted)" : "var(--negative)"}>
          <title>
            run #{f.run}: {fmtMs(f.ms)} ms
          </title>
        </rect>
      ))}
      <line x1={PAD.l} x2={W - PAD.r} y1={y(p50)} y2={y(p50)} stroke="var(--accent)" strokeWidth="1.5" />
      <text x={PAD.l} y={H - 4} fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
        run #{fulls[0].run}
      </text>
      <text x={W - PAD.r} y={H - 4} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
        run #{fulls[fulls.length - 1].run}
      </text>
    </svg>
  );
}

function MethodNote() {
  return (
    <>
      Full = skew sent → vault swap log seen (client-observed: ±50 ms in recorded runs, ±150 ms in your browser, plus public-RPC lag).
      On-chain = Base blocks from the market move to the swap × 200 ms (exact). Keeper = a polling keeper bot on an identical vault, same
      market move. Method and the keeper comparison:{" "}
      <TextLink href={doc("docs/LATENCY.md")} target="_blank" rel="noreferrer">
        LATENCY.md
      </TextLink>
      .
    </>
  );
}

export function LatencyTable({ session, file }: { session: LiveRun[]; file: RunsFile | null }) {
  const rows: Row[] = [
    ...session.map((r, i) => ({
      key: r.id,
      label: `you #${session.length - i}`,
      origin: r.originTx,
      react: r.status?.react?.tx ?? null,
      callback: r.status?.callback?.tx ?? null,
      a: r.ms.react !== undefined && r.ms.origin !== undefined && !r.sameTick ? r.ms.react - r.ms.origin : null,
      b: r.ms.callback !== undefined && r.ms.react !== undefined && !r.sameTick ? r.ms.callback - r.ms.react : null,
      full: r.ms.callback ?? null,
      chainMs: r.status?.baseBlocks !== undefined ? r.status.baseBlocks * 200 : null,
      ok: r.status?.callback?.kind === "rebalanced",
    })),
    ...(file?.runs ?? []).map((r) => ({
      key: r.originTx,
      label: `#${r.run}`,
      origin: r.originTx,
      react: r.reactTx,
      callback: r.callbackTx,
      a: r.legs.originToReact,
      b: r.legs.reactToCallback,
      full: r.legs.full,
      chainMs: r.blocks.baseDeltaMs,
      keeperMs: r.ms.keeperSeen ?? null,
      ok: r.ok,
    })),
  ];
  // Header quotes the canonical batch numbers (docs/data/numbers.json via runs.json), never a mix with this session.
  const sum = file?.summary;
  const recorded = file?.runs ?? [];
  const fulls = recorded.map((r) => r.legs.full).filter((x): x is number => typeof x === "number");
  const p50 = sum?.full?.p50 ?? percentile(fulls, 50);
  const p95 = sum?.full?.p95 ?? percentile(fulls, 95);
  const chainP50 = sum?.baseDeltaMs?.p50 ?? null;
  const strip = recorded.filter((r) => typeof r.legs.full === "number").map((r) => ({ run: r.run, ms: r.legs.full as number, ok: r.ok }));
  const first = recorded[0]?.at;
  const last = recorded[recorded.length - 1]?.at;
  const when = first && last ? `${first.slice(0, 10)}, ${first.slice(11, 16)} to ${last.slice(11, 16)} UTC` : null;
  const total = sum?.total ?? fulls.length;
  const hash = (h: string | null, href: (x: string) => string) =>
    h ? (
      <a className="link link-inline" href={href(h)} target="_blank" rel="noreferrer">
        {short(h, 6, 4)}
      </a>
    ) : (
      "–"
    );

  return (
    <section id="latency" aria-labelledby="latency-h" className="pt-section-sm md:pt-section-md lg:pt-section-lg">
      <Container>
        <Grid className="gap-y-10">
          <div className="col-span-12 lg:col-span-4">
            <Label>Recorded batch, not live{when ? ` · ${when}` : ""}</Label>
            <h2 id="latency-h" className="mt-4 mb-0 font-display text-h2" data-reveal="heading">
              How fast is it?
            </h2>
            <p className="mt-6 mb-0 max-w-measure text-text-muted" data-reveal="text">
              We pushed the price {total} times on testnet and timed how long the vault took to trade back. The middle run took{" "}
              {p50 != null ? (p50 / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "1.8"} seconds, measured by a script that polls
              every 50 milliseconds, and nearly every run finished within{" "}
              {p95 != null ? (p95 / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) : "2.4"} seconds. Your own button presses are timed
              by your browser and added to the table.
            </p>
          </div>
          <div className="col-span-12 lg:col-span-8">
            {rows.length === 0 ? (
              <p className="m-0 text-text-muted">No recorded runs yet. They appear here after the first measured batch.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-x-gutter gap-y-8 md:grid-cols-3">
                  <Stat size="xl" label="Full loop, p50" value={p50 != null ? <CountUp value={p50} /> : fmtMs(p50)} unit="ms" className="col-span-2 md:col-span-1" />
                  <Stat size="lg-fluid" label="Full loop, p95" value={p95 != null ? <CountUp value={p95} /> : fmtMs(p95)} unit="ms" />
                  {chainP50 != null && <Stat size="lg-fluid" label="On-chain, p50" value={<CountUp value={chainP50} />} unit="ms" />}
                </div>
                {strip.length > 0 && p50 != null && (
                  <>
                    <figure className="m-0 mt-10 hidden md:block">
                      <RunStrip fulls={strip} p50={p50} />
                      <figcaption className="mt-3 text-sm text-text-muted">
                        Each bar is one recorded run, in order. The amber line is the median, {fmtMs(p50)} ms.
                      </figcaption>
                    </figure>
                    {/* Phones: the strip sits behind a small disclosure */}
                    <Disclosure className="mt-6 md:hidden" label={`Show the ${strip.length} runs as bars`}>
                      <figure className="m-0 pt-2 pb-1">
                        <RunStrip fulls={strip} p50={p50} W={340} H={150} />
                        <figcaption className="mt-3 text-sm text-text-muted">
                          Each bar is one recorded run, in order. The amber line is the median, {fmtMs(p50)} ms.
                        </figcaption>
                      </figure>
                    </Disclosure>
                  </>
                )}
              </>
            )}
            {sum?.keeper?.p50 != null && p50 != null && (
              <p className="mt-8 mb-0 max-w-measure" data-testid="keeper-line">
                A conventional keeper bot was about {((p50 - sum.keeper.p50) / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} second faster on the same test ({fmtMs(sum.keeper.p50)} ms against {fmtMs(p50)} ms at the median). It gets that edge by running on a server with a hot key. Kairos gives up that second so there is no server, no hot key, and a policy anyone can read on-chain.
              </p>
            )}
          </div>
        </Grid>

        {rows.length > 0 && (
          <Disclosure
            className="mt-10 border-t border-line pt-2"
            label={
              <span className="text-base">
                All {recorded.length} runs{session.length ? ` and ${session.length} of yours` : ""}
              </span>
            }
          >
            <p className="label mt-2 mb-2 text-text-faint md:hidden" aria-hidden="true">
              Scroll sideways for all columns
            </p>
            <div className="overflow-x-auto border-r border-line md:border-r-0" tabIndex={0} role="region" aria-label="All runs, table">
              <table className="w-full min-w-[720px] border-collapse text-sm whitespace-nowrap">
                <thead>
                  <tr className="text-left">
                    {["Run", "1 Origin", "2 React", "3 Callback"].map((h) => (
                      <th key={h} className="label py-2 pr-3 font-normal text-text-faint">
                        {h}
                      </th>
                    ))}
                    {["1→2 ms", "2→3 ms", "Full ms", "On-chain ms", "Keeper ms"].map((h) => (
                      <th key={h} className="label py-2 pr-3 text-right font-normal text-text-faint last:pr-0">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="num">
                  {rows.map((r) => (
                    <tr key={r.key} className="border-t border-line">
                      <td className="py-2 pr-3 font-sans">
                        {r.ok ? "" : <Icon name="alert" label="not a completed rebalance" className="mr-1 align-[-4px] text-negative" />}
                        {r.label}
                      </td>
                      <td className="py-2 pr-3">{hash(r.origin, explorer.baseTx)}</td>
                      <td className="py-2 pr-3">{hash(r.react, explorer.lasnaTx)}</td>
                      <td className="py-2 pr-3">{hash(r.callback, explorer.baseTx)}</td>
                      <td className="py-2 pr-3 text-right">{fmtMs(r.a)}</td>
                      <td className="py-2 pr-3 text-right">{fmtMs(r.b)}</td>
                      <td className="py-2 pr-3 text-right font-medium">{fmtMs(r.full)}</td>
                      <td className="py-2 pr-3 text-right text-text-muted">{fmtMs(r.chainMs)}</td>
                      <td className="py-2 text-right text-text-muted">{fmtMs(r.keeperMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Disclosure>
        )}

        <p className="mt-6 mb-0 hidden max-w-measure text-sm text-text-faint md:block">
          <MethodNote />
        </p>
        <Disclosure className="mt-2 md:hidden" label="How these are measured">
          <p className="m-0 pb-2 text-sm text-text-muted">
            <MethodNote />
          </p>
        </Disclosure>
      </Container>
    </section>
  );
}
