-- 范德兰德供应链情报平台 · 数据层
-- SQL 是唯一事实来源；intel.json / supplier-map.json 是导出物，供静态站读取。
-- 初始化：python scripts/to_sql.py   （从现有 JSON 建库）
-- 导出：  python scripts/from_sql.py （从库导出 JSON 再打包）

PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS sources (
  id             TEXT PRIMARY KEY,          -- S001，只增不改
  url            TEXT NOT NULL,             -- 必须是原公告页/官网页
  title          TEXT,
  publisher      TEXT,
  kind           TEXT,                      -- 官网 / 招标平台 / 媒体 / 年报 / 工商
  category       TEXT,
  country_code   TEXT,
  priority       INTEGER DEFAULT 2,
  frequency_days INTEGER,
  active         INTEGER DEFAULT 1,
  access_status  TEXT DEFAULT 'ok',          -- ok / blocked / dead
  first_seen     TEXT,
  last_checked   TEXT,
  last_change    TEXT,
  note           TEXT
);

CREATE TABLE IF NOT EXISTS supplier_links (
  id             TEXT PRIMARY KEY,          -- SL001，只增不改
  name           TEXT NOT NULL,
  role           TEXT,                      -- 负责环节
  summary        TEXT,
  period         TEXT,
  project        TEXT,
  location       TEXT,
  airport        TEXT,
  amount         TEXT,                      -- 原始字符串，空串表示未披露
  amount_basis   TEXT,                      -- 授标额 / 报价 / 合同额 / 预算 / 未披露
  hq             TEXT,
  hq_country     TEXT,
  relation       TEXT,                      -- 与竞品关系的文字描述
  role_group     TEXT,
  relation_group TEXT,                      -- 六枚举之一，决定标签配色
  evidence_level TEXT,                      -- 已核实 / 待核实
  todo           TEXT,
  source_url     TEXT,
  source_id      TEXT,
  source_ids     TEXT                       -- JSON 数组字符串
);

CREATE TABLE IF NOT EXISTS map_points (
  name       TEXT PRIMARY KEY,
  x          REAL,                          -- viewBox 0 0 1000 626 下的坐标
  y          REAL,
  city       TEXT,
  city_cn    TEXT,                           -- 中文城市名（地图标签用）
  precision  TEXT,                          -- city / state
  lat        REAL,
  lon        REAL,
  img        TEXT,
  img_note   TEXT,
  img_source TEXT,
  img_kind   TEXT,
  names      TEXT                           -- 同城合并时的全部公司名（JSON 数组）
);

CREATE INDEX IF NOT EXISTS idx_sl_group   ON supplier_links(relation_group);
CREATE INDEX IF NOT EXISTS idx_sl_evidence ON supplier_links(evidence_level);
CREATE INDEX IF NOT EXISTS idx_sl_source  ON supplier_links(source_id);
