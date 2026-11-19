/**
 * The guest-skew gate, shared by /api/state (button state), /api/skew (what the POST enforces) and /api/retry, so
 * the button can never disagree with the endpoint. Pure: callers read the chain and pass the facts in.
 *
 * "Delivered" means the vault emitted Rebalanced or RebalanceSkipped for the latest request's origin tx. It does
 * not use KairosReactive.pending (a vault Holdings event, e.g. from a deposit, also clears that flag) and it does
 * not compare requestCount with rebalanceCount (a delivered callback that the vault skips, e.g. "in-band", never
 * increments rebalanceCount, so the counters can differ forever after a healthy skip).
 *
 * Order:
 * 1. In flight: the latest request has no callback yet and is younger than the pending timeout → wait.
 * 2. Undelivered: no callback and older than the timeout. The guest button rests, with one exception: if the
 *    Reactive callback sender on Base has sent a tx recently (a hint that deliveries resumed), it re-opens so a
 *    fresh skew can re-request. A failed sender check fails CLOSED ("can't check network status") for that poll
 *    only; the next successful poll decides again, so it cannot wedge the demo.
 * If the latest request could not be read at all, the pending flag is the fallback (same rules, fail closed).
 */
export type LastRequest = {
  /** Lasna timestamp of the react() that requested the callback. 0 when there is no request in the window. */
  requestedAt: number;
  /** Rebalanced or RebalanceSkipped for this origin tx is on Base. */
  delivered: boolean;
  originTx?: string;
};

export type GateInput = {
  /** Latest request and its delivery, or null if it could not be read (then the pending flag is the fallback). */
  lastRequest: LastRequest | null;
  pending: boolean;
  /** KairosReactive.pendingSince (Lasna seconds). */
  pendingSince: number;
  /** Latest Lasna block timestamp (same clock as the request time), or null if unknown. */
  lasnaNow: number | null;
  pendingTimeoutSec: number;
  /** Reactive callback sender on Base sent a tx in the last ~5 min: true / false / null = check failed. */
  senderActive: boolean | null;
};

export type GateReason = "ok" | "in-flight" | "relay-stalled" | "relay-unknown";

export type Gate = {
  open: boolean;
  reason: GateReason;
  message: string;
  /** Seconds since the outstanding request (null when nothing is outstanding or the clock is unknown). */
  requestAge: number | null;
  undelivered: boolean;
  /** Lasna time of the latest request (always set when known), for captions. */
  requestedAt: number | null;
};

/** Whether the gate needs the sender check: only when a callback could be missing. */
export function mayBeUndelivered(x: Pick<GateInput, "lastRequest" | "pending">): boolean {
  return x.lastRequest ? !x.lastRequest.delivered : x.pending;
}

export function guestGate(x: GateInput): Gate {
  const outstanding = mayBeUndelivered(x);
  const since = x.lastRequest ? x.lastRequest.requestedAt : x.pendingSince;
  const requestAge = outstanding && x.lasnaNow !== null ? Math.max(0, x.lasnaNow - since) : null;
  // Unknown clock while outstanding: treat as in flight, the safe side.
  const expired = outstanding && requestAge !== null && requestAge >= x.pendingTimeoutSec;
  const undelivered = expired;
  const requestedAt = x.lastRequest ? (x.lastRequest.requestedAt || null) : x.pending ? x.pendingSince : null;
  const base = { requestAge, undelivered, requestedAt };
  if (outstanding && !expired) {
    return { ...base, open: false, reason: "in-flight", message: "A loop is still running, try again in a few seconds." };
  }
  if (undelivered) {
    if (x.senderActive === true) return { ...base, open: true, reason: "ok", message: "" };
    if (x.senderActive === null) {
      return {
        ...base,
        open: false,
        reason: "relay-unknown",
        message: "The guest button is resting: Kairos's last callback has not arrived and we can't check network status right now. It re-checks every few seconds.",
      };
    }
    return {
      ...base,
      open: false,
      reason: "relay-stalled",
      message:
        "The guest button is resting: Kairos's last callback has not arrived and the Reactive Network has sent no callbacks to Base Sepolia for 5+ minutes. It re-opens by itself when deliveries resume.",
    };
  }
  return { ...base, open: true, reason: "ok", message: "" };
}

/** Latest request from recentLoops() output (newest first), or null when the loops could not be read. */
export function lastRequestFromLoops(
  loops: { originTx: string; react: { timestamp: number; code: number } | null; callback: unknown }[] | null,
): LastRequest | null {
  if (!loops) return null;
  const l = loops[0];
  if (!l) return { requestedAt: 0, delivered: true }; // no request in the window
  if (!l.react) return null;
  return { requestedAt: l.react.timestamp, delivered: !!l.callback, originTx: l.originTx };
}
