import type { HTMLAttributes } from "react";

/**
 * A plain surface panel: 1 px line, 6 px radius, no shadow. `interactive` cards get a 1 px amber border on hover
 * and nudge any `.card-icon` inside by 2 px.
 */
export function Card({ interactive, className = "", ...rest }: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return <div className={`rounded-card border border-line bg-surface p-5 md:p-6 ${interactive ? "card-interactive" : ""} ${className}`} {...rest} />;
}
