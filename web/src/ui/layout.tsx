import type { HTMLAttributes, ReactNode } from "react";

type Space = "sm" | "md" | "lg" | "xl";
const SPACE: Record<Space, string> = {
  // mobile / tablet / desktop
  sm: "py-12 md:py-section-sm",
  md: "py-section-sm md:py-section-md lg:py-section-lg",
  lg: "py-section-md md:py-section-lg lg:py-section-lg",
  xl: "py-section-md md:py-section-lg lg:py-section-xl",
};

/** Max 1320 px content width with the brief's side margins (24 / 48 / 64 px). */
export function Container({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`mx-auto w-full max-w-content px-margin-sm md:px-margin-md lg:px-margin-lg ${className}`} {...rest} />;
}

/** 12 columns, 24 px gutters. Children set their own col-span / col-start. */
export function Grid({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`grid grid-cols-12 gap-x-gutter ${className}`} {...rest} />;
}

/** A page section. Vary `space` on purpose: hero and closing get more. `tone="paper"` is the one light section. */
export function Section({
  space = "md",
  tone = "bg",
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLElement> & { space?: Space; tone?: "bg" | "paper"; children: ReactNode }) {
  const toneCls = tone === "paper" ? "bg-paper text-paper-ink" : "";
  return (
    <section className={`${SPACE[space]} ${toneCls} ${className}`} {...rest}>
      {children}
    </section>
  );
}

/** A ledger hairline, optionally with a mono label at its left end. */
export function Rule({ label, className = "" }: { label?: ReactNode; className?: string }) {
  if (!label) return <hr className={`m-0 border-0 border-t border-line ${className}`} />;
  return (
    <div className={`flex items-center gap-4 ${className}`} role="separator">
      <span className="label shrink-0 text-text-faint">{label}</span>
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
    </div>
  );
}
