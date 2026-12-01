// Scroll motion, loaded lazily after first paint: Lenis (desktop only), section reveals, and the pinned
// How it works section. Every hidden starting state is set here by script, never by CSS, so if this module
// fails to load the page simply shows everything in place.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import { EASE, DUR, reducedMotion } from "./ease";
import { setLenis, hiwBridge } from "./nav";

gsap.registerPlugin(ScrollTrigger, SplitText);

export function initScroll(): () => void {
  const reduce = reducedMotion();
  const desktopPointer = window.matchMedia("(min-width: 1024px) and (hover: hover) and (pointer: fine)").matches;
  const cleanups: (() => void)[] = [];

  // Lenis: desktop with a fine pointer only, never with reduced motion. Driven by GSAP's ticker so the
  // pinned section and every ScrollTrigger stay in sync.
  if (!reduce && desktopPointer) {
    const lenis = new Lenis({ lerp: 0.1 });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    setLenis(lenis);
    cleanups.push(() => {
      gsap.ticker.remove(tick);
      setLenis(null);
      lenis.destroy();
    });
  }

  const ctx = gsap.context(() => {
    // Headings: reveal by line from a mask. One reveal per block.
    document.querySelectorAll<HTMLElement>('[data-reveal="heading"]').forEach((el) => {
      const trigger = { trigger: el, start: "top 88%", once: true };
      if (reduce) {
        gsap.from(el, { opacity: 0, duration: DUR.reduced, ease: "none", scrollTrigger: trigger });
        return;
      }
      SplitText.create(el, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, { yPercent: 105, duration: DUR.reveal, ease: EASE, stagger: 0.08, scrollTrigger: trigger }),
      });
    });
    // Paragraphs: fade in with a 12 px rise.
    document.querySelectorAll<HTMLElement>('[data-reveal="text"]').forEach((el) => {
      gsap.from(el, {
        opacity: 0,
        y: reduce ? 0 : 12,
        duration: reduce ? DUR.reduced : 0.7,
        ease: reduce ? "none" : EASE,
        scrollTrigger: { trigger: el, start: "top 90%", once: true },
      });
    });

    // How it works: pinned on desktop with motion allowed (scrub 0.6). Phones and reduced motion stay stacked.
    const hiw = document.getElementById("how");
    if (hiw) {
      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
        hiwBridge.setPinned(true);
        hiwBridge.setActive(0);
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: hiw,
            start: "top top",
            end: () => `+=${window.innerHeight * 2.4}`,
            pin: true,
            scrub: 0.6,
            onUpdate: (self) => hiwBridge.setActive(Math.min(3, Math.floor(self.progress * 4))),
          },
        });
        tl.fromTo(hiw.querySelector(".hiw-progress"), { scaleY: 0 }, { scaleY: 1, ease: "none" });
        return () => {
          hiwBridge.setPinned(false);
          hiwBridge.setActive(-1);
        };
      });
      cleanups.push(() => mm.revert());
    }
  });
  cleanups.push(() => ctx.revert());

  // Live data changes the page height after first paint: re-measure every trigger when it does.
  let last = document.body.scrollHeight;
  let t = 0;
  const ro = new ResizeObserver(() => {
    const h = document.body.scrollHeight;
    if (Math.abs(h - last) < 2) return;
    last = h;
    clearTimeout(t);
    t = window.setTimeout(() => ScrollTrigger.refresh(), 150);
  });
  ro.observe(document.body);
  cleanups.push(() => {
    ro.disconnect();
    clearTimeout(t);
  });

  return () => cleanups.reverse().forEach((c) => c());
}
