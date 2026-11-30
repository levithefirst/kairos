import type { LiveRun, Recovery, StateResponse } from "../lib/types";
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
  /** Re-requests a rebalance whose callback never arrived (POST /api/retry → pair.sync()). */
  onRetry?: () => void;
  recovery?: Recovery;
  outOfBand?: boolean;
  /** Vault rebalance count, to say plainly that an in-band reading after an undelivered callback is not a rebalance. */
  rebalanceCount?: number;
  /** True until /api/state answers (or fails): the hero shows a neutral skeleton, never a stale recorded run. */
  loading?: boolean;
  skewerAddr?: string;
  ethIsToken0: boolean;
  deployed: boolean;
};

/** A callback later than this is a relay stall, not a loop latency. */
const LATE_MS = 60_000;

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
      ? "border-accent"
      : p.state === "skipped"
        ? "border-negative"
        : p.state === "waiting"
          ? "border-line waiting"
          : "border-line";
  return (
    <li className={`relative flex-1 min-w-0 rounded-lg border bg-surface p-3 ${ring}`} aria-busy={p.state === "waiting"}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-text-muted">
          <span className="num mr-1 text-accent">{p.n}</span>
          {p.title}
        </span>
        <span className="text-[11px] text-text-muted truncate">{p.chain}</span>
      </div>
      <div className="mt-2 min-h-[1.25rem] num text-sm">
        {p.tx ? (
          <a className="underline decoration-line underline-offset-2 hover:decoration-text" href={p.href} target="_blank" rel="noreferrer">
            {short(p.tx, 8, 6)}
          </a>
        ) : (
          <span className="text-text-muted">{p.state === "waiting" ? "waiting…" : "—"}</span>
        )}
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-2 text-xs text-text-muted">
        <span className="truncate">{p.detail ?? " "}</span>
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

  const reqAt = p.recovery?.requestedAt ? clock(p.recovery.requestedAt) : null;
  // Leg times: live runs are timed by this browser; chain runs use Base blocks × 200 ms; recorded runs use runs.json.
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
    fullLabel = "click → vault swap seen, timed by your browser";
    if (s?.baseBlocks !== undefined) fullLabel += ` · on-chain: ${s.baseBlocks} Base blocks ≈ ${(s.baseBlocks * 200).toLocaleString("en-US")} ms origin → callback`;
  } else if (rec) {
    legReact = rec.legs.originToReact ?? undefined;
    legCallback = rec.legs.reactToCallback ?? undefined;
    full = rec.legs.full ?? undefined;
    fullLabel = `last recorded run (#${rec.run}, ${rec.at.slice(0, 10)}), not live: skew sent → vault swap seen`;
  } else if (s?.origin && !s.done) {
    fullLabel =
      s.react?.code !== 9
        ? "last loop on-chain: waiting for react()"
        : p.outOfBand
          ? "last loop on-chain: callback not delivered yet"
          : `last requested callback${reqAt ? ` (${reqAt})` : ""} was not delivered by the Reactive Network`;
  } else if (s?.baseBlocks !== undefined && s.baseBlocks * 200 > LATE_MS) {
    // Delivered, but far outside a normal loop (a stalled Reactive relay): not a latency figure.
    const mins = Math.round((s.baseBlocks * 200) / 60_000);
    fullLabel = `last loop: the Reactive Network delivered the callback ${mins} min late${
      s.callback?.kind === "skipped" ? `, and the vault skipped it (${s.callback.reason})` : ""
    }`;
  } else if (s?.baseBlocks !== undefined) {
    full = s.baseBlocks * 200;
    fullLabel = `last loop on-chain: ${s.baseBlocks} Base blocks × 200 ms, origin → callback`;
  }

  const originTx = s?.origin?.tx ?? p.run?.originTx ?? rec?.originTx;
  const reactTx = s?.react?.tx ?? rec?.reactTx ?? undefined;
  const cbTx = s?.callback?.tx ?? rec?.callbackTx ?? undefined;
  // Live: legs not yet seen are "waiting". Prefilled loops: a present hash is "done".
  const waiting = (have: boolean): NodeState => (have ? "done" : live || p.loading ? "waiting" : "idle");
  const reactCode = s?.react?.code;
  const cb = s?.callback;
  const weightLabel = (bps?: number) => (bps === undefined ? "" : pct(p.ethIsToken0 ? bps : 10_000 - bps));

  // A requested callback that never landed (pending past its timeout, more requests than rebalances), in or out of band.
  const overdue = !!p.recovery?.callbackOverdue;
  const overdueOut = overdue && !!p.outOfBand;
  const undelivered = !cbTx && reactCode === 9 && (overdue || (!p.busy && !rec && !!s && !s.done && !live));
  const guestDown = p.guest && !p.guest.available;
  const canClick = p.deployed && !p.loading && !p.busy && p.cooldownLeft <= 0 && !guestDown;

  return (
    <section aria-labelledby="loop-title" className="mx-auto max-w-5xl px-4 pt-8 pb-6 sm:pt-12">
      <p className="font-display text-3xl leading-tight sm:text-5xl">The right second, every time.</p>
      <h1 id="loop-title" className="mt-3 max-w-2xl text-base text-text-muted sm:text-lg">
        Kairos rebalances your vault in the second it drifts, with no keeper. Push the pool out of line and watch a
        Reactive contract on Lasna decide, then call back to the vault, which swaps on a real Uniswap V2 pair.
      </h1>

      {p.recovery?.undelivered && !p.busy && (
        <p role="status" className="mt-3 mb-0 text-sm font-medium text-negative" data-testid="status-line">
          ▲ Last callback not delivered by Reactive ·{" "}
          {p.outOfBand ? "vault out of band" : "vault in band via a later pool move, not a rebalance"}
        </p>
      )}
      <div className="mt-6 flex flex-col gap-4 lg:flex-row lg:items-stretch">
        <div id="skew-panel" tabIndex={-1} className="flex shrink-0 flex-col gap-2 lg:w-56">
          <button
            id="skew"
            type="button"
            onClick={p.onSkew}
            disabled={!canClick}
            className="btn-accent h-14 rounded-lg px-6 text-lg font-medium disabled:cursor-not-allowed disabled:opacity-60"
          >
            {p.loading
              ? "Loading…"
              : p.busy || p.guest?.reason === "in-flight"
                ? "Loop running…"
                : guestDown
                  ? "Guest button resting"
                  : p.cooldownLeft > 0
                    ? `Ready in ${p.cooldownLeft} s`
                    : "Skew the pool"}
          </button>
          <p className="text-xs text-text-muted">
            Moves the kETH price 8% past its anchor with a real swap. No wallet, no signup: a throwaway relayer pays the testnet gas.
          </p>
          <p className="text-xs text-text-muted" data-testid="guest-limits">
            Guest button limits are enforced by this site&apos;s API, not the contract: one skew per 20 s for everyone, one loop
            at a time. The Skewer contract&apos;s own cooldown is 10 s, for any wallet.
          </p>
          {guestDown && !p.message && (
            <p role="status" className="text-sm text-negative" data-testid="guest-status">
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
                <>Every recorded run, with all three hashes, is in the latency table below.</>
              )}
            </p>
          )}
          {p.skewerAddr && (
            <a className="text-xs underline underline-offset-2 text-text-muted hover:text-text" href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
              Or trigger it yourself on Basescan → skew()
            </a>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <ol className="flex flex-col gap-2 sm:flex-row" aria-label="The loop: origin, react, callback">
            <Node
              n="①"
              title="Origin · market move"
              chain="Base Sepolia"
              state={waiting(live ? !!s?.origin : !!originTx)}
              tx={originTx}
              href={originTx ? explorer.baseTx(originTx) : undefined}
              detail={p.run?.retry ? "retry: pair.sync() → Sync" : "skew() → pair Sync"}
              ms={live ? p.run?.ms.origin : undefined}
              msLabel=""
            />
            <Node
              n="②"
              title="React · policy decision"
              chain="Reactive Lasna"
              state={reactCode !== undefined && reactCode !== 9 ? "skipped" : waiting(!!reactTx)}
              tx={reactTx}
              href={reactTx ? explorer.lasnaTx(reactTx) : undefined}
              detail={
                reactCode !== undefined
                  ? `${DECISION_LABEL[reactCode] ?? reactCode} · ${weightLabel(s?.react?.weightBps)}${undelivered ? " at request" : ""}`
                  : rec
                    ? rec.decision
                    : "react() reads Sync"
              }
              ms={legReact}
            />
            <Node
              n="③"
              title="Callback · vault swap"
              chain="Base Sepolia"
              state={
                cb?.kind === "skipped" || undelivered
                  ? "skipped"
                  : live && reactCode !== undefined && reactCode !== 9
                    ? "idle"
                    : waiting(!!cbTx)
              }
              tx={cbTx}
              href={cbTx ? explorer.baseTx(cbTx) : undefined}
              detail={
                cb?.kind === "rebalanced"
                  ? `${weightLabel(cb.weightBeforeBps)} → ${weightLabel(cb.weightAfterBps)} kETH`
                  : cb?.kind === "skipped"
                    ? `skipped: ${cb.reason}`
                    : undelivered
                      ? "not delivered by Reactive yet"
                      : rec?.callbackKind ?? "rebalance() swaps"
              }
              ms={legCallback}
              msLabel={live && p.run?.sameTick ? "①→③ +" : undefined}
            />
          </ol>

          {rec && !live && (
            <p className="mt-3 mb-0 text-xs font-medium uppercase tracking-wide text-text-muted" data-testid="recorded-badge">
              Last recorded run · press “Skew the pool” for a live one
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-1" aria-live="polite">
            <span className="num text-5xl font-medium leading-none sm:text-6xl" data-testid="full-ms">
              {full !== undefined ? (
                <>
                  {fmtMs(full)}
                  <span className="ml-2 text-2xl text-text-muted">ms</span>
                </>
              ) : live || p.loading ? (
                "…"
              ) : (
                <span className="text-3xl text-text-muted sm:text-4xl">n/a</span>
              )}
            </span>
            <span className="text-sm text-text-muted">{p.loading ? "loading the live loop…" : fullLabel || (p.deployed ? "full loop" : "contracts deploy once testnet funds arrive")}</span>
          </div>
          {p.message && (
            <p role="status" className="mt-3 text-sm text-negative">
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
          {overdue && !p.busy && (
            <div role="status" className="mt-3 rounded-lg border border-negative p-3 text-sm" data-testid="callback-overdue">
              <p className="m-0 font-medium text-negative">
                {overdueOut
                  ? "Vault out of band: the last rebalance callback was not delivered."
                  : `The last rebalance callback${reqAt ? ` (requested ${reqAt})` : ""} was not delivered.`}
              </p>
              <p className="mt-1 mb-0 text-text-muted">
                Kairos decided on Lasna and requested the callback, but the Reactive Network has not relayed it to Base Sepolia
                (a testnet relay problem, not a vault revert: no debt, funds are fine).{" "}
                {overdueOut
                  ? "The request times out after 20 s, so the next pool update asks again."
                  : `The vault reads in band only because a later pool move pushed the price back, not because Kairos rebalanced${
                      p.rebalanceCount !== undefined ? ` (rebalances still ${p.rebalanceCount})` : ""
                    }.`}
                {p.recovery?.relayStalled ? " Reactive has sent no callbacks to Base Sepolia for 5+ minutes, so the guest button rests until deliveries resume." : ""}
              </p>
              {p.recovery?.canRetry && p.onRetry && (
                <>
                  <button type="button" onClick={p.onRetry} className="mt-2 rounded-md border border-line px-3 py-1.5 text-sm font-medium">
                    Retry the callback
                  </button>
                  <span className="ml-2 text-xs text-text-muted">Re-emits the pair&apos;s Sync (pair.sync(), no price move) so react() requests it again.</span>
                </>
              )}
            </div>
          )}
          <p className="mt-2 text-xs text-text-muted">
            The three legs are linked on-chain by the skew tx hash: react() reads it from the log and passes it in the{" "}
            <a className="underline underline-offset-2" href={code("payloadAddress0")} target="_blank" rel="noreferrer">
              callback payload
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  );
}

/** Local wall-clock time of a unix timestamp, e.g. "20:26 WAT" (the viewer's own zone). */
function clock(unix: number): string {
  return new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short" });
}
