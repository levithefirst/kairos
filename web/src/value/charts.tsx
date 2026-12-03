import { useEffect, useRef, useState, type ReactNode } from "react";

/** Width of the element, so SVG text stays a real 10-12 px on a phone instead of scaling down with a fixed viewBox. */
export function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setW(Math.max(280, Math.round(el.getBoundingClientRect().width)));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const FONT = "var(--font-mono)";
const Tick = ({ x, y, anchor = "end", children }: { x: number; y: number; anchor?: "start" | "middle" | "end"; children: ReactNode }) => (
  <text x={x} y={y} textAnchor={anchor} fontSize="11" fill="var(--text-muted)" fontFamily={FONT}>
    {children}
  </text>
);

export function Legend({ items }: { items: { color: string; label: string; dash?: boolean; dot?: boolean }[] }) {
  return (
    <ul className="m-0 mb-3 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
      {items.map((i) => (
        <li key={i.label} className="label flex items-center gap-2 text-text-muted">
          <svg width="22" height="8" aria-hidden="true">
            {i.dot ? <circle cx="11" cy="4" r="3" fill={i.color} /> : <line x1="0" x2="22" y1="4" y2="4" stroke={i.color} strokeWidth="2" strokeDasharray={i.dash ? "4 3" : undefined} />}
          </svg>
          {i.label}
        </li>
      ))}
    </ul>
  );
}

type StepPt = { s: number; hold: number; kairos: number };

/** Out-of-band bps over time as step lines (state is constant between on-chain logs), for [from, to] seconds. */
export function DriftChart({ series, from, to, yMax, label, H = 220 }: { series: StepPt[]; from: number; to: number; yMax: number; label: string; H?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const PAD = { l: 44, r: 10, t: 12, b: 28 };
  const x = (s: number) => PAD.l + ((s - from) / (to - from)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / yMax) * (H - PAD.t - PAD.b);
  const pts = series.filter((p) => p.s >= from - 30 && p.s <= to + 30);
  const step = (key: "hold" | "kairos") => {
    let d = "";
    pts.forEach((p, i) => {
      const xx = Math.min(Math.max(x(p.s), PAD.l), W - PAD.r);
      d += i === 0 ? `M${xx.toFixed(1)} ${y(p[key]).toFixed(1)}` : `H${xx.toFixed(1)}V${y(p[key]).toFixed(1)}`;
    });
    return d + `H${W - PAD.r}`;
  };
  const holdD = step("hold");
  const ticks = [0, Math.round(yMax / 2 / 10) * 10, Math.round(yMax / 10) * 10].filter((v, i, a) => a.indexOf(v) === i);
  const span = to - from;
  const xs = Array.from({ length: 5 }, (_, i) => from + (span * i) / 4);
  return (
    <div ref={ref} className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
            <Tick x={PAD.l - 8} y={y(t) + 4}>
              {t}
            </Tick>
          </g>
        ))}
        <path d={`${holdD}V${y(0)}H${PAD.l}Z`} fill="var(--negative)" fillOpacity="0.12" />
        <path d={holdD} fill="none" stroke="var(--negative)" strokeWidth="1.5" />
        <path d={step("kairos")} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
        {xs.map((s, i) => (
          <Tick key={s} x={x(s)} y={H - 8} anchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>
            {span < 120 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`}
          </Tick>
        ))}
      </svg>
    </div>
  );
}

/** One thin bar per rebalance: seconds from the market move to the vault being back in band. */
export function RecoveryStrip({ values, median, label, H = 140 }: { values: number[]; median: number; label: string; H?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const PAD = { l: 34, r: 8, t: 12, b: 22 };
  const max = Math.ceil(Math.max(...values, median) + 0.5);
  const step = (W - PAD.l - PAD.r) / values.length;
  const bw = Math.max(1.5, step * 0.6);
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  return (
    <div ref={ref} className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full">
        {Array.from({ length: max + 1 }, (_, i) => i).map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : "2 4"} />
            <Tick x={PAD.l - 8} y={y(t) + 4}>
              {t} s
            </Tick>
          </g>
        ))}
        {values.map((v, i) => (
          <rect key={i} x={PAD.l + i * step + (step - bw) / 2} width={bw} y={y(v)} height={y(0) - y(v)} fill="var(--text-muted)">
            <title>
              rebalance #{i + 1}: {v.toFixed(1)} s
            </title>
          </rect>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(median)} y2={y(median)} stroke="var(--accent)" strokeWidth="1.5" />
        <Tick x={PAD.l} y={H - 6} anchor="start">
          rebalance #1
        </Tick>
        <Tick x={W - PAD.r} y={H - 6} anchor="end">
          #{values.length}
        </Tick>
      </svg>
    </div>
  );
}

const DAY = 86400;
const fmtDay = (t: number) => new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** The pool's price at each rebalance against the real Chainlink ETH/USD line: two prices for one asset. */
export function PriceChart({ cl, pool, label, H = 260 }: { cl: [number, number][]; pool: { t: number; p: number }[]; label: string; H?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const PAD = { l: 52, r: 10, t: 14, b: 28 };
  const t0 = Math.min(cl[0][0], pool[0].t), t1 = Math.max(cl[cl.length - 1][0], pool[pool.length - 1].t);
  const lo = 1000, hi = 3500;
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const line = cl.map(([t, p], i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(p).toFixed(1)}`).join("");
  const days = Array.from({ length: Math.floor((t1 - t0) / DAY / (W < 520 ? 6 : 3)) + 1 }, (_, i) => t0 + i * (W < 520 ? 6 : 3) * DAY);
  return (
    <div ref={ref} className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full">
        {[1000, 1500, 2000, 2500, 3000, 3500].map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === lo ? undefined : "2 4"} />
            <Tick x={PAD.l - 8} y={y(t) + 4}>
              ${t.toLocaleString("en-US")}
            </Tick>
          </g>
        ))}
        <path d={line} fill="none" stroke="var(--text)" strokeWidth="1.5" />
        {pool.map((p, i) => (
          <circle key={i} cx={x(p.t)} cy={y(p.p)} r="2.4" fill="var(--accent)" fillOpacity="0.8">
            <title>
              {fmtDay(p.t)}: pool price ${p.p.toLocaleString("en-US")}
            </title>
          </circle>
        ))}
        {days.map((t, i) => (
          <Tick key={t} x={x(t)} y={H - 8} anchor={i === 0 ? "start" : "middle"}>
            {fmtDay(t)}
          </Tick>
        ))}
      </svg>
    </div>
  );
}

/** Value vs hold (%), after gas, at each rebalance, valued at the pool price and at the Chainlink price. */
export function VsHoldChart({ series, label, H = 220 }: { series: { i: number; vsPool: number; vsCl: number }[]; label: string; H?: number }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const PAD = { l: 44, r: 10, t: 12, b: 28 };
  const n = series.length;
  const hi = Math.ceil(Math.max(...series.map((s) => Math.max(s.vsPool, s.vsCl))) / 10) * 10;
  const lo = Math.min(0, Math.floor(Math.min(...series.map((s) => Math.min(s.vsPool, s.vsCl))) / 10) * 10);
  const x = (i: number) => PAD.l + ((i - 1) / Math.max(1, n - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const path = (k: "vsPool" | "vsCl") => series.map((s, i) => `${i ? "L" : "M"}${x(s.i).toFixed(1)} ${y(s[k]).toFixed(1)}`).join("");
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 10) ticks.push(v);
  return (
    <div ref={ref} className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--text-faint)" : "var(--line)"} strokeDasharray={t === 0 ? undefined : "2 4"} />
            <Tick x={PAD.l - 8} y={y(t) + 4}>
              {t > 0 ? "+" : ""}
              {t}%
            </Tick>
          </g>
        ))}
        <path d={path("vsCl")} fill="none" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="5 3" />
        <path d={path("vsPool")} fill="none" stroke="var(--accent)" strokeWidth="2" />
        <Tick x={PAD.l} y={H - 8} anchor="start">
          rebalance #1
        </Tick>
        <Tick x={W - PAD.r} y={H - 8} anchor="end">
          #{n}
        </Tick>
      </svg>
    </div>
  );
}
