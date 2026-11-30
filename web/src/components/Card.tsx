import { useId, useState, type ReactNode } from "react";

/**
 * A plain surface panel: 1 px line, 6 px radius, no shadow. The title is a mono label heading.
 * `collapsible`: on phones, children marked `.row-extra` (Row `extra`) stay hidden until "Show all" is pressed.
 * From md up everything is always shown.
 */
export function Card({
  title,
  children,
  right,
  id,
  level = 2,
  collapsible = false,
}: {
  title: string;
  children: ReactNode;
  right?: ReactNode;
  id?: string;
  level?: 2 | 3;
  collapsible?: boolean;
}) {
  const H = `h${level}` as "h2" | "h3";
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <section
      id={id}
      data-expanded={collapsible ? open : undefined}
      className="min-w-0 rounded-card border border-line bg-surface p-5 md:p-6"
      aria-labelledby={id ? `${id}-h` : undefined}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <H id={id ? `${id}-h` : undefined} className="label m-0 font-normal text-text-faint">
          {title}
        </H>
        {right}
      </div>
      <div id={bodyId}>{children}</div>
      {collapsible && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="acc-trigger mt-2 inline-flex min-h-11 items-center gap-2 text-sm text-text-muted hover:text-text md:hidden"
        >
          <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square">
            <path d="M3.75 11.25H18.75" />
            <path className="acc-bar" d="M11.25 3.75V18.75" />
          </svg>
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </section>
  );
}

/**
 * A ledger row: label on the left in muted text, value on the right in Plex Mono.
 * `stack` puts a long value on its own line under the label: left aligned on phones, right aligned from md up.
 */
export function Row({ k, v, mono = true, stack = false, extra = false }: { k: ReactNode; v: ReactNode; mono?: boolean; stack?: boolean; extra?: boolean }) {
  const x = extra ? "row-extra " : "";
  if (stack)
    return (
      <div className={`${x}border-b border-line py-2.5 text-[15px] last:border-0`}>
        <dt className="text-text-muted">{k}</dt>
        <dd className={`m-0 mt-1 text-left md:text-right ${mono ? "num" : ""}`}>{v}</dd>
      </div>
    );
  return (
    <div className={`${x}flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-[15px] last:border-0`}>
      <dt className="text-text-muted">{k}</dt>
      <dd className={`m-0 text-right ${mono ? "num" : ""}`}>{v}</dd>
    </div>
  );
}
