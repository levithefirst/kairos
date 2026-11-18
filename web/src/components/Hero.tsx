import type { LiveRun } from "../lib/types";
import { explorer, code } from "../lib/links";
import { fmtMs, short, pct } from "../lib/format";
import { DECISION_LABEL } from "../../shared/abi";

type Props = {
  run: LiveRun | null;
  busy: boolean;
  message: { text: string; fallback?: boolean; secondsLeft?: number } | null;
  cooldownLeft: number;
  /** Guest path health from /api/state; when unavailable the button rests with a friendly reason. */
  guest?: { available: boolean; reason: string; message: string };
  onSkew: () => void;
  skewerAddr?: string;
  ethIsToken0: boolean;
  deployed: boolean;
};

type NodeState = "idle" | "waiting" | "done" | "skipped";

function Node(p: {
  n: string;
  title: string;
  chain: string;
  state: NodeState;
  tx?: string;
  href?: string;
  detail?: string;
  ms?: number;
  msLabel?: string;
}) {
  const ring =
    p.state === "done"
      ? "border-accent-text"
      : p.state === "skipped"
        ? "border-warning"
        : p.state === "waiting"
          ? "border-border waiting"
          : "border-border-subtle";
  return (
    <li className={`relative min-w-0 border-t-2 bg-bg px-2 py-2 sm:px-3 sm:py-3 ${ring}`} aria-busy={p.state === "waiting"}>
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[10px] uppercase tracking-[0.12em] text-text-2 sm:text-xs">
          <span className="num mr-1 text-accent-text">{p.n}</span>
          {p.title}
        </span>
      </div>
      <p className="mt-0.5 truncate text-[10px] text-text-2 sm:text-[11px]">{p.chain}</p>
      <div className="mt-1.5 min-h-[1.15rem] num text-[11px] sm:text-sm">
        {p.tx ? (
          <a className="underline decoration-border underline-offset-2 hover:decoration-text" href={p.href} target="_blank" rel="noreferrer">
            {short(p.tx, 6, 4)}
          </a>
        ) : (
          <span className="text-text-2">{p.state === "waiting" ? "waiting..." : "-"}</span>
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-1 text-[10px] text-text-2 sm:text-xs">
        <span className="truncate">{p.detail ?? "\u00a0"}</span>
        {p.ms !== undefined && (
          <span className="num shrink-0 text-text">
            {p.msLabel ?? "+"}
            {fmtMs(p.ms)} ms
          </span>
        )}
      </div>
    </li>
  );
}

export function Hero(p: Props) {
  const s = p.run?.status ?? null;
  const live = p.run?.source === "live";
  const rec = p.run?.recorded;

  // Leg times: live runs are timed by this browser; chain runs use Base blocks x 200 ms; recorded runs use runs.json.
  let legReact: number | undefined;
  let legCallback: number | undefined;
  let full: number | undefined;
  let fullLabel = "";
  if (live && p.run) {
    const { origin, react, callback } = p.run.ms;
    if (origin !== undefined && react !== undefined) legReact = react - origin;
    if (react !== undefined && callback !== undefined) legCallback = callback - react;
    if (p.run.sameTick && origin !== undefined && callback !== undefined) {
      // react and callback surfaced in the same poll: report the combined leg, not a fake 0
      legReact = undefined;
      legCallback = callback - origin;
    }
    full = callback;
    fullLabel = "click to vault swap seen, timed by your browser";
    if (s?.baseBlocks !== undefined) fullLabel += ` · on-chain: ${s.baseBlocks} Base blocks ≈ ${(s.baseBlocks * 200).toLocaleString("en-US")} ms origin to callback`;
  } else if (rec) {
    legReact = rec.legs.originToReact ?? undefined;
    legCallback = rec.legs.reactToCallback ?? undefined;
    full = rec.legs.full ?? undefined;
    fullLabel = `recorded run #${rec.run}: skew sent to vault swap seen`;
  } else if (s?.baseBlocks !== undefined) {
    full = s.baseBlocks * 200;
    fullLabel = `last loop on-chain: ${s.baseBlocks} Base blocks x 200 ms, origin to callback`;
  }

  const originTx = s?.origin?.tx ?? p.run?.originTx ?? rec?.originTx;
  const reactTx = s?.react?.tx ?? rec?.reactTx ?? undefined;
  const cbTx = s?.callback?.tx ?? rec?.callbackTx ?? undefined;
  // Live: legs not yet seen are "waiting". Prefilled loops: a present hash is "done".
  const waiting = (have: boolean): NodeState => (have ? "done" : live ? "waiting" : "idle");
  const reactCode = s?.react?.code;
  const cb = s?.callback;
  const weightLabel = (bps?: number) => (bps === undefined ? "" : pct(p.ethIsToken0 ? bps : 10_000 - bps));

  const guestDown = p.guest && !p.guest.available;
  const canClick = p.deployed && !p.busy && p.cooldownLeft <= 0 && !guestDown;

  return (
    <section aria-labelledby="loop-title" className="border-b border-border-subtle">
      <div className="mx-auto max-w-6xl px-4 pt-5 pb-6 sm:px-6 sm:pt-10 sm:pb-10">
        <p className="eyebrow reveal">Reactive Omni · Every Second Counts</p>
        <h1 id="loop-title" className="display reveal-d1 mt-3">
          The right second,
          <br />
          <span className="text-accent-text">every time.</span>
        </h1>
        <p className="reveal-d2 mt-4 max-w-2xl text-sm text-text-2 sm:text-base">
          Kairos rebalances your vault in the second it drifts, with no keeper. Push the pool out of line and watch a
          Reactive contract on Lasna decide, then call back to the vault, which swaps on a real Uniswap V2 pair.
        </p>

        <div className="reveal-d3 mt-5 border border-border-subtle bg-surface sm:mt-8">
          <div className="flex items-stretch border-b border-border-subtle">
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-3 sm:p-5">
              <button
                type="button"
                onClick={p.onSkew}
                disabled={!canClick}
                className="btn-accent h-12 w-full whitespace-nowrap px-4 text-[15px] font-semibold tracking-tight sm:h-14 sm:px-5 sm:text-lg disabled:cursor-not-allowed disabled:opacity-60"
              >
                {p.busy ? "Loop running…" : guestDown ? "Guest button resting" : p.cooldownLeft > 0 ? `Ready in ${p.cooldownLeft} s` : "Skew the pool"}
              </button>
              <p className="text-[11px] leading-snug text-text-2 sm:text-xs">
                Moves the kETH price 8% past its anchor with a real swap. No wallet, no signup: a throwaway relayer pays the testnet gas.
              </p>
              {p.skewerAddr && (
                <a className="text-[11px] underline underline-offset-2 text-text-2 hover:text-text sm:text-xs" href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                  Or trigger it yourself on Basescan → skew()
                </a>
              )}
            </div>
            <div className="flex min-w-[42%] flex-col items-end justify-center border-l border-border-subtle bg-bg px-3 py-3 sm:min-w-[38%] sm:px-6">
              <div className="flex items-end gap-1.5 sm:gap-2" aria-live="polite">
                <span className="ms-hero" data-testid="full-ms">
                  {full !== undefined ? fmtMs(full) : live ? "..." : "-"}
                </span>
                <span className="mb-1 num text-sm text-text-2 sm:mb-2 sm:text-xl">ms</span>
              </div>
              <span className="mt-1 max-w-[28ch] text-right text-[10px] leading-snug text-text-2 sm:max-w-none sm:text-xs">
                {fullLabel || (p.deployed ? "full loop" : "contracts deploy once testnet funds arrive")}
              </span>
            </div>
          </div>

          <ol className="loop-rail p-2 sm:p-4" aria-label="The loop: origin, react, callback">
            <Node
              n="①"
              title="Origin"
              chain="Base Sepolia"
              state={waiting(live ? !!s?.origin : !!originTx)}
              tx={originTx}
              href={originTx ? explorer.baseTx(originTx) : undefined}
              detail="skew() → pair Sync"
              ms={live ? p.run?.ms.origin : undefined}
              msLabel=""
            />
            <Node
              n="②"
              title="React"
              chain="Reactive Lasna"
              state={reactCode !== undefined && reactCode !== 9 ? "skipped" : waiting(!!reactTx)}
              tx={reactTx}
              href={reactTx ? explorer.lasnaTx(reactTx) : undefined}
              detail={
                reactCode !== undefined
                  ? `${DECISION_LABEL[reactCode] ?? reactCode} · ${weightLabel(s?.react?.weightBps)}`
                  : rec
                    ? rec.decision
                    : "react() reads Sync"
              }
              ms={legReact}
            />
            <Node
              n="③"
              title="Callback"
              chain="Base Sepolia"
              state={cb?.kind === "skipped" ? "skipped" : live && reactCode !== undefined && reactCode !== 9 ? "idle" : waiting(!!cbTx)}
              tx={cbTx}
              href={cbTx ? explorer.baseTx(cbTx) : undefined}
              detail={
                cb?.kind === "rebalanced"
                  ? `${weightLabel(cb.weightBeforeBps)} → ${weightLabel(cb.weightAfterBps)} kETH`
                  : cb?.kind === "skipped"
                    ? `skipped: ${cb.reason}`
                    : rec?.callbackKind ?? "rebalance() swaps"
              }
              ms={legCallback}
              msLabel={live && p.run?.sameTick ? "①→③ +" : undefined}
            />
          </ol>
        </div>

        {guestDown && !p.message && (
          <p role="status" className="mt-3 text-sm text-warning" data-testid="guest-status">
            {p.guest!.message}{" "}
            {p.guest!.reason.startsWith("relayer") && p.skewerAddr ? (
              <>
                Meanwhile, anyone with a wallet can still run a real loop:{" "}
                <a className="underline" href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                  call skew() on Basescan
                </a>
                . The latest completed loop is shown below.
              </>
            ) : (
              <>The latest completed loop is shown below, and every recorded run is in the latency table.</>
            )}
          </p>
        )}
        {p.message && (
          <p role="status" className="mt-3 text-sm text-warning">
            {p.message.text}
            {p.message.secondsLeft ? ` (${p.message.secondsLeft} s)` : ""}
            {p.message.fallback && p.skewerAddr && (
              <>
                {" "}
                <a className="underline" href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                  Use skew() on Basescan
                </a>
              </>
            )}
          </p>
        )}
        <p className="mt-3 text-[11px] text-text-2 sm:text-xs">
          The three legs are linked on-chain by the skew tx hash: react() reads it from the log and passes it in the{" "}
          <a className="underline underline-offset-2" href={code("payloadAddress0")} target="_blank" rel="noreferrer">
            callback payload
          </a>
          .
        </p>
      </div>
    </section>
  );
}
