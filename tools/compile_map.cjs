const fs = require("node:fs");
const path = require("node:path");
const [, , rawPath, topoPath, d3Path, topojsonPath, output] = process.argv;
const d3 = require(path.resolve(d3Path));
const { feature, merge } = require(path.resolve(topojsonPath));
const raw = JSON.parse(fs.readFileSync(rawPath));
const topology = JSON.parse(fs.readFileSync(topoPath));

const stateCodes = ("01 AL,02 AK,04 AZ,05 AR,06 CA,08 CO,09 CT,10 DE,11 DC,12 FL,13 GA,15 HI,16 ID,17 IL,18 IN,19 IA,20 KS,21 KY,22 LA,23 ME,24 MD,25 MA,26 MI,27 MN,28 MS,29 MO,30 MT,31 NE,32 NV,33 NH,34 NJ,35 NM,36 NY,37 NC,38 ND,39 OH,40 OK,41 OR,42 PA,44 RI,45 SC,46 SD,47 TN,48 TX,49 UT,50 VT,51 VA,53 WA,54 WV,55 WI,56 WY,72 PR").split(",").map(pair => pair.split(" "));
const codeFor = Object.fromEntries(stateCodes);
const shapes = topology.objects.states.geometries.filter(({id}) => codeFor[id]);
const pr = shapes.find(({id}) => id === "72");
const projection = d3.geoAlbersUsa().fitExtent([[20, 27], [880, 541]], feature(topology, { type: "GeometryCollection", geometries: shapes.filter(shape => shape !== pr) }));
const mainland = d3.geoPath(projection).digits(1);
const puertoRico = d3.geoPath(d3.geoMercator().fitExtent([[779, 480], [849, 519]], feature(topology, pr))).digits(1);
const stateLabels = {
  MI: [-84.7,44.3], LA: [-92.1,31.2], FL: [-81.6,28.2], MD: [-77.2,39.5],
  NY: [-75.6,43.1], VA: [-79.1,37.5], WV: [-80.8,38.7], MA: [-72.4,42.2],
  ME: [-69.2,45.7], CA: [-119.7,37.2], ID: [-114.2,44.1], AK: [-151.2,63.5],
  HI: [-157.9,20.23], DE: [-75.5,39.0], NJ: [-74.3,39.95],
};
const round = point => point.map(x => Math.round(x * 10) / 10);
const states = shapes.map(shape => {
  const code = codeFor[shape.id];
  const item = feature(topology, shape);
  const geoPath = shape === pr ? puertoRico : mainland;
  const point = code === "PR" ? [814, 529] : stateLabels[code] ? projection(stateLabels[code]) : geoPath.centroid(item);
  return { code, name: item.properties.name, shape: geoPath(item), at: round(point), ...raw.states[code] };
});

const counties = topology.objects.counties.geometries;
const byOpo = new Map(Object.keys(raw.opos).map(code => [code, []]));
const shared = [];
for (const county of counties) {
  const agencies = raw.countyMap[county.id] ?? [];
  if (agencies.length === 1) byOpo.get(agencies[0]).push(county);
  if (agencies.length > 1) shared.push(county);
}
const opos = Object.entries(raw.opos).map(([code, data]) => {
  const area = byOpo.get(code);
  if (!area.length) throw new Error("No county geometry for " + code);
  const geoPath = code === "PRLL" ? puertoRico : mainland;
  const merged = merge(topology, area);
  const regions = merged.coordinates.map(coordinates => ({ type: "Polygon", coordinates }));
  regions.sort((a, b) => geoPath.area(b) - geoPath.area(a));
  const point = geoPath.centroid(regions[0]);
  if (!point.every(Number.isFinite)) throw new Error("No map point for " + code);
  return { code, ...data, shape: geoPath(merged), at: round(point), countyCount: Object.values(raw.countyMap).filter(codes => codes.includes(code)).length };
});
const sharedShapes = shared.map(county => {
  const item = feature(topology, county);
  const geoPath = county.id.startsWith("72") ? puertoRico : mainland;
  return { shape: geoPath(item), agencies: raw.countyMap[county.id], name: item.properties.name };
}).filter(county => county.shape);
const unmatched = Object.keys(raw.countyMap).filter(id => !counties.some(county => county.id === id));
console.log(JSON.stringify({ states: states.length, opos: opos.length, shared: sharedShapes.length, unmatched }));
fs.writeFileSync(output, JSON.stringify({ states, opos, shared: sharedShapes, national: raw.national }));
