import { test } from "node:test";
import assert from "node:assert/strict";
import { short, fmtMs, pct, pp, fmtToken, fmtEth, ago, percentile } from "../web/src/lib/format.js";

test("short: hash with default and custom widths", () => {
  assert.equal(short("0x1234567890abcdef1234567890abcdef12345678"), "0x1234…5678");
  assert.equal(short("0x1234567890abcdef", 4, 2), "0x12…ef");
});
test("short: empty values render a dash", () => {
  assert.equal(short(null), "-");
  assert.equal(short(undefined), "-");
  assert.equal(short(""), "-");
});
test("fmtMs: thousands separator, dash for missing, zero is a number", () => {
  assert.equal(fmtMs(1775), "1,775");
  assert.equal(fmtMs(0), "0");
  assert.equal(fmtMs(null), "-");
  assert.equal(fmtMs(undefined), "-");
});
test("pct and pp: basis points to percent / percentage points", () => {
  assert.equal(pct(150), "1.50%");
  assert.equal(pct(5000), "50.00%");
  assert.equal(pct(0), "0.00%");
  assert.equal(pp(150), "1.5 pp");
  assert.equal(pp(25), "0.3 pp");
});
test("fmtToken: wei strings and bigints, rounding to dp", () => {
  assert.equal(fmtToken(10n ** 18n), "1.00");
  assert.equal(fmtToken("1500000000000000000"), "1.50");
  assert.equal(fmtToken(30_000n * 10n ** 18n, 0), "30,000");
  assert.equal(fmtToken(0n), "0.00");
});
test("fmtToken: dust below one cent shows as zero at 2 dp, not NaN", () => {
  assert.equal(fmtToken(1n), "0.00");
});
test("fmtEth: decimal strings", () => {
  assert.equal(fmtEth("1.23456789"), "1.2346");
  assert.equal(fmtEth("0", 4), "0.00");
});
test("ago: unit boundaries", () => {
  assert.equal(ago(0), "0 s ago");
  assert.equal(ago(59), "59 s ago");
  assert.equal(ago(60), "1 min ago");
  assert.equal(ago(3599), "60 min ago");
  assert.equal(ago(3600), "1 h ago");
  assert.equal(ago(86_399), "24 h ago");
  assert.equal(ago(86_400), "1 d ago");
});
test("ago: a negative age (clock skew) never prints a negative number", () => {
  assert.equal(ago(-5), "0 s ago");
});

// nearest-rank: the p-th percentile is the value at ceil(p/100 * n) in sorted order
test("percentile: nearest-rank on a known set", () => {
  const xs = [15, 20, 35, 40, 50];
  assert.equal(percentile(xs, 30), 20);
  assert.equal(percentile(xs, 40), 20);
  assert.equal(percentile(xs, 50), 35);
  assert.equal(percentile(xs, 100), 50);
});
test("percentile: p50 of 50 values is the 25th, p95 is the 48th (the numbers published in the README)", () => {
  const xs = Array.from({ length: 50 }, (_, i) => i + 1);
  assert.equal(percentile(xs, 50), 25);
  assert.equal(percentile(xs, 95), 48);
});
test("percentile: sorts a copy, never mutates its input", () => {
  const xs = [3, 1, 2];
  assert.equal(percentile(xs, 50), 2);
  assert.deepEqual(xs, [3, 1, 2]);
});
test("percentile: empty -> null, single value, p0 clamps to the minimum", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([7], 95), 7);
  assert.equal(percentile([4, 9, 1], 0), 1);
});
test("percentile: result is always an element of the input (no interpolation)", () => {
  const xs = [1153, 1775, 2368, 2455];
  for (const p of [1, 25, 50, 75, 95, 99, 100]) assert.ok(xs.includes(percentile(xs, p)!));
});
