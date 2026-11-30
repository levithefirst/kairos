import { Card } from "./Card";
import { code, codeLabel } from "../lib/links";
import type { LINES } from "../../shared/lines.gen";

type K = keyof typeof LINES;
const L = ({ k }: { k: K }) => (
  <a className="num text-xs underline decoration-line underline-offset-2" href={code(k)} target="_blank" rel="noreferrer">
    {codeLabel(k)}
  </a>
);

export function HowItWorks() {
  const steps: { t: string; d: string; refs: K[] }[] = [
    {
      t: "The market moves",
      d: "Any swap on the kETH/kUSD Uniswap V2 pair emits Sync(reserve0, reserve1). The demo's skew() is just a permissionless swap that pushes the price 8% past its anchor.",
      refs: ["skew", "skewCooldown"],
    },
    {
      t: "Lasna reacts",
      d: "KairosReactive subscribed to that pair's Sync and to the vault's Holdings. react() prices the mirrored holdings at the new reserves and runs the policy: band, pending guard, timestamp cooldown, dust gate.",
      refs: ["subscribe", "react", "policy"],
    },
    {
      t: "It calls back",
      d: "Only when the vault is out of band does react() call SYSTEM.requestCallbackV_1_0 to the vault on Base Sepolia, passing the origin tx hash. The first payload argument is address(0); the network injects the reactive contract's address.",
      refs: ["requestCallback", "payloadAddress0"],
    },
    {
      t: "The vault swaps",
      d: "rebalance() checks both the callback proxy and the injected sender, re-reads live reserves, sizes the trade by binary search, and swaps on the pair. Its Holdings event flows back to Lasna and clears the pending flag.",
      refs: ["vaultAuth", "vaultLiveReserves", "sizing", "vaultSwap"],
    },
  ];
  return (
    <Card title="How it works" id="how">
      <ol className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
        {steps.map((s, i) => (
          <li key={s.t} className="flex gap-3">
            <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line text-xs">{i + 1}</span>
            <div>
              <h3 className="m-0 text-base font-medium">{s.t}</h3>
              <p className="mt-1 text-sm text-text-muted">{s.d}</p>
              <p className="mt-1 flex flex-wrap gap-x-3">{s.refs.map((k) => <L key={k} k={k} />)}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm text-text-muted">
        <strong className="text-text">What Kairos is not.</strong> Not a stop-loss or take-profit: there is no one-shot exit and no user price trigger. Not a bridge or
        mirror swap: origin and destination are both Base Sepolia, and Lasna is only the brain. It is two-sided and continuous, and it returns to the same target
        weight every time.
      </p>
    </Card>
  );
}
