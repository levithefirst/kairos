import type { LiveRun } from "../lib/types";
import type { BandState } from "./BandView";
import { StateChip } from "./BandView";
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
  /** kETH weight in bps, only when live state has arrived. Never a fallback figure. */
  weightEthBps?: number;
  targetEthBps?: number;
  bandBps?: number;
  bandChip?: BandState;
  p50?: number | null;
};

type NodeState = "idle" | "waiting" | "done" | "skipped";

function TimeRuler(p: {
  full?: number;
  reactAt?: number;
  p50?: number | null;
  live: boolean;
}) {
  const peak = Math.max(p.full ?? 0, p.reactAt ?? 0, p.p50 ?? 0, 1);
  const scale = Math.max(2000, Math.ceil(peak / 1000) * 1000);
  const W = 1000;
  const H = 40;
  const left = 8;
  const right = W - 8;
  const x = (ms: number) => left + (ms / scale) * (right - left);
  const y = 20;
  const ticks: number[] = [];
  for (let t = 0; t <= scale; t += 500) ticks.push(t);
  const fillTo = p.full ?? (p.live && p.reactAt !== undefined ? p.reactAt : 0);
  const fillW = Math.max(0, x(fillTo) - x(0));
  const secondTicks = ticks.filter((t) => t % 1000 === 0);
  return (
    <div className="ruler-block">
      <svg className="ruler" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Loop time ruler, 0 to ${scale.toLocaleString("en-US")} milliseconds.`}>
        <line x1={x(0)} x2={x(scale)} y1={y} y2={y} stroke="var(--border-subtle)" strokeWidth="1" />
        {fillTo > 0 && (
          <line
            className="draw-stroke"
            pathLength={1}
            x1={x(0)}
            x2={x(0) + fillW}
            y1={y}
            y2={y}
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="square"
          />
        )}
        {ticks.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={y - (t % 1000 === 0 ? 8 : 4)} y2={y + (t % 1000 === 0 ? 8 : 4)} stroke="var(--border-subtle)" strokeWidth="1" />
        ))}
        {p.p50 != null && p.p50 > 0 && p.p50 <= scale && (
          <line x1={x(p.p50)} x2={x(p.p50)} y1={y - 12} y2={y + 12} stroke="var(--text-2)" strokeWidth="1" strokeDasharray="2 3" />
        )}
        {p.reactAt !== undefined && (
          <circle cx={x(p.reactAt)} cy={y} r="4" fill="var(--bg)" stroke="var(--accent)" strokeWidth="2" />
        )}
        {p.full !== undefined && (
          <circle cx={x(p.full)} cy={y} r="5" fill="var(--accent)" className="signal" />
        )}
      </svg>
      <div className="ruler-scale">
        {secondTicks.map((t) => (
          <span key={t}>{t === 0 ? "0" : t === 1000 ? "1s" : `${t / 1000}s`}</span>
        ))}
      </div>
      {p.p50 != null && p.p50 > 0 && p.p50 <= scale && (
        <span className="ruler-p50" style={{ left: `${(x(p.p50) / W) * 100}%` }}>
          p50 {fmtMs(p.p50)}
        </span>
      )}
    </div>
  );
}

function BandGauge(p: { weight: number; target: number; band: number; chip: BandState }) {
  const W = 1000;
  const H = 56;
  const pad = 8;
  const span = Math.max(p.band * 4, 400);
  const min = Math.max(0, p.target - span);
  const max = Math.min(10_000, p.target + span);
  const x = (bps: number) => pad + ((bps - min) / (max - min)) * (W - pad * 2);
  const mid = 28;
  const bandL = x(p.target - p.band);
  const bandR = x(p.target + p.band);
  const now = x(p.weight);
  const needle = p.chip === "out" ? "var(--out-of-band)" : p.chip === "rebalancing" ? "var(--rebalancing)" : "var(--accent)";
  return (
    <svg className="gauge" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`kETH weight ${pct(p.weight)}, target ${pct(p.target)} ± ${pct(p.band)}.`}>
      <line x1={pad} x2={W - pad} y1={mid} y2={mid} stroke="var(--border-subtle)" strokeWidth="1" />
      <rect x={bandL} y={mid - 8} width={Math.max(2, bandR - bandL)} height={16} fill="var(--band-fill)" />
      <line x1={x(p.target)} x2={x(p.target)} y1={mid - 12} y2={mid + 12} stroke="var(--text-2)" strokeWidth="1" strokeDasharray="3 3" />
      <line x1={now} x2={now} y1={mid - 16} y2={mid + 16} stroke={needle} strokeWidth="2" />
      <circle cx={now} cy={mid} r="4" fill={needle} />
      <text x={pad} y={H - 6} fill="var(--text-2)" className="num">
        {pct(min)}
      </text>
      <text x={W / 2} y={12} textAnchor="middle" fill="var(--text-2)" className="num">
        target {pct(p.target)} ± {pct(p.band)}
      </text>
      <text x={W - pad} y={H - 6} textAnchor="end" fill="var(--text-2)" className="num">
        {pct(max)}
      </text>
    </svg>
  );
}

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
  const mark = p.state === "done" ? "text-accent-text" : p.state === "waiting" ? "text-accent-text" : p.state === "skipped" ? "text-warning" : "text-text-2";
  const hash = p.tx ? (
    <a className="underline decoration-border underline-offset-2 hover:decoration-text" href={p.href} target="_blank" rel="noreferrer">
      {short(p.tx, 8, 6)}
    </a>
  ) : (
    <span className="text-text-2">{p.state === "waiting" ? "waiting..." : "-"}</span>
  );
  return (
    <li className="loop-node" aria-busy={p.state === "waiting"}>
      <span className={`leg-mark num text-[11px] ${mark}`}>{p.n}</span>
      <div className="loop-node-head flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 sm:flex-col sm:items-start sm:gap-y-1">
        <span className="text-[13px] leading-tight text-text">{p.title}</span>
        <span className="hash text-[12px] sm:text-sm">{hash}</span>
      </div>
      <p className="loop-node-detail mt-1 text-[11px] leading-snug text-text-2 sm:text-xs">
        {p.chain}
        {p.detail ? ` · ${p.detail}` : ""}
        {p.ms !== undefined && (
          <span className="num ml-2 text-text">
            {p.msLabel ?? "+"}
            {fmtMs(p.ms)} ms
          </span>
        )}
      </p>
    </li>
  );
}

export function Hero(p: Props) {
  const s = p.run?.status ?? null;
  const live = p.run?.source === "live";
  const rec = p.run?.recorded;

  let legReact: number | undefined;
  let legCallback: number | undefined;
  let full: number | undefined;
  let fullLabel = "";
  if (live && p.run) {
    const { origin, react, callback } = p.run.ms;
    if (origin !== undefined && react !== undefined) legReact = react - origin;
    if (react !== undefined && callback !== undefined) legCallback = callback - react;
    if (p.run.sameTick && origin !== undefined && callback !== undefined) {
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
  const waiting = (have: boolean): NodeState => (have ? "done" : live ? "waiting" : "idle");
  const reactCode = s?.react?.code;
  const cb = s?.callback;
  const weightLabel = (bps?: number) => (bps === undefined ? "" : pct(p.ethIsToken0 ? bps : 10_000 - bps));

  const guestDown = p.guest && !p.guest.available;
  const canClick = p.deployed && !p.busy && p.cooldownLeft <= 0 && !guestDown;
  const reactAt = legReact;
  const hasGauge = p.weightEthBps !== undefined && p.targetEthBps !== undefined && p.bandBps !== undefined && p.bandChip;

  return (
    <section aria-labelledby="loop-title" className="relative border-b border-border-subtle">
      <div className="wrap pt-5 pb-6 sm:pt-8 sm:pb-10">
        <p className="eyebrow reveal">Reactive Omni · Every Second Counts</p>

        <div className="reveal-d1 mt-4 grid items-end gap-6 md:grid-cols-[minmax(0,1fr)_16.5rem]">
          <div className="min-w-0">
            <h1 id="loop-title" className="k-claim">
              The vault puts itself back
              <br />
              the second it drifts.
            </h1>
            <div className="mt-4 flex items-end gap-2 sm:gap-3" aria-live="polite">
              <span
                key={full !== undefined ? fmtMs(full) : live ? "..." : "-"}
                className={`ms-hero odo ${p.busy || live ? "signal" : ""}`}
                data-testid="full-ms"
              >
                {full !== undefined ? fmtMs(full) : live ? "..." : "-"}
              </span>
              <span className="mb-1 num text-sm text-text-2 sm:mb-2 sm:text-xl">ms</span>
            </div>
            <p className="mt-4 max-w-xl text-[11px] leading-snug text-text-2 sm:text-xs">
              {fullLabel || (p.deployed ? "full loop" : "contracts deploy once testnet funds arrive")}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <button
              type="button"
              onClick={p.onSkew}
              disabled={!canClick}
              className="btn-accent h-14 w-full whitespace-nowrap px-5 text-base font-semibold tracking-tight sm:h-16 sm:text-lg disabled:cursor-not-allowed disabled:opacity-60"
            >
              {p.busy ? "Loop running…" : guestDown ? "Guest button resting" : p.cooldownLeft > 0 ? `Ready in ${p.cooldownLeft} s` : "Skew the pool"}
            </button>
            <p className="text-[11px] leading-snug text-text-2 sm:text-xs">
              A real swap that pushes kETH 8% past its anchor. No wallet: a throwaway relayer pays the testnet gas.
            </p>
            {p.skewerAddr && (
              <a className="text-[11px] underline underline-offset-2 text-text-2 hover:text-text sm:text-xs" href={explorer.baseWrite(p.skewerAddr)} target="_blank" rel="noreferrer">
                Or trigger it yourself on Basescan → skew()
              </a>
            )}
          </div>
        </div>

        <div className="reveal-d2 mt-8 sm:mt-10">
          <TimeRuler full={full} reactAt={reactAt} p50={p.p50} live={live} />
          <ol className="loop-stream mt-3 sm:mt-4" aria-label="The loop: origin, react, callback">
          <Node
            n="①"
            title="The market moves"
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
            title="Lasna decides"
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
            title="The vault swaps"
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

        {hasGauge && (
          <div className="mt-5 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <BandGauge weight={p.weightEthBps!} target={p.targetEthBps!} band={p.bandBps!} chip={p.bandChip!} />
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <StateChip state={p.bandChip!} />
              <span className="num text-lg font-medium sm:text-xl">{pct(p.weightEthBps!)}</span>
            </div>
          </div>
        )}

        {guestDown && !p.message && (
          <p role="status" className="mt-4 text-sm text-warning" data-testid="guest-status">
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
          <p role="status" className="mt-4 text-sm text-warning">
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
        <p className="mt-5 hidden max-w-3xl text-xs text-text-2 md:block">
          Kairos rebalances your vault with no keeper. Push the pool out of line and watch a Reactive contract on Lasna
          decide, then call back to the vault, which swaps on a real Uniswap V2 pair. The three legs are linked on-chain
          by the skew tx hash: react() reads it from the log and passes it in the{" "}
          <a className="underline underline-offset-2" href={code("payloadAddress0")} target="_blank" rel="noreferrer">
            callback payload
          </a>
          .
        </p>
      </div>
    </section>
  );
}
