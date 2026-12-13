const horizon = 72;
const series = [
  { key: "nonuse", name: "Nonuse", color: "#ffbf7a" },
  { key: "placement", name: "Placement", color: "#71d9cc" },
  { key: "pending", name: "Still being offered", color: "#a8b6cd" },
];
const scenarios = {
  difficult: {
    kdpi: 92, clamp: 13,
    offers: [[4, "decline"], [9, "decline"], [15, "decline"], [18, "decline"], [22, "decline"], [27, "review"], [33, "decline"], [42, "decline"]],
  },
  mixed: {
    kdpi: 64, clamp: 15,
    offers: [[4, "review"], [9, "decline"], [16, "decline"], [22, "review"], [28, "decline"], [38, "review"]],
  },
  favorable: {
    kdpi: 34, clamp: 10,
    offers: [[3, "review"], [6, "review"], [12, "decline"], [17, "review"], [22, "review"], [34, "review"]],
  },
};
const text = { decline: "Transplant center declined the offer", review: "Transplant center continued evaluating the offer", clamp: "Cross-clamp started the cold ischemia clock", start: "Match run started and baseline donor data were recorded" };
const hours = Array.from({ length: horizon + 1 }, (_, hour) => hour);
const $ = selector => document.querySelector(selector);
let timer;

export function probabilities(scenario, hour) {
  const postClamp = hour >= scenario.clamp;
  const coldHours = postClamp ? hour - scenario.clamp : 0;
  const answers = scenario.offers.filter(([at]) => at <= hour);
  const declines = answers.filter(([, outcome]) => outcome === "decline").length;
  const reviews = answers.length - declines;

  // Explicitly synthetic cause-specific hourly hazards; no trained model is loaded.
  const donorScore = scenario.kdpi / 100;
  const nonuseRate = postClamp ?
    (0.002 + 0.006 * donorScore) * Math.exp(Math.min(3, 0.055 * coldHours + 0.18 * declines - 0.13 * reviews)) :
    0.002 + 0.006 * donorScore;
  const placementRate = postClamp ?
    (0.033 - 0.017 * donorScore) * Math.exp(Math.max(-3, -0.04 * coldHours - 0.13 * declines + 0.19 * reviews)) :
    0.037 - 0.020 * donorScore;
  const totalRate = nonuseRate + placementRate;
  const resolved = -Math.expm1(-totalRate * (horizon - hour));
  return {
    nonuse: resolved * nonuseRate / totalRate,
    placement: resolved * placementRate / totalRate,
    pending: 1 - resolved,
    coldHours,
    postClamp,
    declines,
    reviews,
  };
}

function plot(scenario, current, flaggedAt, estimates) {
  const x = hour => 58 + hour / horizon * 618;
  const y = probability => 236 - probability * 190;
  const point = (hour, prob) => x(hour).toFixed(2) + "," + y(prob).toFixed(2);
  const grid = [0, .25, .5, .75, 1].map(prob =>
    '<path d="M58,' + y(prob) + 'H676" stroke="#2c4453"/><text x="48" y="' + (y(prob) + 4) +
    '" text-anchor="end">' + Math.round(100 * prob) + '%</text>').join("");
  const xlabels = [0, 12, 24, 36, 48, 60, 72].map(hour =>
    '<text x="' + x(hour) + '" y="259" text-anchor="middle">' + hour + ' h</text>').join("");
  const curves = series.map(({ key, color }) => {
    const before = hours.slice(0, current + 1).map(hour => point(hour, estimates[hour][key])).join(" ");
    return '<polyline points="' + before + '" fill="none" stroke="' + color + '" stroke-width="2.6" stroke-linejoin="round"/>' +
      '<circle cx="' + x(current) + '" cy="' + y(estimates[current][key]) + '" r="4" fill="' + color + '" stroke="#111d28" stroke-width="1.5"/>';
  }).join("");
  const marker = (hour, color, dash, label, position) =>
    '<path d="M' + x(hour) + ',46V236" stroke="' + color + '" stroke-dasharray="' + dash + '"/>' +
    '<text x="' + (x(hour) + 3) + '" y="' + position + '" fill="' + color + '">' + label + '</text>';
  return '<svg viewBox="0 0 705 270" role="img" aria-label="Competing outcome probabilities for a synthetic case, through the current playback time">' +
    '<rect x="58" y="46" width="' + (x(current) - 58) + '" height="190" fill="#152734"/>' +
    '<g fill="#a9bac7" font-size="12" font-family="system-ui,sans-serif">' + grid + xlabels +
    marker(scenario.clamp, "#a7bac5", "4 5", "Cross-clamp", 26) +
    (flaggedAt == null ? "" : marker(flaggedAt, "#ffbf7a", "4 4", "First flag", 42)) +
    '<path d="M' + x(current) + ',46V236" stroke="#c9d8e4" stroke-opacity=".55" stroke-dasharray="2 4"/>' +
    curves + '</g></svg>';
}

function render() {
  const scenario = scenarios[$("#scenario").value];
  const current = Number($("#risk-time").value);
  const estimates = hours.map(hour => probabilities(scenario, hour));
  const values = estimates[current];
  const flaggedAt = estimates.findIndex(({ nonuse, placement }, hour) => hour <= current && nonuse > 0.25 && placement < 0.4);
  $("#risk-hour").textContent = current + " / " + horizon + " hr";
  $("#risk-time").setAttribute("aria-valuetext", current + " hr");
  $("#risk-stats").innerHTML = series.map(({ key, name, color }) => '<div class="risk-stat" style="--series:' + color + '">' + name +
    '<strong>' + (100 * values[key]).toFixed(1) + '%</strong></div>').join("");
  $("#risk-plot").innerHTML = plot(scenario, current, flaggedAt === -1 ? null : flaggedAt, estimates);
  $("#risk-stage").textContent = values.postClamp ? "Post-clamp · CEM" : "Baseline · BFM";
  $("#risk-facts").innerHTML = '<dt>Synthetic KDPI</dt><dd>' + scenario.kdpi + '%</dd><dt>Cold ischemia time (CIT)</dt><dd>' +
    (values.postClamp ? values.coldHours + " hr" : "Before cross-clamp") + '</dd><dt>Declined offers</dt><dd>' +
    values.declines + '</dd><dt>Review responses</dt><dd>' + values.reviews + '</dd>';
  const flag = flaggedAt === -1 ? "Example thresholds not yet met" : "First flag at hour " + flaggedAt;
  $("#risk-flag").innerHTML = '<strong>' + flag + '</strong><br>The paper’s example rule flags nonuse &gt; 25% and placement &lt; 40%.';
  const events = [[0, "start"], [scenario.clamp, "clamp"], ...scenario.offers].sort(([a], [b]) => a - b);
  $("#risk-events").innerHTML = events.map(([hour, key]) =>
    '<li' + (hour > current ? ' class="pending"' : '') + '><time>' + hour + ' hr</time>' + text[key] + '</li>').join("");
}
export function pauseRisk() {
  clearInterval(timer);
  timer = undefined;
  $("#risk-play").textContent = "Play";
}
export function initRisk() {
  const slider = $("#risk-time");
  slider.addEventListener("input", () => { pauseRisk(); render(); });
  $("#scenario").addEventListener("change", () => { pauseRisk(); render(); });
  $("#risk-play").addEventListener("click", () => {
    if (timer) {
      pauseRisk();
      return;
    }
    if (Number(slider.value) >= horizon) {
      slider.value = 0;
      render();
    }
    $("#risk-play").textContent = "Pause";
    timer = setInterval(() => {
      slider.value = Number(slider.value) + 1;
      render();
      if (Number(slider.value) >= horizon) pauseRisk();
    }, 310);
  });
  render();
}
