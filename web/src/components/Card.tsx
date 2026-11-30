import type { ReactNode } from "react";

/** A plain surface panel: 1 px line, 6 px radius, no shadow. The title is a mono label heading. */
export function Card({ title, children, right, id, level = 2 }: { title: string; children: ReactNode; right?: ReactNode; id?: string; level?: 2 | 3 }) {
  const H = `h${level}` as "h2" | "h3";
  return (
    <section id={id} className="min-w-0 rounded-card border border-line bg-surface p-5 md:p-6" aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <H id={id ? `${id}-h` : undefined} className="label m-0 font-normal text-text-faint">
          {title}
        </H>
        {right}
      </div>
      {children}
    </section>
  );
}

/**
 * A ledger row: label on the left in muted text, value on the right in Plex Mono.
 * `stack` puts a long value on its own line under the label: left aligned on phones, right aligned from md up.
 */
export function Row({ k, v, mono = true, stack = false }: { k: ReactNode; v: ReactNode; mono?: boolean; stack?: boolean }) {
  if (stack)
    return (
      <div className="border-b border-line py-2.5 text-[15px] last:border-0">
        <dt className="text-text-muted">{k}</dt>
        <dd className={`m-0 mt-1 text-left md:text-right ${mono ? "num" : ""}`}>{v}</dd>
      </div>
    );
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-[15px] last:border-0">
      <dt className="text-text-muted">{k}</dt>
      <dd className={`m-0 text-right ${mono ? "num" : ""}`}>{v}</dd>
    </div>
  );
}
