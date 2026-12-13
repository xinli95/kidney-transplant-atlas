import { initRisk, pauseRisk } from "./risk.js";

const $ = selector => document.querySelector(selector);
const fmt = value => value == null ? "—" : new Intl.NumberFormat("en-US").format(value);
const pct = value => (value * 100).toFixed(1) + "%";
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const colors = {
  wait: ["#182c3c", "#23515a", "#2c7b79", "#3b9e94", "#70cfc0"],
  supply: ["#352e2c", "#654837", "#8e5d3e", "#bd8050", "#e8aa70"],
};
const bounds = { wait: [0, 250, 1000, 2500, 5000], supply: [0, 250, 500, 900, 1300] };
const scaleColor = (type, value) => value == null ? "#1b2934" :
  colors[type][bounds[type].reduce((index, start, i) => value >= start ? i : index, 0)];
const atlas = $("#atlas");
const stage = $("#map-stage");
const tooltip = $("#map-tooltip");
const search = $("#atlas-search");
const side = $("#side-content");
let data;
let mode = "both";
let selected = null;
let view = { zoom: 1, x: 0, y: 0 };
let drag = null;
let suppressClick = 0;

function switchPage() {
  const hash = location.hash.slice(1);
  const page = ["map", "risk", "sources"].includes(hash) ? hash : "map";
  for (const link of document.querySelectorAll("[data-tab]")) {
    const active = link.dataset.tab === page;
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
    $("#" + link.dataset.tab + "-page").hidden = !active;
  }
  if (page !== "risk") pauseRisk();
  tooltip.hidden = true;
}
initRisk();
addEventListener("hashchange", switchPage);
switchPage();

function entityLabel(item, kind) {
  return kind === "state" ? item.name + " · " + item.code : item.name;
}
function entityText(item, kind) {
  const label = entityLabel(item, kind);
  if (kind === "opo") return label + " · " + fmt(item.recovered) + " kidneys recovered";
  return label + (item.wait == null ? " · No center listed in the SRTR report" : " · " + fmt(item.wait) + " waitlist registrations");
}
function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}
function showTip(event, label) {
  const box = stage.getBoundingClientRect();
  tooltip.textContent = label;
  tooltip.hidden = false;
  tooltip.style.left = Math.min(Math.max(6, event.clientX - box.left + 11), box.width - tooltip.offsetWidth - 6) + "px";
  const above = event.clientY - box.top - tooltip.offsetHeight - 12;
  tooltip.style.top = Math.max(5, above) + "px";
}
function bindShape(node, kind, item) {
  node.dataset.kind = kind;
  node.dataset.code = item.code;
  node.setAttribute("role", "button");
  node.setAttribute("tabindex", "0");
  node.setAttribute("aria-label", entityText(item, kind));
  node.addEventListener("pointermove", event => { if (!drag?.moved && event.pointerType !== "touch") showTip(event, entityText(item, kind)); });
  node.addEventListener("pointerleave", () => { tooltip.hidden = true; });
  node.addEventListener("click", () => { if (performance.now() >= suppressClick) select(kind, item.code); });
  node.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(kind, item.code);
    }
  });
}

function buildMap() {
  for (const item of data.states) {
    const shape = svg("path", { d: item.shape, class: "map-shape" });
    bindShape(shape, "state", item);
    $("#state-shapes").append(shape);
    if (!["RI", "CT", "NJ", "DE", "MD", "DC", "VT", "NH"].includes(item.code)) {
      const label = svg("text", { x: item.at[0], y: item.at[1], class: "map-state-label", dy: ".32em" });
      label.textContent = item.code;
      $("#state-labels").append(label);
    }
  }
  const maxSupply = Math.max(...data.opos.map(item => item.recovered));
  for (const item of data.opos) {
    const area = svg("path", { d: item.shape, class: "map-shape", fill: scaleColor("supply", item.recovered) });
    bindShape(area, "opo", item);
    $("#opo-shapes").append(area);
    const pin = svg("circle", { cx: item.at[0], cy: item.at[1], r: Math.sqrt(item.recovered / maxSupply) * 13, class: "opo-pin" });
    bindShape(pin, "opo", item);
    $("#opo-pins").append(pin);
  }
  for (const county of data.shared) {
    const area = svg("path", { d: county.shape, fill: "url(#shared-pattern)", class: "shared-shape" });
    const label = county.name + " · Shared service area " + county.agencies.join(" / ");
    area.addEventListener("pointermove", event => showTip(event, label));
    area.addEventListener("pointerleave", () => { tooltip.hidden = true; });
    const title = svg("title", {});
    title.textContent = label;
    area.append(title);
    $("#shared-shapes").append(area);
  }
}

function legend(type) {
  const title = type === "wait" ? "Waitlist registrations" : "Recovered for transplant";
  const entries = bounds[type].map((floor, index) => {
    const ceiling = bounds[type][index + 1];
    const range = ceiling != null ? fmt(floor) + "–" + fmt(ceiling - 1) : fmt(floor) + "+";
    return '<i title="' + range + '" style="background:' + colors[type][index] + '"></i>';
  });
  return '<span class="legend-item"><strong>' + title + '</strong><span class="legend-steps" role="img" aria-label="' +
    title + ' color scale. Bins start at ' + bounds[type].map(fmt).join(", ") + '">' + entries.join("") + '</span> ' + fmt(bounds[type].at(-1)) + '+</span>';
}

function renderMap() {
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  for (const shape of $("#state-shapes").children) {
    const item = data.stateByCode.get(shape.dataset.code);
    shape.setAttribute("fill", mode === "supply" ? "#182833" : scaleColor("wait", item.wait));
    shape.setAttribute("tabindex", mode === "supply" ? "-1" : "0");
  }
  $("#state-shapes").style.pointerEvents = mode === "supply" ? "none" : "";
  $("#opo-shapes").toggleAttribute("hidden", mode !== "supply");
  $("#shared-shapes").toggleAttribute("hidden", mode !== "supply");
  $("#opo-pins").toggleAttribute("hidden", mode !== "both");
  $("#state-labels").style.opacity = mode === "supply" ? ".55" : "1";
  for (const node of atlas.querySelectorAll("[data-kind]")) {
    const matching = selected?.code === node.dataset.code && selected.kind === node.dataset.kind;
    node.classList.toggle("selected", matching);
    node.setAttribute("aria-pressed", String(matching));
  }
  $("#map-legend").innerHTML = mode === "supply" ?
    legend("supply") + '<span><i class="shared-swatch"></i> Shared counties</span>' :
    legend("wait") + (mode === "both" ? '<span><i class="dot amber"></i> OPO circles sized by recovery volume</span>' : '<span>By transplant center state · Year-end 2025</span>');
}
function currentRanking() {
  return mode === "supply" ? data.oposRanked : data.statesRanked;
}
function row(entry, barMax) {
  const { kind, item } = entry;
  const value = kind === "state" ? item.wait : item.recovered;
  const bar = barMax && value != null ? '<span class="rank-bar"><i style="width:' + (100 * value / barMax).toFixed(1) + '%"></i></span>' : "";
  return '<li><button type="button" data-kind="' + kind + '" data-code="' + item.code + '"><span class="rank-name" title="' +
    escape(entityLabel(item, kind)) + '">' + escape(entityLabel(item, kind)) + '</span><strong>' + fmt(value) + '</strong>' + bar + '</button></li>';
}
function renderSide() {
  const query = search.value.trim().toLowerCase();
  if (query) {
    const matches = [...data.statesRanked, ...data.oposRanked].filter(({ item }) =>
      [item.code, item.name, item.city, item.state].some(value => value?.toLowerCase().includes(query)));
    side.innerHTML = '<h2>Search Results</h2><p>' + (matches.length ? matches.length + (matches.length === 1 ? " match" : " matches") : "No matching state or OPO.") +
      '</p><ul class="result-list">' + matches.map(entry => row(entry)).join("") + '</ul>';
    return;
  }
  if (!selected) {
    const ranking = currentRanking().filter(entry => entry.item.wait != null || entry.kind === "opo");
    const max = ranking[0].item.wait ?? ranking[0].item.recovered;
    const supply = mode === "supply";
    side.innerHTML = '<h2>' + (supply ? "Kidney Recovery by OPO" : "Waitlist Registrations by State") + '</h2><p>' +
      (supply ? "2025 · 55 OPOs" : "Year-end 2025 · By transplant center state") + '</p><ol class="rank-list ' +
      (supply ? "supply" : "") + '">' + ranking.map(entry => row(entry, max)).join("") + '</ol>';
    return;
  }
  const { kind, code } = selected;
  const item = (kind === "state" ? data.stateByCode : data.opoByCode).get(code);
  const back = '<button type="button" class="action small" data-clear="true">Back to rankings</button>';
  if (kind === "state") {
    const centerRows = (item.centers ?? []).map(center => "<li><span>" + escape(center[1] || center[0]) +
      "</span><b>" + fmt(center[2]) + "</b></li>").join("");
    side.innerHTML = back + '<h2>' + escape(entityLabel(item, kind)) + '</h2><p>2025 waitlist data</p>' +
      (item.wait == null ? '<p>The SRTR report lists no kidney transplant centers here.</p>' :
        '<dl class="fact-grid"><dt>Year-end waitlist registrations</dt><dd>' + fmt(item.wait) + '</dd><dt>New registrations in 2025</dt><dd>' +
        fmt(item.new) + '</dd><dt>Reporting centers</dt><dd>' + fmt(item.centers.length) +
        '</dd></dl><h3>Year-end waitlist by center</h3><ul class="center-list">' + centerRows + '</ul>');
  } else {
    side.innerHTML = back + '<h2>' + escape(item.name) + '</h2><p>' + escape([code, item.city, item.state].join(" · ")) +
      '</p><dl class="fact-grid"><dt>Recovered for transplant</dt><dd>' + fmt(item.recovered) + '</dd><dt>Transplanted</dt><dd>' +
      fmt(item.used) + '</dd><dt>Not transplanted</dt><dd>' + fmt(item.unused) + '</dd><dt>Share not transplanted</dt><dd>' +
      pct(item.unused / item.recovered) + '</dd><dt>Counties and county equivalents served</dt><dd>' + fmt(item.countyCount) +
      '</dd></dl><p><a href="https://srtr.hrsa.gov/report/opo/' + code.toLowerCase() + '" target="_blank" rel="noopener">View SRTR OPO report</a></p>';
  }
}
function select(kind, code) {
  selected = { kind, code };
  search.value = "";
  if (kind === "state" && mode === "supply") mode = "both";
  if (kind === "opo" && mode === "wait") mode = "supply";
  renderMap();
  renderSide();
  tooltip.hidden = true;
}
document.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
  if (!data) return;
  mode = button.dataset.mode;
  if ((mode === "supply" && selected?.kind === "state") || (mode === "wait" && selected?.kind === "opo")) selected = null;
  renderMap();
  renderSide();
  tooltip.hidden = true;
}));
search.addEventListener("input", () => { if (data) renderSide(); });
side.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.clear) {
    selected = null;
    renderMap();
    renderSide();
    side.querySelector("button")?.focus({ preventScroll: true });
  } else {
    select(button.dataset.kind, button.dataset.code);
    side.querySelector("[data-clear]")?.focus({ preventScroll: true });
  }
});

function setView(zoom, x, y) {
  const limit = (value, length) => Math.min(0, Math.max(length * (1 - zoom), value));
  view = { zoom, x: limit(x, 900), y: limit(y, 552) };
  $("#map-content").setAttribute("transform", "translate(" + view.x + "," + view.y + ") scale(" + zoom + ")");
  atlas.classList.toggle("is-zoomed", zoom > 1);
  $("#zoom-out").disabled = zoom === 1;
  $("#zoom-reset").disabled = zoom === 1;
  $("#zoom-in").disabled = zoom === 4;
  tooltip.hidden = true;
}
function zoomBy(scale) {
  const next = Math.min(4, Math.max(1, view.zoom * scale));
  setView(next, 450 - (450 - view.x) * next / view.zoom, 276 - (276 - view.y) * next / view.zoom);
}
$("#zoom-in").addEventListener("click", () => zoomBy(1.35));
$("#zoom-out").addEventListener("click", () => zoomBy(1 / 1.35));
$("#zoom-reset").addEventListener("click", () => setView(1, 0, 0));
setView(1, 0, 0);
atlas.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || view.zoom <= 1) return;
  drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, view };
});
addEventListener("pointermove", event => {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true;
  atlas.classList.add("is-dragging");
  const scale = atlas.getScreenCTM().a;
  setView(view.zoom, drag.view.x + dx / scale, drag.view.y + dy / scale);
});
function stopDrag(event) {
  if (drag && drag.id === event.pointerId) {
    if (drag.moved) suppressClick = performance.now() + 180;
    drag = null;
    atlas.classList.remove("is-dragging");
  }
}
addEventListener("pointerup", stopDrag);
addEventListener("pointercancel", stopDrag);

const csvQuote = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
function download(type) {
  const [header, rows] = type === "wait" ?
    [["state", "name", "waitlist_registrations_2025_12_31", "new_registrations_2025", "reporting_centers"],
      data.states.map(item => [item.code, item.name, item.wait, item.new, item.centers?.length])] :
    [["opo_code", "name", "office_city", "office_state", "kidneys_recovered_for_transplant_2025", "transplanted", "not_transplanted"],
      data.opos.map(item => [item.code, item.name, item.city, item.state, item.recovered, item.used, item.unused])];
  const blob = new Blob(["\uFEFF" + [header, ...rows].map(row => row.map(csvQuote).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "kidney-atlas-" + type + "-2025.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
const downloadButtons = document.querySelectorAll("[data-download]");
for (const button of downloadButtons) {
  button.disabled = true;
  button.addEventListener("click", () => download(button.dataset.download));
}

async function load() {
  try {
    const response = await fetch("data/atlas.json");
    if (!response.ok) throw new Error("Data HTTP " + response.status);
    data = await response.json();
    data.stateByCode = new Map(data.states.map(item => [item.code, item]));
    data.opoByCode = new Map(data.opos.map(item => [item.code, item]));
    data.statesRanked = data.states.map(item => ({ kind: "state", item })).sort((a, b) => (b.item.wait ?? -1) - (a.item.wait ?? -1));
    data.oposRanked = data.opos.map(item => ({ kind: "opo", item })).sort((a, b) => b.item.recovered - a.item.recovered);
    $("#total-wait").textContent = fmt(data.states.reduce((sum, item) => sum + (item.wait ?? 0), 0));
    $("#total-recovered").textContent = fmt(data.national.recovered);
    $("#total-unused").textContent = pct(data.national.unused / data.national.recovered);
    $("#unused-caption").textContent = fmt(data.national.unused) + " kidneys in 2025";
    buildMap();
    renderMap();
    renderSide();
    $("#map-loading").hidden = true;
    for (const button of downloadButtons) button.disabled = false;
  } catch (error) {
    $("#map-loading").textContent = "Map data could not load. Reload the page to try again.";
    console.error(error);
  }
}
load();
