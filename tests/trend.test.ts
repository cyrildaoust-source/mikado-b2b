import test from "node:test";
import assert from "node:assert/strict";
import {
  DAY,
  KPI_PERIODS,
  readKpiPeriod,
  levelByWeek,
  sparkPoints,
  sumByWeek,
  weekEnds,
} from "../app/domain/trend";

const now = new Date("2026-12-14T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

test("tendance : douze fins de semaine, la dernière maintenant", () => {
  const ends = weekEnds(now);
  assert.equal(ends.length, 12);
  assert.equal(ends[11].getTime(), now.getTime());
  assert.equal(ends[10].getTime(), daysAgo(7).getTime());
});

test("tendance : un flux se range dans sa semaine, hors fenêtre il est ignoré", () => {
  const v = sumByWeek(
    [
      { at: daysAgo(1), value: 100 },
      { at: daysAgo(3), value: 50 },
      { at: daysAgo(8) },
      { at: daysAgo(200), value: 999 },
      { at: null, value: 999 },
    ],
    now,
  );
  assert.equal(v[11], 150);
  assert.equal(v[10], 1);
  assert.equal(
    v.reduce((a, b) => a + b, 0),
    151,
  );
});

test("tendance : un stock compte ce qui est ouvert à chaque fin de semaine", () => {
  const v = levelByWeek(
    [
      { from: daysAgo(20), to: null, value: 10 },
      { from: daysAgo(20), to: daysAgo(10), value: 5 },
      { from: daysAgo(2), to: null },
    ],
    now,
  );
  assert.equal(v[11], 11);
  assert.equal(v[9], 15);
  assert.equal(v[0], 0);
});

test("tendance : la courbe tient dans sa boîte, plate au milieu", () => {
  const pts = sparkPoints([0, 5, 10], 100, 28);
  assert.deepEqual(
    pts.map((p) => p.x),
    [0, 50, 100],
  );
  assert.ok(pts.every((p) => p.y >= 0 && p.y <= 28));
  assert.ok(pts[2].y < pts[0].y);
  assert.ok(sparkPoints([0, 0], 100, 28).every((p) => p.y === 14));
});

test("période des chiffres : 7, 30 ou 90 jours, 30 par défaut", () => {
  assert.equal(readKpiPeriod("7"), 7);
  assert.equal(readKpiPeriod("90"), 90);
  assert.equal(readKpiPeriod("365"), 30);
  assert.equal(readKpiPeriod(null), 30);
});

test("période des chiffres : un point par jour, la courbe couvre la période", () => {
  const { points, step } = KPI_PERIODS[7];
  const ends = weekEnds(now, points, step);
  assert.equal(ends.length, 7);
  assert.equal(ends[6].getTime(), now.getTime());
  assert.equal(now.getTime() - ends[0].getTime(), 6 * DAY);
  const flow = sumByWeek(
    [{ at: daysAgo(0.5), value: 3 }, { at: daysAgo(3.5) }, { at: daysAgo(10) }],
    now,
    points,
    step,
  );
  assert.deepEqual(flow, [0, 0, 0, 1, 0, 0, 3]);
  const stock = levelByWeek(
    [{ from: daysAgo(2.5), to: null }],
    now,
    points,
    step,
  );
  assert.deepEqual(stock, [0, 0, 0, 0, 1, 1, 1]);
});
