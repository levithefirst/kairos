import { useEffect, useRef } from "react";
import { explorer } from "../lib/links";
import type { Deployments } from "../../shared/loops";
import { REPO } from "../lib/links";

export function Header({ dark, onTheme, onJudge }: { dark: boolean; onTheme: () => void; onJudge: () => void }) {
  // Publish the real header height as --header-h so the judge drawer opens exactly below it.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--header-h", `${el.getBoundingClientRect().height}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header ref={ref} className="border-b border-border-subtle">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <a href="/" className="flex items-center gap-2 text-xl font-semibold tracking-tight no-underline" aria-label="Kairos home">
          <img src="/brand/kairos-logo-small.jpg" alt="" width="28" height="28" className="rounded" />
          kairos
        </a>
        <nav className="flex items-center gap-2 text-sm">
          <button type="button" onClick={onJudge} className="rounded-md border border-border px-3 py-1.5">
            Judge guide
          </button>
          <button
            type="button"
            onClick={onTheme}
            className="rounded-md border border-border px-3 py-1.5"
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? "Light" : "Dark"}
          </button>
        </nav>
      </div>
    </header>
  );
}

export function Footer({ d }: { d: Deployments | null }) {
  const b = d?.baseSepolia;
  const rows: [string, string | undefined, "base" | "lasna"][] = [
    ["KairosVault", b?.vault, "base"],
    ["KairosReactive", d?.lasna.reactive, "lasna"],
    ["KairosSkewer", b?.skewer, "base"],
    ["Uniswap V2 pair (kETH/kUSD)", b?.pair, "base"],
    ["Uniswap V2 factory", b?.factory, "base"],
    ["kETH", b?.kETH, "base"],
    ["kUSD", b?.kUSD, "base"],
  ];
  return (
    <footer className="mt-10 border-t border-border-subtle">
      <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-text-2">
        <p className="m-0 text-text">Testnet demo on Base Sepolia + Reactive Lasna. Demo tokens have no value. Not financial advice.</p>
        {b && (
          <dl className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {rows.map(([name, addr, chain]) =>
              addr ? (
                <div key={name} className="flex items-baseline justify-between gap-2">
                  <dt>{name}</dt>
                  <dd className="m-0 num text-xs">
                    <a className="underline" href={chain === "base" ? explorer.baseAddr(addr) : explorer.lasnaAddr(addr)} target="_blank" rel="noreferrer">
                      {addr.slice(0, 8)}…{addr.slice(-6)}
                    </a>{" "}
                    <a className="ml-1 rounded border border-border-subtle px-1" href={explorer.sourcify(chain === "base" ? 84532 : 5318007, addr)} target="_blank" rel="noreferrer">
                      Sourcify
                    </a>
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        )}
        <p className="mt-4">
          <a className="underline" href={REPO} target="_blank" rel="noreferrer">
            Source
          </a>{" "}
          · Built for the Reactive Omni Buildathon, track Every Second Counts. MIT licence.
        </p>
      </div>
    </footer>
  );
}
