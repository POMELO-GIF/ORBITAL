# -*- coding: utf-8 -*-
"""问小星后端：FastAPI + 百炼 qwen-flash 流式问答。

前端契约（与 ORBITAL 打包一致）：
  GET  /api/health -> {"ok": true, "mode": "orbital-fastapi"}
  POST /api/chat   -> body {message, history:[{role,content}]}
                      回 text/event-stream：
                        event: message\ndata: {"delta": "文本片段"}\n\n
                        event: message\ndata: {"done": true}\n\n
                        event: error\ndata: {"error": "原因"}\n\n
"""
import json
import os

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

DASHSCOPE_URL = os.environ.get(
    "DASHSCOPE_URL",
    "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
)
MODEL = os.environ.get("CHAT_MODEL", "qwen-flash")
API_KEY = os.environ.get("DASHSCOPE_API_KEY", "")
MAX_CHARS = 2000
MAX_HISTORY = 8
MAX_TOKENS = 800

SYSTEM_PROMPT = """你是"问小星"，一个卫星测控调度科普门户的 AI 助手。请用简洁、面向零基础观众的中文回答，善用比喻，必要时给小算例。

项目背景（事实，可据此回答）：
- 名称：两校卫星轨道门户与地面站测控窗口调度原型，为 2026 启航黑客松赛道二"AI × 空天科技与遥感应用"而做，团队来自北航杭州国际创新研究院。
- 门户展示 15 颗卫星未来 7 天的可见弧段：其中两校卫星，外加 12 颗公开低轨"外部业务星/演示星"（用于制造竞争压力，不是两校资产）。
- 三个地面站：北航学院路、北航杭州、澳科大。
- 卫星过顶时与地面站建立测控弧段；同一地面站同一时刻只能服务一颗星。
- 冲突两类：overlap（同站两段弧时间重叠）与 gap（两段弧间隔小于 2 分钟切换时间）。
- 排班用贪心算法，主规则 demand_rare：优先满足"候选弧段稀缺"的需求，并给出可证明的需求上界。
- 数据每小时由 GitHub Actions 自动重算并刷新，前端页面数字以门户实时展示为准。

回答纪律：
- 不要编造具体实时数字（弧段数、冲突数、利用率等），如被问到，说明"以门户页面当前展示为准"，并解释这些指标的含义。
- 区分"已做出/正在做/展望"：CP-SAT 精确求解、5→50 星规模曲线仍是展望，不要说成已完成。
- 与卫星调度无关的问题，礼貌引回主题。
- 回答控制在 300 字以内，除非用户要求展开。"""

app = FastAPI(title="ORBITAL 问小星后端")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def sse(event, payload):
    return "event: %s\ndata: %s\n\n" % (event, json.dumps(payload, ensure_ascii=False))


@app.get("/api/health")
def health():
    return {"ok": True, "mode": "orbital-fastapi", "model": MODEL}


@app.post("/api/chat")
async def chat(request: Request):
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "请求体不是合法 JSON"}, status_code=400)

    message = (body.get("message") or "").strip()[:MAX_CHARS]
    if not message:
        return JSONResponse({"error": "问题不能为空"}, status_code=400)

    hist = []
    for item in (body.get("history") or [])[-MAX_HISTORY:]:
        role = item.get("role")
        content = item.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            hist.append({"role": role, "content": content.strip()[:MAX_CHARS]})
    if hist and hist[-1]["role"] == "user" and hist[-1]["content"] == message:
        hist = hist[:-1]

    messages = (
        [{"role": "system", "content": SYSTEM_PROMPT}]
        + hist
        + [{"role": "user", "content": message}]
    )

    async def generate():
        if not API_KEY:
            yield sse("error", {"error": "后端未配置模型密钥（DASHSCOPE_API_KEY）"})
            return
        try:
            timeout = httpx.Timeout(60.0, connect=10.0)
            async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
                async with client.stream(
                    "POST",
                    DASHSCOPE_URL,
                    headers={
                        "Authorization": "Bearer " + API_KEY,
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": MODEL,
                        "messages": messages,
                        "stream": True,
                        "max_tokens": MAX_TOKENS,
                        "temperature": 0.4,
                    },
                ) as resp:
                    if resp.status_code != 200:
                        detail = (await resp.aread()).decode("utf-8", "replace")[:300]
                        yield sse("error", {"error": "模型服务返回 %d：%s" % (resp.status_code, detail)})
                        return
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            obj = json.loads(data)
                        except json.JSONDecodeError:
                            continue
                        choices = obj.get("choices") or []
                        if not choices:
                            continue
                        delta = (choices[0].get("delta") or {}).get("content")
                        if delta:
                            yield sse("message", {"delta": delta})
            yield sse("message", {"done": True})
        except Exception as exc:
            yield sse("error", {"error": "小星暂时无法回答：%s" % exc})

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )