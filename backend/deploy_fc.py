# -*- coding: utf-8 -*-
"""部署问小星后端到阿里云函数计算 FC 3.0（custom.debian12 Web 函数）。

凭证纪律：
  AccessKeyID / region / account_id 存 fc_config.json（非机密）。
  AccessKeySecret 只从环境变量 FC_AK_SECRET 读取（由剪贴板注入），不落盘、不打印。
  DASHSCOPE_API_KEY 只从环境变量读取，写入 FC 函数环境变量（服务端），不进仓库。

用法：
  python deploy_fc.py deploy   # 建/更新函数 + 匿名 HTTP 触发器，打印公网端点
  python deploy_fc.py setkey   # 仅更新 DASHSCOPE_API_KEY 环境变量
  python deploy_fc.py status   # 打印函数与端点信息
"""
import base64
import io
import json
import os
import sys
import urllib.request
import zipfile
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "fc_config.json"
FUNCTION_NAME = "orbital-xiaoxing"
TRIGGER_NAME = "http"
PORT = 9000


def load_config():
    with open(CONFIG, encoding="utf-8") as f:
        return json.load(f)


def save_config(cfg):
    with open(CONFIG, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


def build_zip():
    buf = io.BytesIO()
    include_files = ["main.py", "bootstrap"]
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in include_files:
            data = (HERE / name).read_bytes()
            zi = zipfile.ZipInfo(name)
            zi.external_attr = (0o100755 if name == "bootstrap" else 0o100644) << 16
            zi.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(zi, data)
        vendor = HERE / "vendor"
        for p in vendor.rglob("*"):
            if not p.is_file():
                continue
            rel = p.relative_to(HERE).as_posix()
            if "__pycache__" in rel or rel.endswith(".pyc") or "/bin/" in rel:
                continue
            zf.write(p, rel)
    return buf.getvalue()


def get_account_id(ak_id, ak_secret, region):
    from alibabacloud_sts20150401.client import Client as StsClient
    from alibabacloud_tea_openapi import models as open_api_models
    cfg = open_api_models.Config(
        access_key_id=ak_id,
        access_key_secret=ak_secret,
        region_id=region,
        endpoint="sts.%s.aliyuncs.com" % region,
    )
    client = StsClient(cfg)
    resp = client.get_caller_identity()
    return resp.body.account_id


def fc_client(ak_id, ak_secret, account_id, region):
    from alibabacloud_fc20230330.client import Client as FcClient
    from alibabacloud_tea_openapi import models as open_api_models
    cfg = open_api_models.Config(
        access_key_id=ak_id,
        access_key_secret=ak_secret,
        region_id=region,
        endpoint="%s.%s.fc.aliyuncs.com" % (account_id, region),
        read_timeout=60000,
        connect_timeout=20000,
    )
    return FcClient(cfg)


def function_input(zip_bytes, dashscope_key, model):
    from alibabacloud_fc20230330 import models as m
    env = {"CHAT_MODEL": model, "PYTHONUNBUFFERED": "1"}
    if dashscope_key:
        env["DASHSCOPE_API_KEY"] = dashscope_key
    return m.CreateFunctionInput(
        function_name=FUNCTION_NAME,
        runtime="custom.debian12",
        handler="index.handler",
        description="ORBITAL 问小星 FastAPI 后端",
        code=m.InputCodeLocation(zip_file=base64.b64encode(zip_bytes).decode()),
        custom_runtime_config=m.CustomRuntimeConfig(
            command=["/bin/bash", "/code/bootstrap"], port=PORT
        ),
        cpu=0.35,
        memory_size=512,
        disk_size=512,
        timeout=120,
        instance_concurrency=10,
        internet_access=True,
        environment_variables=env,
    )


def trigger_request():
    from alibabacloud_fc20230330 import models as m
    http_cfg = m.HTTPTriggerConfig(
        auth_type="anonymous",
        methods=["GET", "POST", "OPTIONS"],
        disable_urlinternet=False,
    )
    return m.CreateTriggerRequest(
        body=m.CreateTriggerInput(
            trigger_name=TRIGGER_NAME,
            trigger_type="http",
            trigger_config=json.dumps(http_cfg.to_map()),
        )
    )


def endpoint_url(cfg):
    if cfg.get("endpoint"):
        return cfg["endpoint"]
    return "https://%s-%s.%s.fcapp.run" % (
        FUNCTION_NAME, cfg["account_id"], cfg["region"])


def http_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "orbital-deploy"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")


def deploy():
    cfg = load_config()
    ak_secret = os.environ.get("FC_AK_SECRET", "")
    if not ak_secret:
        raise SystemExit("缺少 FC_AK_SECRET（请先把 AccessKeySecret 复制到剪贴板再运行）")
    dashscope_key = os.environ.get("DASHSCOPE_API_KEY", "")
    model = cfg.get("model", "qwen-flash")
    region = cfg["region"]
    ak_id = cfg["ak_id"]

    account_id = cfg.get("account_id")
    if not account_id:
        account_id = get_account_id(ak_id, ak_secret, region)
        cfg["account_id"] = account_id
        save_config(cfg)
    print("account_id:", account_id, "region:", region)

    client = fc_client(ak_id, ak_secret, account_id, region)
    from alibabacloud_fc20230330 import models as m

    zip_bytes = build_zip()
    print("代码包大小: %.2f MB" % (len(zip_bytes) / 1024 / 1024))
    inp = function_input(zip_bytes, dashscope_key, model)

    exists = False
    try:
        client.get_function(FUNCTION_NAME, m.GetFunctionRequest())
        exists = True
    except Exception as exc:
        if "FunctionNotFound" not in str(exc) and "404" not in str(exc):
            print("get_function 提示:", str(exc)[:200])

    if exists:
        print("函数已存在，执行更新…")
        client.update_function(FUNCTION_NAME, m.UpdateFunctionRequest(body=inp))
    else:
        print("创建函数…")
        client.create_function(m.CreateFunctionRequest(body=inp))

    try:
        client.get_trigger(FUNCTION_NAME, TRIGGER_NAME)
        print("触发器已存在。")
    except Exception:
        print("创建匿名 HTTP 触发器…")
        client.create_trigger(FUNCTION_NAME, trigger_request())

    url = endpoint_url(cfg)
    print("公网端点:", url)
    try:
        status, body = http_json(url + "/api/health")
        print("health 实测:", status, body[:200])
    except Exception as exc:
        print("health 暂未通过（冷启动或传播延迟，可稍后重试）:", str(exc)[:200])
    print("DASHSCOPE_API_KEY 已配置:", bool(dashscope_key))


def setkey():
    cfg = load_config()
    ak_secret = os.environ.get("FC_AK_SECRET", "")
    dashscope_key = os.environ.get("DASHSCOPE_API_KEY", "")
    if not ak_secret or not dashscope_key:
        raise SystemExit("需要 FC_AK_SECRET 与 DASHSCOPE_API_KEY 两个环境变量")
    client = fc_client(cfg["ak_id"], ak_secret, cfg["account_id"], cfg["region"])
    from alibabacloud_fc20230330 import models as m
    env = {"CHAT_MODEL": cfg.get("model", "qwen-flash"),
           "PYTHONUNBUFFERED": "1", "DASHSCOPE_API_KEY": dashscope_key}
    inp = m.UpdateFunctionInput(environment_variables=env)
    client.update_function(FUNCTION_NAME, m.UpdateFunctionRequest(body=inp))
    print("已更新模型密钥环境变量。")
    url = endpoint_url(cfg)
    try:
        status, body = http_json(url + "/api/health")
        print("health 实测:", status, body[:200])
    except Exception as exc:
        print("health 暂未通过:", str(exc)[:200])


def status():
    cfg = load_config()
    print("端点:", endpoint_url(cfg))
    try:
        s, b = http_json(endpoint_url(cfg) + "/api/health")
        print("health:", s, b[:200])
    except Exception as exc:
        print("health 失败:", str(exc)[:200])


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "deploy"
    {"deploy": deploy, "setkey": setkey, "status": status}[mode]()