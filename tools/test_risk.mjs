import assert from "node:assert/strict";
import test from "node:test";
import { buildRiskReplay, horizon } from "../docs/risk-model.js";

const match = {
  kdri: 1.8,
  creatinine: 1.6,
  dcd: true,
  clamp: 12,
  offers: [[2, "review"], [4, "decline"], [12, "decline"], [13, "review"]],
};
const tolerance = 1e-12;
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} should equal ${expected}`);
}

test("each curve conserves probability and cumulative event risks never decrease", () => {
  const { points } = buildRiskReplay(match);
  assert.equal(points.length, horizon + 1);
  for (const [hour, { cumulative, conditional }] of points.entries()) {
    for (const distribution of [cumulative, conditional]) {
      const values = Object.values(distribution);
      assert.ok(values.every(value => Number.isFinite(value) && value >= 0 && value <= 1));
      close(values.reduce((sum, value) => sum + value), 1);
    }
    if (hour > 0) {
      assert.ok(cumulative.nonuse >= points[hour - 1].cumulative.nonuse);
      assert.ok(cumulative.placement >= points[hour - 1].cumulative.placement);
    }
  }
  assert.deepEqual(points[0].cumulative, { nonuse: 0, placement: 0, pending: 1 });
  assert.deepEqual(points[horizon].conditional, { nonuse: 0, placement: 0, pending: 1 });
});

test("cross-clamp snapshots include responses at cross-clamp and exclude all later responses", () => {
  const original = buildRiskReplay(match);
  const later = buildRiskReplay({
    ...match,
    offers: [...match.offers.slice(0, 3), [13, "decline"], [15, "decline"]],
  });
  const earlier = buildRiskReplay({ ...match, offers: [[2, "review"], [12, "review"]] });

  assert.deepEqual(original.snapshot, { clampHour: 12, responseCount: 3, declineShare: 2 / 3 });
  assert.deepEqual(original, later);
  assert.deepEqual(original.points.slice(0, 12), earlier.points.slice(0, 12));
  assert.equal(original.points[11].postClamp, false);
  assert.equal(original.points[12].postClamp, true);
  assert.equal(original.points[12].coldHours, 0);
  assert.equal(original.points[22].coldHours, 10);
  assert.notEqual(original.points[12].conditional.nonuse, earlier.points[12].conditional.nonuse);
});

test("the baseline forecast has no knowledge of a future clamp and the updated CIF is stitched at clamp", () => {
  const { points } = buildRiskReplay(match);
  const baseline = buildRiskReplay({ ...match, clamp: null }).points;
  const clamp = points[match.clamp];
  const end = points[horizon].cumulative;

  close(points[0].conditional.nonuse, baseline[horizon].cumulative.nonuse);
  assert.deepEqual(points.slice(0, 12), baseline.slice(0, 12));
  assert.deepEqual(clamp.cumulative, baseline[12].cumulative);
  for (const event of ["nonuse", "placement"]) {
    close(end[event], clamp.cumulative[event] + clamp.cumulative.pending * clamp.conditional[event]);
  }
  close(end.pending, clamp.cumulative.pending * clamp.conditional.pending);
});

test("clamps already present at match start use baseline with accrued cold time", () => {
  const preClamped = buildRiskReplay({ ...match, clamp: -4 });
  const unknownClamp = buildRiskReplay({ ...match, clamp: null });

  assert.equal(preClamped.snapshot, null);
  assert.ok(preClamped.points.every(point => !point.postClamp));
  assert.equal(preClamped.points[0].coldHours, 4);
  assert.equal(unknownClamp.points[0].coldHours, null);
  assert.notEqual(preClamped.points[0].conditional.nonuse, unknownClamp.points[0].conditional.nonuse);
});
