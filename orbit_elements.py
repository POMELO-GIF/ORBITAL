# -*- coding: utf-8 -*-
"""orbit_elements.py —— 轨道根数溯源工具

从 CelesTrak 实时 TLE 直接读倾角，并按开普勒第三定律由每日圈数反推半长轴，
输出平均高度（=半长轴-地球赤道半径）。satellites.json 里的 incl_deg 与 alt_km
两个字段就是由这个脚本产出的，报告里被问到数字出处时跑一遍即可复现。
"""
import math
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php?CATNR={}&FORMAT=TLE"
SATELLITES = [
    ("56731", "澳门科学一号 01A"),
    ("56732", "澳门科学一号 01B"),
    ("49316", "北航亚太一号"),
]

MU = 398600.4418
RE = 6378.137

for catnr, name in SATELLITES:
    req = urllib.request.Request(
        CELESTRAK.format(catnr),
        headers={"User-Agent": "qihang-hackathon-track2/0.1"},
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        lines = [x for x in resp.read().decode("utf-8", "replace").splitlines() if x.strip()]
    line1, line2 = lines[1], lines[2]
    incl = float(line2[8:16])
    mmotion = float(line2[52:63])   # TLE 第2行第53-63列是每日圈数
    period = 1440.0 / mmotion
    a = (MU * (period * 60.0 / (2 * math.pi)) ** 2) ** (1.0 / 3.0)
    print("%-18s 倾角=%7.3f deg  周期=%5.1f min  半长轴=%7.1f km  平均高度=%5.1f km" % (
        name, incl, period, a, a - RE))
    print("   %s" % line1)
    print("   %s" % line2)
