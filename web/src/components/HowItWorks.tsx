import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { code, codeLabel } from "../lib/links";
import type { LINES } from "../../shared/lines.gen";
import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";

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

/**
 * The loop as a line diagram. `active` (0..3) lights the leg of the current step in amber; -1 shows the whole
 * loop neutral. Labels are mono, everything else is hairlines.
 */
function LoopDiagram({ active }: { active: number }) {
  const on = (i: number) => active === i;
  const stroke = (i: number) => (on(i) ? "var(--accent)" : "var(--text-faint)");
  const box = (i: number[]) => (i.some(on) ? "var(--text)" : "var(--line)");
  const txt = (i: number[]) => (i.some(on) ? "var(--text)" : "var(--text-muted)");
  const Node = ({ x, y, w, title, sub, lit }: { x: number; y: number; w: number; title: string; sub: string; lit: number[] }) => (
    <g>
      <rect x={x} y={y} width={w} height={56} rx={2} fill="var(--surface)" stroke={box(lit)} />
      <text x={x + 14} y={y + 24} fontSize="14" fill={txt(lit)} fontFamily="var(--font-sans)">
        {title}
      </text>
      <text x={x + 14} y={y + 42} fontSize="11" fill="var(--text-faint)" fontFamily="var(--font-mono)" letterSpacing="0.08em">
        {sub}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 440 340" className="block h-auto w-full" role="img" aria-label="The loop: a swap on the Uniswap V2 pair emits Sync, KairosReactive on Lasna decides, a callback reaches KairosVault on Base Sepolia, and the vault swaps on the pair.">
      <defs>
        <marker id="hiw-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M1 1L7 4L1 7" fill="none" stroke="context-stroke" strokeWidth="1.25" />
        </marker>
      </defs>
      {/* chain bands */}
      <text x="0" y="14" fontSize="11" fill="var(--text-faint)" fontFamily="var(--font-mono)" letterSpacing="0.08em">BASE SEPOLIA</text>
      <text x="440" y="14" textAnchor="end" fontSize="11" fill="var(--text-faint)" fontFamily="var(--font-mono)" letterSpacing="0.08em">REACTIVE LASNA</text>
      <line x1="220" x2="220" y1="0" y2="340" stroke="var(--line)" strokeDasharray="2 4" />

      <Node x={0} y={40} w={186} title="Uniswap V2 pair" sub="KETH / KUSD" lit={[0, 3]} />
      <Node x={254} y={142} w={186} title="KairosReactive" sub="REACT() + POLICY" lit={[1, 2]} />
      <Node x={0} y={244} w={186} title="KairosVault" sub="REBALANCE()" lit={[2, 3]} />

      {/* 1: Sync from the pair to Lasna */}
      <path d="M186 68 H300 V142" fill="none" stroke={stroke(0)} strokeWidth={on(0) ? 1.75 : 1} markerEnd="url(#hiw-arrow)" />
      <text x="196" y="60" fontSize="11" fill={on(0) ? "var(--accent)" : "var(--text-faint)"} fontFamily="var(--font-mono)">Sync</text>
      {/* 2: the decision happens inside react(): the box itself lights up, the gates are listed under it */}
      {on(1) && <rect x={254} y={142} width={186} height={56} rx={2} fill="none" stroke="var(--accent)" strokeWidth={1.75} />}
      {["band · pending", "cooldown · dust"].map((t, i) => (
        <text key={t} x="262" y={218 + i * 15} fontSize="11" fill={on(1) ? "var(--accent)" : "var(--text-faint)"} fontFamily="var(--font-mono)">
          {t}
        </text>
      ))}
      {/* 3: callback to the vault */}
      <path d="M254 184 H236 V272 H186" fill="none" stroke={stroke(2)} strokeWidth={on(2) ? 1.75 : 1} markerEnd="url(#hiw-arrow)" />
      <text x="244" y="262" textAnchor="start" fontSize="11" fill={on(2) ? "var(--accent)" : "var(--text-faint)"} fontFamily="var(--font-mono)">callback</text>
      {/* 4: the vault swaps on the pair */}
      <path d="M60 244 V96" fill="none" stroke={stroke(3)} strokeWidth={on(3) ? 1.75 : 1} markerEnd="url(#hiw-arrow)" />
      <text x="70" y="176" fontSize="11" fill={on(3) ? "var(--accent)" : "var(--text-faint)"} fontFamily="var(--font-mono)">pair.swap()</text>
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
        <Grid className="gap-y-10">
          <div className="col-span-12 lg:col-span-6">
            <Label>How it works · {STEPS.length} steps, one loop</Label>
            <h2 id="how-h" className="mt-4 mb-0 font-display text-h2">
              From a market move to a swap.
            </h2>
            <ol className="relative m-0 mt-10 list-none p-0 lg:pl-8">
              {/* scroll progress rule (desktop, pinned only) */}
              <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 hidden w-px bg-line lg:block">
                <span className="hiw-progress absolute inset-0 block origin-top scale-y-0 bg-accent" />
              </span>
              {STEPS.map((s, i) => {
                const dim = pinned && i !== active;
                return (
                  <li key={s.t} className={`border-t border-line py-5 transition-opacity duration-300 first:border-t-0 first:pt-0 ${dim ? "opacity-40" : ""}`} aria-current={pinned && i === active ? "step" : undefined}>
                    <div className="flex items-baseline gap-4">
                      <span className={`num text-sm ${pinned && i === active ? "text-accent" : "text-text-faint"}`}>
                        {String(i + 1).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")}
                      </span>
                      <h3 className="m-0 text-h3 font-medium">{s.t}</h3>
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
          <div className="col-span-12 lg:col-span-5 lg:col-start-8 lg:self-center">
            <div className="rounded-card border border-line bg-surface p-5 md:p-8">
              <LoopDiagram active={shown} />
              <p className="label mt-4 mb-0 text-text-faint" aria-live="polite">
                {shown >= 0 ? `Step ${shown + 1}: ${STEPS[shown].t}` : "The whole loop"}
              </p>
            </div>
          </div>
        </Grid>
        <p className="mt-12 mb-0 max-w-3xl text-text-muted">
          <strong className="font-medium text-text">What Kairos is not.</strong> Not a stop-loss or take-profit: there is no one-shot exit and no
          user price trigger. Not a bridge or mirror swap: origin and destination are both Base Sepolia, and Lasna is only the brain. It is
          two-sided and continuous, and it returns to the same target weight every time.
        </p>
      </Container>
    </section>
  );
}
