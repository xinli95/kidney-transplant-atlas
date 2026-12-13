"""Build the atlas data from the SRTR July 2026 public workbooks."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from urllib.request import urlopen

import openpyxl
import xlrd

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("psr", type=Path)
parser.add_argument("osr", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()

psr = xlrd.open_workbook(args.psr, on_demand=True)
osr = openpyxl.load_workbook(args.osr, read_only=True, data_only=True)
waitlist = psr.sheet_by_name("Table B1")
fields = waitlist.row_values(0)
states = defaultdict(lambda: {"wait": 0, "new": 0, "centers": []})
seen = set()
for row in list(waitlist.get_rows())[2:]:
    record = dict(zip(fields, (cell.value for cell in row)))
    code = record["CTR_CD"]
    assert len(code) == 4 and code not in seen and record["ORG"] == "KI"
    seen.add(code)
    state = states[code[:2]]
    end = int(record["WLA_END_NC2"])
    new = int(record["WLA_ADDCEN_NC2"])
    state["wait"] += end
    state["new"] += new
    state["centers"].append([code, record["ENTIRE_NAME"], end])

for state in states.values():
    state["centers"].sort(key=lambda center: (-center[2], center[0]))

county_map = defaultdict(set)
for code, _, _, fips, _, shared in list(osr["Table G1"].values)[1:]:
    if fips and code:
        county_map[f"{int(fips):05}"].add(code)
        if shared:
            county_map[f"{int(fips):05}"].add(shared)

def metadata(code):
    url = f"https://srtr.hrsa.gov/reportapi/opo/{code.lower()}"
    for attempt in range(3):
        try:
            with urlopen(url, timeout=15) as source:
                detail = json.load(source)["opoDetail"]
            assert detail["code"] == code
            return code, (detail["name"], detail["city"], detail["state"])
        except (OSError, ValueError, KeyError, TypeError):
            if attempt == 2:
                raise

opos = {}
national = {}
rows = iter(osr["Table C1"].values)
headers = next(rows)
for row in rows:
    record = dict(zip(headers, row))
    code = record["OPO code"]
    assert record["Begin date"] == "01/01/2025"
    assert record["End date"] == "12/31/2025"
    unused = int(record["KIs recovered for transplant, not transplanted"])
    used = int(record["KIs recovered for transplant, transplanted"])
    values = {"recovered": unused + used, "used": used, "unused": unused}
    if code:
        opos[code] = values
    else:
        national.update(values)

with ThreadPoolExecutor(max_workers=10) as pool:
    for code, (name, city, state) in pool.map(metadata, opos):
        opos[code].update(name=name, city=city, state=state)

assert len(seen) == 235 and sum(s["wait"] for s in states.values()) == 100918
assert len(opos) == 55 and national["recovered"] == 30393
for key, value in national.items():
    assert sum(opo[key] for opo in opos.values()) == value, key

result = {
    "states": dict(states),
    "opos": opos,
    "national": national,
    "countyMap": {fips: sorted(codes & opos.keys()) for fips, codes in county_map.items()},
}
args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
