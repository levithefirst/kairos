import { test } from "node:test";
import assert from "node:assert/strict";
import { guestGate, lastRequestFromLoops } from "../web/shared/gate.js";

const T = 20;
const base = { lastRequest: { requestedAt: 1000, delivered: true }, pending: false, pendingSince: 1000, lasnaNow: 1100, pendingTimeoutSec: T, senderActive: false as boolean | null };
const open = (o: object) => guestGate({ ...base, ...o });

test("latest request delivered: open", () => assert.equal(open({}).reason, "ok"));
test("no callback, younger than the timeout: in flight", () => {
  const g = open({ lastRequest: { requestedAt: 1090, delivered: false } });
  assert.deepEqual([g.open, g.reason], [false, "in-flight"]);
});
test("no callback, unknown Lasna clock: in flight (safe side)", () => {
  assert.equal(open({ lastRequest: { requestedAt: 1000, delivered: false }, lasnaNow: null }).reason, "in-flight");
});
test("no callback past the timeout + sender idle: stalled, requestedAt set", () => {
  const g = open({ lastRequest: { requestedAt: 1000, delivered: false } });
  assert.deepEqual([g.open, g.reason, g.undelivered, g.requestedAt], [false, "relay-stalled", true, 1000]);
});
test("pending flag CLEARED but the callback is still missing: still undelivered", () => {
  const g = open({ lastRequest: { requestedAt: 1000, delivered: false }, pending: false });
  assert.deepEqual([g.open, g.undelivered], [false, true]);
});
test("pending flag still SET but the callback was delivered (e.g. skipped in-band): open", () => {
  assert.equal(open({ pending: true, pendingSince: 1000 }).open, true);
});
test("no callback + sender check failed: fail closed", () => {
  assert.equal(open({ lastRequest: { requestedAt: 1000, delivered: false }, senderActive: null }).reason, "relay-unknown");
});
test("no callback + sender active again: re-open (hint only after the timeout)", () => {
  assert.equal(open({ lastRequest: { requestedAt: 1000, delivered: false }, senderActive: true }).open, true);
});
test("sender activity never opens an in-flight request", () => {
  assert.equal(open({ lastRequest: { requestedAt: 1095, delivered: false }, senderActive: true }).reason, "in-flight");
});
test("sender check failure is irrelevant when nothing is missing", () => assert.equal(open({ senderActive: null }).open, true));
test("latest request unreadable: falls back to the pending flag", () => {
  assert.equal(open({ lastRequest: null, pending: true, pendingSince: 1000 }).reason, "relay-stalled");
  assert.equal(open({ lastRequest: null, pending: false }).open, true);
});
test("requestedAt always set for a delivered request too (caption)", () => assert.equal(open({}).requestedAt, 1000));
test("lastRequestFromLoops", () => {
  assert.equal(lastRequestFromLoops(null), null);
  assert.deepEqual(lastRequestFromLoops([]), { requestedAt: 0, delivered: true });
  assert.deepEqual(lastRequestFromLoops([{ originTx: "0xa", react: { timestamp: 5, code: 9 }, callback: null }]), { requestedAt: 5, delivered: false, originTx: "0xa" });
  assert.equal(lastRequestFromLoops([{ originTx: "0xa", react: { timestamp: 5, code: 9 }, callback: { tx: "0xb" } }])!.delivered, true);
});
