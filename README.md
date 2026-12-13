# Kidney Atlas · 美国肾移植地图

[打开地图](https://xinli95.github.io/kidney-transplant-atlas/) · [风险模拟](https://xinli95.github.io/kidney-transplant-atlas/#risk) · [数据与方法](https://xinli95.github.io/kidney-transplant-atlas/#sources)

An interactive U.S. kidney transplant atlas using public SRTR aggregates, with a synthetic replay of dynamic kidney nonuse risk.

- **患者分布**按移植中心所在州展示 2025 年末等候名单登记，支持查询州和中心明细。全国汇总为 100,918 项登记，跨中心登记可能重复。
- **供肾分布**展示 55 家器官获取组织（OPO）在 2025 年回收的 30,393 枚供移植肾脏，以及最终是否用于移植。服务区边界来自 SRTR 县级归属，回收量是历史统计。
- **风险模拟**按合成报价事件回放安置、未使用和仍在报价流程中的示意概率。模拟使用自定义参数，未经训练或校准，仅用于展示研究方法。

## 本地运行

项目使用原生 HTML、CSS 和 JavaScript。地图和数据均随仓库提供。打开终端并从仓库根目录运行：

```sh
python3 -m http.server 8000 --directory docs
```

在浏览器打开 [http://localhost:8000](http://localhost:8000)。入口为 [docs/index.html](docs/index.html)，数据为 [docs/data/atlas.json](docs/data/atlas.json)。网页中的数据与方法页提供州级和 OPO 级 CSV 下载。

## 部署

**GitHub Pages** 直接发布 `main` 分支的 `/docs`。更新 `docs/` 后将变更推送到 `main`，GitHub 会部署最新版本。站点使用相对资源路径，支持 GitHub 项目站点的子路径。Fork 可以在自己的仓库通过 **Settings → Pages → Deploy from a branch** 选择 `main` 和 `/docs`。 [GitHub Pages 文档](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-from-a-branch)

也可以将 `docs/` 目录的内容托管在任意静态服务器上。发布目录应以 `index.html` 为入口。当前版本无需构建、数据库、API 密钥或运行时数据服务。

## 数据来源

- **Scientific Registry of Transplant Recipients（SRTR）**，肾移植中心报告全国汇总，2026 年 7 月发布，2026 年 12 月 12 日访问。B1 表 `WLA_END_NC2` 和 `WLA_ADDCEN_NC2` 分别是年末登记与全年新增登记。州份由中心代码的州前缀确定。空值表示报表未列该地中心。 [公开工作簿](https://srtr.hrsa.gov/Archives/PSRdownloads/csrs_tables/csrs_final_tables_2605_KI.xls) · [方法说明](https://srtr.hrsa.gov/transplant-professionals/program-specific-report/technical-methods-for-the-program-specific-reports/)
- **SRTR**，OPO 报告全国汇总，2026 年 7 月发布，2026 年 12 月 12 日访问。C1 表的回收并已移植、回收但未移植两项合计为供移植回收量。G1 表的县级 FIPS 用于绘制捐献服务区，共享县以独立图层显示。OPO 名称和办公城市取自 SRTR 公开机构档案。 [公开工作簿](https://srtr.hrsa.gov/Archives/OSRdownloads/final_tables/OSR_final_tables2605.xlsx) · [方法说明](https://srtr.hrsa.gov/transplant-professionals/organ-procurement-organization-report/technical-methods-for-the-opo-specific-reports/)
- **US Atlas** 提供美国人口普查局的县界和州界。地图包含 50 州、哥伦比亚特区和波多黎各。 [地图数据](https://github.com/topojson/us-atlas) · [许可](docs/data/us-atlas-LICENSE.txt)
- **交互和方法参考**，地图图层和搜索交互参考 Karpathy 的 usaciv，风险回放参考 Köse 等人关于肾脏未使用与安置的动态竞争风险研究。 [usaciv](https://karpathy.ai/usaciv/) · [研究论文](https://doi.org/10.1287/msom.2025.0444)

### 重建 2025 年数据快照

以下步骤仅用于更新地图数据。本地运行和部署使用随仓库发布的快照。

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

提取器核对这版工作簿的日期、行数、全国总计和 OPO 求和。更新统计年份时需同时核对字段与站内标注。

## 接入风险研究模型

[docs/risk.js](docs/risk.js) 读取回放时点已经出现的合成报价回复，计算给定肾脏仍在报价流程中、到该次配型启动后第 72 小时的示意结果分布。接入真实模型需要授权的 OPTN 配型、器官和事件记录，以及可用的模型权重或可复现的训练结果。历史回测和校准通过后，可由授权后端提供模型版本、预测时点、截止时点及三项概率。这个仓库用于公开汇总数据和合成案例。 [SRTR 研究数据申请](https://srtr.hrsa.gov/requesting-data/data-requests/)
