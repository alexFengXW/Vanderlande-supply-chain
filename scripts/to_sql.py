#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 intel.json / supplier-map.json 导入 SQLite（db/vanderlande.sqlite3）。

用法：
  python scripts/to_sql.py                 # 用默认路径
  python scripts/to_sql.py --db db/vanderlande.sqlite3 --intel intel.json

幂等：按主键 upsert，重复执行不会产生重复记录。
"""
import argparse
import json
import os
import sqlite3
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA = os.path.join(BASE, "db", "schema.sql")

SL_FIELDS = ["id", "name", "role", "summary", "period", "project", "location", "airport",
             "amount", "amount_basis", "hq", "hq_country", "relation", "role_group",
             "relation_group", "evidence_level", "todo", "source_url", "source_id"]
SRC_FIELDS = ["id", "url", "title", "publisher", "kind", "category", "country_code",
               "priority", "frequency_days", "active", "access_status", "first_seen",
               "last_checked", "last_change", "note"]
PT_FIELDS = ["name", "x", "y", "city", "city_cn", "precision", "lat", "lon", "img", "img_note",
             "img_source", "img_kind"]


def safe_path(p):
    """只允许仓库目录内的路径，防止越界。"""
    base = os.path.realpath(BASE)
    target = os.path.realpath(p)
    try:
        inside = os.path.commonpath([base, target]) == base
    except ValueError:
        inside = False
    if not inside:
        raise SystemExit("拒绝越界路径：%s" % p)
    return target


def upsert(con, table, row, key="id"):
    cols = list(row)
    sql = "INSERT INTO %s (%s) VALUES (%s) ON CONFLICT(%s) DO UPDATE SET %s" % (
        table, ",".join(cols), ",".join("?" * len(cols)), key,
        ",".join("%s=excluded.%s" % (c, c) for c in cols if c != key))
    con.execute(sql, [row[c] for c in cols])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=os.path.join(BASE, "db", "vanderlande.sqlite3"))
    ap.add_argument("--intel", default=os.path.join(BASE, "intel.json"))
    ap.add_argument("--map", dest="mapf", default=os.path.join(BASE, "supplier-map.json"))
    a = ap.parse_args()

    db = safe_path(a.db)
    intel = json.load(open(safe_path(a.intel), encoding="utf-8"))
    smap = json.load(open(safe_path(a.mapf), encoding="utf-8")) if os.path.isfile(a.mapf) else {"points": []}

    os.makedirs(os.path.dirname(db), exist_ok=True)
    con = sqlite3.connect(db)
    con.executescript(open(SCHEMA, encoding="utf-8").read())

    for k in ("asof", "method"):
        con.execute("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (k, str(intel.get(k, ""))))

    for s in intel.get("sources", []):
        row = {f: s.get(f) for f in SRC_FIELDS}
        row["active"] = 1 if s.get("active", True) else 0
        upsert(con, "sources", row)

    for s in intel.get("supplier_links", []):
        row = {f: s.get(f) for f in SL_FIELDS}
        row["source_ids"] = json.dumps(s.get("source_ids", []), ensure_ascii=False)
        upsert(con, "supplier_links", row)

    for p in smap.get("points", []):
        row = {f: p.get(f) for f in PT_FIELDS}
        row["names"] = json.dumps(p.get("names", []), ensure_ascii=False)
        upsert(con, "map_points", row, key="name")

    con.commit()
    n1 = con.execute("SELECT COUNT(*) FROM supplier_links").fetchone()[0]
    n2 = con.execute("SELECT COUNT(*) FROM sources").fetchone()[0]
    n3 = con.execute("SELECT COUNT(*) FROM map_points").fetchone()[0]
    con.close()
    print("已导入 %s" % db)
    print("  supplier_links %d 条 / sources %d 条 / map_points %d 个" % (n1, n2, n3))


if __name__ == "__main__":
    main()
