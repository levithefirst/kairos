import { useEffect, useState } from "react";
import { Container } from "../../src/ui/layout";
import { ButtonLink, TextLink } from "../../src/ui/Button";
import { KMark } from "../../src/ui/KMark";
import { Stat } from "../../src/ui/Stat";
import { doc } from "../../src/lib/links";
import { getAddress } from "viem";
import { short } from "../../src/lib/format";

/**
 * /mainnet/: the real-money vaults. Every figure and address is from docs/MAINNET.md,
 * docs/data/mainnet-loops.json (served as /mainnet.json) and docs/data/mainnet-state.*.json.
 * Copy is in /workspace/kairos-copy/COPY.md section 2.
 */
const BASE_SCAN = "https://basescan.org";
const ARB_SCAN = "https://arbiscan.io";
const REACT_SCAN = "https://reactscan.net";
const SOURCIFY = "https://repo.sourcify.dev";

const A = {
  baseVault: "0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2",
  baseReactive: "0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6",
  basePair: "0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C",
  arbVault: "0x1b0baa9c0dd74e973532fb64188d733892dafc0d",
  arbReactive: "0x1b0baa9c0dd74e973532fb64188d733892dafc0d",
  arbPair: "0xF64Dfe17C8b87F012FCf50FbDA1D62bfA148366a",
} as const;
const FIRST = {
  origin: "0xec38e234acdabe11dd8a41dfe72e1dd12dde3c6ceb69a9c3f3a64a5e1fe47b0b",
  reactive: "0x68d93faf4555f34d9254ce203b6101616fc3c70ca805ac28e470ada6f66cbd9d",
  callback: "0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5",
};
const FAIL = {
  reactive: "0x31087866fb695e923a36513203740f7c264d8df5144c2707dfcb44ac58a1aafe",
};

type Loop = { chain: string; originTx: string; callbackTx: string | null; outcome: string; originToCallbackSec: number | null; weightBeforeBps: number | null; weightAfterBps: number | null };
type Data = { loops: Record<string, Loop[]>; updatedAt: string };

function useData() {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    fetch("/mainnet.json")
      .then((r) => r.json())
      .then(setD)
      .catch(() => setD(null));
  }, []);
  return d;
}

const Ext = ({ href, children, className = "" }: { href: string; children: React.ReactNode; className?: string }) => (
  <TextLink href={href} external className={`num [overflow-wrap:anywhere] ${className}`}>
    {children}
  </TextLink>
);

function Header() {
  return (
    <header className="border-b border-line">
      <Container className="flex h-16 items-center justify-between gap-3 md:h-[72px]">
        <a href="/" className="flex min-h-11 shrink-0 items-center gap-2.5 text-text no-underline" aria-label="Kairos Vault, home">
          <KMark size={20} />
          <span className="font-display text-[19px] leading-none tracking-[-0.01em] min-[420px]:text-xl md:text-2xl">Kairos Vault</span>
        </a>
        <nav aria-label="Main" className="flex items-center gap-3 md:gap-8">
          <TextLink variant="quiet" href="/v3/" className="hidden min-h-11 items-center text-[15px] sm:inline-flex">
            v3
          </TextLink>
          <ButtonLink href="#first-loop" className="shrink-0 max-[419px]:px-3.5">
            The first rebalance
          </ButtonLink>
        </nav>
      </Container>
    </header>
  );
}

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="m-0 font-display text-h2">
      {children}
    </h2>
  );
}

const Row = ({ k, v }: { k: React.ReactNode; v: React.ReactNode }) => (
  <div className="grid gap-1 border-b border-line py-3 sm:grid-cols-12 sm:gap-x-4">
    <dt className="text-sm text-text-muted sm:col-span-4">{k}</dt>
    <dd className="m-0 sm:col-span-8">{v}</dd>
  </div>
);

export function Mainnet() {
  const data = useData();
  const arb = data?.loops?.arbitrum ?? [];
  const arbDone = arb.filter((l) => l.outcome === "rebalanced");
  return (
    <>
      <Header />
      <main id="main" className="overflow-x-clip">
        <Container className="pt-12 pb-10 md:pt-section-md">
          <p className="label m-0 text-text-faint">Kairos on mainnet · Base and Arbitrum · 3 Dec 2026</p>
          <h1 className="mt-4 mb-0 max-w-[18ch] font-display text-h1 leading-[1.05]">Kairos is running with real money on Base and Arbitrum.</h1>
          <p className="mt-6 mb-0 max-w-measure text-text-muted">
            On 3 December 2026 we deployed the same vault design you can try on testnet to Base and Arbitrum, and put in about $4 of real WETH and
            USDC on each. A Reactive contract on Reactive mainnet watches the Uniswap V2 pool on that chain and tells the vault when to rebalance.
            Nobody runs a bot. This page lists what is deployed, what happened first, and what it cost.
          </p>
          <dl className="m-0 mt-10 grid grid-cols-2 gap-x-gutter gap-y-8 md:grid-cols-4">
            <Stat size="lg-fluid" label="First rebalance, Base" value="1" unit="s" />
            <Stat size="lg-fluid" label="ETH weight, before → after" value="50.07 → 50.00" unit="%" />
            <Stat size="lg-fluid" label="In each vault" value="≈ $4" />
            <Stat size="lg-fluid" label="Keepers involved" value="0" />
          </dl>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="deployed-h">
          <H2 id="deployed-h">What is deployed</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            Each chain has a vault that holds the tokens and a Reactive contract that decides when to trade. Every contract is verified on Sourcify
            with an exact match.
          </p>
          <div className="mt-8 grid gap-10 lg:grid-cols-2">
            <section aria-labelledby="base-h">
              <h3 id="base-h" className="label m-0 font-normal text-text-faint">Base · chain 8453 · band 2 bps</h3>
              <dl className="m-0 mt-3 border-t border-line">
                <Row k="Vault" v={<><Ext href={`${BASE_SCAN}/address/${A.baseVault}`}>{short(A.baseVault, 8, 6)}</Ext> <TextLink variant="quiet" href={`${SOURCIFY}/8453/${getAddress(A.baseVault)}`} external>Sourcify</TextLink></>} />
                <Row k="Reactive contract (chain 1597)" v={<Ext href={`${REACT_SCAN}/address/${A.baseReactive}`}>{short(A.baseReactive, 8, 6)}</Ext>} />
                <Row k="WETH/USDC pair it watches and trades" v={<Ext href={`${BASE_SCAN}/address/${A.basePair}`}>{short(A.basePair, 8, 6)}</Ext>} />
              </dl>
            </section>
            <section aria-labelledby="arb-h">
              <h3 id="arb-h" className="label m-0 font-normal text-text-faint">Arbitrum · chain 42161 · band 8 bps</h3>
              <dl className="m-0 mt-3 border-t border-line">
                <Row k="Vault" v={<Ext href={`${ARB_SCAN}/address/${A.arbVault}`}>{short(A.arbVault, 8, 6)}</Ext>} />
                <Row k="Reactive contract (chain 1597)" v={<Ext href={`${REACT_SCAN}/address/${A.arbReactive}`}>{short(A.arbReactive, 8, 6)}</Ext>} />
                <Row k="WETH/USDC pair it watches and trades" v={<Ext href={`${ARB_SCAN}/address/${A.arbPair}`}>{short(A.arbPair, 8, 6)}</Ext>} />
              </dl>
            </section>
          </div>
          <p className="mt-6 mb-0 max-w-measure text-sm text-text-muted">
            The Arbitrum vault and its Reactive contract share one address. That is a coincidence: the same deployer account was at nonce 2 on both
            chains. The vault is on Arbitrum and the Reactive contract is on Reactive mainnet, and their two Sourcify pages show different contracts.
          </p>
          {arbDone.length === 0 && (
            <p className="mt-3 mb-0 max-w-measure text-sm text-text-muted" data-testid="arb-none">
              The recorder has not logged an Arbitrum rebalance yet, so this page does not claim one.
            </p>
          )}
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="policy-h">
          <H2 id="policy-h">The policy, in plain words</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            Both vaults aim for 50% WETH. The Base vault trades back when the mix drifts more than 2 basis points, which is about 0.08% of the ETH
            price. The Arbitrum pair is noisier, so its band is 8 basis points. A single trade is capped at 50% of the vault, slippage is capped at
            0.5%, and the vault waits 30 seconds between trades.
          </p>
          <p className="mt-4 mb-0 max-w-measure text-text-muted">
            We sized the Base band from 24 hours of real pool updates (254 per day), which gives roughly 30 to 45 natural rebalances a day. Arbitrum
            sees about 670 updates a day and should rebalance about 44 times a day.
          </p>
        </Container>

        <Container id="first-loop" className="border-t border-line py-10 md:py-16" aria-labelledby="first-h">
          <H2 id="first-h">The first loop on Base</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            The pool moved to 50.07% ETH, the Reactive contract decided to act, and the vault traded back to exactly 50.00% one second after the
            original update, with nobody running a keeper.
          </p>
          <dl className="m-0 mt-6 border-t border-line">
            <Row k="1. Pool update on Base" v={<Ext href={`${BASE_SCAN}/tx/${FIRST.origin}`}>{short(FIRST.origin, 10, 6)}</Ext>} />
            <Row k="2. Reactive decision" v={<Ext href={`${REACT_SCAN}/tx/${FIRST.reactive}`}>{short(FIRST.reactive, 10, 6)}</Ext>} />
            <Row k="3. Rebalance on Base" v={<Ext href={`${BASE_SCAN}/tx/${FIRST.callback}`}>{short(FIRST.callback, 10, 6)}</Ext>} />
          </dl>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="wrong-h">
          <H2 id="wrong-h">What went wrong first</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            The very first request was sent with a 400,000 gas limit and ran out of gas inside the USDC transfer, because the callback proxy spends
            about 80,000 gas before it reaches the vault. It cost 0.0000021 ETH. We raised the limit to 700,000, and the next out-of-band update
            rebalanced cleanly.{" "}
            <TextLink href={doc("docs/MAINNET.md")} external>
              The transactions are linked in MAINNET.md
            </TextLink>
            .
          </p>
          <p className="mt-3 mb-0 text-sm text-text-faint">
            Failed request on Reactive: <Ext href={`${REACT_SCAN}/tx/${FAIL.reactive}`}>{short(FAIL.reactive, 10, 6)}</Ext>
          </p>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="cost-h">
          <H2 id="cost-h">What it cost</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            All of this took about $9.18 of ETH out of the deployer&apos;s wallet. Of that, $7.98 is still inside the two vaults as WETH and USDC and
            $0.94 is callback reserve. Base gas for 13 transactions came to $0.034. Figures use ETH at about $1,571 and come from docs/MAINNET.md.
          </p>
        </Container>

        <Container className="border-t border-line py-10 md:py-16" aria-labelledby="not-h">
          <H2 id="not-h">What this does not claim</H2>
          <p className="mt-5 mb-0 max-w-measure text-text-muted">
            This is the v2 design, so it trades at the pool&apos;s own price and has no oracle check. It has been self-audited and fork-tested, but it
            has no third-party audit. v3 adds a Chainlink price check and is the version we would move to first.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <ButtonLink href={doc("docs/MAINNET.md")} target="_blank" rel="noreferrer">
              Read docs/MAINNET.md
            </ButtonLink>
            <TextLink href="/v3/">See v3</TextLink>
          </div>
        </Container>
      </main>
      <footer className="border-t border-line">
        <Container className="py-10">
          <p className="m-0 max-w-measure text-sm text-text-faint">
            These two vaults hold real WETH and USDC, a few dollars each, and have only been self-audited. Not financial advice.{" "}
            <TextLink variant="quiet" href="/">
              Back to Kairos Vault
            </TextLink>
          </p>
        </Container>
      </footer>
    </>
  );
}
