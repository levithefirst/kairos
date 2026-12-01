// The Kairos K, redrawn as a vector from the original logo (three flat shapes). Amber by default, from the accent token.
export function KMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={Math.round((size * 598) / 539)}
      height={size}
      viewBox="343 358 598 539"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={{ fill: "var(--accent)", flexShrink: 0 }}
    >
      <rect x="343" y="358" width="165" height="539" />
      <polygon points="755,358 938,358 693,593 527,593" />
      <polygon points="527,653 700,653 941,897 757,897" />
    </svg>
  );
}
