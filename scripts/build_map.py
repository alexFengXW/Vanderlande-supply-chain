#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""按美国供应商重建 supplier-map.json 点位（同城合并为一点）。

用法：
  python scripts/build_map.py              # 写盘
  python scripts/build_map.py --check      # 只打印统计

规则：
- 只统计 hq_country=美国 的记录
- 城市从 hq / location 里匹配 CITY_COORDS，匹配不到进 unlocated
- 同城合并：一个点位 names 记全部公司，kind=ok 表示其中至少一条为已核实供方
"""
import argparse
import json
import math
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Albers 等积投影常量（与 48 州州界一致，viewBox 0 0 1000 626）
MINX, MAXX, MINY, MAXY, SC, PAD = (
    -0.3688614990, 0.3531712461, -0.2030771166, 0.2446980331, 1362.8190780740, 8.0)

CITY_COORDS = {
    "格里利": (40.4233, -104.7091, "Greeley, CO"),
    "西雅图": (47.6062, -122.3321, "Seattle, WA"),
    "华盛顿": (38.9072, -77.0369, "Washington, DC"),
    "纽约": (40.7128, -74.0060, "New York, NY"),
    "芝加哥": (41.8781, -87.6298, "Chicago, IL"),
    "洛杉矶": (34.0522, -118.2437, "Los Angeles, CA"),
    "亚特兰大": (33.7490, -84.3880, "Atlanta, GA"),
    "旧金山": (37.7749, -122.4194, "San Francisco, CA"),
    "玛丽埃塔": (33.9526, -84.5499, "Marietta, GA"),
    "Avon": (42.1307, -71.0414, "Avon, MA"),
    "Natick": (42.2834, -71.3498, "Natick, MA"),
}

SUPPLY_GROUPS = {"已授标·直接分包", "设备部件供方", "下级分包·相对方待核"}
CITY_CN = {"Avon": "埃文", "Natick": "纳蒂克"}


def albers(lon, lat, lat1=29.5, lat2=45.5, lat0=37.5, lon0=-96.0):
    p1, p2, p0 = map(math.radians, (lat1, lat2, lat0))
    lam, phi = math.radians(lon), math.radians(lat)
    n = (math.sin(p1) + math.sin(p2)) / 2
    C = math.cos(p1) ** 2 + 2 * n * math.sin(p1)
    rho = math.sqrt(max(C - 2 * n * math.sin(phi), 0)) / n
    rho0 = math.sqrt(C - 2 * n * math.sin(p0)) / n
    th = n * (lam - math.radians(lon0))
    return rho * math.sin(th), rho0 - rho * math.cos(th)


def project(lon, lat):
    x, y = albers(lon, lat)
    return round((x - MINX) * SC + PAD, 1), round((MAXY - y) * SC + PAD, 1)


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


def city_of(rec):
    """优先按总部城市（hq）定位，其次才用项目所在地（location）。"""
    for field in ("hq", "location"):
        src = rec.get(field, "") or ""
        for cn, (lat, lon, label) in CITY_COORDS.items():
            if cn in src:
                return cn, lat, lon, label
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--intel", default=os.path.join(BASE, "intel.json"))
    ap.add_argument("--map", dest="mapf", default=os.path.join(BASE, "supplier-map.json"))
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()

    intel = json.load(open(safe_path(a.intel), encoding="utf-8"))
    old = json.load(open(safe_path(a.mapf), encoding="utf-8")) if os.path.isfile(a.mapf) else {}

    buckets, unlocated = {}, []
    for r in intel.get("supplier_links", []):
        if r.get("hq_country") != "美国":
            continue
        hit = city_of(r)
        if not hit:
            unlocated.append(r["name"])
            continue
        cn, lat, lon, label = hit
        b = buckets.setdefault(cn, {"city": label, "lat": lat, "lon": lon, "names": [], "ok": False})
        b["names"].append(r["name"])
        if r.get("evidence_level") == "已核实" and r.get("relation_group") in SUPPLY_GROUPS:
            b["ok"] = True

    points = []
    for cn, b in buckets.items():
        x, y = project(b["lon"], b["lat"])
        points.append({
            "name": b["names"][0] if len(b["names"]) == 1 else "%s · %d 家" % (cn, len(b["names"])),
            "names": b["names"],
            "x": x, "y": y, "city": b["city"], "city_cn": CITY_CN.get(cn, cn), "precision": "city",
            "lat": b["lat"], "lon": b["lon"],
            "img": "", "img_note": "暂无公开实景图", "img_source": "", "img_kind": "",
            "kind": "ok" if b["ok"] else "todo",
        })
    points.sort(key=lambda p: (p["y"], p["x"]))

    out = {
        "viewBox": old.get("viewBox", "0 0 1000 626"),
        "w": old.get("w", 1000.0),
        "h": old.get("h", 626.24),
        "states": old.get("states", []),
        "points": points,
        "unlocated": unlocated,
    }

    us_total = sum(1 for r in intel.get("supplier_links", []) if r.get("hq_country") == "美国")
    print("美国记录 %d 条 → 点位 %d 个 / 未定位 %d 家：%s" % (
        us_total, len(points), len(unlocated), "、".join(unlocated) or "无"))
    for p in points:
        print("  %-28s %-18s x=%-6s y=%-6s %s" % (p["name"], p["city"], p["x"], p["y"], p["kind"]))

    if a.check:
        return
    json.dump(out, open(safe_path(a.mapf), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("已写入 %s" % safe_path(a.mapf))


if __name__ == "__main__":
    main()
