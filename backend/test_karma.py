import os
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
import main
import llm_gateway as gateway


class Tests(unittest.TestCase):
    def setUp(self):
        sdk = gateway.OpenAI
        def client(**kwargs):
            return sdk(http_client=httpx.Client(transport=httpx.MockTransport(
                lambda request: self.fail("unexpected request"))), **kwargs)
        self.enterContext(patch.object(gateway, "OpenAI", client))

    def test_app(self):
        with TestClient(main.app) as client:
            self.assertEqual(client.get("/api/health").status_code, 200)
            self.assertEqual(client.post("/api/project/compute", json={}).json()["pri"], 5)

    @patch.dict(os.environ, {"LLM_PRIMARY_BASE_URL":"https://a.invalid/v1",
        "LLM_PRIMARY_MODEL":"a", "LLM_PRIMARY_API_KEY":"test",
        "LLM_FALLBACK_BASE_URL":"https://b.invalid/v1", "LLM_FALLBACK_MODEL":"b",
        "LLM_FALLBACK_API_KEY":"test", "LLM_LOCAL_MODEL":"c"}, clear=True)
    @patch("llm_gateway.time.sleep")
    def test_order(self, sleep):
        seen = []

        def send(client, request, **kwargs):
            seen.append(request.url.host)
            if len(seen) < 5:
                return httpx.Response(429, request=request, json={"error":"limited"})
            return httpx.Response(200, request=request, json={"choices":[{"message":{"content":"ok"}}]})

        with patch.object(httpx.Client, "send", send):
            self.assertEqual(gateway.generate("test", []), "ok")
        self.assertEqual(seen, ["a.invalid", "a.invalid", "b.invalid", "b.invalid", "localhost"])

    @patch.dict(os.environ, {"LLM_LOCAL_MODEL":"test"}, clear=True)
    @patch("llm_gateway.time.sleep")
    def test_repair(self, sleep):
        import json
        calls = []
        def send(client, request, **kwargs):
            calls.append(json.loads(request.content))
            raw = '{}' if len(calls) == 1 else '```json {"analysis":"ok"} ```'
            return httpx.Response(200, request=request, json={"choices":[{"message":{"content":raw}}]})
        with patch.object(httpx.Client, "send", send):
            result = gateway.generate("scenario", [], main.schemas.ScenarioResult)
        self.assertEqual(result["analysis"], "ok")
        self.assertIn("Field required", calls[1]["messages"][-1]["content"])
