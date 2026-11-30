import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Tag } from "../ui/Label";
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

const PAD = { l: 44, r: 12, t: 12, b: 26 };

export type BandState = "in" | "out" | "rebalancing";

export function bandState(wEth: number, targetEth: number, band: number, rebalancing: boolean): BandState {
  if (rebalancing) return "rebalancing";
  return Math.abs(wEth - targetEth) <= band ? "in" : "out";
}

export function StateChip({ state }: { state: BandState }) {
  const map = {
    in: { label: "In band", tone: "positive" as const },
    out: { label: "Out of band", tone: "negative" as const },
    rebalancing: { label: "Rebalancing", tone: "accent" as const },
  }[state];
  return (
    <Tag tone={map.tone} role="status">
      {map.label}
    </Tag>
  );
}

/** Legend swatch for breaches: the same hatch as the chart, drawn as an SVG pattern (no CSS gradient). */
function HatchSwatch() {
  const id = useId();
  return (
    <svg width="16" height="10" className="mr-2 inline-block align-[-1px]" aria-hidden="true">
      <defs>
        <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="4" stroke="var(--negative)" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect width="16" height="10" fill={`url(#${id})`} />
    </svg>
  );
}

/** kETH value weight of the vault over the last ~5 minutes, as a step line against the target band. */
/** Phones get a narrower drawing so axis text stays about 10 px on screen instead of shrinking to 5 px. */
function useNarrow() {
  const q = "(max-width: 767px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

export function BandView(p: Props) {
  const narrow = useNarrow();
  const W = narrow ? 340 : 640;
  const H = narrow ? 240 : 220;
  const toEth = (w: number) => (p.ethIsToken0 ? w : 10_000 - w);
  const target = toEth(p.targetBps);
  const [hover, setHover] = useState<{ x: number; w: number; secAgo: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hatchId = useId();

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
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full max-w-full touch-none select-none"
        role="img"
        aria-label={`kETH weight over the last 5 minutes. Now ${pct(nowW)}, target ${pct(target)} ± ${pct(p.bandBps)}.`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--negative)" strokeWidth="1.5" opacity="0.7" />
          </pattern>
        </defs>
        {/* band */}
        <rect x={PAD.l} width={W - PAD.l - PAD.r} y={y(target + p.bandBps)} height={y(target - p.bandBps) - y(target + p.bandBps)} fill="var(--surface-2)" />
        {[target + p.bandBps, target - p.bandBps].map((e) => (
          <line key={e} x1={PAD.l} x2={W - PAD.r} y1={y(e)} y2={y(e)} stroke="var(--text-faint)" strokeWidth="1" strokeOpacity="0.5" />
        ))}
        {/* grid + y labels */}
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === target ? "var(--text-muted)" : "var(--line)"} strokeWidth="1" strokeDasharray={t === target ? "4 4" : undefined} />
            <text x={PAD.l - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
              {(t / 100).toFixed(1)}%
            </text>
          </g>
        ))}
        <text x={PAD.l + 4} y={y(target) - 4} fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
          target {pct(target)}
        </text>
        {/* breach segments */}
        {breaches.map((b, i) => {
          const edge = b.w > target ? target + p.bandBps : target - p.bandBps;
          const y0 = Math.min(y(edge), y(b.w));
          return <rect key={i} x={b.x0} width={Math.max(4, b.x1 - b.x0)} y={y0} height={Math.abs(y(edge) - y(b.w))} fill={`url(#${hatchId})`} />;
        })}
        {/* weight line */}
        <path d={path} fill="none" stroke="var(--text)" strokeWidth="1.5" strokeLinejoin="miter" />
        {/* rebalance markers */}
        {rebalances.map((r, i) => (
          <circle key={i} cx={x(r.block)} cy={y(r.w)} r="4" fill="var(--positive)" stroke="var(--surface)" strokeWidth="2">
            <title>rebalanced to {pct(r.w)}</title>
          </circle>
        ))}
        {/* now marker + pulse */}
        <circle cx={x(p.toBlock)} cy={y(nowW)} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2">
          <title>live value now: {pct(nowW)}</title>
        </circle>
        {p.pulseKey > 0 && <circle key={p.pulseKey} cx={x(p.toBlock)} cy={y(nowW)} r="5" className="pulse" />}
        {/* x labels */}
        <text x={PAD.l} y={H - 8} fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
          −{Math.round(((p.toBlock - p.fromBlock) * p.blockMs) / 60000)} min
        </text>
        <text x={W - PAD.r} y={H - 8} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
          now
        </text>
        {hover && (
          <g pointerEvents="none">
            <line x1={hover.x} x2={hover.x} y1={PAD.t} y2={H - PAD.b} stroke="var(--line)" strokeWidth="1" />
            <rect x={Math.min(hover.x + 6, W - 128)} y={PAD.t + 2} width="120" height="34" rx="2" fill="var(--surface-2)" stroke="var(--line)" />
            <text x={Math.min(hover.x + 14, W - 120)} y={PAD.t + 16} fontSize="11" fill="var(--text)" fontFamily="var(--font-mono)">
              kETH {pct(hover.w)}
            </text>
            <text x={Math.min(hover.x + 14, W - 120)} y={PAD.t + 30} fontSize="10" fill="var(--text-muted)" fontFamily="var(--font-mono)">
              {hover.secAgo} s ago
            </text>
          </g>
        )}
      </svg>
      <figcaption className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-text-muted">
        <span>
          <svg width="16" height="10" className="mr-2 inline-block align-[-1px]" aria-hidden="true">
            <rect width="16" height="10" fill="var(--surface-2)" />
            <line x1="0" x2="16" y1="0.5" y2="0.5" stroke="var(--text-faint)" />
            <line x1="0" x2="16" y1="9.5" y2="9.5" stroke="var(--text-faint)" />
          </svg>
          target band ± {pct(p.bandBps)}
        </span>
        <span>
          <HatchSwatch />
          out of band
        </span>
        <span>
          <span className="mr-2 inline-block size-2 rounded-full bg-positive align-middle" />
          vault rebalanced
        </span>
        <span>
          <span className="mr-2 inline-block size-2 rounded-full bg-accent align-middle" />
          live value now
        </span>
      </figcaption>
    </figure>
  );
}
