import { Container } from "../ui/layout";
import { ButtonLink, TextLink } from "../ui/Button";
import { jumpToSkew } from "./Chrome";
import { doc } from "../lib/links";

/** The one light section: paper background, ink text (14.8:1). */
export function Closing() {
  return (
    <section aria-labelledby="closing-h" className="mt-section-sm bg-paper py-section-sm text-paper-ink md:mt-section-md md:py-section-lg lg:mt-section-lg">
      <Container>
        <p className="label m-0 text-paper-ink">One press · three linked transactions · two chains</p>
        <h2 id="closing-h" className="mt-5 mb-0 font-display text-display-xl" data-reveal="heading">
          <span className="block">Push the price.</span> <span className="block">Watch the vault come back.</span>
        </h2>
        <p className="mt-6 mb-0 max-w-measure text-paper-ink/80">
          Prefer proof that already happened? The first mainnet rebalance is{" "}
          <a className="link link-inline" href="https://basescan.org/tx/0x8509d2402e82b33e86173b8cd76325b9070c6d7335a2db597d73ef2fa62e2de5" target="_blank" rel="noreferrer">one click away</a>
          , and so is every other transaction mentioned on this page.{" "}
          <TextLink href={doc("docs/MAINNET.md")} external className="text-paper-ink">
            docs/MAINNET.md
          </TextLink>
        </p>
        <div className="mt-10">
          <ButtonLink href="#skew" onClick={jumpToSkew} size="lg" icon="arrow-right" className="border-paper-ink">
            Try a live loop
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
