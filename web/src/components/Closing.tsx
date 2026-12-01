import { Container } from "../ui/layout";
import { ButtonLink } from "../ui/Button";
import { jumpToSkew } from "./Chrome";

/** The one light section: paper background, ink text (14.8:1). */
export function Closing() {
  return (
    <section aria-labelledby="closing-h" className="mt-section-sm bg-paper py-section-sm text-paper-ink md:mt-section-md md:py-section-lg lg:mt-section-lg">
      <Container>
        <p className="label m-0 text-paper-ink">One press · three linked transactions · two chains</p>
        <h2 id="closing-h" className="mt-5 mb-0 font-display text-display-xl" data-reveal="heading">
          <span className="block">Push the pool.</span> <span className="block">Watch it come back.</span>
        </h2>
        <div className="mt-10">
          <ButtonLink href="#skew" onClick={jumpToSkew} size="lg" icon="arrow-right" className="border-paper-ink">
            Run a live loop
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
