# Kidney Atlas

[Open the atlas](https://xinli95.github.io/kidney-transplant-atlas/) · [Risk Replay](https://xinli95.github.io/kidney-transplant-atlas/#risk) · [Data & Methods](https://xinli95.github.io/kidney-transplant-atlas/#sources)

An interactive U.S. kidney transplant atlas using public data from the Scientific Registry of Transplant Recipients (SRTR), with a synthetic replay of dynamic kidney nonuse risk.

- **Waitlist.** Explore year-end 2025 waitlist registrations by state and transplant center. The 100,918 registrations may include people listed at more than one center. State counts reflect where patients are listed.
- **Supply.** Explore 30,393 kidneys recovered for transplant by 55 organ procurement organizations (OPOs) in 2025, including the share ultimately not transplanted. The map shows historical activity by donation service area.
- **Risk Replay.** Follow synthetic offer responses and cold ischemia time to see how illustrative probabilities of placement, nonuse, and still being offered evolve. The two models were fit to synthetic data and demonstrate the method without clinical validation.

## Run locally

Clone or download this repository, then run the following from its root:

```sh
python3 -m http.server 8000 --directory docs
```

Open [localhost:8000](http://localhost:8000). The HTML, CSS, JavaScript, and data snapshot are all in [docs/](docs/). The Data & Methods page offers separate state and OPO CSV downloads.

## Deploy

GitHub Pages publishes `/docs` from the `main` branch. Push changes to that branch to deploy them. To publish a fork, open **Settings → Pages**, choose **Deploy from a branch**, and select `main` and `/docs`. The site uses relative asset paths, so it runs under the GitHub Pages project URL. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-from-a-branch)

For another static host, publish the contents of `docs/` with `index.html` as the entry point. The site runs in the browser and ships with its data snapshot.

## Data sources

The two SRTR public workbooks were released in July 2026 and accessed on December 12, 2026.

- **SRTR kidney Program-Specific Reports (PSR).** In table B1, `WLA_END_NC2` is the count of year-end waitlist registrations and `WLA_ADDCEN_NC2` is the count of new registrations during 2025. The center code prefix determines the state. A blank value indicates that the report lists no center in that jurisdiction. [Public workbook](https://srtr.hrsa.gov/Archives/PSRdownloads/csrs_tables/csrs_final_tables_2605_KI.xls) · [PSR methods](https://srtr.hrsa.gov/transplant-professionals/program-specific-report/technical-methods-for-the-program-specific-reports/)
- **SRTR OPO-Specific Reports (OSR).** Table C1 gives the counts of kidneys recovered for transplant that were ultimately transplanted or went unused. Their sum is the recovery volume. County FIPS codes in table G1 define donation service areas. The map hatches shared counties. OPO names and office locations come from SRTR's public organization profiles. [Public workbook](https://srtr.hrsa.gov/Archives/OSRdownloads/final_tables/OSR_final_tables2605.xlsx) · [OSR methods](https://srtr.hrsa.gov/transplant-professionals/organ-procurement-organization-report/technical-methods-for-the-opo-specific-reports/)
- **US Atlas.** State and county boundaries come from U.S. Census geography. The map covers all 50 states, the District of Columbia, and Puerto Rico. [Map data](https://github.com/topojson/us-atlas) · [License](docs/data/us-atlas-LICENSE.txt)
- **Design and research references.** Karpathy's usaciv inspired the map layers and search. The risk replay draws on Köse et al.'s work on dynamic competing risks for placement and nonuse. [usaciv](https://karpathy.ai/usaciv/) · [Research paper](https://doi.org/10.1287/msom.2025.0444)

### Rebuild the 2025 snapshot

Use these commands to regenerate the checked-in map data. Local preview and deployment use the snapshot already in the repository.

```sh
mkdir -p work
python3 -m venv .venv
.venv/bin/python -m pip install openpyxl xlrd

curl -fLsS https://srtr.hrsa.gov/Archives/PSRdownloads/csrs_tables/csrs_final_tables_2605_KI.xls -o work/psr.xls
curl -fLsS https://srtr.hrsa.gov/Archives/OSRdownloads/final_tables/OSR_final_tables2605.xlsx -o work/osr.xlsx
curl -fLsS https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/counties-10m.json -o work/counties.json
curl -fLsS https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js -o work/d3.cjs
curl -fLsS https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js -o work/topojson.cjs

.venv/bin/python tools/compile_data.py work/psr.xls work/osr.xlsx work/atlas-raw.json
node tools/compile_map.cjs work/atlas-raw.json work/counties.json work/d3.cjs work/topojson.cjs docs/data/atlas.json
```

The data extraction script validates the source dates, row counts, national totals, and OPO sums for these workbooks. When updating the reporting year, verify the source fields and update the on-site labels.

## Risk Replay model

[The replay](docs/risk.js) shows two views of the same synthetic match run.

- **Conditional forecast.** Given that the kidney is still being offered at the selected hour, what is the probability of placement, nonuse, or continued offering by hour 72?
- **Cumulative nonuse.** What probability of nonuse has accrued since match run start through the selected hour? The dashed curve includes nonuse before cross-clamp and weights the post-clamp contribution by the probability of reaching cross-clamp while still being offered.

[The inference module](docs/risk-model.js) combines hourly probabilities from two regularized multinomial logistic regressions. For each interval, the probability of an event contributes to its cumulative incidence after multiplication by the probability of still being offered at the start of that interval. Placement means final acceptance during the match run.

The baseline regression fits each at-risk hour using only information available at match run start. For kidneys that reach an in-run cross-clamp, the post-clamp model uses time since clamp as its clock and one snapshot of the number of responses, the fraction of modeled responses that were declines, and elapsed time at cross-clamp. Later responses appear for context. If cross-clamp already occurred at match run start, the baseline model uses the cold ischemia time already accrued. Each synthetic training kidney leaves the risk set after placement, nonuse, or censoring.

### Rebuild and test the synthetic model

[The training script](tools/train_risk_model.py) generates 16,000 synthetic kidneys by default and fits both models with a fixed random seed. The fitted coefficients are checked in at [docs/data/risk-model.js](docs/data/risk-model.js), so the static site runs without Python or an inference service. From the repository root:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install 'scikit-learn==1.7.2'
.venv/bin/python tools/train_risk_model.py
node --test tools/test_risk.mjs
```

The synthetic training assumptions define the illustrative relationships in the replay. A research implementation for real match runs requires authorized OPTN donor, cross-clamp, offer, and final-disposition data, plus independent backtesting and calibration. [Köse et al. research paper](https://doi.org/10.1287/msom.2025.0444) · [SRTR research data requests](https://srtr.hrsa.gov/requesting-data/data-requests/)
