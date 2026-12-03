import { Container, Grid } from "../ui/layout";
import { Label } from "../ui/Label";
import { Accordion, type AccordionItem } from "../ui/Accordion";

/**
 * Six questions (the sixth is the former "What Kairos is not" note, same words), answered only from the README, the contracts and this site's own copy:
 * guest relayer (README Security notes), undelivered callbacks (hero copy, api/retry.ts), why Lasna (README
 * "What Kairos is not"), timing methods (latency notes), testnet only (README Security notes / Limitations).
 */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "Do I need a wallet to try it?",
    a: "Not for the demo. The button sends a real swap from a throwaway account that pays the testnet gas. To deposit or withdraw you need your own wallet on the right network, and you do that through the block explorer's Write Contract tab.",
  },
  {
    q: "What happens if a callback never arrives?",
    a: "Nothing bad. The vault does nothing and no funds move. The request times out after 20 seconds, so the next pool update asks again. While the vault is out of band, \"Retry the callback\" re-emits the pool's Sync event without moving the price.",
  },
  {
    q: "Why does a swap on Base need another chain?",
    a: "The Reactive Network runs the decision logic, so no server of ours has to stay online and no key has to sit on one. On the demo, both the swap and the vault are on Base Sepolia and the Reactive side is Lasna. On mainnet, the vaults are on Base and Arbitrum and the Reactive contracts are on Reactive mainnet (chain 1597).",
  },
  {
    q: "Why do the timings on this page differ?",
    a: "Your own loops are timed by your browser through public RPCs. The recorded batch was timed by a script polling every 50 ms. The on-chain figure counts Base Sepolia blocks (200 ms each) from the price move to the swap.",
  },
  {
    q: "Is Kairos a stop-loss or a bridge?",
    a: "Neither. It has no one-shot exit and no price trigger you set. It is a continuous, two-sided rebalancer that returns to the same target mix every time, and it does not move tokens between chains.",
  },
  {
    q: "Can I use it with real money?",
    a: "Yes, in a small way and at your own risk. The mainnet vaults on Base and Arbitrum hold real WETH and USDC, and docs/MAINNET.md has the addresses and the first rebalance. They hold only a few dollars each and have no third-party audit. They also trade at the pool's own price, so we would want an oracle check and a timelock on the owner before recommending anything larger. v3 and the Pilot, which include those safeguards, are still testnet only.",
  },
  {
    q: "What is the oracle in v3?",
    a: "An oracle is a feed that publishes a price from outside the chain. v3 uses Chainlink's ETH/USD feed on Base Sepolia, so the vault values itself at a price that a single pool trade cannot easily move. The Reactive contract watches the feed and triggers the vault when a new price pushes it out of its band.",
  },
  {
    q: "Where does the AI come in?",
    a: "That is the Pilot. A language model proposes a new band and target at each Chainlink update, signs the proposal, and sends it in. The contract checks the signature and hard limits, caps the result against its own small on-chain model, and gives the owner a window to veto. See /pilot/.",
  },
]


/** FAQPage structured data, built from the same array as the visible FAQ, so it matches word for word. */
const FAQ_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
}).replace(/</g, "\\u003c");

export function Faq() {
  const items: AccordionItem[] = FAQ.map((f) => ({ q: f.q, a: <p className="m-0">{f.a}</p> }));
  return (
    <section id="faq" aria-labelledby="faq-h" className="pt-section-sm md:pt-section-md lg:pt-section-lg">
      <Container>
        <Grid className="gap-y-6">
          <div className="col-span-12 lg:col-span-4">
            <Label>{FAQ.length} questions</Label>
            <h2 id="faq-h" className="mt-4 mb-0 font-display text-h2" data-reveal="heading">
              Questions people ask
            </h2>
          </div>
          <div className="col-span-12 lg:col-span-8">
            <Accordion items={items} />
          </div>
        </Grid>
      </Container>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: FAQ_LD }} />
    </section>
  );
}
