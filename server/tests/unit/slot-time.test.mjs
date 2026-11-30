// Unit tests: slotStartInstant (Berlin wall time → instant) incl. DST days,
// and that the cached time-zone offset stays correct and fast. Run: npm test
import test from "node:test";
import assert from "node:assert/strict";

import { slotStartInstant } from "../../src/utils/helpers.js";
import { OPERATIONS } from "../../src/config/pricing.js";

test("winter (CET, UTC+1) and summer (CEST, UTC+2) start times", () => {
  assert.equal(slotStartInstant("2026-12-03", "08:00").toISOString(), "2026-12-03T07:00:00.000Z");
  assert.equal(slotStartInstant("2026-07-15", "08:30").toISOString(), "2026-07-15T06:30:00.000Z");
  assert.equal(slotStartInstant(new Date("2026-12-03T00:00:00Z"), "13:00").toISOString(), "2026-12-03T12:00:00.000Z");
});

test("DST change days use the offset at noon (same as before the cache)", () => {
  // 29 Mar 2026: clocks go forward at 02:00 → CEST at noon
  assert.equal(slotStartInstant("2026-03-29", "10:00").toISOString(), "2026-03-29T08:00:00.000Z");
  assert.equal(slotStartInstant("2026-03-28", "10:00").toISOString(), "2026-03-28T09:00:00.000Z");
  // 25 Oct 2026: clocks go back at 03:00 → CET at noon
  assert.equal(slotStartInstant("2026-10-25", "10:00").toISOString(), "2026-10-25T09:00:00.000Z");
  assert.equal(slotStartInstant("2026-10-24", "10:00").toISOString(), "2026-10-24T08:00:00.000Z");
});

test("legacy slot names and missing slot", () => {
  assert.equal(slotStartInstant("2026-12-03", "morning").toISOString(), "2026-12-03T07:00:00.000Z");
  assert.equal(slotStartInstant("2026-12-03", undefined).toISOString(), "2026-12-03T07:00:00.000Z");
});

test("the cache is keyed by time zone (config change is honoured)", () => {
  const original = OPERATIONS.timezone;
  try {
    assert.equal(slotStartInstant("2026-12-03", "08:00").toISOString(), "2026-12-03T07:00:00.000Z");
    OPERATIONS.timezone = "UTC";
    assert.equal(slotStartInstant("2026-12-03", "08:00").toISOString(), "2026-12-03T08:00:00.000Z");
  } finally {
    OPERATIONS.timezone = original;
  }
  assert.equal(slotStartInstant("2026-12-03", "08:00").toISOString(), "2026-12-03T07:00:00.000Z");
});

// A new Intl.DateTimeFormat per call costs ~130 µs (50k calls ≈ 6–7 s); with
// the cache 50k calls take ~0.3 s. The generous bound only catches a regression.
test("performance: 50k calls stay under 2 s (no formatter per call)", () => {
  const started = performance.now();
  for (let i = 0; i < 50_000; i++) slotStartInstant(`2026-12-${String((i % 28) + 1).padStart(2, "0")}`, "09:30");
  assert.ok(performance.now() - started < 2000, `took ${Math.round(performance.now() - started)} ms`);
});
