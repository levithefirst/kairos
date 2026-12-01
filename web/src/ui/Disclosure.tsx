import { useId, useState, type ReactNode } from "react";

/**
 * A single show/hide row: a real button with aria-expanded / aria-controls and the thin plus that turns into a
 * minus. The content stays in the DOM (inert while closed) so in-page search and tests still find it.
 */
export function Disclosure({ label, children, className = "", defaultOpen = false }: { label: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="acc-trigger inline-flex min-h-11 items-center gap-2 text-sm text-text-muted hover:text-text"
      >
        <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square">
          <path d="M3.75 11.25H18.75" />
          <path className="acc-bar" d="M11.25 3.75V18.75" />
        </svg>
        {label}
      </button>
      <div id={id} className="acc-panel" data-open={open} {...(open ? {} : { inert: "" as unknown as boolean })}>
        <div className="overflow-hidden">{children}</div>
      </div>
    </div>
  );
}
