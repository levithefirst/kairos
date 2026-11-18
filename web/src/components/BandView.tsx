import { useEffect, useMemo, useRef, useState } from "react";
import type { BandPoint } from "../lib/types";
import { pct } from "../lib/format";

type Props = {
  points: BandPoint[];
  fromBlock: number;
  toBlock: number;
  blockMs: number;
  weightNowBps: number; // token0 weight
  targetBps: number; // token0 target
  bandBps: number;
  ethIsToken0: boolean;
  rebalancing: boolean;
  pulseKey: number;
};

const PAD = { l: 48, r: 12, t: 16, b: 28 };

function plotSize(width: number): { w: number; h: number } {
  const w = Math.max(280, Math.round(width));
  // Phone: taller plot so 11px tick labels stay 11 CSS pixels. Desktop: wide instrument strip.
  const h = w < 640
    ? Math.round(Math.max(200, Math.min(248, w * 0.7)))
    : Math.round(Math.max(220, Math.min(300, w * 0.28)));
  return { w, h };
}

export type BandState = "in" | "out" | "rebalancing";

export function bandState(wEth: number, targetEth: number, band: number, rebalancing: boolean): BandState {
  if (rebalancing) return "rebalancing";
  return Math.abs(wEth - targetEth) <= band ? "in" : "out";
}

export function StateChip({ state }: { state: BandState }) {
  const map = {
    in: { label: "IN BAND", icon: "●", cls: "text-in-band border-in-band" },
    out: { label: "OUT OF BAND", icon: "▲", cls: "text-out-of-band border-out-of-band" },
    rebalancing: { label: "REBALANCING", icon: "↻", cls: "text-rebalancing border-rebalancing" },
  }[state];
  return (
    <span className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] ${map.cls}`} role="status">
      <span aria-hidden="true">{map.icon}</span>
      {map.label}
    </span>
  );
}

/** kETH value weight of the vault over the last ~5 minutes, as a step line against the target band. */
export function BandView(p: Props) {
  const toEth = (w: number) => (p.ethIsToken0 ? w : 10_000 - w);
  const target = toEth(p.targetBps);
  const [hover, setHover] = useState<{ x: number; w: number; secAgo: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 640, h: 220 });
  const W = box.w;
  const H = box.h;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = (width: number) => {
      const next = plotSize(width);
      setBox((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    apply(el.clientWidth);
    const ro = new ResizeObserver((entries) => apply(entries[0]?.contentRect.width ?? el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Step series ending at "now".
  const series = useMemo(() => {
    const s = p.points.map((pt) => ({ block: pt.block, w: toEth(pt.w), kind: pt.kind }));
    const now = { block: p.toBlock, w: toEth(p.weightNowBps), kind: "sync" as const };
    // The weight before the first in-window event is not known: start the line at that event.
    return s.length ? [...s, now] : [{ block: p.fromBlock, w: now.w, kind: "sync" as const }, now];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.points, p.fromBlock, p.toBlock, p.weightNowBps, p.ethIsToken0]);

  const span = Math.max(600, ...series.map((s) => Math.abs(s.w - target) + 100));
  const yMin = target - span;
  const yMax = target + span;
  const x = (b: number) => PAD.l + ((b - p.fromBlock) / Math.max(1, p.toBlock - p.fromBlock)) * (W - PAD.l - PAD.r);
  const y = (w: number) => PAD.t + (1 - (w - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b);

  let path = "";
  const breaches: { x0: number; x1: number; w: number }[] = [];
  series.forEach((s, i) => {
    const xi = x(s.block);
    path += i === 0 ? `M${xi},${y(s.w)}` : `H${xi}V${y(s.w)}`;
    const next = series[i + 1];
    if (next && Math.abs(s.w - target) > p.bandBps) breaches.push({ x0: xi, x1: x(next.block), w: s.w });
  });
  const rebalances = series.filter((s) => s.kind === "rebalance");
  const nowW = toEth(p.weightNowBps);
  const secAgo = (b: number) => Math.round(((p.toBlock - b) * p.blockMs) / 1000);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    if (px < PAD.l || px > W - PAD.r) return setHover(null);
    const b = p.fromBlock + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (p.toBlock - p.fromBlock);
    let cur = series[0];
    for (const s of series) if (s.block <= b) cur = s;
    setHover({ x: px, w: cur.w, secAgo: secAgo(b) });
  }

  const yTicks = [target - p.bandBps * 2, target - p.bandBps, target, target + p.bandBps, target + p.bandBps * 2].filter((t) => t > yMin && t < yMax);

  return (
    <figure className="m-0">
      <div ref={wrapRef} className="band-plot">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height={H}
          className="touch-none select-none"
          role="img"
          aria-label={`kETH weight over the last 5 minutes. Now ${pct(nowW)}, target ${pct(target)} ± ${pct(p.bandBps)}.`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--out-of-band)" strokeWidth="2" opacity="0.55" />
            </pattern>
          </defs>
          {/* band */}
          <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(target + p.bandBps)} height={y(target - p.bandBps) - y(target + p.bandBps)} fill="var(--band-fill)" />
          {/* grid + y labels */}
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--border-subtle)" strokeWidth="1" strokeDasharray={t === target ? "4 4" : undefined} />
              <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-2)" className="num">
                {(t / 100).toFixed(1)}%
              </text>
            </g>
          ))}
          <text x={PAD.l + 4} y={y(target) - 6} fontSize="11" fill="var(--text-2)">
            target {pct(target)}
          </text>
          {/* breach segments */}
          {breaches.map((b, i) => {
            const edge = b.w > target ? target + p.bandBps : target - p.bandBps;
            const y0 = Math.min(y(edge), y(b.w));
            return <rect key={i} x={b.x0} width={Math.max(4, b.x1 - b.x0)} y={y0} height={Math.abs(y(edge) - y(b.w))} fill="url(#hatch)" />;
          })}
          {/* weight line */}
          <path d={path} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
          {/* rebalance markers */}
          {rebalances.map((r, i) => (
            <circle key={i} cx={x(r.block)} cy={y(r.w)} r="4.5" fill="var(--rebalancing)" stroke="var(--surface)" strokeWidth="2">
              <title>rebalanced to {pct(r.w)}</title>
            </circle>
          ))}
          {/* now marker + pulse */}
          <circle cx={x(p.toBlock)} cy={y(nowW)} r="5" fill="var(--text)" stroke="var(--surface)" strokeWidth="2" />
          {p.pulseKey > 0 && <circle key={p.pulseKey} cx={x(p.toBlock)} cy={y(nowW)} r="5" className="pulse" />}
          {/* x labels */}
          <text x={PAD.l} y={H - 8} fontSize="11" fill="var(--text-2)">
            −{Math.round(((p.toBlock - p.fromBlock) * p.blockMs) / 60000)} min
          </text>
          <text x={W - PAD.r} y={H - 8} textAnchor="end" fontSize="11" fill="var(--text-2)">
            now
          </text>
          {hover && (
            <g pointerEvents="none">
              <line x1={hover.x} x2={hover.x} y1={PAD.t} y2={H - PAD.b} stroke="var(--border)" strokeWidth="1" />
              <rect x={Math.min(hover.x + 6, W - 128)} y={PAD.t + 2} width="120" height="34" rx="4" fill="var(--surface-2)" stroke="var(--border-subtle)" />
              <text x={Math.min(hover.x + 14, W - 120)} y={PAD.t + 16} fontSize="11" fill="var(--text)" className="num">
                kETH {pct(hover.w)}
              </text>
              <text x={Math.min(hover.x + 14, W - 120)} y={PAD.t + 30} fontSize="11" fill="var(--text-2)">
                {hover.secAgo} s ago
              </text>
            </g>
          )}
        </svg>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-2">
        <span>
          <span className="mr-1 inline-block h-2.5 w-4 align-middle" style={{ background: "var(--band-fill)", outline: "1px solid var(--border-subtle)" }} />
          target band ± {pct(p.bandBps)}
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-4 align-middle" style={{ background: "repeating-linear-gradient(45deg, var(--out-of-band) 0 2px, transparent 2px 5px)" }} />
          out of band
        </span>
        <span>
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: "var(--rebalancing)" }} />
          vault rebalanced
        </span>
      </figcaption>
    </figure>
  );
}
