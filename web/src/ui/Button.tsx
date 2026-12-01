import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

type Variant = "primary" | "secondary";
type Size = "md" | "lg";

/** The rolling label: on hover the text slides up and a copy slides in from below. The copy is aria-hidden. */
function Roll({ children }: { children: ReactNode }) {
  return (
    <span className="btn-roll">
      <span className="btn-face">{children}</span>
      <span className="btn-face btn-face-2" aria-hidden="true">
        {children}
      </span>
    </span>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: IconName };

/**
 * Primary is full amber only while it can be pressed. Disabled or resting buttons (any variant) use
 * surface-2, a 1 px line border and muted text, never dimmed amber.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", icon, className = "", children, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      <Roll>{children}</Roll>
      {icon && <Icon name={icon} size={size === "lg" ? 20 : undefined} className="btn-icon" />}
    </button>
  );
});

/** A link styled as a button (for real navigation, e.g. "Run a live loop" jumping to the skew button). */
export function ButtonLink({
  variant = "primary",
  size = "md",
  icon,
  className = "",
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant; size?: Size; icon?: IconName }) {
  return (
    <a className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>
      <Roll>{children}</Roll>
      {icon && <Icon name={icon} size={size === "lg" ? 20 : undefined} className="btn-icon" />}
    </a>
  );
}

/**
 * Text link. `inline` (default) is always underlined, for links inside sentences.
 * `quiet` has no underline at rest and grows one from the left on hover, for standalone links.
 * `external` opens a new tab and adds the arrow-up-right icon.
 */
export function TextLink({
  variant = "inline",
  external,
  className = "",
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: "inline" | "quiet"; external?: boolean }) {
  const ext = external ? { target: "_blank", rel: "noreferrer" } : {};
  return (
    <a className={`link link-${variant} ${className}`} {...ext} {...rest}>
      {children}
      {external && <Icon name="arrow-up-right" size={16} className="link-icon" />}
    </a>
  );
}
