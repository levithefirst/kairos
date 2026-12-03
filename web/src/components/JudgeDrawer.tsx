import { useEffect, useRef } from "react";
import { code, doc, explorer } from "../lib/links";
import type { Deployments, LoopStatus } from "../../shared/loops";

type Triplet = { run: number; originTx: string; reactTx: string | null; callbackTx: string | null };

export function JudgeDrawer({
  open,
  onClose,
  d,
  loop,
  recorded,
}: {
  open: boolean;
  onClose: () => void;
  d: Deployments | null;
  loop?: LoopStatus;
  /** Verified recorded triplet shown when no completed loop is in the recent on-chain window. */
  recorded?: Triplet;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // Non-modal and below the header, so the header (theme toggle, judge button) stays usable while it is open.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      // Remember where focus came from (the header button), so closing can hand it back.
      returnTo.current = document.activeElement as HTMLElement | null;
      el.show();
    }
    if (!open && el.open) {
      el.close();
      // A non-modal dialog does not restore focus on close: send it back to the control that opened it.
      if (el.contains(document.activeElement) || document.activeElement === document.body) returnTo.current?.focus();
    }
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const origin = loop?.origin?.tx ?? recorded?.originTx;
  const react = loop?.react?.tx ?? recorded?.reactTx ?? undefined;
  const callback = loop?.callback?.tx ?? recorded?.callbackTx ?? undefined;
  const loopLabel = loop?.callback ? "Latest loop" : recorded ? `Recorded loop #${recorded.run} (verified)` : "Latest loop";
  const A = ({ href, children }: { href?: string; children: React.ReactNode }) =>
    href ? (
      <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span className="text-text-muted">{children}</span>
    );
  const b = d?.baseSepolia;
  const items: { c: string; ev: React.ReactNode[] }[] = [
    {
      c: "Execution (hard gate)",
      ev: [
        <>Live loop above: three linked hashes per run, one click.</>,
        <>
          {loopLabel}: <A href={origin ? explorer.baseTx(origin) : undefined}>1 origin</A> · <A href={react ? explorer.lasnaTx(react) : undefined}>2 react (PolicyDecision + RebalanceRequested)</A> ·{" "}
          <A href={callback ? explorer.baseTx(callback) : undefined}>3 callback (pair Swap + vault Rebalanced)</A>
        </>,
        <>
          50 recorded live runs, every hash: <A href={doc("docs/data/bench-runs.csv")}>bench-runs.csv</A> · method: <A href={doc("docs/LATENCY.md")}>LATENCY.md</A>
        </>,
        <>
          Sourcify: <A href={b ? explorer.sourcify(84532, b.vault) : undefined}>KairosVault</A> · <A href={d ? explorer.sourcify(5318007, d.lasna.reactive) : undefined}>KairosReactive</A> ·{" "}
          <A href={b ? explorer.sourcify(84532, b.skewer) : undefined}>KairosSkewer</A>
        </>,
      ],
    },
    {
      c: "Integration",
      ev: [
        <>
          Subscriptions in the constructor: <A href={code("subscribe")}>Sync + Holdings + Skipped</A>
        </>,
        <>
          The policy is in <A href={code("react")}>react()</A> → <A href={code("policy")}>band, pending, cooldown, dust</A>, each decision emitted on Lasna
        </>,
        <>
          <A href={code("requestCallback")}>requestCallbackV_1_0</A> with <A href={code("payloadAddress0")}>address(0) first arg</A>
        </>,
        <>
          Vault checks the proxy <em>and</em> the injected sender: <A href={code("vaultAuth")}>onlyServiceProvider + onlyCallbackSender</A> (immutable, precomputed)
        </>,
        <>
          The callback moves funds: <A href={code("vaultSwap")}>pair.swap</A>, tested in <A href={code("realFillTest")}>real-fill test</A>
        </>,
        <>
          Timestamps, never block counts: <A href={code("vaultCooldown")}>vault</A> · <A href={code("cooldownGate")}>reactive</A> · <A href={code("skewCooldown")}>skewer</A>
        </>,
      ],
    },
    {
      c: "Usefulness",
      ev: [
        <>It removes the keeper bot, or the person watching a dashboard, from rebalancing. It works in both directions, it never stops, and it always returns to the target weight, which suits LP vaults, DAO treasuries and index baskets.</>,
        <>Mainnet: two vaults with real WETH and USDC, first rebalance in 1 s (<A href={doc("docs/MAINNET.md")}>docs/MAINNET.md</A>)</>,
        <>v3: Chainlink-priced vault (<A href="/v3/">/v3/</A>)</>,
        <>Pilot: AI policy with on-chain guardrails (<A href="/pilot/">/pilot/</A>)</>,
      ],
    },
    {
      c: "Craft",
      ev: [
        <>
          <A href={doc("README.md")}>README</A> · <A href={doc("docs/ARCHITECTURE.md")}>ARCHITECTURE</A> · <A href={doc("docs/SELF-AUDIT.md")}>SELF-AUDIT</A> · <A href={doc("docs/SDK-NOTES.md")}>SDK-NOTES</A>
        </>,
        <>
          258 passing tests: 200 Foundry and 58 unit, run on main today; 8 fork tests skipped because they need a live RPC (<A href={doc("docs/TESTS.md")}>docs/TESTS.md</A>). CI runs forge test, the web build and a secret scan.
        </>,
      ],
    },
  ];
  return (
    <dialog
      ref={ref}
      id="judge-drawer"
      onClose={onClose}
      className="fixed top-[var(--header-h,59px)] right-0 left-auto z-40 m-0 h-[calc(100dvh-var(--header-h,59px))] max-h-none w-full max-w-md border-l border-t border-line bg-surface p-0 text-text"
      aria-labelledby="judge-h"
    >
      <div className="flex h-full flex-col overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <h2 id="judge-h" className="m-0 text-lg font-medium">Judge guide</h2>
          <button type="button" onClick={onClose} className="rounded border border-line px-2 py-1 text-sm" aria-label="Close judge guide">
            Close
          </button>
        </div>
        <p className="mt-2 text-sm text-text-muted">Each judging criterion, mapped to the exact piece of evidence. It is the same content as docs/JUDGE-GUIDE.md.</p>
        {items.map((it) => (
          <section key={it.c} className="mt-5">
            <h3 className="m-0 text-sm font-medium">{it.c}</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
              {it.ev.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  );
}
