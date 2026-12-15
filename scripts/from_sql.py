#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 SQLite 导出站点数据（intel.json / supplier-map.json）。

用法：
  python scripts/from_sql.py                # 导出到默认位置
  python scripts/from_sql.py --check        # 只比对，不写盘

导出物是站点的唯一输入，SQL 才是事实来源。
"""
import argparse
import json
import os
import sqlite3
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SL_FIELDS = ["id", "name", "role", "summary", "period", "project", "location", "airport",
             "amount", "amount_basis", "hq", "hq_country", "relation", "role_group",
             "relation_group", "evidence_level", "todo", "source_url", "source_id"]
SRC_FIELDS = ["id", "url", "title", "publisher", "kind", "category", "country_code",
               "priority", "frequency_days", "active", "access_status", "first_seen",
               "last_checked", "last_change", "note"]
PT_FIELDS = ["name", "x", "y", "city", "city_cn", "precision", "lat", "lon", "img", "img_note",
             "img_source", "img_kind"]
EMPTY = ["projects", "partners", "facts", "signals", "comparisons", "companies",
         "company_locations", "company_metrics", "corporate_events", "tender_outcomes",
         "project_ledger", "entity_aliases"]


def safe_path(p):
    base = os.path.realpath(BASE)
    target = os.path.realpath(p)
    try:
        inside = os.path.commonpath([base, target]) == base
    except ValueError:
        inside = False
    if not inside:
        raise SystemExit("拒绝越界路径：%s" % p)
    return target


def load_json(p):
    return json.load(open(p, encoding="utf-8")) if os.path.isfile(p) else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.path.join(BASE, "db", "vanderlande.sqlite3"))
    ap.add_argument("--intel", default=os.path.join(BASE, "intel.json"))
    ap.add_argument("--map", dest="mapf", default=os.path.join(BASE, "supplier-map.json"))
    ap.add_argument("--check", action="store_true", help="只比对，不写盘")
    a = ap.parse_args()

    db = safe_path(a.db)
    if not os.path.isfile(db):
        raise SystemExit("数据库不存在：%s（先跑 scripts/to_sql.py）" % db)
    con = sqlite3.connect(db)
    con.row_factory = sqlite3.Row

    meta = {r["key"]: r["value"] for r in con.execute("SELECT key,value FROM meta")}
    out = {"asof": meta.get("asof", ""), "method": meta.get("method", ""), "fx": {}}

    old_intel = load_json(safe_path(a.intel)) or {}
    out["fx"] = old_intel.get("fx", {})
    out["sources"] = [dict(r) for r in con.execute("SELECT %s FROM sources ORDER BY id" % ",".join(SRC_FIELDS))]
    for s in out["sources"]:
        s["active"] = bool(s["active"])
    out["supplier_links"] = []
    for r in con.execute("SELECT %s, source_ids FROM supplier_links ORDER BY id" % ",".join(SL_FIELDS)):
        d = {k: r[k] for k in SL_FIELDS}
        try:
            d["source_ids"] = json.loads(r["source_ids"] or "[]")
        except Exception:
            d["source_ids"] = []
        out["supplier_links"].append(d)
    for k in EMPTY:
        out[k] = old_intel.get(k, [])

    old_map = load_json(safe_path(a.mapf)) or {}
    smap = {
        "viewBox": old_map.get("viewBox", "0 0 1000 626"),
        "w": old_map.get("w", 1000.0),
        "h": old_map.get("h", 626.24),
        "states": old_map.get("states", []),
        "points": [],
        "unlocated": old_map.get("unlocated", []),
    }
    for r in con.execute("SELECT %s, names FROM map_points ORDER BY y, x, name" % ",".join(PT_FIELDS)):
        d = {k: r[k] for k in PT_FIELDS}
        try:
            names = json.loads(r["names"] or "[]")
        except Exception:
            names = []
        if names:
            d["names"] = names
        smap["points"].append(d)
    con.close()

    n_sl, n_src, n_pt = len(out["supplier_links"]), len(out["sources"]), len(smap["points"])

    def dump(o):
        return json.dumps(o, ensure_ascii=False, indent=1, sort_keys=False)

    if a.check:
        # 语义比对（解析后比较），避免缩进/浮点写法差异造成误报
        same_intel = out == old_intel if old_intel else False
        # 点位按名字比对，顺序不算差异（导出时统一按 y,x,name 排序）
        def norm_points(m):
            return sorted(m.get("points", []), key=lambda p: p.get("name", ""))
        same_map = (old_map is not None
                    and {k: v for k, v in smap.items() if k != "points"} == {k: v for k, v in old_map.items() if k != "points"}
                    and norm_points(smap) == norm_points(old_map))
        print("intel.json 一致：%s / supplier-map.json 一致：%s" % (same_intel, same_map))
        print("记录：supplier_links %d / sources %d / points %d" % (n_sl, n_src, n_pt))
        sys.exit(0 if (same_intel and same_map) else 1)

    open(safe_path(a.intel), "w", encoding="utf-8").write(dump(out) + "\n")
    open(safe_path(a.mapf), "w", encoding="utf-8").write(dump(smap) + "\n")
    print("已导出 intel.json（%d 条供应链 / %d 条来源）与 supplier-map.json（%d 个点位）" % (n_sl, n_src, n_pt))


if __name__ == "__main__":
    main()
