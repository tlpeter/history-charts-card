import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { VERSION, axis, bucketAt, buckets, compare, kindOf, local, matching, parts, pieces, shiftYears, startOf, timeTicks, trend, usage, words } from "../history-charts-card.js";

const NL = "Europe/Amsterdam", HOUR = 3600000, at = text => Date.parse(text);

test("local dates follow the clock of the house, also when the clock changes", () => {
  assert.equal(local(NL, 2026, 1, 1), at("2025-12-31T23:00Z"));
  assert.equal(local(NL, 2026, 7, 1), at("2026-06-30T22:00Z"));
  assert.equal(local(NL, 2026, 3, 30) - local(NL, 2026, 3, 29), 23 * HOUR);
  assert.equal(local(NL, 2026, 10, 26) - local(NL, 2026, 10, 25), 25 * HOUR);
  assert.equal(local("America/New_York", 2026, 1, 1), at("2026-01-01T05:00Z"));
  assert.equal(parts(at("2026-12-31T23:30Z"), NL).year, 2027);
  assert.equal(shiftYears(local(NL, 2026, 3, 29), -1, NL), local(NL, 2025, 3, 29));
});

test("bars: 24 hours, 7 days of hours, 31 days and 365 days", () => {
  const now = at("2026-11-02T10:30Z");
  for (const [view, count] of [["day", 24], ["week", 168], ["month", 31], ["year", 365]]) assert.equal(buckets(view, startOf(view, now, NL, "counter"), now, NL).length, count, view);
  const days = buckets("month", startOf("month", now, NL, "counter"), now, NL);
  assert.ok(days.every(ms => parts(ms, NL).hour === 0));
  assert.equal(bucketAt(days, days[3] + HOUR), 3); assert.equal(bucketAt(days, days[0] - 1), -1);
});

test("axis: round numbers around the data", () => {
  assert.deepEqual(axis(18.2, 21.7, false).ticks, [18, 19, 20, 21, 22]);
  assert.deepEqual(axis(0, 0, true).ticks.at(0), 0);
  for (const [low, high, zero] of [[0.001, 0.004, true], [-3, 12, true], [1012, 1013, false], [5, 5, false], [-5, -5, false], [0, 23456, true], [0, 0, false]]) {
    const { ticks } = axis(low, high, zero); assert.ok(ticks[0] <= low && ticks.at(-1) >= high && ticks.length > 1 && ticks.length < 9, `${low} ${high} ${ticks}`);
  }
  assert.equal(axis(0, 1, true).digits, 2); assert.equal(axis(0, 8, true).digits, 0);
});

test("time axis: whole hours, days and months, without doubles", () => {
  const night = timeTicks(at("2026-10-24T12:00Z"), at("2026-10-25T12:00Z"), NL, 8);
  assert.equal(night.unit, "hour"); assert.equal(new Set(night.list).size, night.list.length);
  assert.ok(night.list.every(ms => parts(ms, NL).hour % 3 === 0));
  assert.equal(timeTicks(at("2026-10-01T00:00Z"), at("2026-10-31T00:00Z"), NL, 7).unit, "day");
  const year = timeTicks(at("2025-12-30T00:00Z"), at("2026-12-30T00:00Z"), NL, 12);
  assert.equal(year.unit, "month"); assert.ok(year.list.every(ms => parts(ms, NL).day === 1));
});

test("compare: sums for meters, averages by days for measurements", () => {
  const rows = [[2025, 1, 10], [2025, 2, 20], [2026, 1, 5], [2026, 4, 7]].map(([y, m, value]) => ({ start: local(NL, y, m), value }));
  const now = at("2026-04-15T00:00Z");
  assert.deepEqual(compare(rows, "year", NL, false, now), [{ year: 2025, whole: [false], values: [30] }, { year: 2026, whole: [false], values: [12] }]);
  assert.deepEqual(compare(rows, "month", NL, false, now).map(y => y.whole.slice(0, 4)), [[false, true, false, false], [true, false, false, false]], "the first and the current month are not whole");
  assert.deepEqual(compare(rows, "quarter", NL, false)[1].values, [5, 7, null, null]);
  assert.equal(compare(rows, "month", NL, false)[0].values.length, 12);
  assert.ok(Math.abs(compare(rows, "quarter", NL, true)[0].values[0] - (10 * 31 + 20 * 28) / 59) < 1e-9);
});

test("switches: time and times on; unavailable is not off", () => {
  const rows = [{ s: "on", lu: 0 }, { s: "off", lu: 100 }, { s: "on", lu: 200 }, { s: "on", lu: 250 }, { s: "unavailable", lu: 300 }, { s: "off", lu: 400 }];
  const list = pieces(rows, 50000, 500000);
  assert.deepEqual(list.map(p => [p.state, p.on, p.from, p.to]), [["on", true, 50000, 100000], ["off", false, 100000, 200000], ["on", true, 200000, 300000], ["unavailable", null, 300000, 400000], ["off", false, 400000, 500000]]);
  assert.deepEqual(usage(list, 50000, 500000), { time: 150000, times: 1 });
  assert.deepEqual(pieces(undefined, 0, 1), []);
});

test("kinds", () => {
  const s = (attributes, state = "1") => ({ state, attributes });
  assert.equal(kindOf("sensor.a", s({ state_class: "total_increasing" })), "counter");
  assert.equal(kindOf("sensor.a", undefined, { has_sum: true }), "counter");
  assert.equal(kindOf("sensor.a", s({ unit_of_measurement: "°C" })), "measure");
  assert.equal(kindOf("light.a", s({}, "on")), "switch");
  assert.equal(kindOf("sensor.a", s({}, "hello")), null);
});

test("version and words", () => {
  const code = readFileSync(new URL("../history-charts-card.js", import.meta.url), "utf8"), { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
  assert.equal(VERSION, version); assert.ok(code.startsWith(`/* History Charts Card ${version}\n`));
  assert.match(readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8"), new RegExp(`^## ${version.replaceAll(".", "\\.")}$`, "m"));
  for (const [, text] of code.matchAll(/\bt\("([^"]+)"/g)) assert.ok(text in words, `No Dutch text for: ${text}`);
});

test("the right axis has as many lines as the left one", () => {
  for (const [low, high, count] of [[42, 64, 5], [0.1, 0.13, 4], [50, 50, 6], [980, 1040, 3], [-4, 9, 7]]) { const { ticks } = matching(low, high, count); assert.equal(ticks.length, count); assert.ok(ticks[0] <= low && ticks.at(-1) >= high, `${low} ${high} ${ticks}`); }
});

test("trend: a straight line stays the same line", () => {
  const f = trend([[0, 1], [1, 3], [2, 5]]); assert.ok(Math.abs(f(10) - 21) < 1e-9);
  assert.equal(trend([[1, 1]]), null);
});
