import type { HTMLAttributes, ReactNode } from "react";

/** Mono, uppercase, 0.08em tracking. For section labels, table heads, units. */
export function Label({ className = "", tone = "faint", ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: "faint" | "muted" | "text" }) {
  const c = tone === "faint" ? "text-text-faint" : tone === "muted" ? "text-text-muted" : "text-text";
  return <span className={`label ${c} ${className}`} {...rest} />;
}

export type TagTone = "positive" | "negative" | "accent" | "muted";
const TONE: Record<TagTone, string> = {
  positive: "text-positive border-positive",
  negative: "text-negative border-negative",
  accent: "text-accent border-accent",
  muted: "text-text-muted border-line",
};

/** Tiny status tag: the only pill shape on the site. A dot, not an icon. */
export function Tag({ tone, children, className = "", ...rest }: HTMLAttributes<HTMLSpanElement> & { tone: TagTone; children: ReactNode }) {
  return (
    <span className={`label inline-flex items-center gap-2 rounded-full border px-2.5 py-1 leading-none ${TONE[tone]} ${className}`} {...rest}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}
