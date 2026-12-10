# -*- coding: utf-8 -*-
"""tle_vs_satcat.py —— 数据源一致性核对

用 tle_cache/ 里的实时 TLE 实算近地点/远地点/平均高度/周期，与 satcat.csv 的
目录值逐项对比。报告里「SATCAT 与 TLE 对 56731 的高度差 13.6 km，一律以 TLE
为准」这个结论的出处就是它，被问到就跑一遍。
"""
import json
import math
import sys

sys.stdout.reconfigure(encoding="utf-8")

MU = 398600.4418
RE = 6378.137
SATCAT = {  # 来自 satcat.csv：APOGEE, PERIGEE, PERIOD, INCLINATION
    "56731": (437, 430, 93.25, 41.00),
    "56732": (539, 522, 95.25, 41.01),
    "49316": (525, 501, 94.88, 97.44),
}

print("%-7s %-22s %-22s %s" % ("NORAD", "TLE 实算(近/远/平均/周期)", "SATCAT 目录(近/远/平均/周期)", "平均高度差"))
for norad, (apo, peri, period, incl) in SATCAT.items():
    with open("tle_cache/%s.json" % norad, encoding="utf-8") as f:
        rec = json.load(f)
    line2 = rec["line2"]
    e = float("0." + line2[26:33])
    mm = float(line2[52:63])
    a = (MU * ((1440.0 / mm) * 60.0 / (2 * math.pi)) ** 2) ** (1.0 / 3.0)
    t_peri = a * (1 - e) - RE
    t_apo = a * (1 + e) - RE
    t_mean = a - RE
    t_period = 1440.0 / mm
    s_mean = (apo + peri) / 2.0
    print("%-7s %6.1f/%6.1f/%6.1f km %5.2f min   %6.1f/%6.1f/%6.1f km %5.2f min   %+6.1f km"
          % (norad, t_peri, t_apo, t_mean, t_period, peri, apo, s_mean, period, t_mean - s_mean))
    print("        TLE 历元 %s  偏心率 %.7f  倾角 %s" % (rec["tle_epoch_utc"], e, line2[8:16]))
