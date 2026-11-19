import { test } from "node:test";
import assert from "node:assert/strict";
import { guestGate } from "../web/shared/gate.js";

const base = { pending: false, pendingSince: 1000, lasnaNow: 1100, pendingTimeoutSec: 20, requestCount: 75, rebalanceCount: 75, senderActive: false };

test("idle and healthy: open", () => assert.equal(guestGate(base).reason, "ok"));
test("request younger than the timeout: in flight", () => {
  const g = guestGate({ ...base, pending: true, pendingSince: 1090, requestCount: 76 });
  assert.equal(g.open, false);
  assert.equal(g.reason, "in-flight");
});
test("unknown Lasna time while pending: in flight, not undelivered", () => {
  assert.equal(guestGate({ ...base, pending: true, lasnaNow: null, requestCount: 76 }).reason, "in-flight");
});
test("undelivered + sender idle: stalled", () => {
  const g = guestGate({ ...base, pending: true, requestCount: 76 });
  assert.deepEqual([g.open, g.reason, g.undelivered], [false, "relay-stalled", true]);
});
test("undelivered + sender check failed: fail closed", () => {
  const g = guestGate({ ...base, pending: true, requestCount: 76, senderActive: null });
  assert.deepEqual([g.open, g.reason], [false, "relay-unknown"]);
});
test("undelivered + sender active again: re-open (hint only after the timeout)", () => {
  assert.equal(guestGate({ ...base, pending: true, requestCount: 76, senderActive: true }).open, true);
});
test("sender activity never opens an in-flight request", () => {
  assert.equal(guestGate({ ...base, pending: true, pendingSince: 1095, requestCount: 76, senderActive: true }).reason, "in-flight");
});
test("pending but counts equal (e.g. callback landed, flag not yet mirrored): not undelivered", () => {
  assert.equal(guestGate({ ...base, pending: true }).open, true);
});
test("RPC failure on the sender check is irrelevant when nothing is missing", () => {
  assert.equal(guestGate({ ...base, senderActive: null }).open, true);
});
