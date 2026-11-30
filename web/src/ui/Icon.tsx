// Custom icon set (see ICONS.md). SVG sources are inlined so they take currentColor.
const files = import.meta.glob("../icons/*.svg", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const icons: Record<string, string> = {};
for (const [path, svg] of Object.entries(files)) {
  const name = path.split("/").pop()!.replace(".svg", "");
  // Keep only the inner markup; the wrapper below sets the root attributes.
  icons[name] = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

export type IconName = "arrow-right" | "arrow-up-right" | "alert" | "swap" | "close" | "plus" | "copy" | "check";

/** Decorative by default (aria-hidden). Pass `label` when the icon is the only content of a control. */
export function Icon({ name, size = 16, label, className = "" }: { name: IconName; size?: 16 | 20; label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={`inline-block shrink-0 ${className}`}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      focusable="false"
      dangerouslySetInnerHTML={{ __html: icons[name] ?? "" }}
    />
  );
}
