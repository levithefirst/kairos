import { useEffect, useRef, useState, type MouseEvent } from "react";
import { explorer, REPO, doc } from "../lib/links";
import type { Deployments } from "../../shared/loops";
import { KMark } from "../ui/KMark";
import { ButtonLink, TextLink } from "../ui/Button";
import { CopyButton } from "../ui/CopyButton";
import { goTo } from "../motion/nav";
import { Container } from "../ui/layout";
import { getAddress } from "viem";
import { short } from "../lib/format";

/** Real sections on the page that the header can jump to. */
const NAV = [
  { href: "#band", label: "Band" },
  { href: "#latency", label: "Latency" },
  { href: "#how", label: "How it works" },
  { href: "/value/", label: "Value vs hold" },
  { href: "#mainnet", label: "Mainnet proof" },
  { href: "/mainnet/", label: "Mainnet" },
  { href: "https://kairosvault-docs.vercel.app", label: "Docs" },
];

/** Scroll the skew button into view and focus it (or its panel while the button is resting). */
export function jumpToSkew(e?: MouseEvent) {
  const btn = document.getElementById("skew") as HTMLButtonElement | null;
  const panel = document.getElementById("skew-panel");
  if (!btn && !panel) return;
  e?.preventDefault();
  // Works with Lenis on (desktop) and off; focus lands on the button, or on its panel while it rests.
  goTo((btn ?? panel)!, { center: true, focusEl: btn && !btn.disabled ? btn : panel });
  history.replaceState(null, "", "#skew");
}

/**
 * Fixed header. Transparent over the hero; after 40 px of scroll it takes the bg fill and a bottom hairline.
 * Hides on scroll down, shows on scroll up. Never hides while the judge drawer is open or while focus is inside it.
 */
export function Header({ onJudge, judgeOpen }: { onJudge: () => void; judgeOpen: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [focusInside, setFocusInside] = useState(false);

  // Publish the real header height as --header-h (judge drawer top, page offset).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--header-h", `${el.getBoundingClientRect().height}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        setScrolled(y > 40);
        const h = ref.current?.offsetHeight ?? 64;
        if (Math.abs(y - last) > 4) {
          setHidden(y > last && y > h);
          last = y;
        }
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  const isHidden = hidden && !judgeOpen && !focusInside;

  return (
    <header
      ref={ref}
      data-scrolled={scrolled}
      data-hidden={isHidden}
      className="site-header fixed inset-x-0 top-0 z-50"
      onFocus={() => setFocusInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusInside(false);
      }}
    >
      <Container className="flex h-16 items-center justify-between gap-3 md:h-[72px]">
        <a href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 text-text no-underline" aria-label="Kairos Vault, home">
          <KMark size={20} />
          <span className="font-display text-[19px] leading-none tracking-[-0.01em] min-[420px]:text-xl md:text-2xl">Kairos Vault</span>
        </a>
        <nav aria-label="Main" className="flex min-w-0 items-center gap-3 min-[420px]:gap-5 md:gap-8">
          <ul className="m-0 hidden list-none items-center gap-8 p-0 lg:flex">
            {NAV.map((n) => (
              <li key={n.href}>
                <TextLink variant="quiet" href={n.href} className="inline-flex min-h-11 items-center text-[15px]">
                  {n.label}
                </TextLink>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onJudge}
            aria-expanded={judgeOpen}
            aria-controls="judge-drawer"
            className="link link-quiet inline-flex min-h-11 shrink-0 items-center text-[15px]"
            aria-label="Judge guide"
          >
            <span className="hidden min-[420px]:inline">Judge guide</span>
            <span className="min-[420px]:hidden" aria-hidden="true">
              Guide
            </span>
          </button>
          <ButtonLink href="#skew" onClick={jumpToSkew} className="shrink-0 max-[419px]:px-3.5">
            Try a live loop
          </ButtonLink>
        </nav>
      </Container>
    </header>
  );
}


const MAINNET = {
  baseVault: "0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2",
  baseReactive: "0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6",
  arbVault: "0x1b0baa9c0dd74e973532fb64188d733892dafc0d",
  arbReactive: "0x1b0baa9c0dd74e973532fb64188d733892dafc0d",
} as const;

function MainnetRow({ name, addr, href, chainId }: { name: string; addr: string; href: string; chainId: number }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line">
      <dt className="min-w-0 truncate py-2 text-sm text-text-muted" title={name}>
        {name}
      </dt>
      <dd className="m-0 flex shrink-0 items-center">
        <a className="link link-inline num inline-flex min-h-11 items-center text-sm" href={href} target="_blank" rel="noreferrer" aria-label={`${name}: ${addr}`}>
          {short(addr, 6, 4)}
        </a>
        <CopyButton value={addr} name={name} />
        <a className="label inline-flex min-h-11 items-center pl-1 text-text-faint hover:text-text" href={`https://repo.sourcify.dev/${chainId}/${getAddress(addr)}`} target="_blank" rel="noreferrer" aria-label={`${name} source on Sourcify`}>
          Sourcify
        </a>
      </dd>
    </div>
  );
}

function MainnetContracts() {
  return (
    <>
      <h3 className="label mt-8 mb-0 font-normal text-text-faint">Mainnet · Base</h3>
      <dl className="m-0 mt-2 border-t border-line">
        <MainnetRow name="Vault" addr={MAINNET.baseVault} href={`https://basescan.org/address/${MAINNET.baseVault}`} chainId={8453} />
        <MainnetRow name="Reactive contract" addr={MAINNET.baseReactive} href={`https://reactscan.net/address/${MAINNET.baseReactive}`} chainId={1597} />
      </dl>
      <h3 className="label mt-6 mb-0 font-normal text-text-faint">Mainnet · Arbitrum</h3>
      <dl className="m-0 mt-2 border-t border-line">
        <MainnetRow name="Vault" addr={MAINNET.arbVault} href={`https://arbiscan.io/address/${MAINNET.arbVault}`} chainId={42161} />
        <MainnetRow name="Reactive contract" addr={MAINNET.arbReactive} href={`https://reactscan.net/address/${MAINNET.arbReactive}`} chainId={1597} />
      </dl>
    </>
  );
}

export function Footer({ d, baseBlock }: { d: Deployments | null; baseBlock?: number }) {
  const b = d?.baseSepolia;
  const [contractsOpen, setContractsOpen] = useState(false);
  const rows: [string, string | undefined, "base" | "lasna"][] = [
    ["KairosVault", b?.vault, "base"],
    ["KairosReactive", d?.lasna.reactive, "lasna"],
    ["KairosSkewer", b?.skewer, "base"],
    ["Uniswap V2 pair (kETH/kUSD)", b?.pair, "base"],
    ["Uniswap V2 factory", b?.factory, "base"],
    ["kETH", b?.kETH, "base"],
    ["kUSD", b?.kUSD, "base"],
  ];
  const cols: { h: string; links: { label: string; href: string; ext?: boolean }[] }[] = [
    {
      h: "This page",
      links: [
        { label: "The live loop", href: "#loop" },
        { label: "Band", href: "#band" },
        { label: "Latency", href: "#latency" },
        { label: "How it works", href: "#how" },
        { label: "Decisions", href: "#decisions" },
        { label: "Mainnet proof", href: "#mainnet" },
      ],
    },
    {
      h: "Read",
      links: [
        { label: "Try to break it", href: "/break-it/" },
        { label: "Source code", href: REPO, ext: true },
        { label: "Architecture", href: doc("docs/ARCHITECTURE.md"), ext: true },
        { label: "Value vs hold", href: "/value/" },
        { label: "Latency method", href: doc("docs/LATENCY.md"), ext: true },
        { label: "Judge guide", href: doc("docs/JUDGE-GUIDE.md"), ext: true },
        { label: "Self-audit", href: doc("docs/SELF-AUDIT.md"), ext: true },
        { label: "v3: the Chainlink-priced vault", href: "/v3/" },
        { label: "Pilot: the AI that proposes policies", href: "/pilot/" },
        { label: "Mainnet proof", href: "/#mainnet" },
        { label: "Mainnet: real WETH and USDC", href: "/mainnet/" },
        { label: "Docs", href: "https://kairosvault-docs.vercel.app", ext: true },
      ],
    },
  ];

  return (
    <footer className="overflow-hidden">
      <h2 className="sr-only">Kairos Vault</h2>
      <Container className="pt-12 md:pt-section-md">
        <div className="grid grid-cols-12 gap-x-gutter gap-y-8 md:gap-y-12">
          <div className="col-span-12 lg:col-span-4">
            <p className="m-0 max-w-[28ch] font-display text-h3 leading-snug">Chronos is clock time. Kairos is the right second.</p>
            {baseBlock !== undefined && (
              <p className="num mt-4 mb-0 flex items-center gap-2 text-sm text-text-muted md:mt-6" data-testid="footer-live">
                <span className="size-1.5 rounded-full bg-positive" aria-hidden="true" />
                <span title="Read from Base Sepolia every 5 s">Live · Base Sepolia block {baseBlock.toLocaleString("en-US")}</span>
              </p>
            )}
          </div>

          {cols.map((c) => (
            <nav key={c.h} aria-label={c.h} className={`col-span-6 lg:col-span-2 ${c.h === "This page" ? "max-md:hidden" : "max-md:col-span-12"}`}>
              <h3 className="label m-0 font-normal text-text-faint">{c.h}</h3>
              <ul className="m-0 mt-4 list-none p-0">
                {c.links.map((l) => (
                  <li key={l.label}>
                    <TextLink variant="quiet" href={l.href} external={l.ext} className="inline-flex min-h-11 items-center">
                      {l.label}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          {b && (
            <div className="col-span-12 lg:col-span-4" id="contracts">
              <h3 className="label m-0 hidden font-normal text-text-faint md:block">Contracts · verified on Sourcify</h3>
              <button
                type="button"
                aria-expanded={contractsOpen}
                aria-controls="footer-contracts"
                onClick={() => setContractsOpen((o) => !o)}
                className="acc-trigger inline-flex min-h-11 items-center gap-2 text-text md:hidden"
              >
                <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square">
                  <path d="M3.75 11.25H18.75" />
                  <path className="acc-bar" d="M11.25 3.75V18.75" />
                </svg>
                Contracts ({rows.filter((r) => r[1]).length})
              </button>
              <div id="footer-contracts" className={contractsOpen ? "" : "max-md:hidden"}>
              <dl className="m-0 mt-4 border-t border-line">
                {rows.map(([name, addr, chain]) =>
                  addr ? (
                    <div key={name} className="flex items-center justify-between gap-3 border-b border-line">
                      <dt className="min-w-0 truncate py-2 text-sm text-text-muted" title={name}>
                        {name}
                      </dt>
                      <dd className="m-0 flex shrink-0 items-center">
                        <a
                          className="link link-inline num inline-flex min-h-11 items-center text-sm"
                          href={chain === "base" ? explorer.baseAddr(addr) : explorer.lasnaAddr(addr)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${name} on ${chain === "base" ? "Basescan" : "Reactscan"}: ${addr}`}
                        >
                          {short(addr, 6, 4)}
                        </a>
                        <CopyButton value={addr} name={name} />
                        <a
                          className="label inline-flex min-h-11 items-center pl-1 text-text-faint hover:text-text"
                          href={explorer.sourcify(chain === "base" ? 84532 : 5318007, addr)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`${name} source on Sourcify`}
                        >
                          Sourcify
                        </a>
                      </dd>
                    </div>
                  ) : null,
                )}
              </dl>
              <p className="mt-4 mb-0 text-sm text-text-faint">
                KairosReactive and the Uniswap V2 factory share an address because the same account deployed both at the same
                nonce on two chains. The same thing happens on mainnet: the Arbitrum vault and its Reactive contract share the
                address 0x1b0b…fc0d because one deployer used nonce 2 on both chains. docs/MAINNET.md says it is a coincidence,
                and the two Sourcify entries show different contracts.
              </p>
              <MainnetContracts />
              </div>
            </div>
          )}
        </div>

        <p className="mt-10 mb-0 max-w-measure text-sm text-text-faint md:mt-16">
          Kairos has two kinds of deployment. The two vaults on Base and Arbitrum hold real WETH and USDC, a few dollars each, and have only been self-audited. Everything else on this site (the live demo, v3 and the Pilot) runs on Base Sepolia with demo tokens that have no value. This is not financial advice. Built for the Reactive Omni Buildathon, track Every Second Counts. MIT licence.
        </p>
      </Container>

      {/* Display wordmark, cropped by the bottom edge. Decorative: the sr-only heading above names the footer. */}
      <div className="footer-mark" aria-hidden="true">
        <Container>
          <span className="block whitespace-nowrap font-display text-display-xl">Kairos Vault</span>
        </Container>
      </div>
    </footer>
  );
}
