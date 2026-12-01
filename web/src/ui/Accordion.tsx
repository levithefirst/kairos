import { useId, useState, type ReactNode } from "react";

export type AccordionItem = { q: ReactNode; a: ReactNode };

/**
 * Plain accordion: native buttons (keyboard works), aria-expanded / aria-controls, hairline rows.
 * The thin plus turns into a minus by rotating its vertical bar. Several rows can be open at once.
 */
export function Accordion({ items, headingLevel = 3, defaultOpen = [] }: { items: AccordionItem[]; headingLevel?: 2 | 3 | 4; defaultOpen?: number[] }) {
  const base = useId();
  const [open, setOpen] = useState<Set<number>>(() => new Set(defaultOpen));
  const H = `h${headingLevel}` as "h2" | "h3" | "h4";
  const toggle = (i: number) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(i) ? n.delete(i) : n.add(i);
      return n;
    });
  return (
    <div className="border-t border-line">
      {items.map((it, i) => {
        const isOpen = open.has(i);
        const bid = `${base}-b${i}`;
        const pid = `${base}-p${i}`;
        return (
          <div key={i} className="border-b border-line">
            <H className="m-0 text-body font-medium">
              <button
                id={bid}
                type="button"
                aria-expanded={isOpen}
                aria-controls={pid}
                onClick={() => toggle(i)}
                className="acc-trigger flex min-h-11 w-full items-center justify-between gap-6 py-5 text-left"
              >
                <span>{it.q}</span>
                <svg viewBox="0 0 24 24" width={20} height={20} className="shrink-0 text-text-muted" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square">
                  <path d="M3.75 11.25H18.75" />
                  <path className="acc-bar" d="M11.25 3.75V18.75" />
                </svg>
              </button>
            </H>
            <div id={pid} role="region" aria-labelledby={bid} className="acc-panel" data-open={isOpen} {...(isOpen ? {} : { inert: "" as unknown as boolean })}>
              <div className="overflow-hidden">
                <div className="max-w-measure pb-6 text-text-muted">{it.a}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
