import { buildRiskReplay, horizon } from "./risk-model.js";

const series = [
  { key: "nonuse", name: "Nonuse", color: "#ffbf7a" },
  { key: "placement", name: "Placement", color: "#71d9cc" },
  { key: "pending", name: "Still being offered", color: "#a8b6cd" },
];
const cumulativeColor = "#d6afff";
const scenarios = {
  difficult: {
    kdri: 1.95, creatinine: 2.1, dcd: true, clamp: 13,
    offers: [[4, "decline"], [7, "decline"], [9, "decline"], [11, "decline"], [12, "decline"], [16, "review"], [22, "decline"], [33, "decline"]],
  },
  mixed: {
    kdri: 1.42, creatinine: 1.35, dcd: true, clamp: 15,
    offers: [[4, "review"], [9, "decline"], [12, "decline"], [14, "review"], [16, "decline"], [22, "review"], [28, "decline"], [38, "review"]],
  },
  favorable: {
    kdri: 0.94, creatinine: 0.9, dcd: false, clamp: 10,
    offers: [[3, "review"], [6, "review"], [9, "review"], [12, "decline"], [17, "review"], [22, "review"], [34, "review"]],
  },
};
const text = {
  decline: "Transplant center declined the offer",
  review: "Transplant center continued evaluating the offer",
  clamp: "Cross-clamp started the cold ischemia clock. The model captured the response snapshot.",
  start: "Match run started and baseline donor data were recorded",
};
const $ = selector => document.querySelector(selector);
const percent = (value, digits = 1) => (100 * value).toFixed(digits) + "%";
let timer;
let replay;

function plot(scenario, current, points) {
  const x = hour => 58 + hour / horizon * 618;
  const y = probability => 236 - probability * 190;
  const point = (hour, prob) => x(hour).toFixed(2) + "," + y(prob).toFixed(2);
  const grid = [0, .25, .5, .75, 1].map(prob =>
    '<path d="M58,' + y(prob) + 'H676" stroke="#2c4453"/><text x="48" y="' + (y(prob) + 4) +
    '" text-anchor="end">' + percent(prob, 0) + '</text>').join("");
  const xlabels = [0, 12, 24, 36, 48, 60, 72].map(hour =>
    '<text x="' + x(hour) + '" y="259" text-anchor="middle">' + hour + ' h</text>').join("");
  const visible = points.slice(0, current + 1);
  const renderLine = (value, color, dash) => {
    const coordinates = visible.map((estimate, hour) => point(hour, value(estimate))).join(" ");
    const dashed = dash ? ' stroke-dasharray="6 5"' : "";
    return '<polyline points="' + coordinates + '" fill="none" stroke="' + color +
      '" stroke-width="2.6" stroke-linejoin="round"' + dashed + '/>' +
      '<circle cx="' + x(current) + '" cy="' + y(value(visible.at(-1))) + '" r="4" fill="' + color +
      '" stroke="#111d28" stroke-width="1.5"/>';
  };
  const curves = series.map(({ key, color }) => renderLine(estimate => estimate.conditional[key], color)).join("");
  const cumulative = renderLine(estimate => estimate.cumulative.nonuse, cumulativeColor, true);
  const clampMarker = visible.at(-1).postClamp ?
    '<path d="M' + x(scenario.clamp) + ',46V236" stroke="#a7bac5" stroke-dasharray="4 5"/>' +
    '<text x="' + (x(scenario.clamp) + 3) + '" y="30" fill="#a7bac5">Cross-clamp</text>' : "";
  return '<svg viewBox="0 0 705 270" role="img" aria-label="Solid lines show conditional probabilities through hour 72. The dashed line shows cumulative nonuse from match run start.">' +
    '<rect x="58" y="46" width="' + (x(current) - 58) + '" height="190" fill="#152734"/>' +
    '<g fill="#a9bac7" font-size="12" font-family="system-ui,sans-serif">' + grid + xlabels + clampMarker +
    '<path d="M' + x(current) + ',46V236" stroke="#c9d8e4" stroke-opacity=".55" stroke-dasharray="2 4"/>' +
    curves + cumulative + '</g></svg>';
}

function render() {
  const scenario = scenarios[$("#scenario").value];
  const current = Number($("#risk-time").value);
  const { points, snapshot } = replay;
  const estimate = points[current];
  $("#risk-hour").textContent = current + " / " + horizon + " hr";
  $("#risk-time").setAttribute("aria-valuetext", "Hour " + current + " of " + horizon);
  $("#risk-stats").innerHTML = series.map(({ key, name, color }) => '<div class="risk-stat" style="--series:' + color + '">' + name +
    '<strong>' + percent(estimate.conditional[key]) + '</strong></div>').join("");
  $("#risk-reference-value").textContent = percent(estimate.cumulative.nonuse);
  $("#risk-horizon-note").hidden = current !== horizon;
  $("#risk-plot").innerHTML = plot(scenario, current, points);
  $("#risk-stage").textContent = estimate.postClamp ? "Post-clamp model" : "Baseline model";
  $("#risk-facts").innerHTML =
    '<dt>Kidney Donor Risk Index (KDRI)</dt><dd>' + scenario.kdri.toFixed(2) +
    '</dd><dt>Creatinine</dt><dd>' + scenario.creatinine.toFixed(2) + ' mg/dL</dd><dt>DCD donor</dt><dd>' +
    (scenario.dcd ? "Yes" : "No") + '</dd><dt>Cold ischemia time (CIT)</dt><dd>' +
    (estimate.coldHours === null ? "Before cross-clamp" : estimate.coldHours + " hr") + "</dd>" +
    (estimate.postClamp ? '<dt>Responses at cross-clamp</dt><dd>' + snapshot.responseCount +
      '</dd><dt>Decline share at cross-clamp</dt><dd>' + (snapshot.responseCount ? percent(snapshot.declineShare, 0) : "—") +
      '</dd>' : "");
  const events = [[0, "start"], ...scenario.offers, [scenario.clamp, "clamp"]].sort(([a], [b]) => a - b);
  $("#risk-events").innerHTML = events.map(([hour, key]) =>
    '<li' + (hour > current ? ' class="pending"' : '') + '><time>Hour ' + hour + '</time><span>' + text[key] +
    (hour > scenario.clamp && hour <= current ? '<small class="event-context">Shown for context only</small>' : "") +
    '</span></li>').join("");
}

function loadScenario() {
  replay = buildRiskReplay(scenarios[$("#scenario").value]);
  render();
}

export function pauseRisk() {
  clearInterval(timer);
  timer = undefined;
  $("#risk-play").textContent = "Play";
}

export function initRisk() {
  const slider = $("#risk-time");
  slider.max = horizon;
  slider.addEventListener("input", () => { pauseRisk(); render(); });
  $("#scenario").addEventListener("change", () => { pauseRisk(); loadScenario(); });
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
  loadScenario();
}
