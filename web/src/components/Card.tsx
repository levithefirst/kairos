import type { ReactNode } from "react";
export function Card({ title, children, right, id }: { title: string; children: ReactNode; right?: ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 rounded-xl border border-border-subtle bg-surface p-4 sm:p-5" aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id ? `${id}-h` : undefined} className="text-sm font-semibold tracking-wide text-text-2 uppercase">
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  );
}
export function Row({ k, v, mono = true }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border-subtle py-1.5 text-sm last:border-0">
      <dt className="text-text-2">{k}</dt>
      <dd className={`m-0 text-right ${mono ? "num" : ""}`}>{v}</dd>
    </div>
  );
}
