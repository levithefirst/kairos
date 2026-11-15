export const short = (h?: string | null, a = 6, b = 4) => (h ? `${h.slice(0, a)}…${h.slice(-b)}` : "-");
export const fmtMs = (ms?: number | null) => (ms === undefined || ms === null ? "-" : ms.toLocaleString("en-US"));
export const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;
export const pp = (bps: number) => `${(bps / 100).toFixed(1)} pp`;
export function fmtToken(wei: string | bigint, dp = 2) {
  const v = typeof wei === "bigint" ? wei : BigInt(wei);
  const whole = v / 10n ** 18n;
  const frac = Number(v % 10n ** 18n) / 1e18;
  return (Number(whole) + frac).toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: dp });
}
export function fmtEth(s: string, dp = 4) {
  const n = Number(s);
  return n.toLocaleString("en-US", { maximumFractionDigits: dp, minimumFractionDigits: Math.min(dp, 2) });
}
export function ago(sec: number) {
  if (sec < 60) return `${Math.max(0, Math.round(sec))} s ago`;
  if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.round(sec / 3600)} h ago`;
  return `${Math.round(sec / 86400)} d ago`;
}
export const percentile = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};
