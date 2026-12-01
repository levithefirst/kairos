import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/** Copies a value to the clipboard; the icon turns into a check for 1.5 s. 44 px square tap target. */
export function CopyButton({ value, name }: { value: string; name: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(value).then(() => setDone(true), () => {})}
      className="inline-flex size-11 shrink-0 items-center justify-center text-text-muted transition-colors hover:text-text"
      aria-label={done ? `${name} address copied` : `Copy ${name} address`}
    >
      <Icon name={done ? "check" : "copy"} className={done ? "text-positive" : undefined} />
    </button>
  );
}
