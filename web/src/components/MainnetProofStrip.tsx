import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { ButtonLink, TextLink } from "../ui/Button";
import { Stat } from "../ui/Stat";
import { doc } from "../lib/links";
import { short } from "../lib/format";

/**
 * Home lead: the real-money result. Figures from docs/MAINNET.md "First live loop" and docs/data/mainnet-loops.json
 * (Base loop: weightBefore 5007 bps, weightAfter 5000 bps, originToCallbackSec 1, callback tx below).
 * docs/data/mainnet-loops.json records no Arbitrum rebalance, so none is claimed.
 */
const BASE = "https://basescan.org";
const ARB = "https://arbiscan.io";
const REACT = "https://reactscan.net";
const VAULT_BASE = "0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2";
const REACTIVE_BASE = "0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6";
const VAULT_ARB = "0x1b0baa9c0dd74e973532fb64188d733892dafc0d";
const REACTIVE_ARB = "0x1b0baa9c0dd74e973532fb64188d733892dafc0d";
const FIRST_TX = "0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5";

const Addr = ({ href, addr, n = 6 }: { href: string; addr: string; n?: number }) => (
  <a className="link link-inline num" href={href} target="_blank" rel="noreferrer">
    {short(addr, n, 4)}
  </a>
);

/** The weight line from the proof: 50.07% after the pool moved, back to 50.00% one second later. */
function WeightTrace() {
  return (
    <svg viewBox="0 0 520 200" className="h-auto w-full" role="img" aria-label="The vault's ETH weight on Base: 50.07% after the pool moved, back to 50.00% one second later.">
      <text x="0" y="22" fontFamily="var(--font-mono)" fontSize="12" letterSpacing="1" fill="var(--text-faint)">
        VAULT ETH WEIGHT · BASE
      </text>
      <line x1="0" y1="150" x2="520" y2="150" stroke="var(--line)" />
      {Array.from({ length: 53 }, (_, i) => (
        <line key={i} x1={i * 10} x2={i * 10} y1={166} y2={i % 5 === 0 ? 182 : 174} stroke="var(--text-faint)" strokeOpacity="0.5" />
      ))}
      <path d="M0 150 H250 V92 H330 V150 H520" fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
      <line x1="330" x2="330" y1="40" y2="182" stroke="var(--accent)" strokeWidth="1.5" />
      <circle cx="330" cy="150" r="6" fill="var(--accent)" />
      <text x="258" y="84" fontFamily="var(--font-mono)" fontSize="15" fill="var(--text)">
        50.07%
      </text>
      <text x="344" y="140" fontFamily="var(--font-mono)" fontSize="15" fill="var(--accent)">
        50.00%
      </text>
      <text x="250" y="198" fontFamily="var(--font-mono)" fontSize="12" fill="var(--text-muted)">
        1 s
      </text>
    </svg>
  );
}

export function MainnetProofStrip() {
  return (
    <section id="mainnet" aria-labelledby="mainnet-h">
      <Container className="pt-12 pb-section-sm md:pt-section-sm lg:pt-24">
        <Grid className="gap-y-10 md:gap-y-12">
          <div className="col-span-12 md:col-span-7">
            <Label>Live on Base and Arbitrum · real WETH and USDC</Label>
            <h1 id="mainnet-h" className="mt-5 mb-0 max-w-[16ch] font-display text-h1">
              A real vault, rebalanced in one second, with no bot.
            </h1>
            <p className="mt-6 mb-0 max-w-measure text-body-l text-text-muted">
              Kairos keeps a vault at the mix of ETH and USDC you chose, and nobody has to run a server to do it. On Base mainnet, with real WETH and
              USDC, the pool pushed the vault to 50.07% ETH and a Reactive contract had it back at exactly 50.00% one second later. You can open every
              transaction on the block explorer and check that for yourself.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <ButtonLink href="/mainnet/" size="lg" icon="arrow-right">
                See the mainnet proof
              </ButtonLink>
              <TextLink href={`${BASE}/tx/${FIRST_TX}`} external>
                Open the rebalance on Basescan
              </TextLink>
            </div>
            <p className="mt-6 mb-0 flex flex-wrap gap-x-6 gap-y-1 text-[15px]">
              <TextLink href="/v3/">v3: the Chainlink-priced vault</TextLink>
              <TextLink href="/pilot/">Pilot: the AI that proposes policies</TextLink>
              <TextLink href="#loop-demo">Try the testnet demo below</TextLink>
            </p>
          </div>
          <div className="col-span-12 md:col-span-5 md:self-center">
            <div className="rounded-card border border-line bg-surface p-5 md:p-6">
              <WeightTrace />
            </div>
          </div>
        </Grid>

        <dl className="m-0 mt-10 grid grid-cols-2 gap-x-gutter gap-y-8 border-t border-line pt-8 md:grid-cols-4">
          <Stat size="lg-fluid" label="Base weight, before → after" value="50.07 → 50.00" unit="%" />
          <Stat size="lg-fluid" label="Pool update to rebalance" value="1" unit="s" />
          <Stat size="lg-fluid" label="Keepers involved" value="0" />
          <Stat size="lg-fluid" label="In each vault" value="≈ $4" />
        </dl>

        <dl className="m-0 mt-10 grid gap-5 border-t border-line pt-8 text-[15px] md:grid-cols-2 md:gap-x-gutter">
          <div>
            <dt className="label text-text-faint">Base</dt>
            <dd className="m-0 mt-1 text-text-muted">
              Base vault <Addr href={`${BASE}/address/${VAULT_BASE}`} addr={VAULT_BASE} /> · driven by the Reactive contract{" "}
              <Addr href={`${REACT}/address/${REACTIVE_BASE}`} addr={REACTIVE_BASE} />
            </dd>
          </div>
          <div>
            <dt className="label text-text-faint">Arbitrum</dt>
            <dd className="m-0 mt-1 text-text-muted">
              Arbitrum vault <Addr href={`${ARB}/address/${VAULT_ARB}`} addr={VAULT_ARB} /> · driven by its own Reactive contract, which happens to
              have the same address <Addr href={`${REACT}/address/${REACTIVE_ARB}`} addr={REACTIVE_ARB} />. It is deployed and verified, and the
              repo has not recorded a rebalance on it yet.
            </dd>
          </div>
          <div>
            <dt className="label text-text-faint">The first rebalance</dt>
            <dd className="m-0 mt-1 text-text-muted">
              Transaction <Addr href={`${BASE}/tx/${FIRST_TX}`} addr={FIRST_TX} n={10} /> landed 1 second after the pool update, and no keeper was
              involved.
            </dd>
          </div>
          <div>
            <dt className="label text-text-faint">What went wrong first</dt>
            <dd className="m-0 mt-1 text-text-muted">
              Our very first request ran out of gas, because the Reactive proxy uses about 80k of the 400k gas limit before it reaches the vault. We
              raised the limit to 700,000 and the next out-of-band move rebalanced cleanly. Both transactions are linked in{" "}
              <TextLink href={doc("docs/MAINNET.md")} external>
                docs/MAINNET.md
              </TextLink>
              .
            </dd>
          </div>
        </dl>
      </Container>
    </section>
  );
}
