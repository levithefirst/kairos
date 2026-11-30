import type { HTMLAttributes, ReactNode } from "react";

type Size = "sm" | "md" | "lg" | "xl" | "lg-fluid";
const SIZE: Record<Size, { v: string; u: string }> = {
  sm: { v: "text-base", u: "text-sm" },
  md: { v: "text-2xl", u: "text-base" },
  lg: { v: "text-5xl leading-none", u: "text-xl" },
  xl: { v: "text-6xl leading-none md:text-7xl", u: "text-2xl" },
  /** md on phones, lg from tablet up: for figures that share a row on small screens. */
  "lg-fluid": { v: "text-3xl leading-none md:text-5xl", u: "text-base md:text-xl" },
};

/** A figure as an instrument readout: Plex Mono, tabular numbers, optional unit and label. */
export function Stat({
  value,
  unit,
  label,
  size = "md",
  className = "",
  ...rest
}: HTMLAttributes<HTMLDivElement> & { value: ReactNode; unit?: ReactNode; label?: ReactNode; size?: Size }) {
  const s = SIZE[size];
  return (
    <div className={`min-w-0 ${className}`} {...rest}>
      {label && <div className="label mb-2 text-text-faint">{label}</div>}
      <div className="num font-medium tracking-tight">
        <span className={s.v}>{value}</span>
        {unit && <span className={`ml-2 text-text-muted ${s.u}`}>{unit}</span>}
      </div>
    </div>
  );
}
