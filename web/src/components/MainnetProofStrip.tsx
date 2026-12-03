import { Container } from "../ui/layout";
import { TextLink } from "../ui/Button";
import { doc } from "../lib/links";
import { short } from "../lib/format";

/** Home proof strip: the real-money vaults. Copy from COPY.md §1.2. Addresses from docs/MAINNET.md. */
const BASE = "https://basescan.org";
const ARB = "https://arbiscan.io";
const REACT = "https://reactscan.net";
const VAULT_BASE = "0xc624d8be3f5e237a0ca3eb431cdd85fae0011be2";
const REACTIVE_BASE = "0x64a62b3e357a39c4376615feeb7cb9c66c16ccb6";
const VAULT_ARB = "0x1b0baa9c0dd74e973532fb64188d733892dafc0d";
const REACTIVE_ARB = "0x1b0baa9c0dd74e973532fb64188d733892dafc0d";
const FIRST_TX = "0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5";

const Addr = ({ href, addr }: { href: string; addr: string }) => (
  <a className="link link-inline num" href={href} target="_blank" rel="noreferrer">
    {short(addr, 6, 4)}
  </a>
);

export function MainnetProofStrip() {
  return (
    <section id="mainnet" aria-labelledby="mainnet-h">
      <Container>
        <div className="border-y border-line py-8 md:py-10">
          <p className="label m-0 text-text-faint" id="mainnet-h">
            Live with real money · 3 Dec 2026
          </p>
          <p className="mt-4 mb-0 max-w-measure text-text-muted">
            On 3 December we put real WETH and USDC into two Kairos vaults, one on Base and one on Arbitrum. About $4 sits in each. Here is what
            happened first, and you can check every line on the explorers.
          </p>
          <dl className="m-0 mt-6 grid gap-4 border-t border-line pt-6 text-[15px]">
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
                Arbitrum vault <Addr href={`${ARB}/address/${VAULT_ARB}`} addr={VAULT_ARB} /> · driven by its own Reactive contract, which happens
                to have the same address <Addr href={`${REACT}/address/${REACTIVE_ARB}`} addr={REACTIVE_ARB} />
              </dd>
            </div>
            <div>
              <dt className="label text-text-faint">The first rebalance</dt>
              <dd className="m-0 mt-1 text-text-muted">
                The first rebalance on Base landed 1 second after the price moved, in transaction{" "}
                <Addr href={`${BASE}/tx/${FIRST_TX}`} addr={FIRST_TX} />. The vault went from 50.07% back to 50.00% ETH, and no keeper was
                involved.
              </dd>
            </div>
            <div>
              <dt className="label text-text-faint">What went wrong first</dt>
              <dd className="m-0 mt-1 text-text-muted">
                Our very first request ran out of gas, because the Reactive proxy uses about 80k of the 400k gas limit before it reaches the vault.
                We raised the limit to 700,000 and the next out-of-band move rebalanced cleanly. Both transactions are linked in{" "}
                <TextLink href={doc("docs/MAINNET.md")} external>
                  docs/MAINNET.md
                </TextLink>
                .
              </dd>
            </div>
          </dl>
          <p className="mt-6 mb-0">
            <TextLink href={doc("docs/MAINNET.md")} external>
              Read the mainnet notes
            </TextLink>
          </p>
        </div>
      </Container>
    </section>
  );
}
