import { Card, Row } from "./Card";
import { Icon } from "../ui/Icon";
import { TextLink } from "../ui/Button";
import type { StateResponse } from "../lib/types";
import { fmtEth, ago } from "../lib/format";
import { code } from "../lib/links";

type S = Extract<StateResponse, { ok: true }>;

function Level({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={ok ? "" : "inline-flex items-center gap-1.5 text-negative"}>
      {!ok && <Icon name="alert" label="low" />}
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
    <Card title="Reserve health" id="health" level={3} collapsible>
      <dl className="m-0">
        <Row k="Vault callback funds (Base)" v={<Level ok={vTotal >= 0.003}>{fmtEth(String(vTotal), 5)} ETH</Level>} />
        <Row extra={Number(v.debt) === 0} k="Vault debt at proxy" v={<Level ok={Number(v.debt) === 0}>{fmtEth(v.debt, 6)} ETH</Level>} />
        <Row k="Reactive funds (Lasna)" v={<Level ok={rTotal >= 1}>{fmtEth(String(rTotal), 3)} lREACT</Level>} />
        <Row extra={Number(r.debt) === 0} k="Reactive debt at system" v={<Level ok={Number(r.debt) === 0}>{fmtEth(r.debt, 6)} lREACT</Level>} />
        {s.health.relayer !== null && <Row extra={Number(s.health.relayer) >= 0.002} k="Guest relayer gas" v={<Level ok={Number(s.health.relayer) >= 0.002}>{fmtEth(s.health.relayer, 4)} ETH</Level>} />}
        <Row
          k="Latest callback"
          v={
            s.recovery?.undelivered ? (
              <Level ok={false}>not arrived (requested {s.recovery.requestAge ?? "?"} s ago)</Level>
            ) : s.recovery?.gate?.reason === "in-flight" ? (
              "in flight"
            ) : (
              "arrived"
            )
          }
        />
        <Row extra k="Reactive pending flag" v={s.reactive.pending ? "set" : "clear"} />
        <Row
          extra
          k="Requests / swaps"
          v={
            <span title="A delivered callback that the vault skips (e.g. already in band) does not count as a swap">
              {s.reactive.requestCount} / {s.vault.rebalanceCount}
            </span>
          }
        />
        <Row extra k="Last loop" v={lastLoop?.origin ? ago(now - lastLoop.origin.timestamp) : "–"} />
      </dl>
      <p className="row-extra mt-4 mb-0 text-sm text-text-muted">
        Any debt blocks execution on Reactive. Both contracts expose a public{" "}
        <TextLink href={code("vaultCoverDebt")} target="_blank" rel="noreferrer">coverDebt()</TextLink> (
        <TextLink href={code("reactiveCoverDebt")} target="_blank" rel="noreferrer">reactive</TextLink>), and{" "}
        <code className="num">scripts/health.ts</code> calls it when debt &gt; 0.
      </p>
    </Card>
  );
}
