# Vanderlande 供应链情报站

面向范德兰德（Vanderlande）机场业务的**供应链情报单页站**：美国供应商分布地图 + 全球供应链明细表。

- 纯静态，无后端、无构建步骤，双击 `index.html` 即可查看
- 配色取自范德兰德官网：主色 `#EF7B10`、按钮 `#CD5B1C`
- 每条供应链记录都指回原始来源；缺失信息写「未披露 / 待核实」，不编造

## 现状

页面与交互已就绪（地图点位、供应商信息卡、关系标签、六维筛选、行内展开、导出 Excel）。
**`intel.json` 目前是 4 条结构示例（来源统一 example.com），不是真实调研结果**，采集完成后整体替换。

## 本地预览

```bash
# 方式一：直接双击 index.html（离线包，数据已内联）
# 方式二：起本地服务（保证 fetch 正常）
python -m http.server 8080
```

## 数据更新

数据全部在 `intel.json`（供应链记录 + 来源台账）与 `supplier-map.json`（地图点位）里，改数据不用改代码。

```bash
# 新增地图点位：经纬度换算成 x/y
python scripts/add_pin.py --file supplier-map.json --name "ABC Airports" \
  --lat 32.7767 --lon -96.7970 --city "Dallas, TX"

# 打包离线版（CORS 兜底：JSON 内联成 <script> 全局变量）
python scripts/build_offline.py --dir . --name Vanderlande供应链情报

# 自检：占位符残留 + 关键节点渲染数量
python scripts/verify_site.py --dir build/offline
```

`verify_site.py` 返回 `"ok": true` 才算过。

## 目录

```
index.html            单页
app.js                渲染逻辑
styles.css            样式（橙色主题）
intel.json            ★ 唯一数据源
supplier-map.json     美国地图点位
assets/               logo、favicon、图片
scripts/              add_pin / build_offline / verify_site
docs/                 交接说明、字段定义、采集规则、页面规格、验收清单
```

采集与字段规则见 [`docs/交接说明.md`](docs/交接说明.md)。

## 部署

推送到 `main` 后，在仓库 Settings → Pages 选择 `main` 分支根目录即可发布；纯静态站点无需构建。
