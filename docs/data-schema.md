# 数据结构（intel.json / supplier-map.json）

站点是纯静态：`index.html`、`tracking.html`、`comparison.html` 三张页面由 `app.js` 读取 `intel.json` 渲染。
所有内容都在 JSON 里，改数据不需要改代码。

> 模板里的 `intel.json` 只是**结构示例**（3–4 条假数据，来源统一指向 example.com）。建站第一步是把它整体替换成真实调研结果，不要在原示例上修补。

## 一、顶层结构

```json
{
  "asof": "2026-12-14",
  "method": "一句话说明统计口径与边界",
  "fx": {"asof": "...", "eur_usd": 1.08, "usd_jpy": 150.2, "eur_cny": 7.8, "source_url": "...", "method": "..."},
  "sources": [], "projects": [], "partners": [], "facts": [], "signals": [],
  "comparisons": [], "companies": [], "company_locations": [], "company_metrics": [],
  "corporate_events": [], "tender_outcomes": [], "supplier_links": [],
  "project_ledger": [], "entity_aliases": []
}
```

- `asof` 是整站数据截止日，页面多处引用；每次更新必须同步改。
- `method` 写明覆盖范围（如「只统计机场业务」「集团财务与板块财务分开标注」）。

> 供应链专版（`--mode sc`）只需要填 `supplier_links` 与 `sources`，其余数组给空数组即可；页面只渲染地图与明细表。

## 二、各数组字段

### sources（来源台账，其余记录都靠 id 指向它）
`id, url, title, publisher, kind, category, country_code, priority, frequency_days, active, access_status, first_seen, last_checked, last_change, note`

- `id` 形如 `S001`，**只增不改**；`url` 必须是可打开的原始页面，禁止写搜索页/首页。
- `access_status`：`ok` / `blocked`（有拦截）/ `dead`（404）。死链不删可留档，但要 `active: false`。

### projects（机场项目，主页地图与项目表的主力）
`id, name, airport, iata, country_code, country, region, latitude, longitude, category, scope, stage, stage_asof, milestone, metric, amount, amount_basis, caveat, source_ids, city, award_date, award_status, award_note, money_display`

- `latitude/longitude` 用机场坐标（不是公司坐标）；没有坐标就不填，前端会落到列表而不是地图。
- `stage`：规划 / 招标 / 授标 / 在建 / 已交付 / 已投运。
- `amount_basis`：`合同额` / `授标额` / `预算` / `框架上限` / `未披露`。**授标额不是最终合同额，口径写清楚**。
- `caveat` 写清不确定性（如「金额含土建」「范围仅行李系统」）。

### project_ledger（项目流水，跟踪页时间线）
`id, date, year, iata, airport, country, region, category, result, title, summary, role, amount_m, amount_basis, confidence, source_ids, project_id, outcome_id`

- `confidence`：`high` / `medium` / `low`，低置信度要在 summary 里说明原因。

### tender_outcomes（招标结果）
`id, event_date, updated_asof, airport, iata, country, region, category, outcome, summary, daifuku_role, confidence, next_action, source_ids, amount_m, currency, amount_basis, money_display`

### partners（项目参与方）
`id, name, role, project, relationship, caveat, source_ids, amount, amount_basis, evidence_level, money_display`

### supplier_links（供应链，主页供应链区块 + 美国地图）
`id, name, role, summary, period, project, location, airport, amount, amount_basis, hq, hq_country, relation, role_group, relation_group, evidence_level, todo, source_url, source_id, source_ids`

- `relation_group` 决定标签颜色，只有六个取值：
  `已授标·直接分包`（紫）、`设备部件供方`（紫）、`报价计划·未核签约`（灰）、`采购角色待核`（灰）、`下级分包·相对方待核`（灰）、`总包/同场/顾问·非供方`（淡灰）。
- `evidence_level`：`已核实` / `待核实`；未核实不要写成确定关系。
- `hq` / `hq_country` 是总部所在地，用于地图打点。
- **钣金 / 金属加工类**：`role` 须写成工序清单（如「激光下料 / 折弯 / 焊接 / 拉丝 / 喷塑」），外协工序写「XX（外协：厂名）」；能力核查结论（哪道工序缺、待补件、行业垂直度是否满足）写入 `todo`，判定标准见 `fabricator-criteria.md` 第五、七章。**注意**：证书类（ISO 9001、AWS 规范、AISC、CEMA）只作加分项，不进 `relation_group` 判定；硬门槛是**行业垂直度**与**工序完整度**。本条不新增字段，只约定写法。

### companies / company_locations / company_metrics（公司网络）
- companies：`id, name, former_name, parent_note, business, operations, disclosure_note, image_url, image_caption, image_source_url, source_ids, airport_business`
- company_locations：`id, company_id, location_type, city, country, country_code, region, latitude, longitude, address, local_role, source_ids`
- company_metrics：`id, company_id, period, metric, amount_m, currency, note, source_ids, money_display`

`image_url` 只能放**该公司官网**的实景图，同时登记 `image_source_url`；拿不到就留空，页面会显示「暂无公开实景图」，禁止用 AI 图或搜索引擎图片凑数。

### corporate_events（股权与更名）
`id, event_date, event_type, title, summary, ownership_change, airport_relevance, source_ids, amount_m, currency, amount_basis, money_display`

### facts（关键事实卡）
`id, group_key, label, value, context, asof, source_ids`

### signals（需要动作的信号）
`id, event_date, priority, status, topic, title, summary, next_action, source_ids`

### comparisons（我方 vs 竞品）
`id, dimension, rival, us, readout, confidence, source_ids`

> 模板已把旧字段名 `daifuku`/`pteris` 改成 `rival`/`us`，语义分别是「竞品」与「我方」。改写数据时沿用新字段名。

### entity_aliases（主体别名）
`id, alias, canonical, alias_type, jurisdiction, note, confidence, source_ids, first_seen, last_checked`

同一集团在不同国家的法人（如 `XX Airports Ltd` / `XX GmbH`）必须建 alias，否则统计会漏或重复。

## 三、supplier-map.json

```json
{
  "viewBox": "0 0 1000 626",
  "w": 1000, "h": 626,
  "states": [{"n": "TX", "d": "M..."}],
  "points": [{"name": "Hensel Phelps", "x": 420, "y": 380, "city": "Greeley",
              "precision": "city", "img": "assets/suppliers/xxx.jpg",
              "img_note": "总部实景", "img_source": "https://...", "kind": "hq",
              "names": ["Hensel Phelps", "Hensel Phelps Construction"]}]
}
```

- 地图是**预投影**的 SVG path（Albers，美国本土），前端不投影，所以坐标是画布坐标，不是经纬度。
- 同城多家合并成一个点，用 `names` 列出全部；点开后左侧列表展示每条 supplier_link。
- `img` 为相对路径，图片放在 `assets/suppliers/`，宽 900px、JPEG q82 以内。
- 总部城市无法确认的公司不要编坐标，写进 `unlocated` 或在图注里列名。
