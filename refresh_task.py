# -*- coding: utf-8 -*-
"""管理 Windows 计划任务 ORBITAL-HourlyRefresh。"""
import argparse
import getpass
import locale
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

HERE = Path(__file__).resolve().parent
TASK_NAME = "ORBITAL-HourlyRefresh"
PYTHON = Path(sys.executable).resolve()
SCRIPT = HERE / "refresh_data.py"


def run(command):
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding=locale.getpreferredencoding(False),
                            errors="replace")
    print(result.stdout, end="")
    return result.returncode


def current_user_sid():
    result = subprocess.run(["whoami", "/user", "/fo", "csv", "/nh"],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, encoding="utf-8", errors="replace")
    if result.returncode == 0:
        parts = [p.strip().strip('"') for p in result.stdout.split(",")]
        if parts and parts[0].startswith("S-1-"):
            return parts[0]
    return "%s\\%s" % (os.environ.get("USERDOMAIN", ""), getpass.getuser())


def install():
    start = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(minutes=1)
    boundary = start.strftime("%Y-%m-%dT%H:%M:%SZ")
    sid = escape(current_user_sid())
    xml = """<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>ORBITAL 每小时刷新 TLE、弧段、冲突和排班；复核通过才发布。</Description>
  </RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <StartBoundary>{boundary}</StartBoundary>
      <Enabled>true</Enabled>
      <Repetition>
        <Interval>PT1H</Interval>
        <Duration>P9999D</Duration>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{sid}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>true</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>true</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT1H</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{python}</Command>
      <Arguments>"{script}" --apply</Arguments>
      <WorkingDirectory>{here}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
""".format(boundary=boundary, sid=sid, python=escape(str(PYTHON)),
           script=escape(str(SCRIPT)), here=escape(str(HERE)))
    fd, name = tempfile.mkstemp(prefix="orbital-refresh-", suffix=".xml")
    os.close(fd)
    path = Path(name)
    try:
        path.write_text(xml, encoding="utf-16")
        code = run(["schtasks", "/Create", "/TN", TASK_NAME, "/XML", str(path), "/F"])
        if code != 0:
            raise SystemExit(code)
        print("已安装：%s。只在当前用户登录且使用外接电源时运行。" % TASK_NAME)
    finally:
        path.unlink(missing_ok=True)


def uninstall():
    run(["schtasks", "/End", "/TN", TASK_NAME])
    code = run(["schtasks", "/Delete", "/TN", TASK_NAME, "/F"])
    if code != 0:
        raise SystemExit(code)
    print("已停止并删除计划任务；已有数据与备份不受影响。")


def status():
    code = run(["schtasks", "/Query", "/TN", TASK_NAME, "/V", "/FO", "LIST"])
    if code != 0:
        print("计划任务不存在或无法查询：%s" % TASK_NAME)


def main():
    ap = argparse.ArgumentParser(description="管理 ORBITAL 每小时刷新计划任务")
    ap.add_argument("action", choices=("install", "uninstall", "status"))
    args = ap.parse_args()
    {"install": install, "uninstall": uninstall, "status": status}[args.action]()


if __name__ == "__main__":
    main()
