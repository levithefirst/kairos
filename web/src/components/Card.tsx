import type { ReactNode } from "react";
export function Card({ title, children, right, id }: { title: string; children: ReactNode; right?: ReactNode; id?: string }) {
  return (
    <section id={id} className="panel" aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="panel-head">
        <h2 id={id ? `${id}-h` : undefined}>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}
export function Row({ k, v, mono = true }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border-subtle py-2 text-sm last:border-0">
      <dt className="text-text-2">{k}</dt>
      <dd className={`m-0 text-right ${mono ? "num" : ""}`}>{v}</dd>
    </div>
  );
}
