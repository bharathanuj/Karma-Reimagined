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

    @patch.dict(os.environ, {"LLM_PRIMARY_BASE_URL":"https://gemini.example/v1",
                             "LLM_PRIMARY_MODEL":"test", "LLM_PRIMARY_API_KEY":"test"}, clear=True)
    @patch("llm_gateway.time.sleep")
    def test_tls_error_is_explained_without_retry(self, sleep):
        import ssl

        def send(client, request, **kwargs):
            try:
                raise ssl.SSLCertVerificationError("Untrusted certificate")
            except ssl.SSLCertVerificationError as exc:
                raise httpx.ConnectError("TLS handshake failed", request=request) from exc

        with patch.object(httpx.Client, "send", send):
            with self.assertRaises(gateway.HTTPException) as outcome:
                gateway.generate("test", [])
        self.assertIn("TLS certificate", outcome.exception.detail)
        self.assertEqual(gateway._status()["last_error"], "primary: TLS certificate verification failed")
        sleep.assert_not_called()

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

    @patch.dict(os.environ, {}, clear=True)
    def test_offline(self):
        with TestClient(main.app) as client:
            r = client.post("/api/project/compute", json={"use_ai_weights":True})
            self.assertEqual(r.headers["X-Weights-Source"], "default")
            self.assertEqual(r.json()["weights"], main.DEFAULT_WEIGHTS)
            self.assertEqual(client.post("/api/simulation/analyse", json={"factors":{}}).status_code, 503)

    def test_pri(self):
        from pri import compute_pri, RiskFactors
        f = RiskFactors(material_delay_days=15, safety_incident_rate=2, vendor_payment_pending=True)
        self.assertEqual(compute_pri(f)["pri"], 50)
        self.assertEqual(compute_pri(f, dict(main.DEFAULT_WEIGHTS, vendor=5))["pri"], 45)
        f.labour_strength_pct = 0
        f.rfis_pending = 20
        f.equipment_downtime_pct = 100
        self.assertEqual(compute_pri(f)["pri"], 98)

    @patch.dict(os.environ, {"CACHE_ENABLED":"true", "LLM_LOCAL_MODEL":"test"}, clear=True)
    def test_cache(self):
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        engine = create_engine("sqlite://")
        gateway.LLMCache.__table__.create(engine)
        with patch.object(gateway, "SessionLocal", sessionmaker(engine)):
            key = gateway._key("test", "test", [], None)
            self.assertIsNone(gateway._read(key, None))
            gateway._save(key, "local", "cached")
            self.assertEqual(gateway.generate("test", []), "cached")
            self.assertIsNone(gateway._read(gateway._key("test","other",[],None), None))
            os.environ["CACHE_ENABLED"] = "false"
            self.assertIsNone(gateway._read(key, None))

    @patch.dict(os.environ, {"DEMO_MODE":"true", "LLM_LOCAL_MODEL":"test"}, clear=True)
    def test_replay(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        with TemporaryDirectory(dir=".") as folder, patch.object(gateway, "_fixtures", Path(folder)), patch.object(gateway,"OpenAI") as sdk:
            key = gateway._key("test","",[],None)
            (Path(folder) / (key+".json")).write_text('{"response":"recorded"}')
            self.assertEqual(gateway.generate("test",[]), "recorded")
            with self.assertRaises(gateway.HTTPException):
                gateway.generate("other",[])
            sdk.assert_not_called()

    def test_documents(self):
        import documents as d
        from io import BytesIO
        from docx import Document
        from openpyxl import Workbook
        doc = Document()
        doc.add_table(1,1).cell(0,0).text = "delay 8"
        book = Workbook()
        book.active.append(["delay 8"])
        for obj, ext in [(doc,"docx"),(book,"xlsx")]:
            stream = BytesIO()
            obj.save(stream)
            self.assertIn("delay 8", d.read_text("x."+ext, stream.getvalue()))
        with patch.object(d, "generate", return_value={"inferred_factors":{}}) as gen:
            with TestClient(main.app) as c:
                for method in ("direct", "hybrid"):
                    r = c.post("/api/document/process",files={"file":("x.pdf" if method=="direct" else "x.txt",b"abc")},data={"method":method})
                    self.assertEqual(r.status_code,200)
                    self.assertEqual(gen.call_args.args[0],"document_"+method)
                    if method == "direct":
                        self.assertEqual(gen.call_args.args[1][0]["content"][1]["file"]["file_data"],"data:application/pdf;base64,YWJj")

    def test_timeline(self):
        with patch.object(main,"generate",side_effect=[{"analysis":"a"},{"approved":False,"critique":"review","confidence":20},
                                                       {"analysis":"b"},{"approved":True,"critique":"ok","confidence":90}]) as gen:
            result = main.timeline_foreaction(main.TimelineRequest(pri=50,events=[]))
            self.assertEqual(result["rounds_used"],2)
            self.assertEqual([c.args[0] for c in gen.call_args_list],["analyst","verifier"]*2)
            self.assertIn("review",gen.call_args_list[2].args[1][0]["content"])

    def test_status(self):
        with TestClient(main.app) as client:
            data = client.get("/api/ai/status").json()
            self.assertIn("cache_hit_rate", data)
            self.assertNotIn("API_KEY", str(data))

    def test_accuracy(self):
        from evaluation import compare, summarize
        expected = dict(rfis_pending=3, vendor_payment_pending=False, material_delay_days=7,
                        labour_strength_pct=None, equipment_downtime_pct=None)
        actual = dict(rfis_pending=3, vendor_payment_pending=True, labour_strength_pct=70)
        report = summarize([compare(expected, actual), {"error":"unavailable"}])
        self.assertEqual(report["field_accuracy"], 2/5)
        self.assertEqual(report["present_value_accuracy"], 1/3)
        self.assertEqual(report["failed"], 1)
        self.assertEqual(report["counts"]["unsupported"], 1)
        self.assertIsNone(summarize([compare({},actual)])["field_accuracy"])
        with self.assertRaises(ValueError):
            compare({"rfis_pending":False}, actual)

    def test_pdf_vision_and_chunking(self):
        import documents as d
        from PIL import Image
        from io import BytesIO
        page = BytesIO()
        Image.new("RGB", (40, 50), "white").save(page, format="PDF")
        with patch.object(d, "_transcribe", return_value="evidence") as transcription:
            self.assertIn("evidence", d.read_text("scan.pdf", page.getvalue()))
            self.assertEqual(transcription.call_args.args[0]["type"], "image_url")
        with patch.object(d, "_summary", return_value="evidence") as summary:
            with patch.object(d, "generate", return_value={"inferred_factors":{}}):
                d.analyse("report.txt", text="a"*6000 + "important last line")
            self.assertEqual(summary.call_count, 2)
            self.assertIn("last line", summary.call_args.args[0]["text"])

    @patch.dict(os.environ, {"LLM_LOCAL_MODEL":"test"}, clear=True)
    @patch("llm_gateway.time.sleep")
    def test_invalid_verdict_never_approved(self, sleep):
        def send(client, request, **kwargs):
            return httpx.Response(200, request=request, json={"choices":[{"message":{"content":"{}"}}]})
        with patch.object(httpx.Client, "send", send), self.assertRaises(gateway.HTTPException):
            main.agent_verifier("site",5,"","")
        self.assertEqual(sleep.call_count,1)

    def test_paired_report(self):
        import evaluation
        from report import render
        from unittest.mock import Mock
        source = Mock()
        source.name = "<review>.pdf"
        source.read_bytes.return_value = b"report"
        outputs = [{"inferred_factors":{"rfis_pending":3}}, gateway.HTTPException(503, "offline")]
        with patch.object(evaluation.documents, "process", side_effect=outputs):
            report = evaluation.evaluate([(source, {"rfis_pending":3})])
        self.assertEqual(report["results"]["hybrid"]["field_accuracy"], 1)
        self.assertEqual(report["results"]["direct"]["failed"], 1)
        self.assertIsNone(report["paired"]["hybrid"]["field_accuracy"])
        self.assertIn("&lt;review&gt;.pdf", render(report))

    @patch.dict(os.environ, {"LLM_LOCAL_MODEL":"test"}, clear=True)
    def test_direct_binary_requires_file_support(self):
        with TestClient(main.app) as client, patch.object(gateway, "OpenAI") as sdk:
            r = client.post("/api/document/process", data={"method":"direct"},
                            files={"file":("site.pdf",b"content")})
            self.assertEqual(r.status_code,503)
            sdk.assert_not_called()

    @patch.dict(os.environ, {"LLM_CLOUD_ONLY":"true", "LLM_LOCAL_MODEL":"installed"}, clear=True)
    def test_cloud_only_skips_local(self):
        self.assertEqual(list(gateway._providers()), [])

    @patch.dict(os.environ, {"LLM_PRIMARY_BASE_URL":"https://generativelanguage.googleapis.com/v1beta/openai/",
                             "LLM_PRIMARY_MODEL":"gemini-test", "LLM_PRIMARY_API_KEY":"test"}, clear=True)
    def test_gemini_direct_pdf(self):
        with patch.object(httpx, "post") as send:
            send.return_value = httpx.Response(
                200, request=httpx.Request("POST", "https://generativelanguage.googleapis.com"),
                json={"candidates":[{"content":{"parts":[{"text":'{"analysis":"ok"}'}]}}]})
            result = gateway.generate("test", [{"role":"user","content":[
                {"type":"text","text":"Review"},
                {"type":"file","file":{"file_data":"data:application/pdf;base64,YWJj"}}
            ]}], main.schemas.ScenarioResult)
        self.assertEqual(result["analysis"], "ok")
        self.assertTrue(send.call_args.args[0].endswith("/gemini-test:generateContent"))
        self.assertEqual(send.call_args.kwargs["json"]["contents"][0]["parts"][1]["inlineData"]["data"], "YWJj")

    @patch.dict(os.environ, {"LLM_FALLBACK_BASE_URL":"https://openrouter.ai/api/v1",
                             "LLM_FALLBACK_MODEL":"openrouter/free", "LLM_FALLBACK_API_KEY":"test"}, clear=True)
    def test_openrouter_pdf_forces_native_parser(self):
        import json
        sent = []

        def send(client, request, **kwargs):
            sent.append(json.loads(request.content))
            return httpx.Response(200, request=request, json={"choices":[{"message":{"content":"ok"}}]})

        with patch.object(httpx.Client, "send", send):
            gateway.generate("test", [{"role":"user","content":[
                {"type":"file","file":{"file_data":"data:application/pdf;base64,YWJj"}}
            ]}])
        self.assertEqual(sent[0]["plugins"], [{"id":"file-parser", "pdf":{"engine":"native"}}])
