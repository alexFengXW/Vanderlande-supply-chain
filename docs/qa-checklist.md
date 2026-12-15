# 交付前检查清单

按顺序过一遍，每项都要有明确结论（通过 / 已知问题 / 不适用）。

## 1. 数据

- [ ] `asof` 与所有 `last_checked` 是本次更新日期
- [ ] 没有残留示例数据（example.com、占位公司名、示例点位）
- [ ] 每条 project / supplier_link / fact 的 `source_ids` 都能在 `sources` 里找到
- [ ] 金额都有 `amount_basis`，币种与汇率有出处
- [ ] 集团 / 板块 / 法人三层财务没有混写
- [ ] 待核实条目都写了 `evidence_level` 或 `caveat`，没有伪装成确定事实
- [ ] 收购/更名进了 `corporate_events` 与 `entity_aliases`

## 2. 页面

- [ ] 页数符合形态：完整版三页；供应链专版只有 index.html
- [ ] 页面能打开，无白屏、无 `{{占位符}}`
- [ ] 首页 KPI 与数据条数对得上（项目数、国家数、供应链家数）
- [ ] 地图有点、点得开、信息卡有来源链接
- [ ] 供应链标签颜色符合核实状态（紫=已核实，灰=待核实）
- [ ] 表格在 1440 宽不横向溢出，窄屏可横向滚动
- [ ] 打印预览不出现导航和地图控件

## 3. 离线包

- [ ] `python scripts/build_offline.py --dir <站点>` 成功，生成 zip
- [ ] 解压后双击 `index.html`（`file://`）能看到数据，不是空白
- [ ] 断网状态下图片、地图、表格全部正常
- [ ] zip 顶层直接是页面文件，没有多套一层文件夹

## 4. 自检脚本

```bash
python scripts/verify_site.py --dir <站点>/build/offline
```

- [ ] 返回 `"ok": true`
- [ ] 首页 `us-pin`、`sc-row`、`map-country` 均大于 0
- [ ] 需要更全面时加 `--all`（三页都渲染，耗时更久）

## 5. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 双击打开空白 | 数据没内联，`file://` 下 fetch 被拦 | 用 `build_offline.py` 生成离线版 |
| 页面显示 `{{RIVAL}}` | `new_site.py` 的参数没覆盖到 | 全局搜索 `{{` 并替换 |
| 地图没有点 | 项目缺经纬度或 `supplier-map.json` 的 `points` 为空 | 补坐标或确认数据文件已替换 |
| 供应链标签全灰 | `relation_group` 值不在六类里 | 对照 data-schema.md 改成标准值 |
| 金额对不上 | 混了授标额与合同额 | 检查 `amount_basis` 并分列 |
