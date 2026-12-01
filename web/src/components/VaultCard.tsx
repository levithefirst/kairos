import { Card, Row } from "./Card";
import { TextLink } from "../ui/Button";
import type { StateResponse, LoopStatus } from "../lib/types";
import { fmtToken, pct, ago } from "../lib/format";
import { explorer } from "../lib/links";

type S = Extract<StateResponse, { ok: true }>;


export function VaultDetails({ s, ethIsToken0, now, vault, faucet }: { s: S; ethIsToken0: boolean; now: number; vault: string; faucet?: string }) {
  const ethBal = ethIsToken0 ? s.vault.bal0 : s.vault.bal1;
  const usdBal = ethIsToken0 ? s.vault.bal1 : s.vault.bal0;
  const toEth = (w: number) => (ethIsToken0 ? w : 10_000 - w);
  const price = Number(BigInt(s.pair.priceWad) / 10n ** 14n) / 1e4;
  const last: LoopStatus | undefined = s.loops.find((l) => l.callback?.kind === "rebalanced");
  const lc = last?.callback;
  const sold = lc ? (lc.sold0 === ethIsToken0 ? "kETH" : "kUSD") : "";
  const got = lc ? (sold === "kETH" ? "kUSD" : "kETH") : "";
  return (
    <Card title="Vault" id="vault" level={3} collapsible>
      <dl className="m-0">
        <Row k="Holdings" v={`${fmtToken(ethBal, 4)} kETH · ${fmtToken(usdBal, 0)} kUSD`} />
        <Row extra k="Pool price" v={`${price.toLocaleString("en-US", { maximumFractionDigits: 2 })} kUSD/kETH`} />
        <Row k="kETH weight now" v={pct(toEth(s.vault.weightBps))} />
        <Row extra k="Target ± band" v={`${pct(toEth(s.vault.policy.targetWeightBps))} ± ${pct(s.vault.policy.bandBps)}`} />
        <Row
          extra
          k="Last rebalance"
          v={
            lc ? (
              <>
                {fmtToken(lc.amountIn!, sold === "kETH" ? 4 : 2)} {sold} → {fmtToken(lc.amountOut!, got === "kETH" ? 4 : 2)} {got}
                <br />
                <span className="text-text-muted">
                  {pct(toEth(lc.weightBeforeBps!))} → {pct(toEth(lc.weightAfterBps!))}
                </span>
              </>
            ) : (
              "–"
            )
          }
        />
        <Row k="Rebalances executed" v={s.vault.rebalanceCount.toLocaleString("en-US")} />
        {s.shares && <Row k="Shares outstanding (kVS)" v={fmtToken(s.shares.totalSupply, 2)} />}
        <Row extra k="Last swap" v={s.vault.lastRebalanceAt ? ago(now - s.vault.lastRebalanceAt) : "never"} />
        <Row
          k="Policy (vault side)"
          extra
          stack
          v={
            <>
              <span className="whitespace-nowrap">slippage ≤ {pct(s.vault.policy.maxSlippageBps)} ·</span>{" "}
              <span className="whitespace-nowrap">trade ≤ {pct(s.vault.policy.maxTradeBps)} ·</span>{" "}
              <span className="whitespace-nowrap">cooldown {s.vault.policy.cooldownSec} s</span>
            </>
          }
        />
      </dl>
      <p className="mt-4 mb-0 text-sm text-text-muted">
        Anyone can deposit and withdraw: shares are minted pro rata to the vault's balances, and withdrawals are never paused.
        There is no in-app deposit form: these steps need your own wallet (Base Sepolia) on Basescan&apos;s Write Contract tab. Get demo tokens from the{" "}
        {faucet ? (
          <TextLink href={explorer.baseWrite(faucet)} target="_blank" rel="noreferrer">faucet</TextLink>
        ) : (
          "faucet"
        )}
        , approve, then <code className="num">deposit</code> on the{" "}
        <TextLink href={explorer.baseWrite(vault)} target="_blank" rel="noreferrer">vault</TextLink>. Demo tokens have no value.
      </p>
    </Card>
  );
}
