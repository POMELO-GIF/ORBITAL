# -*- coding: utf-8 -*-
"""从 CelesTrak 星历分组接口批量取 TLE，按 NORAD 编号挑出需要的星，写进 tle_cache/。

为什么要分组接口：单星接口一颗一个请求，十几颗会撞 CelesTrak 的限流（会返回 403 而不报错）。
一次分组请求拿回整组，再本地筛，只有一个请求。

用法：python fetch_group.py VISUAL            # 只列出该组里 LEO 且高度合适的星
      python fetch_group.py VISUAL --pick 25544,7609 --write   # 指定编号并落进缓存
"""
import argparse
import json
import os
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(HERE, "tle_cache")
GROUP_URL = "https://celestrak.org/NORAD/elements/gp.php?GROUP={}&FORMAT=TLE"
USER_AGENT = "qihang-hackathon-track2/0.2"


def parse_tle(text):
    """三分组：名称行 + line1 + line2。返回 [(name, norad, line1, line2)]。"""
    lines = [ln.rstrip() for ln in text.splitlines() if ln.strip()]
    out = []
    for i in range(len(lines) - 1):
        if lines[i].startswith("1 ") and lines[i + 1].startswith("2 "):
            name = lines[i - 1].strip() if i >= 1 else ""
            norad = lines[i][2:7].strip()
            out.append((name, norad, lines[i], lines[i + 1]))
    return out


def mean_alt_km(line2):
    """由第二行的平均运动 n（圈/天）推半长轴，再减赤道半径得平均高度。

    和 satellites.json 里 01A/01B/亚太一号的 alt_km 同一套算法，保证可比。
    TLE 第二行：平均运动在第 53-63 列（1 起），倾角在第 8-15 列。
    """
    mu = 398600.4418
    re = 6378.137
    n = float(line2[52:63])
    a = (mu * (86400.0 / (2.0 * 3.141592653589793 * n)) ** 2) ** (1.0 / 3.0)
    return a - re


def incl(line2):
    return float(line2[7:15])


# 名称里带这些字样的不是工作卫星：火箭末级和碎片没有测控需求，别混进场景
DEBRIS_WORDS = ("R/B", "DEB", "COSMOS", "SL-", "FENGYUN-1", "CZ-", "LONG MARCH")


def tle_epoch_iso(line1):
    """第一行第 19-32 列 = 二位数年份 + 年积日带小数（UTC）。换成 ISO 串。

    别把这段当字符串切片直接拼日期：年积日 329.909 不是 3 月 29 日。
    """
    from datetime import datetime, timedelta, timezone
    yy = int(line1[18:20])
    year = 2000 + yy if yy < 57 else 1900 + yy
    doy = float(line1[20:32])
    dt = datetime(year, 1, 1, tzinfo=timezone.utc) + timedelta(days=doy - 1.0)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def is_operational(name):
    up = name.upper()
    return not any(w in up for w in DEBRIS_WORDS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("group")
    ap.add_argument("--pick", default=None, help="逗号分隔 NORAD 编号，只处理这些颗")
    ap.add_argument("--name", default=None, help="名称子串过滤（不区分大小写）")
    ap.add_argument("--write", action="store_true", help="写入 tle_cache/")
    ap.add_argument("--dump", action="store_true", help="整组落 costack_catalog_<group>.json 供离线筛")
    ap.add_argument("--maxalt", type=float, default=900.0)
    ap.add_argument("--all", action="store_true", help="不过滤火箭末级/碎片")
    args = ap.parse_args()

    req = urllib.request.Request(GROUP_URL.format(args.group),
                                 headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=180) as resp:
        text = resp.read().decode("utf-8", "replace")
    sats = parse_tle(text)
    if not sats:
        raise SystemExit("组 %s 没解析出任何 TLE，前几行: %r" % (args.group, text[:200]))
    print("组 %s 共 %d 条 TLE" % (args.group.upper(), len(sats)))

    if args.dump:
        path = os.path.join(HERE, "catalog_%s.json" % args.group.lower())
        with open(path, "w", encoding="utf-8") as f:
            json.dump([{"name": n, "norad": nr, "alt_km": round(mean_alt_km(l2), 1),
                        "incl_deg": round(incl(l2), 3), "line1": l1, "line2": l2}
                       for n, nr, l1, l2 in sats], f, ensure_ascii=False, indent=1)
        print("整组落盘 ->", path)

    picked = set(p.strip() for p in args.pick.split(",")) if args.pick else None
    rows = []
    for name, norad, l1, l2 in sats:
        alt, inc_deg = mean_alt_km(l2), incl(l2)
        if picked is not None:
            if norad in picked:
                rows.append((name, norad, l1, l2, alt, inc_deg))
            continue
        if alt > args.maxalt:
            continue
        if not args.all and not is_operational(name):
            continue
        if args.name and args.name.upper() not in name.upper():
            continue
        rows.append((name, norad, l1, l2, alt, inc_deg))

    if picked is not None:
        missing = picked - set(r[1] for r in rows)
        if missing:
            print("!! 组里没有这些编号:", sorted(missing))

    print("%-6s %-24s %8s %8s" % ("NORAD", "名称", "高度km", "倾角"))
    for name, norad, l1, l2, alt, inc_deg in rows:
        print("%-6s %-24s %8.1f %8.2f" % (norad, name[:24], alt, inc_deg))
    print("命中 %d 颗" % len(rows))

    if args.write:
        from datetime import datetime, timezone
        os.makedirs(CACHE_DIR, exist_ok=True)
        for name, norad, l1, l2, alt, inc_deg in rows:
            rec = {
                "norad": norad,
                "line1": l1,
                "line2": l2,
                "tle_epoch_utc": tle_epoch_iso(l1),
                "fetched_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source": "CelesTrak gp.php GROUP=%s" % args.group.upper(),
            }
            with open(os.path.join(CACHE_DIR, "%s.json" % norad), "w",
                      encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=1)
        print("已写入缓存 %d 颗 -> tle_cache/" % len(rows))


if __name__ == "__main__":
    main()
