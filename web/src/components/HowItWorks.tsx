import { useEffect, useId, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { code, codeLabel } from "../lib/links";
import type { LINES } from "../../shared/lines.gen";
import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { Accordion } from "../ui/Accordion";

gsap.registerPlugin(ScrollTrigger, useGSAP);

type K = keyof typeof LINES;
const L = ({ k }: { k: K }) => (
  <a className="link link-inline num text-sm text-text-muted" href={code(k)} target="_blank" rel="noreferrer">
    {codeLabel(k)}
  </a>
);

/** The real flow, from the README and the contracts. Wording kept from the previous version of this section. */
const STEPS: { t: string; d: string; refs: K[] }[] = [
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

type Geo = {
  vb: string;
  h: number;
  title: number;
  small: number;
  pair: [number, number, number];
  reactive: [number, number, number];
  vault: [number, number, number];
  sync: string;
  syncLabel: [number, number];
  gates: [number, number];
  callback: string;
  callbackLabel: [number, number, "start" | "end"];
  swap: string;
  swapLabel: [number, number];
  chains?: boolean;
  sub: [string, string, string];
};

/** Wide: side by side by chain (tablet and desktop). Tall: stacked for phones, so mono text renders at 11 px or more. */
const WIDE: Geo = {
  vb: "0 0 440 340",
  h: 56,
  title: 14,
  small: 12,
  pair: [0, 40, 186],
  reactive: [254, 142, 186],
  vault: [0, 244, 186],
  sync: "M186 68 H300 V142",
  syncLabel: [196, 60],
  gates: [262, 218],
  callback: "M254 184 H236 V272 H186",
  callbackLabel: [244, 262, "start"],
  swap: "M60 244 V96",
  swapLabel: [70, 176],
  chains: true,
  sub: ["KETH / KUSD", "REACT() + POLICY", "REBALANCE()"],
};
const TALL: Geo = {
  vb: "0 0 300 362",
  h: 62,
  title: 15,
  small: 13,
  pair: [0, 0, 220],
  reactive: [80, 150, 220],
  vault: [0, 300, 220],
  sync: "M180 62 V150",
  syncLabel: [188, 112],
  gates: [120, 236],
  callback: "M100 212 V300",
  callbackLabel: [92, 264, "end"],
  swap: "M24 300 V62",
  swapLabel: [34, 112],
  sub: ["KETH/KUSD · BASE", "REACT() · LASNA", "REBALANCE() · BASE"],
};

/**
 * The loop as a line diagram. `active` (0..3) lights the leg of the current step in amber; -1 shows the whole
 * loop neutral. Labels are mono, everything else is hairlines.
 */
function LoopDiagram({ active, tall = false, className = "" }: { active: number; tall?: boolean; className?: string }) {
  const g = tall ? TALL : WIDE;
  const arrow = `hiw-arrow-${useId().replace(/:/g, "")}`;
  const on = (i: number) => active === i;
  const stroke = (i: number) => (on(i) ? "var(--accent)" : "var(--text-faint)");
  const lbl = (i: number) => (on(i) ? "var(--accent)" : "var(--text-faint)");
  const box = (i: number[]) => (i.some(on) ? "var(--text)" : "var(--line)");
  const txt = (i: number[]) => (i.some(on) ? "var(--text)" : "var(--text-muted)");
  const mono = { fontFamily: "var(--font-mono)", fontSize: g.small };
  const Node = ({ at, title, sub, lit }: { at: [number, number, number]; title: string; sub: string; lit: number[] }) => (
    <g>
      <rect x={at[0]} y={at[1]} width={at[2]} height={g.h} rx={2} fill="var(--surface)" stroke={box(lit)} />
      <text x={at[0] + 14} y={at[1] + g.h * 0.43} fontSize={g.title} fill={txt(lit)} fontFamily="var(--font-sans)">
        {title}
      </text>
      <text x={at[0] + 14} y={at[1] + g.h * 0.75} {...mono} fill="var(--text-faint)" letterSpacing="0.06em">
        {sub}
      </text>
    </g>
  );
  const [vbW, vbH] = g.vb.split(" ").slice(2).map(Number);
  return (
    <svg
      viewBox={g.vb}
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label="The loop: a swap on the Uniswap V2 pair emits Sync, KairosReactive on Lasna decides, a callback reaches KairosVault on Base Sepolia, and the vault swaps on the pair."
    >
      <defs>
        <marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M1 1L7 4L1 7" fill="none" stroke="context-stroke" strokeWidth="1.25" />
        </marker>
      </defs>
      {g.chains && (
        <>
          <text x="0" y="14" {...mono} fill="var(--text-faint)" letterSpacing="0.08em">BASE SEPOLIA</text>
          <text x={vbW} y="14" textAnchor="end" {...mono} fill="var(--text-faint)" letterSpacing="0.08em">REACTIVE LASNA</text>
          <line x1={vbW / 2} x2={vbW / 2} y1="0" y2={vbH} stroke="var(--line)" strokeDasharray="2 4" />
        </>
      )}
      <Node at={g.pair} title="Uniswap V2 pair" sub={g.sub[0]} lit={[0, 3]} />
      <Node at={g.reactive} title="KairosReactive" sub={g.sub[1]} lit={[1, 2]} />
      <Node at={g.vault} title="KairosVault" sub={g.sub[2]} lit={[2, 3]} />

      {/* 1: Sync from the pair to Lasna */}
      <path d={g.sync} fill="none" stroke={stroke(0)} strokeWidth={on(0) ? 1.75 : 1} markerEnd={`url(#${arrow})`} />
      <text x={g.syncLabel[0]} y={g.syncLabel[1]} {...mono} fill={lbl(0)}>Sync</text>
      {/* 2: the decision happens inside react(): the box itself lights up, the gates are listed under it */}
      {on(1) && <rect x={g.reactive[0]} y={g.reactive[1]} width={g.reactive[2]} height={g.h} rx={2} fill="none" stroke="var(--accent)" strokeWidth={1.75} />}
      {["band · pending", "cooldown · dust"].map((t, i) => (
        <text key={t} x={g.gates[0]} y={g.gates[1] + i * (g.small + 4)} {...mono} fill={lbl(1)}>
          {t}
        </text>
      ))}
      {/* 3: callback to the vault */}
      <path d={g.callback} fill="none" stroke={stroke(2)} strokeWidth={on(2) ? 1.75 : 1} markerEnd={`url(#${arrow})`} />
      <text x={g.callbackLabel[0]} y={g.callbackLabel[1]} textAnchor={g.callbackLabel[2]} {...mono} fill={lbl(2)}>callback</text>
      {/* 4: the vault swaps on the pair */}
      <path d={g.swap} fill="none" stroke={stroke(3)} strokeWidth={on(3) ? 1.75 : 1} markerEnd={`url(#${arrow})`} />
      <text x={g.swapLabel[0]} y={g.swapLabel[1]} {...mono} fill={lbl(3)}>pair.swap()</text>
    </svg>
  );
}

/**
 * How it works. Desktop with motion allowed: the section pins and the active step follows the scroll
 * (ScrollTrigger, scrub 0.6). Phones, reduced motion and the first paint: steps stacked, nothing pinned.
 */
export function HowItWorks() {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(-1);
  const [pinned, setPinned] = useState(false);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        setPinned(true);
        setActive(0);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: root.current,
            start: "top top",
            end: () => `+=${window.innerHeight * 2.4}`,
            pin: true,
            scrub: 0.6,
            onUpdate: (self) => setActive(Math.min(STEPS.length - 1, Math.floor(self.progress * STEPS.length))),
          },
        });
        tl.fromTo(".hiw-progress", { scaleY: 0 }, { scaleY: 1, ease: "none" });
        return () => {
          setPinned(false);
          setActive(-1);
        };
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  // Live data loads after first paint and changes the page height above this section: re-measure the trigger.
  useEffect(() => {
    let last = document.body.scrollHeight;
    let t = 0;
    const ro = new ResizeObserver(() => {
      const h = document.body.scrollHeight;
      if (Math.abs(h - last) < 2) return;
      last = h;
      clearTimeout(t);
      t = window.setTimeout(() => ScrollTrigger.refresh(), 150);
    });
    ro.observe(document.body);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, []);

  const shown = pinned ? active : -1;
  return (
    <section ref={root} id="how" aria-labelledby="how-h" className="pt-section-sm md:pt-section-md lg:flex lg:min-h-dvh lg:flex-col lg:justify-center lg:pt-[var(--header-h,72px)]">
      <Container>
        <Grid className="gap-y-8 lg:gap-y-10">
          <div className="col-span-12 lg:col-span-6 lg:row-start-1">
            <Label>How it works · {STEPS.length} steps, one loop</Label>
            <h2 id="how-h" className="mt-4 mb-0 font-display text-h2">
              From a market move to a swap.
            </h2>
          </div>

          {/* Diagram: first on phones, right column on desktop */}
          <div className="col-span-12 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-center">
            <div className="rounded-card border border-line bg-surface p-5 md:p-8">
              <LoopDiagram active={shown} className="hidden md:block" />
              <LoopDiagram active={-1} tall className="block md:hidden" />
              <p className="label mt-4 mb-0 text-text-faint" aria-live="polite">
                {shown >= 0 ? `Step ${shown + 1}: ${STEPS[shown].t}` : "The whole loop"}
              </p>
            </div>
          </div>

          {/* Phones: the steps as an accordion, step 1 open */}
          <div className="col-span-12 md:hidden">
            <Accordion
              defaultOpen={[0]}
              items={STEPS.map((s, i) => ({
                q: (
                  <span className="flex items-baseline gap-3">
                    <span className="num text-sm text-text-faint">
                      {String(i + 1).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")}
                    </span>
                    <span className="text-h3">{s.t}</span>
                  </span>
                ),
                a: (
                  <>
                    <p className="m-0">{s.d}</p>
                    <p className="mt-3 mb-0 flex flex-wrap gap-x-4 gap-y-1">
                      {s.refs.map((k) => (
                        <L key={k} k={k} />
                      ))}
                    </p>
                  </>
                ),
              }))}
            />
          </div>

          {/* Tablet and desktop: the steps as a list (pinned and stepped on desktop) */}
          <div className="col-span-12 hidden md:block lg:col-span-6 lg:row-start-2">
            <ol className="relative m-0 list-none p-0 lg:pl-8">
              <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 hidden w-px bg-line lg:block">
                <span className="hiw-progress absolute inset-0 block origin-top scale-y-0 bg-accent" />
              </span>
              {STEPS.map((s, i) => {
                const dim = pinned && i !== active;
                return (
                  <li key={s.t} className="border-t border-line py-5 first:border-t-0 first:pt-0" aria-current={pinned && i === active ? "step" : undefined}>
                    <div className="flex items-baseline gap-4">
                      <span className={`num text-sm ${pinned && i === active ? "text-accent" : "text-text-faint"}`}>
                        {String(i + 1).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")}
                      </span>
                      <h3 className={`m-0 text-h3 font-medium transition-colors duration-300 ${dim ? "text-text-faint" : "text-text"}`}>{s.t}</h3>
                    </div>
                    <p className={`mt-3 mb-0 max-w-measure text-text-muted ${dim ? "sr-only" : ""}`}>{s.d}</p>
                    <p className={`mt-3 mb-0 flex flex-wrap gap-x-4 gap-y-1 ${dim ? "sr-only" : ""}`}>
                      {s.refs.map((k) => (
                        <L key={k} k={k} />
                      ))}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        </Grid>
        <p className="mt-10 mb-0 max-w-3xl text-text-muted lg:mt-12">
          <strong className="font-medium text-text">What Kairos is not.</strong> Not a stop-loss or take-profit: there is no one-shot exit and no
          user price trigger. Not a bridge or mirror swap: origin and destination are both Base Sepolia, and Lasna is only the brain. It is
          two-sided and continuous, and it returns to the same target weight every time.
        </p>
      </Container>
    </section>
  );
}
