# -*- coding: utf-8 -*-
"""本地验证：用 mock 上游跑通后端 SSE，按前端 Ry 同款逻辑解析。不需要真实密钥。"""
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MOCK_MODE = {"behavior": "ok"}


class MockUpstream(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        self.rfile.read(length)
        if MOCK_MODE["behavior"] == "fail":
            body = b'{"error":{"message":"mock upstream failure"}}'
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        chunks = [
            'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"，我是小星"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"。"}}]}\n\n',
            'data: [DONE]\n\n',
        ]
        for c in chunks:
            self.wfile.write(c.encode("utf-8"))
            self.wfile.flush()


server = ThreadingHTTPServer(("127.0.0.1", 0), MockUpstream)
port = server.server_address[1]
threading.Thread(target=server.serve_forever, daemon=True).start()

os.environ["DASHSCOPE_API_KEY"] = "test-key"
os.environ["DASHSCOPE_URL"] = "http://127.0.0.1:%d/v1/chat/completions" % port

from fastapi.testclient import TestClient  # noqa: E402
import main  # noqa: E402

client = TestClient(main.app)


def ry(block):
    """与前端 Ry 完全一致的解析。"""
    m = re.search(r"^event:\s*(.+)$", block, re.M)
    event = m.group(1).strip() if m else None
    data = "\n".join(
        ln[5:].lstrip() for ln in block.split("\n") if ln.startswith("data:")
    )
    if not data:
        return None
    try:
        return {"event": event, "payload": json.loads(data)}
    except json.JSONDecodeError:
        return None


def parse_stream(text):
    events = []
    buf = text
    parts = re.split(r"\r?\n\r?\n", buf)
    tail = parts.pop() or ""
    for p in parts:
        ev = ry(p)
        if ev:
            events.append(ev)
    ev = ry(tail)
    if ev:
        events.append(ev)
    return events


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200, r.status_code
    assert r.json()["mode"] == "orbital-fastapi", r.json()
    print("health OK:", r.json())


def test_chat_ok():
    MOCK_MODE["behavior"] = "ok"
    with client.stream(
        "POST", "/api/chat",
        json={"message": "你是谁", "history": [{"role": "user", "content": "你是谁"}]},
    ) as r:
        assert r.status_code == 200
        ctype = r.headers.get("content-type", "").split(";")[0].strip()
        assert ctype == "text/event-stream", ctype
        text = "".join(r.iter_text())
    events = parse_stream(text)
    deltas = [e["payload"]["delta"] for e in events
              if e["event"] == "message" and e["payload"].get("delta")]
    done = [e for e in events if e["event"] == "message" and e["payload"].get("done")]
    answer = "".join(deltas)
    assert answer == "你好，我是小星。", repr(answer)
    assert done, "缺少 done 事件"
    assert not [e for e in events if e["event"] == "error"], events
    print("chat OK: 拼接答案=%r，delta 段数=%d，done=%s" % (answer, len(deltas), bool(done)))


def test_chat_upstream_error():
    MOCK_MODE["behavior"] = "fail"
    with client.stream("POST", "/api/chat", json={"message": "测试"}) as r:
        text = "".join(r.iter_text())
    events = parse_stream(text)
    errs = [e for e in events if e["event"] == "error"]
    assert errs, events
    print("upstream error OK:", errs[0]["payload"]["error"][:60])


def test_empty_message():
    r = client.post("/api/chat", json={"message": "  "})
    assert r.status_code == 400
    assert "error" in r.json()
    print("empty message OK:", r.json())


if __name__ == "__main__":
    test_health()
    test_chat_ok()
    test_chat_upstream_error()
    test_empty_message()
    server.shutdown()
    print("\n全部本地契约测试通过。")