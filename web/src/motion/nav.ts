// In-page navigation that works with and without Lenis: scroll to a target, then move keyboard focus to it.
type LenisLike = { scrollTo: (t: HTMLElement | number, o?: { offset?: number; immediate?: boolean; onComplete?: () => void }) => void };
let lenis: LenisLike | null = null;
export const setLenis = (l: LenisLike | null) => void (lenis = l);
export const hasLenis = () => !!lenis;

const headerOffset = () => (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 64) + 16;

function focusTarget(el: HTMLElement) {
  if (!el.matches("a[href],button:not(:disabled),input,select,textarea,[tabindex]")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/** Scroll `el` into view (centered or under the header) and focus `focusEl` (defaults to `el`). */
export function goTo(el: HTMLElement, opts: { center?: boolean; focusEl?: HTMLElement | null } = {}) {
  const f = opts.focusEl === undefined ? el : opts.focusEl;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (lenis) {
    const r = el.getBoundingClientRect();
    const offset = opts.center ? -(window.innerHeight / 2 - r.height / 2) : -headerOffset();
    lenis.scrollTo(el, { offset });
  } else {
    el.scrollIntoView({ block: opts.center ? "center" : "start", behavior: reduce ? "auto" : "smooth" });
  }
  if (f) focusTarget(f);
}

/**
 * One delegated listener for same-page "#id" links (header nav, skip link, footer). The browser's own jump does
 * not move keyboard focus, so focus follows the jump; with Lenis on, Lenis does the scrolling.
 */
export function installAnchorNav() {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest?.('a[href^="#"]') as HTMLAnchorElement | null;
    if (!a) return;
    const id = decodeURIComponent(a.getAttribute("href")!.slice(1));
    const el = id ? document.getElementById(id) : null;
    if (!el) return;
    e.preventDefault();
    history.pushState(null, "", `#${id}`);
    goTo(el);
  };
  document.addEventListener("click", onClick);
  return () => document.removeEventListener("click", onClick);
}

/** Bridge for How it works: the lazily loaded scroll module drives the pinned step, the component renders it. */
export const hiwBridge: { setPinned: (b: boolean) => void; setActive: (i: number) => void } = {
  setPinned: () => {},
  setActive: () => {},
};
