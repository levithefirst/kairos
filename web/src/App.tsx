import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Header, Footer } from "./components/Chrome";
import { Hero } from "./components/Hero";
import { ProofStrip } from "./components/ProofStrip";
import { BandView, StateChip, bandState } from "./components/BandView";
import { Card } from "./components/Card";
import { VaultDetails } from "./components/VaultCard";
import { HealthCard } from "./components/HealthCard";
import { LatencyTable } from "./components/LatencyTable";
import { HowItWorks } from "./components/HowItWorks";
import { Decisions } from "./components/Decisions";
import { JudgeDrawer } from "./components/JudgeDrawer";
import { useAppState, useLiveLoop, useNow, useRunsFile } from "./lib/hooks";
import type { LiveRun } from "./lib/types";
import { deployments } from "../shared/deployments.gen";
import { pct } from "./lib/format";

export default function App() {
  const { state, error, reload } = useAppState(5000);
  // Until /api/state answers (or fails), the hero shows a neutral skeleton instead of a recorded run.
  const loading = !state && !error;
  const runsFile = useRunsFile();
  const now = useNow(1000);
  const [judge, setJudge] = useState(false);
  const closeJudge = useCallback(() => setJudge(false), []);
  const [session, setSession] = useState<LiveRun[]>([]);
  const [pulseKey, setPulseKey] = useState(0);

  const s = state && state.ok ? state : null;
  const d = deployments;
  const ethIsToken0 = d?.baseSepolia.ethIsToken0 ?? true;

  // Chain clock offset so the cooldown countdown is right even if the device clock is off.
  const offset = useRef(0);
  useEffect(() => {
    if (s) offset.current = s.now - Date.now() / 1000;
  }, [s]);
  // The guest button waits 10 s longer than the skewer's on-chain cooldown (global 20 s cap in api/skew.ts).
  const cooldownLeft = s ? Math.max(0, Math.ceil(s.skewer.nextSkewAt + 10 - (now + offset.current))) : 0;

  const onDone = useCallback(
    (r: LiveRun) => {
      setSession((xs) => [r, ...xs].slice(0, 20));
      if (r.status?.callback?.kind === "rebalanced") setPulseKey((k) => k + 1);
      setTimeout(reload, 600);
    },
    [reload],
  );
  const live = useLiveLoop(onDone);

  // Hero: the live run if any; else the newest on-chain loop if it is unfinished (never hide a failed loop behind
  // an old success); else the latest completed on-chain loop; else the latest recorded run (labelled as such).
  const heroRun: LiveRun | null = useMemo(() => {
    if (live.run) return live.run;
    if (loading) return null;
    const newest = s?.loops[0];
    if (newest?.origin && !newest.done) return { id: newest.originTx, originTx: newest.originTx, source: "chain", ms: {}, status: newest };
    const last = s?.loops.find((l) => l.done && l.callback);
    if (last) return { id: last.originTx, originTx: last.originTx, source: "chain", ms: {}, status: last };
    const rec = runsFile?.runs?.length ? runsFile.runs[runsFile.runs.length - 1] : undefined;
    if (rec) return { id: rec.originTx, originTx: rec.originTx, source: "recorded", ms: {}, status: null, recorded: rec };
    return null;
  }, [live.run, s, runsFile, loading]);

  const target = s?.vault.policy.targetWeightBps ?? 5000;
  const band = s?.vault.policy.bandBps ?? 150;
  const wNow = s?.vault.weightBps ?? 5000;
  const toEth = (w: number) => (ethIsToken0 ? w : 10_000 - w);
  const rebalancing = !!(live.busy && live.run?.status?.react?.code === 9 && !live.run.status.callback);
  const chip = bandState(toEth(wNow), toEth(target), band, rebalancing);

  return (
    <div className="min-h-dvh">
      <a href="#loop" className="skip-link">
        Skip to the loop
      </a>
      <Header onJudge={() => setJudge((j) => !j)} judgeOpen={judge} />
      <main className="pt-[var(--header-h,64px)]">
        <Hero
          run={heroRun}
          busy={live.busy}
          message={live.message}
          cooldownLeft={cooldownLeft}
          guest={s?.guest}
          onSkew={live.start}
          onRetry={live.retry}
          recovery={s?.recovery}
          rebalanceCount={s?.vault.rebalanceCount}
          loading={loading}
          outOfBand={s ? Math.abs(s.vault.weightBps - s.vault.policy.targetWeightBps) > s.vault.policy.bandBps : false}
          skewerAddr={d?.baseSepolia.skewer}
          ethIsToken0={ethIsToken0}
          deployed={!!d}
        />
        <ProofStrip s={s} d={d} runs={runsFile} ethIsToken0={ethIsToken0} />

        <div className="mx-auto mt-section-sm grid max-w-5xl grid-cols-1 gap-4 px-4 [&>*]:min-w-0">
          {!d && (
            <Card title="Status">
              <p className="text-sm text-text-muted">
                Contracts are built and tested; the testnet deployment is waiting for faucet funds. This page fills in automatically once they are live.
              </p>
            </Card>
          )}
          {s && (
            <Card title="Band · kETH weight, last 5 min" id="band" right={<StateChip state={chip} />}>
              <p className="mb-2 text-sm">
                <span className="num text-2xl font-medium">{pct(toEth(wNow))}</span>
                <span className="ml-2 text-text-muted">
                  kETH now · target {pct(toEth(target))} ± {pct(band)}
                </span>
              </p>
              <p className="mb-2 text-xs text-text-muted" data-testid="policy-line">
                Target weight and drift band are set by the vault owner (bounded 10–90% and ±0.5–10 pp) and mirrored to
                the reactive contract on Lasna from the vault's own <code className="num">PolicyUpdated</code> event.
                {s.reactive.policy.targetWeightBps !== s.vault.policy.targetWeightBps || s.reactive.policy.bandBps !== s.vault.policy.bandBps
                  ? " Lasna is catching up with a policy change right now."
                  : " Both chains agree right now."}
              </p>
              {s.band ? (
                <BandView
                  points={s.band.points}
                  fromBlock={s.band.fromBlock}
                  toBlock={s.band.toBlock}
                  blockMs={s.band.blockMs}
                  weightNowBps={wNow}
                  targetBps={target}
                  bandBps={band}
                  ethIsToken0={ethIsToken0}
                  rebalancing={rebalancing}
                  pulseKey={pulseKey}
                />
              ) : (
                <p className="text-sm text-text-muted">Band history unavailable right now (log RPC busy).</p>
              )}
            </Card>
          )}
          {s && (
            <div className="grid gap-4 md:grid-cols-2">
              <VaultDetails s={s} ethIsToken0={ethIsToken0} now={s.now + (now + offset.current - s.now)} vault={d!.baseSepolia.vault} faucet={d?.baseSepolia.faucet} />
              <HealthCard s={s} now={now + offset.current} />
            </div>
          )}
          <LatencyTable session={session} file={runsFile} />
          <HowItWorks />
          <Decisions reactive={d?.lasna.reactive} loops={s?.loops ?? []} />
        </div>
      </main>
      <Footer d={d} baseBlock={s?.baseBlock} />
      <JudgeDrawer open={judge} onClose={closeJudge} d={d} loop={s?.loops.find((l) => l.callback)} recorded={runsFile?.runs.find((r) => r.run === 7)} />
    </div>
  );
}
