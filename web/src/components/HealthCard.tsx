import { Card, Row } from "./Card";
import type { StateResponse } from "../lib/types";
import { fmtEth, ago } from "../lib/format";
import { code } from "../lib/links";

type S = Extract<StateResponse, { ok: true }>;

function Level({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={ok ? "" : "text-warning"}>
      {!ok && <span aria-label="low">▲ </span>}
      {children}
    </span>
  );
}

export function HealthCard({ s, now }: { s: S; now: number }) {
  const v = s.health.vault;
  const r = s.health.reactive;
  const vTotal = Number(v.balance) + Number(v.reserves);
  const rTotal = Number(r.balance) + Number(r.reserves);
  const lastLoop = s.loops.find((l) => l.origin);
  return (
    <Card title="Reserve health" id="health">
      <dl className="m-0">
        <Row k="Vault callback funds (Base)" v={<Level ok={vTotal >= 0.003}>{fmtEth(String(vTotal), 5)} ETH</Level>} />
        <Row k="Vault debt at proxy" v={<Level ok={Number(v.debt) === 0}>{fmtEth(v.debt, 6)} ETH</Level>} />
        <Row k="Reactive funds (Lasna)" v={<Level ok={rTotal >= 1}>{fmtEth(String(rTotal), 3)} lREACT</Level>} />
        <Row k="Reactive debt at system" v={<Level ok={Number(r.debt) === 0}>{fmtEth(r.debt, 6)} lREACT</Level>} />
        {s.health.relayer !== null && <Row k="Guest relayer gas" v={<Level ok={Number(s.health.relayer) >= 0.002}>{fmtEth(s.health.relayer, 4)} ETH</Level>} />}
        <Row
          k="Reactive pending flag"
          v={
            !s.reactive.pending ? (
              "clear"
            ) : s.recovery?.pendingExpired ? (
              <Level ok={false}>set, timed out: callback not delivered; the next pool update re-requests</Level>
            ) : (
              "set (callback in flight)"
            )
          }
        />
        <Row
          k="Callbacks requested / delivered"
          v={
            <Level ok={!s.recovery?.callbackOverdue}>
              {s.reactive.requestCount} / {s.vault.rebalanceCount}
            </Level>
          }
        />
        <Row k="Last loop" v={lastLoop?.origin ? ago(now - lastLoop.origin.timestamp) : "—"} />
      </dl>
      <p className="mt-3 text-xs text-text-2">
        Any debt blocks execution on Reactive. Both contracts expose a public{" "}
        <a className="underline" href={code("vaultCoverDebt")} target="_blank" rel="noreferrer">coverDebt()</a> (
        <a className="underline" href={code("reactiveCoverDebt")} target="_blank" rel="noreferrer">reactive</a>), and{" "}
        <code className="num">scripts/health.ts</code> calls it when debt &gt; 0.
      </p>
    </Card>
  );
}
