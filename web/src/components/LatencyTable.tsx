import { Card } from "./Card";
import type { LiveRun, RunsFile } from "../lib/types";
import { explorer, doc } from "../lib/links";
import { fmtMs, short, percentile } from "../lib/format";

type Row = { key: string; label: string; origin: string; react: string | null; callback: string | null; a?: number | null; b?: number | null; full?: number | null; chainMs?: number | null; ok: boolean };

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
      ok: r.ok,
    })),
  ];
  const fulls = rows.map((r) => r.full).filter((x): x is number => typeof x === "number");
  const p50 = percentile(fulls, 50);
  const p95 = percentile(fulls, 95);
  const hash = (h: string | null, href: (x: string) => string) =>
    h ? (
      <a className="underline decoration-border underline-offset-2" href={href(h)} target="_blank" rel="noreferrer">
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
          p50 <strong>{fmtMs(p50)}</strong> · p95 <strong>{fmtMs(p95)}</strong> ms <span className="text-text-2">(n={fulls.length})</span>
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-text-2">No recorded runs yet. They appear here after the first measured batch.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-text-2">
                <th className="py-1.5 pr-2 font-medium">Run</th>
                <th className="py-1.5 pr-2 font-medium">① Origin</th>
                <th className="py-1.5 pr-2 font-medium">② React</th>
                <th className="py-1.5 pr-2 font-medium">③ Callback</th>
                <th className="py-1.5 pr-2 text-right font-medium">①→② ms</th>
                <th className="py-1.5 pr-2 text-right font-medium">②→③ ms</th>
                <th className="py-1.5 pr-2 text-right font-medium">Full ms</th>
                <th className="py-1.5 text-right font-medium">Base blocks ×200</th>
              </tr>
            </thead>
            <tbody className="num">
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-border-subtle">
                  <td className="py-1.5 pr-2 font-sans">
                    {r.ok ? "" : <span className="text-warning" aria-label="not a completed rebalance">▲ </span>}
                    {r.label}
                  </td>
                  <td className="py-1.5 pr-2">{hash(r.origin, explorer.baseTx)}</td>
                  <td className="py-1.5 pr-2">{hash(r.react, explorer.lasnaTx)}</td>
                  <td className="py-1.5 pr-2">{hash(r.callback, explorer.baseTx)}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMs(r.a)}</td>
                  <td className="py-1.5 pr-2 text-right">{fmtMs(r.b)}</td>
                  <td className="py-1.5 pr-2 text-right font-medium">{fmtMs(r.full)}</td>
                  <td className="py-1.5 text-right text-text-2">{fmtMs(r.chainMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-text-2">
        Full = skew sent → vault swap log seen by a poller (±50 ms recorded runs, ±300 ms in your browser, plus public-RPC lag). Base blocks × 200 ms is the
        RPC-independent on-chain figure. Method:{" "}
        <a className="underline" href={doc("docs/LATENCY.md")} target="_blank" rel="noreferrer">
          LATENCY.md
        </a>
        .
      </p>
    </Card>
  );
}
