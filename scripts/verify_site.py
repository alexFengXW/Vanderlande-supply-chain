#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""站点自检（离线冒烟测试）。

检查两件事：
1) 三张页面里是否残留 {{占位符}}（未替换会把模板变量直接显示给用户）；
2) 用无头 Chromium 以 file:// 打开首页，统计关键节点是否渲染出来
   （默认只测首页，加 --all 连 tracking/comparison 一起测，耗时更久）。

用法：
  python verify_site.py --dir D:/work/vanderlande/build/offline
  python verify_site.py --dir D:/work/vanderlande/build/offline --all
退出码 0 表示通过。
"""
import argparse, json, os, pathlib, re, shutil, subprocess, sys, tempfile

CHROME = [os.environ.get("CHROME_PATH", ""),
          r"D:/WPS Comate/scripts/apps/basic/tools/chromium/versions/1.61.0/chromium-1228/chrome-win64/chrome.exe",
          r"C:/Program Files/Google/Chrome/Application/chrome.exe",
          r"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"]
CHECKS = {"index.html": ["us-pin", "sc-row", "map-country"],
          "tracking.html": ["lg-row", "ledger-won"],
          "comparison.html": ["comparison-row"]}


def chrome_path():
    for c in CHROME:
        if c and os.path.isfile(c):
            return c
    sys.exit("找不到 Chromium/Chrome，请设置 CHROME_PATH 或用 --chrome 指定")


def render(chrome, page):
    prof = tempfile.mkdtemp(prefix="vrfy-")
    cmd = [chrome, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
           "--virtual-time-budget=5000", "--dump-dom",
           pathlib.Path(page).as_uri()]
    out = os.path.join(prof, "dom.html")
    try:
        with open(out, "w", encoding="utf-8", errors="replace") as f:
            subprocess.run(cmd, stdout=f, stderr=subprocess.DEVNULL, timeout=90)
        with open(out, encoding="utf-8", errors="replace") as f:
            return f.read()
    except subprocess.TimeoutExpired:
        return ""
    finally:
        shutil.rmtree(prof, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--chrome", default="")
    ap.add_argument("--all", action="store_true", help="三页全测（较慢）")
    a = ap.parse_args()
    root = os.path.abspath(a.dir)
    report, ok = {}, True

    for page in CHECKS:
        p = os.path.join(root, page)
        if not os.path.isfile(p):
            report[page] = {"skipped": "页面不存在（供应链专版只保留首页）"}
            continue
        text = open(p, encoding="utf-8").read()
        left = sorted(set(re.findall(r"\{\{[A-Z_]+\}\}", text)))
        if left:
            report.setdefault(page, {})["placeholder_left"] = left
            ok = False

    if not os.path.isfile(os.path.join(root, "index.html")):
        print(json.dumps({"ok": False, "dir": root, "report": {"index.html": "文件缺失"}}, ensure_ascii=False))
        sys.exit(1)
    idx = os.path.join(root, "index.html")
    sc_mode = os.path.isfile(idx) and 'data-mode="sc"' in open(idx, encoding="utf-8").read()
    if sc_mode:
        pages = {"index.html": ["us-pin", "sc-row"]}
    else:
        pages = CHECKS if a.all else {"index.html": CHECKS["index.html"]}
    chrome = a.chrome or chrome_path()
    for page, sels in pages.items():
        p = os.path.join(root, page)
        if not os.path.isfile(p):
            continue
        html = render(chrome, p)
        res = report.setdefault(page, {})
        if not html:
            res["render"] = "失败（超时或无输出）"
            ok = False
            continue
        for sel in sels:
            n = len(re.findall(r'class="[^"]*\b%s\b' % re.escape(sel), html))
            res[sel] = n
            if n == 0:
                ok = False
        if re.search(r"数据加载失败|暂无数据", html):
            res["empty_flag"] = True

    print(json.dumps({"ok": ok, "dir": root, "report": report}, ensure_ascii=False, indent=1))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
