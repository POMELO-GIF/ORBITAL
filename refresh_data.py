# -*- coding: utf-8 -*-
"""每小时刷新基线数据；默认只试跑，--apply 才替换正式文件。"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

HERE = Path(__file__).resolve().parent
FRONTEND = HERE / "ORBITAL"
PUBLIC_DATA = FRONTEND / "public" / "data"
DIST_DATA = FRONTEND / "dist" / "data"
RUNS_DIR = HERE / "refresh_runs"
BACKUPS_DIR = HERE / "backups" / "refresh"
TASK_NAME = "ORBITAL-HourlyRefresh"
DATASET_NAMES = ("arcs.json", "conflicts.json", "demand.json", "schedule.json")
FRONTEND_NAMES = ("satellites.json", "arcs.json", "conflicts.json", "schedule.json")


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def stamp():
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")


def log(message):
    print("[%s] %s" % (datetime.now().strftime("%H:%M:%S"), message), flush=True)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def write_json_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def acquire_lock():
    path = RUNS_DIR / "refresh.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    f = open(path, "a+b")
    if os.name == "nt":
        import msvcrt
        f.seek(0, os.SEEK_END)
        if f.tell() == 0:
            f.write(b"0")
            f.flush()
        f.seek(0)
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            f.close()
            raise RuntimeError("已有刷新任务正在运行，本次退出。")
    else:
        import fcntl
        try:
            fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            f.close()
            raise RuntimeError("已有刷新任务正在运行，本次退出。")
    return f


def run_step(label, command, log_path):
    log(label)
    started = time.monotonic()
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    result = subprocess.run(
        command,
        cwd=HERE,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    elapsed = time.monotonic() - started
    with open(log_path, "a", encoding="utf-8") as f:
        f.write("\n===== %s =====\n" % label)
        f.write("命令: %s\n" % subprocess.list2cmdline(command))
        f.write(result.stdout)
        f.write("\n退出码: %d，耗时 %.1f 秒\n" % (result.returncode, elapsed))
    if result.returncode != 0:
        lines = [line for line in result.stdout.splitlines() if line.strip()]
        for line in lines[-20:]:
            print("  " + line, flush=True)
        raise RuntimeError("%s 失败（退出码 %d），完整日志：%s"
                           % (label, result.returncode, log_path))
    log("%s 完成，耗时 %.1f 秒" % (label, elapsed))


def validate_generated(work, expected_norads, days):
    with open(work / "arcs.json", encoding="utf-8") as f:
        arcs_doc = json.load(f)
    with open(work / "conflicts.json", encoding="utf-8") as f:
        conflicts_doc = json.load(f)
    with open(work / "schedule.json", encoding="utf-8") as f:
        schedule_doc = json.load(f)

    arcs = arcs_doc.get("arcs", [])
    if not arcs:
        raise RuntimeError("新弧段为空，拒绝发布。")
    actual_norads = {str(a["norad"]) for a in arcs}
    if actual_norads != expected_norads:
        raise RuntimeError("卫星覆盖不完整：应有 %s，实际 %s"
                           % (sorted(expected_norads), sorted(actual_norads)))
    if set(arcs_doc.get("tle", {})) != expected_norads:
        raise RuntimeError("TLE 覆盖不完整，拒绝发布部分卫星数据。")
    if float(arcs_doc.get("window_days", -1)) != days:
        raise RuntimeError("弧段窗口天数与参数不符。")
    if conflicts_doc.get("arcs_generated_utc") != arcs_doc.get("generated_utc"):
        raise RuntimeError("冲突文件没有引用本次弧段。")
    if schedule_doc.get("arcs_generated_utc") != arcs_doc.get("generated_utc"):
        raise RuntimeError("排班文件没有引用本次弧段。")
    if schedule_doc.get("conflicts_generated_utc") != conflicts_doc.get("generated_utc"):
        raise RuntimeError("排班文件没有引用本次冲突结果。")
    if schedule_doc.get("score_rule") != "demand_rare":
        raise RuntimeError("主规则不是 demand_rare，拒绝发布。")

    metrics = schedule_doc["metrics"]
    return {
        "arcs_generated_utc": arcs_doc["generated_utc"],
        "window_start_utc": arcs_doc["window_start_utc"],
        "arc_count": len(arcs),
        "conflict_count": len(conflicts_doc["conflicts"]),
        "assigned_count": metrics["assigned_count"],
        "unassigned_count": metrics["unassigned_count"],
        "demand_satisfied": metrics["demand_satisfied"],
        "demand_total": metrics["demand_total"],
        "demand_upper_bound": metrics["demand_upper_bound"],
        "antenna_util": metrics["antenna_util"],
        "total_min": metrics["total_min"],
    }


def prepare_frontend(work, norads):
    for base in (PUBLIC_DATA, DIST_DATA):
        for name in FRONTEND_NAMES:
            dest = work / "frontend" / base.relative_to(HERE) / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(HERE / name if name == "satellites.json" else work / name, dest)
        tle_dest = work / "frontend" / base.relative_to(HERE) / "tle_cache"
        tle_dest.mkdir(parents=True, exist_ok=True)
        for norad in norads:
            shutil.copy2(work / "tle_cache" / (norad + ".json"),
                         tle_dest / (norad + ".json"))


def restore_file(src, dest):
    tmp = dest.with_name(dest.name + ".restore-tmp")
    shutil.copy2(src, tmp)
    os.replace(tmp, dest)


def replacement_plan(work, norads):
    items = []
    for name in DATASET_NAMES:
        items.append((work / name, HERE / name))
    for norad in norads:
        items.append((work / "tle_cache" / (norad + ".json"),
                      HERE / "tle_cache" / (norad + ".json")))
    for base in (PUBLIC_DATA, DIST_DATA):
        for name in FRONTEND_NAMES:
            items.append((work / "frontend" / base.relative_to(HERE) / name, base / name))
        for norad in norads:
            items.append((work / "frontend" / base.relative_to(HERE) / "tle_cache" / (norad + ".json"),
                          base / "tle_cache" / (norad + ".json")))
    return items


def publish(work, norads, summary, keep_backups):
    items = replacement_plan(work, norads)
    for src, _ in items:
        if not src.is_file():
            raise RuntimeError("待发布文件不存在：%s" % src)

    backup = BACKUPS_DIR / ("refresh-" + stamp() + "-%d" % os.getpid())
    backup.mkdir(parents=True, exist_ok=False)
    records = []
    backup_files = {}
    replaced = []
    manifest_written = False
    try:
        for src, dest in items:
            rel = dest.relative_to(HERE)
            backup_file = backup / rel
            backup_file.parent.mkdir(parents=True, exist_ok=True)
            existed = dest.exists()
            if existed:
                shutil.copy2(dest, backup_file)
            records.append({
                "relative_path": rel.as_posix(),
                "existed": existed,
                "old_sha256": sha256(dest) if existed else None,
                "new_sha256": sha256(src),
            })
            backup_files[dest] = backup_file if existed else None

        manifest = {
            "task_name": TASK_NAME,
            "created_utc": now_iso(),
            "summary": summary,
            "files": records,
        }
        write_json_atomic(backup / "manifest.json", manifest)
        manifest_written = True
        for src, dest in items:
            os.replace(src, dest)
            replaced.append(dest)
    except Exception:
        for dest in reversed(replaced):
            backup_file = backup_files[dest]
            if backup_file and backup_file.exists():
                restore_file(backup_file, dest)
            elif not backup_file and dest.exists():
                dest.unlink()
        if manifest_written:
            try:
                write_json_atomic(backup / "manifest.json",
                                  {**manifest, "rollback_after_error": True})
            except OSError:
                pass
        raise

    try:
        prune_backups(keep_backups)
    except OSError as exc:
        log("警告：旧备份清理失败，本次发布不受影响：%s" % exc)
    return backup


def prune_backups(keep):
    candidates = sorted((p for p in BACKUPS_DIR.glob("refresh-*")
                         if p.is_dir() and (p / "manifest.json").is_file()),
                        key=lambda p: p.name, reverse=True)
    for old in candidates[keep:]:
        shutil.rmtree(old)


def rollback():
    backups = sorted((p for p in BACKUPS_DIR.glob("refresh-*")
                      if p.is_dir() and (p / "manifest.json").is_file()),
                     key=lambda p: p.name, reverse=True)
    if not backups:
        raise RuntimeError("没有可回退的刷新备份。")
    backup = backups[0]
    with open(backup / "manifest.json", encoding="utf-8") as f:
        manifest = json.load(f)
    restored = []
    try:
        for record in reversed(manifest["files"]):
            if not record["existed"]:
                continue
            dest = HERE / record["relative_path"]
            src = backup / record["relative_path"]
            if not src.is_file():
                raise RuntimeError("备份文件缺失：%s" % src)
            restore_file(src, dest)
            restored.append(dest)
    except Exception:
        raise RuntimeError("回退中断，请检查备份目录：%s" % backup)
    log("已回退 %d 个文件，备份目录：%s" % (len(restored), backup))
    result = subprocess.run(["schtasks", "/Change", "/TN", TASK_NAME, "/Disable"],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")
    if result.returncode == 0:
        log("已同时停用计划任务，避免下一小时再次覆盖回退结果。")


def parser():
    ap = argparse.ArgumentParser(description="ORBITAL 基线数据自动刷新")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="复核通过后替换正式数据")
    mode.add_argument("--dry-run", action="store_true", help="只生成并复核，不替换正式数据（默认）")
    mode.add_argument("--rollback", action="store_true", help="回退最近一次成功发布")
    ap.add_argument("--days", type=float, default=7.0, help="预测天数，默认 7")
    ap.add_argument("--start", default=None, help="ISO UTC 起点；默认当前整点")
    ap.add_argument("--cached-tle", action="store_true", help="试跑时优先使用缓存 TLE")
    ap.add_argument("--keep-work", action="store_true", help="保留本次试跑目录，便于核查")
    ap.add_argument("--keep-backups", type=int, default=48, help="保留最近多少次发布备份，默认 48")
    return ap


def main():
    args = parser().parse_args()
    RUNS_DIR.mkdir(parents=True, exist_ok=True)
    if args.rollback:
        with acquire_lock():
            rollback()
        return
    if args.keep_backups < 1:
        raise SystemExit("--keep-backups 至少为 1")
    if not PUBLIC_DATA.is_dir() or not DIST_DATA.is_dir():
        raise RuntimeError("未找到 ORBITAL/public/data 或 ORBITAL/dist/data。")
    with open(HERE / "satellites.json", encoding="utf-8") as f:
        config = json.load(f)
    norads = {str(s["norad"]) for s in config["satellites"]}

    work = Path(tempfile.mkdtemp(prefix=".refresh-", dir=RUNS_DIR))
    keep_work = False
    status = {"started_utc": now_iso(), "mode": "apply" if args.apply else "dry-run",
              "work_dir": str(work), "verified": False, "published": False}
    lock = None
    started = time.monotonic()
    try:
        lock = acquire_lock()
        keep_work = args.keep_work
        log("模式：%s；工作目录：%s" % (status["mode"], work))
        log("预计耗时：三星基线通常为数分钟；TLE 网络异常时单颗最多等待 90 秒。")
        shutil.copytree(HERE / "tle_cache", work / "tle_cache", dirs_exist_ok=True)
        log_path = work / "pipeline.log"
        python = sys.executable
        command = [python, str(HERE / "arcs.py"), "--days", str(args.days),
                   "--config", str(HERE / "satellites.json"),
                   "--cache-dir", str(work / "tle_cache"),
                   "--out", str(work / "arcs.json")]
        if not args.cached_tle:
            command.append("--refresh")
        if args.start:
            command.extend(["--start", args.start])
        run_step("生成可见弧段", command, log_path)
        run_step("生成冲突与需求", [python, str(HERE / "conflicts.py"),
                                   "--arcs", str(work / "arcs.json"),
                                   "--config", str(HERE / "satellites.json"),
                                   "--out", str(work / "conflicts.json"),
                                   "--demand-out", str(work / "demand.json")], log_path)
        run_step("生成排班", [python, str(HERE / "schedule.py"),
                              "--arcs", str(work / "arcs.json"),
                              "--conflicts", str(work / "conflicts.json"),
                              "--demand", str(work / "demand.json"),
                              "--out", str(work / "schedule.json")], log_path)
        run_step("独立复核冲突与需求", [python, str(HERE / "verify_conflicts.py"),
                                       "--arcs", str(work / "arcs.json"),
                                       "--config", str(HERE / "satellites.json"),
                                       "--conflicts", str(work / "conflicts.json"),
                                       "--demand", str(work / "demand.json")], log_path)
        run_step("独立复核排班", [python, str(HERE / "verify_schedule.py"),
                                 "--arcs", str(work / "arcs.json"),
                                 "--conflicts", str(work / "conflicts.json"),
                                 "--demand", str(work / "demand.json"),
                                 "--schedule", str(work / "schedule.json")], log_path)
        summary = validate_generated(work, norads, args.days)
        status.update({"verified": True, "summary": summary})
        log("复核通过：%d 段弧，%d 对冲突，排班 %d/%d，上界 %d/%d，利用率 %.1f%%"
            % (summary["arc_count"], summary["conflict_count"],
               summary["assigned_count"], summary["arc_count"],
               summary["demand_upper_bound"], summary["demand_total"],
               summary["antenna_util"] * 100))
        prepare_frontend(work, norads)
        if args.apply:
            backup = publish(work, norads, summary, args.keep_backups)
            status.update({"published": True, "backup_dir": str(backup)})
            log("正式数据与前端副本已同步；备份：%s" % backup)
        else:
            log("试跑完成，正式文件一个也没改。加 --keep-work 可保留结果目录。")
    except Exception as exc:
        status.update({"verified": False, "published": False, "error": str(exc)})
        log("刷新终止：%s" % exc)
        raise
    finally:
        if lock is not None:
            lock.close()
        status["elapsed_sec"] = round(time.monotonic() - started, 1)
        status["finished_utc"] = now_iso()
        write_json_atomic(RUNS_DIR / "last-status.json", status)
        if not keep_work:
            shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
