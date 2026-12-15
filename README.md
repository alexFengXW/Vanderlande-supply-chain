# Vanderlande 供应链情报站

面向范德兰德（Vanderlande）机场业务的**供应链情报单页站**：美国供应商分布地图 + 全球供应链明细表。

- 纯静态，无后端、无构建步骤，**双击 `index.html` 即可查看**（数据已内联进 `*.data.js`，`file://` 下不触发 fetch 的 CORS 拦截）
- 配色取自范德兰德官网：主色 `#EF7B10`、按钮 `#CD5B1C`
- 每条供应链记录都指回原始来源；缺失信息写「未披露 / 待核实」，不编造

## 现状

页面与交互已就绪（地图点位、信息卡、关系标签、六维筛选、行内展开、导出 Excel）。
**数据截止 2026-12-15**：44 条供应链记录 / 45 条来源 / 9 条关键事实 / 2 个美国点位。

覆盖范围：SEA（BOP3）、ORD（BHS 主体工程 + ElevateT3）、LAX（TBIT ICS / Delta Sky Way）、JFK（New Terminal One）、SFO（RFP 50448）、BRU（20 年框架协议），以及集团与自有实体（TICO、Siemens Logistics、Vanderlande 美国实体、Acworth 自有金属制造基地）。

**2026-12-15 本轮新增结论**（钣金加工方向）：
- 范德兰德**在美国与亚洲大量外协生产**（NTT DATA 官方案例，S039），且新网络战略下**美国本地采购比例将上升**、自有产能聚焦高附加值——这是美国本地钣金厂的结构性机会
- 其美国 BHS 钣金件主要**自产**于佐治亚州 Acworth 基地（2017 年投产，配金属制造设备与涂装线，满产 80–100 人，S040）
- 供应商准入基线为《Supplier Quality Manual》+ Zero-Defect + APQP/PPAP（S043）
- 具体外协厂名单**不公开**（SupplierHub 实测只有通用条款，S045）

已知局限：范德兰德未公开完整供方名单，**美国钣金外协厂的具体厂名仍缺位**；同业竞品 Five Star Airport Alliance（盐湖城，Horsley/G&T/BAE 独家制造商）已入库，但归类为非供方。站点默认展示全部主体，勾选「只看供方」后仅剩 2 条。口径与边界写在 `intel.json` 的 `method` 字段。

## 平台架构

```
采集  ──►  SQLite（db/vanderlande.sqlite3）  ──导出──►  intel.json / supplier-map.json  ──►  静态站  ──►  GitHub
         事实来源，只增不改                     from_sql.py                                  index.html      main 分支
```

- **SQL 是唯一事实来源**：供应商、来源台账、地图点位都存在库里，`intel.json` 与 `supplier-map.json` 是导出物
- **站点只读导出物**：静态站不连库，导出的 JSON 才是它的输入，所以离线包、GitHub Pages 都能跑
- **凭据不进仓库**：GitHub token 只记路径（`~/Desktop/vanderlande-supply-chain.txt` 或 `~/.wpscomate/agent/secrets/`），`.gitignore` 已排除 `db/*.sqlite3` 与 `*.zip`

### 数据层

| 表 | 内容 |
|---|---|
| `meta` | `asof` 数据截止日、`method` 口径说明 |
| `supplier_links` | 供应链记录（关系、环节、项目机场、金额口径、证据级别、来源） |
| `sources` | 来源台账，`supplier_links.source_id` 指向它 |
| `map_points` | 美国地图点位（viewBox `0 0 1000 626` 下的 x/y + 经纬度） |

建表语句见 `db/schema.sql`。

## 本地预览

```bash
# 方式一（推荐）：直接双击 index.html
#   数据已内联到 intel.data.js / world.data.js / supplier.data.js，
#   file:// 协议下无需任何服务器，双击即开。
# 方式二：起本地服务（删除 *.data.js 后走 fetch 兜底）
python -m http.server 8080
```

> 下载仓库 ZIP 解压后，根目录双击 `index.html` 即可，无需 PyCharm / VS Code / 任何构建工具。

## 数据更新

**先改库，再导出**：`intel.json` 与 `supplier-map.json` 是导出物，不要直接手改（会被下次导出覆盖）。

```bash
# 0) 首次：从现有 JSON 建库（幂等，可重复跑）
python scripts/to_sql.py

# 1) 采完写库：用 sqlite3 或任意 DB 工具改 supplier_links / sources / map_points
#    新点位可直接算坐标：
python scripts/add_pin.py --file supplier-map.json --name "ABC Airports" \
  --lat 32.7767 --lon -96.7970 --city "Dallas, TX"

# 2) 从库导出站点数据（--check 只比对不写盘）
python scripts/from_sql.py

# 3) 打包离线版（CORS 兜底：JSON 内联成 <script> 全局变量）
python scripts/build_offline.py --dir . --name Vanderlande供应链情报

# 4) 自检：占位符残留 + 关键节点渲染数量
python scripts/verify_site.py --dir build/offline
```

`verify_site.py` 返回 `"ok": true` 才算过；`from_sql.py --check` 返回 0 表示库与导出物一致。

## 目录

```
index.html            单页
app.js                渲染逻辑
styles.css            样式（橙色主题）
intel.json            ★ 站点数据（由库导出）
supplier-map.json     美国地图点位
assets/               logo、favicon、图片
scripts/              to_sql / from_sql / add_pin / build_offline / verify_site
db/                   schema.sql（建表语句；vanderlande.sqlite3 不入库）
docs/                 交接说明、字段定义、采集规则、钣金厂筛选标准、页面规格、验收清单
```

采集与字段规则见 [`docs/交接说明.md`](docs/交接说明.md)；供应商识别四个方向与钣金加工厂筛选流程见 [`docs/sourcing-rules.md`](docs/sourcing-rules.md)，判据细则（v2：行业垂直度 + 工序完整度双门槛）见 [`docs/fabricator-criteria.md`](docs/fabricator-criteria.md)。

## 部署

推送到 `main` 后，在仓库 Settings → Pages 选择 `main` 分支根目录即可发布；纯静态站点无需构建。
