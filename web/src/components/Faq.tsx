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
    a: "No. “Skew the pool” sends a real swap from a throwaway relayer that pays the testnet gas. To deposit or withdraw you need your own wallet on Base Sepolia, through Basescan's Write Contract tab.",
  },
  {
    q: "What happens if a callback never arrives?",
    a: "The vault does nothing and no funds move. The request times out after 20 s, so the next pool update asks again. While the vault is out of band, “Retry the callback” re-emits the pair's Sync without moving the price.",
  },
  {
    q: "Why does a swap on Base need Lasna?",
    a: "Lasna runs the policy in react(), so no keeper server or hot key has to stay online. Origin and destination are both Base Sepolia; Lasna is only the brain.",
  },
  {
    q: "Why do the timings on this page differ?",
    a: "Your own loops are timed by your browser, through public RPCs. The recorded batch was timed by a script polling every 50 ms. On-chain time is Base blocks from the market move to the swap, times 200 ms.",
  },
  {
    q: "Is Kairos a stop-loss or a bridge?",
    a: "Neither. Not a stop-loss or take-profit: there is no one-shot exit and no user price trigger. Not a bridge or mirror swap: origin and destination are both Base Sepolia, and Lasna is only the brain. It is two-sided and continuous, and it returns to the same target weight every time.",
  },
  {
    q: "Can I use it with real money?",
    a: "No. It runs on testnets with demo tokens that have no value. A production version would watch a real pool, add an oracle or TWAP check, and put the owner behind a timelock.",
  },
];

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
              Questions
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
