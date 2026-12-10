# -*- coding: utf-8 -*-
"""从 fetch_group.py --dump 下来的本地目录里取指定 NORAD 的 TLE，写进 tle_cache/。

为什么要有这一步：CelesTrak 对分组接口限流，短时间内连头发请求会返回 403。
一次 --dump 已经拿到整组，后续挑选就不要再碰网络。

顺带打印 TLE 第一行里的发射代号（第 3-11 列）和倾角/高度，
这样 satellites-scenario.json 里的 launch/incl_deg/alt_km 是从原文读回来的，不是凭印象写的。
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_group import mean_alt_km, incl, tle_epoch_iso

sys.stdout.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(HERE, "tle_cache")


def main():
    ap = sys.argv[1:]
    cat_name = "catalog_active.json"
    picks = ap[0].split(",") if ap else []
    with open(os.path.join(HERE, cat_name), encoding="utf-8") as f:
        cat = json.load(f)
    by = {x["norad"]: x for x in cat}

    os.makedirs(CACHE_DIR, exist_ok=True)
    out = []
    for norad in picks:
        rec = by.get(norad)
        if rec is None:
            print("!! 本地目录里没有 %s" % norad)
            continue
        l1, l2 = rec["line1"], rec["line2"]
        with open(os.path.join(CACHE_DIR, "%s.json" % norad), "w", encoding="utf-8") as f:
            json.dump({
                "norad": norad, "line1": l1, "line2": l2,
                "tle_epoch_utc": tle_epoch_iso(l1),
                "fetched_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source": "CelesTrak gp.php GROUP=active (本地目录 catalog_active.json)",
            }, f, ensure_ascii=False, indent=1)
        launch = l1[9:17].strip()
        out.append({"norad": norad, "name": rec["name"], "launch": launch,
                    "incl_deg": round(incl(l2), 4), "alt_km": round(mean_alt_km(l2), 1)})
        print("%-6s %-22s launch=%-11s alt=%6.1f inc=%8.4f 历元 %s"
              % (norad, rec["name"][:22], launch, out[-1]["alt_km"],
                 out[-1]["incl_deg"], tle_epoch_iso(l1)))

    print(json.dumps(out, ensure_ascii=False, indent=1))
    print("已写入缓存 %d 颗 -> tle_cache/" % len(out))


if __name__ == "__main__":
    main()
