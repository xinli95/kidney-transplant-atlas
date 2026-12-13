import model from "./data/risk-model.js";

export const horizon = model.horizon;
const pendingOnly = { nonuse: 0, placement: 0, pending: 1 };

function intervalProbabilities(stage, inputs) {
  const values = stage.features.map(feature => inputs[feature]);
  const logits = stage.coefficients.map((row, outcome) =>
    row.reduce((sum, coefficient, i) => sum + coefficient * values[i], stage.intercepts[outcome]));
  const max = Math.max(...logits);
  const weights = logits.map(logit => Math.exp(logit - max));
  const sum = weights.reduce((total, weight) => total + weight, 0);
  return Object.fromEntries(model.outcomes.map((outcome, i) => [outcome, weights[i] / sum]));
}

// The second interval's outcomes are conditional on reaching it in the risk set.
function combine(first, second) {
  return {
    nonuse: first.nonuse + first.pending * second.nonuse,
    placement: first.placement + first.pending * second.placement,
    pending: first.pending * second.pending,
  };
}

function throughHorizon(intervals) {
  const results = Array(horizon + 1);
  results[horizon] = pendingOnly;
  for (let hour = horizon - 1; hour >= 0; hour--) {
    results[hour] = combine(intervals[hour], results[hour + 1]);
  }
  return results;
}

export function buildRiskReplay({ kdri, creatinine, dcd, clamp, offers }) {
  const inRunClamp = clamp > 0 && clamp < horizon;
  const baseline = { kdri, creatinine, dcd: Number(dcd), citOnset: clamp < 0 ? -clamp : 0 };
  let snapshot = null;
  if (inRunClamp) {
    const responses = offers.filter(([hour]) => hour <= clamp);
    const declines = responses.filter(([, response]) => response === "decline").length;
    snapshot = {
      clampHour: clamp,
      responseCount: responses.length,
      declineShare: responses.length ? declines / responses.length : 0,
    };
  }

  const baselineIntervals = Array.from({ length: horizon }, (_, stageHour) =>
    intervalProbabilities(model.baseline, { ...baseline, stageHour }));
  const stitchedIntervals = snapshot ? baselineIntervals.map((probabilities, hour) =>
    hour < clamp ? probabilities : intervalProbabilities(model.postClamp, {
      ...baseline, ...snapshot, stageHour: hour - clamp,
    })) : baselineIntervals;

  // Forecasts made before an in-run clamp cannot use its timing or its responses.
  const baselineForecast = throughHorizon(baselineIntervals);
  const stitchedForecast = snapshot ? throughHorizon(stitchedIntervals) : baselineForecast;
  const points = [];
  let cumulative = pendingOnly;
  for (let hour = 0; hour <= horizon; hour++) {
    const postClamp = inRunClamp && hour >= clamp;
    points.push({
      postClamp,
      coldHours: clamp !== null && hour >= clamp ? hour - clamp : null,
      conditional: postClamp ? stitchedForecast[hour] : baselineForecast[hour],
      cumulative,
    });
    if (hour < horizon) cumulative = combine(cumulative, stitchedIntervals[hour]);
  }
  return { points, snapshot };
}
