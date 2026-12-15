# -*- coding: utf-8 -*-
"""把经纬度换算成美国地图上的 x/y 坐标，并写入 supplier-map.json。

用法：
  python add_pin.py --file platform/supplier-map.json --list
  python add_pin.py --file platform/supplier-map.json --name "ABC Airports" \
      --lat 32.7767 --lon -96.7970 --city "Dallas, TX" [--img https://... --img-note "官网实景图"]

投影：Albers 等积圆锥（lat1=29.5, lat2=45.5, lat0=37.5, lon0=-96），与 48 州州界一致，
输出 viewBox 0 0 1000 626。常量由州界外接框反算，改州界才需要动。
"""
import argparse
import json
import math
import os

MINX = -0.3688614990
MAXX = 0.3531712461
MINY = -0.2030771166
MAXY = 0.2446980331
SC = 1362.8190780740
PAD = 8.0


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="platform/supplier-map.json")
    ap.add_argument("--list", action="store_true", help="只列出已有点位")
    ap.add_argument("--name")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--city", default="")
    ap.add_argument("--precision", default="city", choices=["city", "state"])
    ap.add_argument("--img", default="")
    ap.add_argument("--img-note", default="")
    ap.add_argument("--img-source", default="")
    a = ap.parse_args()

    path = os.path.realpath(a.file)
    data = json.load(open(path, encoding="utf-8"))

    if a.list or not a.name:
        for p in data["points"]:
            print("%-40s %-18s x=%-7s y=%-7s %s" % (p["name"], p.get("city", ""), p["x"], p["y"], p.get("precision", "")))
        print("共 %d 个点位；未定位：%s" % (len(data["points"]), "、".join(data.get("unlocated", [])) or "无"))
        return

    if a.lat is None or a.lon is None:
        raise SystemExit("需要同时给 --lat 与 --lon")

    if any(p["name"] == a.name for p in data["points"]):
        raise SystemExit("点位已存在：%s" % a.name)

    x, y = project(a.lon, a.lat)
    data["points"].append({
        "name": a.name, "x": x, "y": y, "city": a.city, "precision": a.precision,
        "lat": a.lat, "lon": a.lon, "img": a.img, "img_note": a.img_note,
        "img_source": a.img_source, "img_kind": "",
    })
    data["points"].sort(key=lambda p: p["y"])
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("已写入 %s → x=%s y=%s（共 %d 个点位）" % (a.name, x, y, len(data["points"])))


if __name__ == "__main__":
    main()
