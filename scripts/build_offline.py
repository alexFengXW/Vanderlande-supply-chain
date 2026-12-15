#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把站点目录打包成可双击打开的离线版。

原因：file:// 下 fetch() 会被 CORS 拦截，页面数据为空。做法是把 JSON 数据转成
<script> 可加载的全局变量，再在页面里插到 app.js 之前。

用法：
  python build_offline.py --dir D:/work/vanderlande
输出：
  <dir>/build/offline/               解压即用目录
  <dir>/../<标题>_离线版_YYYYMMDD.zip 可分发压缩包
"""
import argparse, datetime, json, os, re, shutil, sys, zipfile

PAGES = ["index.html", "tracking.html", "comparison.html"]
DATA = [("intel.json", "intel.data.js", "__INTEL__"),
        ("world-110m-lite.json", "world.data.js", "__WORLD__"),
        ("supplier-map.json", "supplier.data.js", "__SUPPLIERMAP__")]
SCRIPTS = "".join('<script src="%s"></script>' % d[1] for d in DATA)


def js_literal(obj):
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return s.replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def patch_html(path):
    with open(path, encoding="utf-8", newline="") as f:
        html = f.read()
    if "intel.data.js" in html:
        return False
    for anchor in ('<script src="app.js"', "<script src='app.js'"):
        i = html.find(anchor)
        if i >= 0:
            html = html[:i] + SCRIPTS + html[i:]
            break
    else:
        html = html.replace("</body>", SCRIPTS + "</body>")
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(html)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="站点目录（含 index.html）")
    ap.add_argument("--out", default="", help="离线输出目录，默认 <dir>/build/offline")
    ap.add_argument("--name", default="", help="压缩包前缀，默认用站点目录名")
    a = ap.parse_args()

    site = os.path.abspath(a.dir)
    if not os.path.isfile(os.path.join(site, "index.html")):
        sys.exit("不是站点目录（缺 index.html）：%s" % site)
    out = os.path.abspath(a.out) if a.out else os.path.join(site, "build", "offline")
    if os.path.isdir(out):
        # Windows 下 .git 里的只读文件会导致 rmtree 失败，先去掉只读位
        def _onerror(func, path, exc):
            try:
                os.chmod(path, 0o666)
                func(path)
            except Exception:
                pass
        shutil.rmtree(out, onerror=_onerror)
    os.makedirs(out)
    for item in os.listdir(site):
        if item.startswith("_") or item in ("build", ".git", "__pycache__") or item.endswith(".zip"):
            continue
        s, d = os.path.join(site, item), os.path.join(out, item)
        shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)

    sizes = []
    for src, dst, g in DATA:
        p = os.path.join(out, src)
        if not os.path.isfile(p):
            continue
        obj = json.load(open(p, encoding="utf-8"))
        with open(os.path.join(out, dst), "w", encoding="utf-8") as f:
            f.write("/* 自动生成，勿手改：离线数据内联 */\nwindow.%s=%s;\n" % (g, js_literal(obj)))
        sizes.append("%s %.0fKB" % (dst, os.path.getsize(os.path.join(out, dst)) / 1024))

    patched = [p for p in PAGES if os.path.isfile(os.path.join(out, p)) and patch_html(os.path.join(out, p))]
    stamp = datetime.date.today().strftime("%Y%m%d")
    label = a.name or os.path.basename(site.rstrip("/\\"))
    zip_path = os.path.join(os.path.dirname(site), "%s_离线版_%s.zip" % (label, stamp))
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for base, _, files in os.walk(out):
            for fn in files:
                full = os.path.join(base, fn)
                z.write(full, os.path.relpath(full, out))
    total = sum(os.path.getsize(os.path.join(b, f)) for b, _, fs in os.walk(out) for f in fs)
    print("离线目录:", out)
    print("数据脚本:", " / ".join(sizes) or "无")
    print("已插入数据脚本:", ", ".join(patched) or "无")
    print("目录体积: %.1f MB" % (total / 1048576))
    print("压缩包:", zip_path, "%.1f MB" % (os.path.getsize(zip_path) / 1048576))


if __name__ == "__main__":
    main()
