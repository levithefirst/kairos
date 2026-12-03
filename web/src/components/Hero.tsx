import type { LiveRun, Recovery, StateResponse } from "../lib/types";
import { explorer, code } from "../lib/links";
import { fmtMs, short, pct } from "../lib/format";
import { useRef } from "react";
import gsap from "gsap";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { EASE, DUR, reducedMotion } from "../motion/ease";
import { DECISION_LABEL } from "../../shared/abi";
import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { Button, TextLink } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Dial, DialMark } from "../ui/Dial";
import { Disclosure } from "../ui/Disclosure";

/** One full turn of the hero dial, in ms. The loop's p95 in the browser is under 4 s, so 5 s keeps the hand readable. */
const DIAL_MS = 5000;

gsap.registerPlugin(SplitText, useGSAP);

/**
 * Load sequence: mono label, then the H1 by line from a mask (24 px rise), then the body, then the actions,
 * 80 ms apart, about 1.1 s in all. Runs in a layout effect, so the starting states are set by script before
 * first paint (never by CSS). The dial readout is never part of it: the figure is readable at once.
 */
function useHeroLoad(scope: React.RefObject<HTMLElement | null>) {
  useGSAP(
    () => {
      const q = (k: string) => scope.current?.querySelector<HTMLElement>(`[data-load="${k}"]`);
      const label = q("label"), h1 = q("h1"), body = q("body"), actions = q("actions");
      if (!label || !h1 || !body || !actions) return;
      if (reducedMotion()) {
        gsap.from([label, h1, body, actions], { opacity: 0, duration: DUR.reduced, ease: "none" });
        return;
      }
      const tl = gsap.timeline({ defaults: { ease: EASE, duration: DUR.reveal } });
      tl.from(label, { opacity: 0, y: 12, duration: 0.6 }, 0);
      const split = SplitText.create(h1, { type: "lines", mask: "lines" });
      tl.from(split.lines, { y: 24, yPercent: 100, stagger: 0.08 }, 0.08);
      // The body paragraph is the page's LCP element: it starts at 20% opacity, never 0, so it counts as
      // painted on the first frame (Chrome ignores fully transparent text for LCP).
      tl.from(body, { opacity: 0.2, y: 12 }, 0.08 + 0.08 * split.lines.length);
      tl.from(actions, { opacity: 0, y: 12 }, 0.16 + 0.08 * split.lines.length);
      // Hand the H1 back to plain text afterwards, so later resizes re-wrap it naturally.
      tl.call(() => split.revert());
    },
    { scope },
  );
}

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
  /** Short chain name for the one-line phone layout. */
  chainShort: string;
  state: NodeState;
  tx?: string;
  href?: string;
  detail?: string;
  ms?: number;
  msLabel?: string;
}) {
  // One ledger column per leg. Amber only while a leg is in progress (live); done is positive, skipped negative.
  const bar =
    p.state === "waiting" ? "border-accent" : p.state === "done" ? "border-text-muted" : p.state === "skipped" ? "border-negative" : "border-line";
  const mark =
    p.state === "waiting" ? (
      <DialMark size={16} spinning />
    ) : p.state === "done" ? (
      <Icon name="check" className="text-positive" />
    ) : p.state === "skipped" ? (
      <Icon name="alert" className="text-negative" />
    ) : null;
  const tx = (a: number, b: number) =>
    p.tx ? (
      <a className="link link-inline" href={p.href} target="_blank" rel="noreferrer">
        {short(p.tx, a, b)}
      </a>
    ) : (
      <span className="text-text-faint">{p.state === "waiting" ? "waiting…" : "–"}</span>
    );
  const ms =
    p.ms !== undefined ? (
      <span className="num shrink-0 text-text">
        {p.msLabel ?? "+"}
        {fmtMs(p.ms)} ms
      </span>
    ) : null;
  return (
    <li className={`min-w-0 border-t py-3 md:border-t-2 md:pt-4 md:pb-0 ${bar}`} aria-busy={p.state === "waiting"}>
      {/* Phones: one line per leg */}
      <div className="flex items-center gap-3 md:hidden">
        <span className="label w-[5.75rem] shrink-0 whitespace-nowrap text-text-faint">
          <span className="text-text">{p.n}</span> · {p.chainShort}
        </span>
        <span className="num min-w-0 flex-1 truncate text-[15px]">{tx(6, 4)}</span>
        <span className="text-sm">{ms}</span>
        <span className="flex w-5 shrink-0 justify-end">{mark}</span>
      </div>
      {p.state === "skipped" && p.detail && <p className="m-0 mt-1 text-sm text-negative md:hidden">{p.detail}</p>}

      {/* Tablet and up: the full ledger column */}
      <div className="hidden md:block">
        <div className="flex items-center justify-between gap-3">
          <span className="label text-text-faint">
            <span className="text-text">{p.n}</span> · {p.chain}
          </span>
          {mark}
        </div>
        <h3 className="mt-2 mb-0 text-body font-medium">{p.title}</h3>
        <div className="num mt-3 min-h-6 text-[15px]">{tx(8, 6)}</div>
        <div className="mt-1 flex items-baseline justify-between gap-3 text-sm text-text-muted">
          <span className="min-w-0 truncate">{p.detail ?? " "}</span>
          {ms}
        </div>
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

  const heroRef = useRef<HTMLElement>(null);
  useHeroLoad(heroRef);
  const guestNote = guestDown && !p.message;
  // API messages: a failed send or a 5xx is a real failure (red); a rate limit or cooldown note is not.
  const messageIsFailure = !!p.message?.fallback;

  return (
    <section ref={heroRef} aria-labelledby="hero-title">
      <Container className="pt-12 pb-section-sm md:pt-section-sm lg:pt-24">
        <Grid className="gap-y-10 md:gap-y-12">
          {/* 1. Intro: columns 1 to 7 */}
          <div className="col-span-12 md:col-span-7 md:row-start-1">
            <Label data-load="label">Kairos Vault · live on Base and Arbitrum</Label>
            <h1 id="hero-title" className="mt-5 mb-0 max-w-[14ch] font-display text-h1" data-load="h1">
              A vault that rebalances itself, with no bot to run.
            </h1>
            <p className="mt-6 mb-0 max-w-measure text-body-l text-text-muted" data-load="body">
              Kairos holds two tokens at the mix you choose, for example half ETH and half USDC. When the market pushes that mix off target, a contract on the Reactive Network notices within about a second and tells the vault to trade back, so nobody has to keep a server or a hot key running. It is live with real WETH and USDC on Base and Arbitrum, and below you can also press a button on our testnet copy and watch the whole loop happen in front of you.
            </p>
            {p.recovery?.undelivered && !p.busy && (
              <p role="status" className="mt-6 mb-0 flex items-start gap-2 text-negative" data-testid="status-line">
                <Icon name="alert" className="mt-0.5" />
                <span>
                  Last callback not delivered by Reactive ·{" "}
                  {p.outOfBand ? "vault out of band" : "vault in band via a later pool move, not a rebalance"}
                </span>
              </p>
            )}
          </div>

          {/* 2. The dial: columns 8 to 12. On phones it sits right under the intro so the figure is above the fold. */}
          <div className="col-span-12 md:col-span-5 md:col-start-8 md:row-span-2 md:row-start-1 md:self-center" aria-live="polite">
            <Dial value={(full ?? 0) / DIAL_MS} size="min(100%, 380px)" className="max-md:w-[min(58vw,210px)]!">
              {p.loading ? (
                <>
                  <DialMark spinning label="Loading" />
                  <span className="mt-3 text-sm text-text-muted">loading the live loop…</span>
                </>
              ) : (
                <>
                  <Label>{live ? "This loop" : rec ? "Last recorded run" : "Last loop on-chain"}</Label>
                  <span className="num mt-2 font-medium leading-none" data-testid="full-ms">
                    {full !== undefined ? (
                      <>
                        <span className="text-[clamp(2.5rem,6vw,3.5rem)]">{fmtMs(full)}</span>
                        <span className="ml-1.5 text-lg text-text-muted">ms</span>
                      </>
                    ) : live ? (
                      <span className="text-4xl">…</span>
                    ) : (
                      <span className="text-3xl text-text-muted">n/a</span>
                    )}
                  </span>
                  <span className="label mt-2 text-text-faint">{live ? "live, timed here" : "not live"}</span>
                </>
              )}
            </Dial>
            <p className="mt-4 mb-0 max-w-[44ch] text-sm text-text-muted">
              {p.loading ? " " : fullLabel || "full loop"}
            </p>
            <p className="label mt-2 mb-0 text-text-faint">One turn of the dial = {DIAL_MS / 1000} s</p>
            {rec && !live && canClick && (
              <p className="label mt-3 mb-0 text-text-muted" data-testid="recorded-badge">
                This is a recorded run. Press the button above for a live one.
              </p>
            )}
          </div>

          {/* 3. Actions: columns 1 to 7 */}
          <div id="skew-panel" tabIndex={-1} data-load="actions" className="col-span-12 flex flex-col items-start gap-4 outline-none md:col-span-7 md:row-start-2">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Button id="skew" size="lg" onClick={p.onSkew} disabled={!canClick}>
                {p.loading
                  ? "Loading…"
                  : p.busy || p.guest?.reason === "in-flight"
                    ? "Loop running…"
                    : guestDown
                      ? "Guest button resting"
                      : p.cooldownLeft > 0
                        ? `Ready in ${p.cooldownLeft} s`
                        : "Push the price and watch it correct"}
              </Button>
              {p.skewerAddr && (
                <TextLink variant="quiet" external href={explorer.baseWrite(p.skewerAddr)} className="inline-flex min-h-11 items-center">
                  Or trigger it yourself on Basescan
                </TextLink>
              )}
            </div>
            <p className="m-0 max-w-measure text-sm text-text-muted">
              You do not need a wallet. A throwaway account on our side pays the testnet gas, and the demo tokens are worthless.
            </p>
            <Disclosure label="How the guest button works" className="-mt-2">
              <p className="m-0 max-w-measure pt-1 pb-2 text-sm text-text-muted" data-testid="guest-limits">
                Guest button limits are enforced by this site&apos;s API, not the contract: one skew per 20 s for everyone, one loop at
                a time. The Skewer contract&apos;s own cooldown is 10 s, for any wallet.
              </p>
            </Disclosure>
            {guestNote && (
              <div role="status" className="max-w-measure border-l border-line pl-4" data-testid="guest-status">
                <Label tone="muted">Guest button</Label>
                <p className="mt-1 mb-0 text-sm text-text-muted">
                  {p.guest!.message}{" "}
                  {p.guest!.reason.startsWith("relayer") && p.skewerAddr ? (
                    <>
                      Meanwhile, anyone with a wallet can still run a real loop:{" "}
                      <TextLink href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                        call skew() on Basescan
                      </TextLink>
                      . The latest completed loop is shown here.
                    </>
                  ) : (
                    <>Every recorded run, with all three hashes, is in the latency table below.</>
                  )}
                </p>
              </div>
            )}
            {p.message && (
              <p role="status" className={`m-0 max-w-measure text-sm ${messageIsFailure ? "text-negative" : "text-text-muted"}`}>
                {p.message.text}
                {p.message.secondsLeft ? ` (${p.message.secondsLeft} s)` : ""}
                {p.message.fallback && p.skewerAddr && (
                  <>
                    {" "}
                    <TextLink href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                      Use skew() on Basescan
                    </TextLink>
                  </>
                )}
              </p>
            )}
          </div>
        </Grid>

        {overdue && !p.busy && (
          <div role="status" className="mt-10 max-w-3xl rounded-card border border-negative bg-surface p-5" data-testid="callback-overdue">
            <p className="m-0 flex items-start gap-2 font-medium text-negative">
              <Icon name="alert" className="mt-0.5" />
              {overdueOut
                ? "Vault out of band: the last rebalance callback was not delivered."
                : `The last rebalance callback${reqAt ? ` (requested ${reqAt})` : ""} was not delivered.`}
            </p>
            <p className="mt-2 mb-0 text-sm text-text-muted">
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
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button variant="secondary" icon="swap" onClick={p.onRetry}>
                  Retry the callback
                </Button>
                <span className="text-sm text-text-faint">Re-emits the pair&apos;s Sync (pair.sync(), no price move) so react() requests it again.</span>
              </div>
            )}
          </div>
        )}

        {/* The loop: three linked transactions, one ledger row */}
        <div id="loop" tabIndex={-1} className="mt-section-sm outline-none">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2 className="m-0 font-display text-h3" data-reveal="heading">
              The loop
            </h2>
            <p className="m-0 text-sm text-text-faint">
              Linked on-chain by the skew tx hash: react() reads it from the log and passes it in the{" "}
              <TextLink href={code("payloadAddress0")} target="_blank" rel="noreferrer">
                callback payload
              </TextLink>
              .
            </p>
          </div>
          <ol className="m-0 mt-4 grid list-none grid-cols-1 gap-x-gutter p-0 md:mt-6 md:grid-cols-3 md:gap-y-8" aria-label="The loop: origin, react, callback">
            <Node
              n="01"
              title="Market move"
              chain="Base Sepolia"
              chainShort="Base"
              state={waiting(live ? !!s?.origin : !!originTx)}
              tx={originTx}
              href={originTx ? explorer.baseTx(originTx) : undefined}
              detail={p.run?.retry ? "retry: pair.sync() → Sync" : "skew() → pair Sync"}
              ms={live ? p.run?.ms.origin : undefined}
              msLabel=""
            />
            <Node
              n="02"
              title="Policy decision"
              chain="Reactive Lasna"
              chainShort="Lasna"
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
              n="03"
              title="Vault swap"
              chain="Base Sepolia"
              chainShort="Base"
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
              msLabel={live && p.run?.sameTick ? "1→3 +" : undefined}
            />
          </ol>
        </div>
      </Container>
    </section>
  );
}

/** Local wall-clock time of a unix timestamp, e.g. "20:26 WAT" (the viewer's own zone). */
function clock(unix: number): string {
  return new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short" });
}
