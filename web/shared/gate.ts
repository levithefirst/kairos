/**
 * The guest-skew gate, shared by /api/state (button state) and /api/skew (what the POST enforces), so the
 * button can never disagree with the endpoint. Pure: callers read the chain and pass the numbers in.
 *
 * Order:
 * 1. In flight: a request younger than the reactive contract's pending timeout → wait.
 * 2. Undelivered: pending past the timeout and more requests than rebalances, i.e. our own callback never landed.
 *    Our counters decide this, never the Reactive sender's activity. While undelivered the guest button rests,
 *    with one exception: if the Reactive callback sender on Base has sent a tx recently (a hint that deliveries
 *    resumed), it re-opens so a fresh skew can re-request. A failed sender check fails CLOSED ("can't check
 *    network status") for that poll only; the next successful poll decides again, so it cannot wedge the demo.
 */
export type GateInput = {
  pending: boolean;
  /** KairosReactive.pendingSince (Lasna seconds). */
  pendingSince: number;
  /** Latest Lasna block timestamp (same clock as pendingSince), or null if unknown. */
  lasnaNow: number | null;
  pendingTimeoutSec: number;
  requestCount: number;
  rebalanceCount: number;
  /** Reactive callback sender on Base sent a tx in the last ~5 min: true / false / null = check failed. */
  senderActive: boolean | null;
};

export type GateReason = "ok" | "in-flight" | "relay-stalled" | "relay-unknown";

export type Gate = {
  open: boolean;
  reason: GateReason;
  message: string;
  pendingAge: number | null;
  pendingExpired: boolean;
  undelivered: boolean;
};

export function pendingState(x: Pick<GateInput, "pending" | "pendingSince" | "lasnaNow" | "pendingTimeoutSec">) {
  const pendingAge = x.pending && x.lasnaNow !== null ? Math.max(0, x.lasnaNow - x.pendingSince) : null;
  // Unknown Lasna time while pending: treat as not expired (in flight), the safe side.
  const pendingExpired = x.pending && pendingAge !== null && pendingAge >= x.pendingTimeoutSec;
  return { pendingAge, pendingExpired };
}

export function guestGate(x: GateInput): Gate {
  const { pendingAge, pendingExpired } = pendingState(x);
  const undelivered = pendingExpired && x.requestCount > x.rebalanceCount;
  const base = { pendingAge, pendingExpired, undelivered };
  if (x.pending && !pendingExpired) {
    return { ...base, open: false, reason: "in-flight", message: "A loop is still running, try again in a few seconds." };
  }
  if (undelivered) {
    if (x.senderActive === true) return { ...base, open: true, reason: "ok", message: "" };
    if (x.senderActive === null) {
      return {
        ...base,
        open: false,
        reason: "relay-unknown",
        message: "The guest button is resting: Kairos's last callback was not delivered and we can't check network status right now. It re-checks every few seconds.",
      };
    }
    return {
      ...base,
      open: false,
      reason: "relay-stalled",
      message:
        "The guest button is resting: Kairos's last callback was never delivered and the Reactive Network has sent no callbacks to Base Sepolia for 5+ minutes. It re-opens by itself when deliveries resume.",
    };
  }
  return { ...base, open: true, reason: "ok", message: "" };
}
