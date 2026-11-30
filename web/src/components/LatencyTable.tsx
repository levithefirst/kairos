import { Card } from "./Card";
import type { LiveRun, RunsFile } from "../lib/types";
import { explorer, doc } from "../lib/links";
import { fmtMs, short, percentile } from "../lib/format";

type Row = { key: string; label: string; origin: string; react: string | null; callback: string | null; a?: number | null; b?: number | null; full?: number | null; chainMs?: number | null; keeperMs?: number | null; ok: boolean };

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
  const fulls = (file?.runs ?? []).map((r) => r.legs.full).filter((x): x is number => typeof x === "number");
  const p50 = sum?.full?.p50 ?? percentile(fulls, 50);
  const p95 = sum?.full?.p95 ?? percentile(fulls, 95);
  const hash = (h: string | null, href: (x: string) => string) =>
    h ? (
      <a className="underline decoration-line underline-offset-2" href={href(h)} target="_blank" rel="noreferrer">
        {short(h, 6, 4)}
      </a>
    ) : (
      "—"
    );
  return (
    <Card
      title="Latency"
      id="latency"
      right={
        <span className="num text-sm">
          p50 <strong>{fmtMs(p50)}</strong> · p95 <strong>{fmtMs(p95)}</strong> ms <span className="text-text-muted">({sum?.total ?? fulls.length} live runs)</span>
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No recorded runs yet. They appear here after the first measured batch.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-text-muted">
                <th className="py-1.5 pr-2 font-medium">Run</th>
                <th className="py-1.5 pr-2 font-medium">① Origin</th>
                <th className="py-1.5 pr-2 font-medium">② React</th>
                <th className="py-1.5 pr-2 font-medium">③ Callback</th>
                <th className="py-1.5 pr-2 text-right font-medium">①→② ms</th>
                <th className="py-1.5 pr-2 text-right font-medium">②→③ ms</th>
                <th className="py-1.5 pr-2 text-right font-medium">Full ms</th>
                <th className="py-1.5 pr-2 text-right font-medium">On-chain ms</th>
                <th className="py-1.5 text-right font-medium">Keeper ms</th>
              </tr>
            </thead>
            <tbody className="num">
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-line">
                  <td className="py-1.5 pr-2 font-sans">
                    {r.ok ? "" : <span className="text-negative" aria-label="not a completed rebalance">▲ </span>}
                    {r.label}
                  </td>
                  <td className="py-1.5 pr-2">{hash(r.origin, explorer.baseTx)}</td>
                  <td className="py-1.5 pr-2">{hash(r.react, explorer.lasnaTx)}</td>
                  <td className="py-1.5 pr-2">{hash(r.callback, explorer.baseTx)}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMs(r.a)}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMs(r.b)}</td>
                  <td className="py-1.5 pr-2 text-right font-medium">{fmtMs(r.full)}</td>
                  <td className="py-1.5 pr-2 text-right text-text-muted">{fmtMs(r.chainMs)}</td>
                  <td className="py-1.5 text-right text-text-muted">{fmtMs(r.keeperMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sum?.keeper?.p50 != null && p50 != null && (
        <p className="mt-3 mb-0 text-sm" data-testid="keeper-line">
          <strong>Keeper bot ≈ {((p50 - sum.keeper.p50) / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })} s faster</strong>{" "}
          <span className="num">(p50 {fmtMs(sum.keeper.p50)} ms vs {fmtMs(p50)} ms)</span>. It polls from a server with a hot key.
          Kairos trades that second for no server, no hot key, and a policy that runs on-chain where anyone can audit it.
        </p>
      )}
      <p className="mt-3 text-xs text-text-muted">
        Full = skew sent → vault swap log seen (client-observed: ±50 ms in recorded runs, ±150 ms in your browser, plus public-RPC lag).
        On-chain = Base blocks from the market move to the swap × 200 ms (exact). Keeper = a polling keeper bot on an identical vault, same market move.
        Method and the keeper comparison:{" "}
        <a className="underline" href={doc("docs/LATENCY.md")} target="_blank" rel="noreferrer">
          LATENCY.md
        </a>
        .
      </p>
    </Card>
  );
}
