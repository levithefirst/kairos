import { useEffect, useState, type ReactNode } from "react";

const C = 100; // centre of the 200 x 200 viewBox
const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
};

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The signature dial: a watch bezel with 60 ticks and one amber hand.
 * `value` is 0..1 of a full turn. On mount the hand sweeps from 12 o'clock to `value` (1.2 s); with reduced
 * motion it starts at its final position. Children render in the centre (a live readout in Plex Mono).
 */
export function Dial({
  value,
  size = 320,
  label,
  children,
  className = "",
}: {
  value: number;
  size?: number | string;
  /** Accessible description of what the dial shows. Without it the whole dial is decorative. */
  label?: string;
  children?: ReactNode;
  className?: string;
}) {
  const target = Math.max(0, Math.min(1, value)) * 360;
  const [deg, setDeg] = useState(() => (reducedMotion() ? target : 0));
  useEffect(() => {
    const id = requestAnimationFrame(() => setDeg(target));
    return () => cancelAnimationFrame(id);
  }, [target]);

  return (
    <div className={`relative aspect-square ${className}`} style={{ width: size }}>
      <svg viewBox="0 0 200 200" className="block size-full" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <g aria-hidden="true">
          <circle cx={C} cy={C} r={99} fill="none" stroke="var(--line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <circle cx={C} cy={C} r={70} fill="none" stroke="var(--line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {Array.from({ length: 60 }, (_, i) => {
            const major = i % 5 === 0;
            const [x1, y1] = polar(i * 6, 95);
            const [x2, y2] = polar(i * 6, major ? 84 : 89);
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={major ? "var(--text-muted)" : "var(--text-faint)"}
                strokeOpacity={major ? 1 : 0.55}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>
        <g className="dial-hand" style={{ transform: `rotate(${deg}deg)` }} aria-hidden="true">
          {children ? (
            // With a readout in the centre the hand is a bezel pointer, so it never crosses the figures.
            <line x1={C} y1={C - 72} x2={C} y2={C - 96} stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ) : (
            <>
              <line x1={C} y1={C + 12} x2={C} y2={C - 88} stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              <circle cx={C} cy={C} r={2.5} fill="var(--accent)" />
            </>
          )}
        </g>
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>}
    </div>
  );
}

/**
 * The dial reduced to a loader / progress mark: 12 ticks and the amber hand. `spinning` turns the hand
 * slowly (static with reduced motion). Pass `label` (e.g. "Loading") when it stands alone.
 */
export function DialMark({ size = 20, value = 0, spinning, label, className = "" }: { size?: number; value?: number; spinning?: boolean; label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`inline-block shrink-0 ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <circle cx={12} cy={12} r={11.25} fill="none" stroke="var(--text-faint)" strokeWidth={1.5} />
      <g className={spinning ? "dial-spin" : undefined} style={{ transform: `rotate(${value * 360}deg)`, transformOrigin: "12px 12px" }}>
        <line x1={12} y1={13.5} x2={12} y2={4.5} stroke="var(--accent)" strokeWidth={1.5} strokeLinecap="square" />
      </g>
    </svg>
  );
}
