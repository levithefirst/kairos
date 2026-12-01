import { useLayoutEffect, useRef, useState } from "react";
import { easeJS } from "../motion/ease";

/**
 * Counts up once, from 0 to `value`, when the figure scrolls into view. Only for static recorded figures:
 * never for live chain values. If the figure is already on screen at mount, or motion is reduced, it simply
 * shows the final value. Screen readers always get the final value.
 */
export function CountUp({ value, ms = 900, format = (n: number) => n.toLocaleString("en-US") }: { value: number; ms?: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.9) return setShown(value); // already visible: no count
    setShown(0); // off screen: start from 0, set before paint
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const t0 = performance.now();
        const step = (now: number) => {
          const p = Math.min(1, (now - t0) / ms);
          setShown(Math.round(value * easeJS(p)));
          if (p < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      setShown(value);
    };
  }, [value, ms]);
  return (
    <>
      <span ref={ref} aria-hidden="true">
        {format(shown)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
