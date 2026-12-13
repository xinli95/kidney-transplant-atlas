import { initRisk, pauseRisk } from "./risk.js";

const $ = selector => document.querySelector(selector);
const fmt = value => value == null ? "—" : new Intl.NumberFormat("en-US").format(value);
const pct = value => (value * 100).toFixed(1) + "%";
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);
const translated = Object.fromEntries(("AL 阿拉巴马,AK 阿拉斯加,AZ 亚利桑那,AR 阿肯色,CA 加利福尼亚,CO 科罗拉多,CT 康涅狄格,DE 特拉华,DC 哥伦比亚特区,FL 佛罗里达,GA 佐治亚,HI 夏威夷,ID 爱达荷,IL 伊利诺伊,IN 印第安纳,IA 艾奥瓦,KS 堪萨斯,KY 肯塔基,LA 路易斯安那,ME 缅因,MD 马里兰,MA 马萨诸塞,MI 密歇根,MN 明尼苏达,MS 密西西比,MO 密苏里,MT 蒙大拿,NE 内布拉斯加,NV 内华达,NH 新罕布什尔,NJ 新泽西,NM 新墨西哥,NY 纽约,NC 北卡罗来纳,ND 北达科他,OH 俄亥俄,OK 俄克拉何马,OR 俄勒冈,PA 宾夕法尼亚,RI 罗得岛,SC 南卡罗来纳,SD 南达科他,TN 田纳西,TX 得克萨斯,UT 犹他,VT 佛蒙特,VA 弗吉尼亚,WA 华盛顿,WV 西弗吉尼亚,WI 威斯康星,WY 怀俄明,PR 波多黎各").split(",").map(pair => pair.split(" ")));
const aliases = { CA: "加州", TX: "德州", FL: "佛州", NY: "纽约州", DC: "华盛顿特区" };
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
  return kind === "state" ? translated[item.code] + " · " + item.code : item.name;
}
function entityText(item, kind) {
  const label = entityLabel(item, kind);
  if (kind === "opo") return label + " · 回收 " + fmt(item.recovered) + " 枚";
  return label + (item.wait == null ? " · SRTR 未列中心" : " · " + fmt(item.wait) + " 项等候登记");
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
    const label = county.name + " · 共享服务区 " + county.agencies.join(" / ");
    area.addEventListener("pointermove", event => showTip(event, label));
    area.addEventListener("pointerleave", () => { tooltip.hidden = true; });
    const title = svg("title", {});
    title.textContent = label;
    area.append(title);
    $("#shared-shapes").append(area);
  }
}

function legend(type) {
  const title = type === "wait" ? "等候登记" : "回收供移植";
  const entries = bounds[type].map((floor, index) => {
    const ceiling = bounds[type][index + 1];
    const range = ceiling != null ? fmt(floor) + "–" + fmt(ceiling - 1) : fmt(floor) + "+";
    return '<i title="' + range + '" style="background:' + colors[type][index] + '"></i>';
  });
  return '<span class="legend-item"><strong>' + title + '</strong><span class="legend-steps" role="img" aria-label="' +
    title + '色阶，起点 ' + bounds[type].map(fmt).join("、") + '">' + entries.join("") + '</span> ' + fmt(bounds[type].at(-1)) + '+</span>';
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
    legend("supply") + '<span><i class="shared-swatch"></i> 共享县</span>' :
    legend("wait") + (mode === "both" ? '<span><i class="dot amber"></i> OPO 圆点 · 面积对应回收量</span>' : '<span>按中心所在州 · 2025 年末</span>');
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
    const matches = [...data.statesRanked, ...data.oposRanked].filter(({ kind, item }) => {
      const fields = [item.code, item.name, item.city, item.state];
      if (kind === "state") fields.push(translated[item.code], aliases[item.code]);
      return fields.some(value => value?.toLowerCase().includes(query));
    });
    side.innerHTML = '<h2>搜索结果</h2><p>' + (matches.length ? matches.length + " 项匹配" : "没有匹配的州或 OPO。") +
      '</p><ul class="result-list">' + matches.map(entry => row(entry)).join("") + '</ul>';
    return;
  }
  if (!selected) {
    const ranking = currentRanking().filter(entry => entry.item.wait != null || entry.kind === "opo");
    const max = ranking[0].item.wait ?? ranking[0].item.recovered;
    const supply = mode === "supply";
    side.innerHTML = '<h2>' + (supply ? "OPO 回收量排名" : "等候登记排名") + '</h2><p>' +
      (supply ? "2025 全年 · 55 家 OPO" : "2025 年末 · 按登记中心州别") + '</p><ol class="rank-list ' +
      (supply ? "supply" : "") + '">' + ranking.map(entry => row(entry, max)).join("") + '</ol>';
    return;
  }
  const { kind, code } = selected;
  const item = (kind === "state" ? data.stateByCode : data.opoByCode).get(code);
  const back = '<button type="button" class="action small" data-clear="true">返回排名</button>';
  if (kind === "state") {
    const centerRows = (item.centers ?? []).map(center => "<li><span>" + escape(center[1] || center[0]) +
      "</span><b>" + fmt(center[2]) + "</b></li>").join("");
    side.innerHTML = back + '<h2>' + escape(entityLabel(item, kind)) + '</h2><p>' + escape(item.name) +
      '</p>' + (item.wait == null ? '<p>这份 SRTR 报表未列该地的肾移植中心。</p>' :
        '<dl class="fact-grid"><dt>年末等候登记</dt><dd>' + fmt(item.wait) + '</dd><dt>全年新增登记</dt><dd>' +
        fmt(item.new) + '</dd><dt>报告中心</dt><dd>' + fmt(item.centers.length) +
        '</dd></dl><h3>各中心年末等候登记</h3><ul class="center-list">' + centerRows + '</ul>');
  } else {
    side.innerHTML = back + '<h2>' + escape(item.name) + '</h2><p>' + escape([code, item.city, item.state].join(" · ")) +
      '</p><dl class="fact-grid"><dt>回收供移植</dt><dd>' + fmt(item.recovered) + '</dd><dt>已用于移植</dt><dd>' +
      fmt(item.used) + '</dd><dt>未用于移植</dt><dd>' + fmt(item.unused) + '</dd><dt>未移植占回收量</dt><dd>' +
      pct(item.unused / item.recovered) + '</dd><dt>报告服务县及同级辖区</dt><dd>' + fmt(item.countyCount) +
      '</dd></dl><p><a href="https://srtr.hrsa.gov/report/opo/' + code.toLowerCase() + '" target="_blank" rel="noopener">查看 SRTR 机构报告</a></p>';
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
    $("#unused-caption").textContent = fmt(data.national.unused) + " 枚 · 占回收供移植肾脏";
    buildMap();
    renderMap();
    renderSide();
    $("#map-loading").hidden = true;
    for (const button of downloadButtons) button.disabled = false;
  } catch (error) {
    $("#map-loading").textContent = "地图数据未能加载，请重新载入页面。";
    console.error(error);
  }
}
load();
