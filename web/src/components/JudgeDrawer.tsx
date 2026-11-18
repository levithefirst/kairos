import { useEffect, useRef } from "react";
import { code, doc, explorer } from "../lib/links";
import type { Deployments, LoopStatus } from "../../shared/loops";

export function JudgeDrawer({ open, onClose, d, loop }: { open: boolean; onClose: () => void; d: Deployments | null; loop?: LoopStatus }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  const A = ({ href, children }: { href?: string; children: React.ReactNode }) =>
    href ? (
      <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span className="text-text-2">{children} (after deploy)</span>
    );
  const b = d?.baseSepolia;
  const items: { c: string; ev: React.ReactNode[] }[] = [
    {
      c: "Execution (hard gate)",
      ev: [
        <>Live loop above: three linked hashes per run, one click.</>,
        <>
          Latest loop: <A href={loop?.origin ? explorer.baseTx(loop.origin.tx) : undefined}>① origin</A> · <A href={loop?.react ? explorer.lasnaTx(loop.react.tx) : undefined}>② react (PolicyDecision + RebalanceRequested)</A> ·{" "}
          <A href={loop?.callback ? explorer.baseTx(loop.callback.tx) : undefined}>③ callback (pair Swap + vault Rebalanced)</A>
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
        <>Removes the keeper bot or human from rebalancing. Two-sided, continuous, returns to a target weight. Fits LP vaults, DAO treasuries and index baskets.</>,
      ],
    },
    {
      c: "Craft",
      ev: [
        <>
          <A href={doc("README.md")}>README</A> · <A href={doc("docs/ARCHITECTURE.md")}>ARCHITECTURE</A> · <A href={doc("docs/SELF-AUDIT.md")}>SELF-AUDIT</A> · <A href={doc("docs/SDK-NOTES.md")}>SDK-NOTES</A>
        </>,
        <>
          Tests (feedback-loop ordering): <A href={code("feedbackTest")}>KairosLoop.t.sol</A>; CI runs forge test, web build and a secret scan.
        </>,
      ],
    },
  ];
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-md border-l border-border-subtle bg-bg p-0 text-text backdrop:bg-black/60"
      aria-labelledby="judge-h"
    >
      <div className="flex h-full flex-col overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <h2 id="judge-h" className="m-0 font-serif text-2xl italic tracking-tight">Judge guide</h2>
          <button type="button" onClick={onClose} className="rounded border border-border px-2 py-1 text-sm" aria-label="Close judge guide">
            Close
          </button>
        </div>
        <p className="mt-2 text-sm text-text-2">Each criterion, mapped to the exact evidence. Same content as docs/JUDGE-GUIDE.md.</p>
        {items.map((it) => (
          <section key={it.c} className="mt-5">
            <h3 className="m-0 font-serif text-lg italic">{it.c}</h3>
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
