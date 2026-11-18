import { explorer } from "../lib/links";
import type { Deployments } from "../../shared/loops";
import { REPO } from "../lib/links";

export function Header({ dark, onTheme, onJudge }: { dark: boolean; onTheme: () => void; onJudge: () => void }) {
  return (
    <header className="sticky top-0 z-20 border-b border-border-subtle bg-bg">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <a href="/" className="flex items-center gap-2 text-[1.05rem] font-semibold tracking-tight no-underline" aria-label="Kairos home">
          <img src="/brand/kairos-logo-small.jpg" alt="" width="28" height="28" className="size-7 rounded-sm" />
          kairos
        </a>
        <nav className="flex items-center gap-1 text-sm sm:gap-2">
          <button type="button" onClick={onJudge} className="px-2.5 py-1.5 text-text-2 hover:text-text sm:px-3">
            Judge guide
          </button>
          <span aria-hidden="true" className="h-3 w-px bg-border-subtle" />
          <button
            type="button"
            onClick={onTheme}
            className="px-2.5 py-1.5 text-text-2 hover:text-text sm:px-3"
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
    <footer className="mt-6 overflow-hidden border-t border-border-subtle sm:mt-10">
      <div className="pointer-events-none -mb-4 overflow-hidden px-2 sm:-mb-8" aria-hidden="true">
        <p className="footer-mark m-0 text-center">kairos</p>
      </div>
      <div className="mx-auto max-w-6xl px-4 py-6 text-sm text-text-2 sm:px-6">
        <p className="m-0 text-text">Testnet demo on Base Sepolia + Reactive Lasna. Demo tokens have no value. Not financial advice.</p>
        {b && (
          <dl className="mt-5 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {rows.map(([name, addr, chain]) =>
              addr ? (
                <div key={name} className="flex items-baseline justify-between gap-2 border-b border-border-subtle py-1">
                  <dt>{name}</dt>
                  <dd className="m-0 num text-xs">
                    <a className="underline" href={chain === "base" ? explorer.baseAddr(addr) : explorer.lasnaAddr(addr)} target="_blank" rel="noreferrer">
                      {addr.slice(0, 8)}…{addr.slice(-6)}
                    </a>{" "}
                    <a className="ml-1 rounded-sm border border-border-subtle px-1" href={explorer.sourcify(chain === "base" ? 84532 : 5318007, addr)} target="_blank" rel="noreferrer">
                      Sourcify
                    </a>
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        )}
        <p className="mt-5">
          <a className="underline" href={REPO} target="_blank" rel="noreferrer">
            Source
          </a>{" "}
          · Built for the Reactive Omni Buildathon, track Every Second Counts. MIT licence.
        </p>
      </div>
    </footer>
  );
}
