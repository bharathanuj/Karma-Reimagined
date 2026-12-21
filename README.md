# Project KARMA

The activity workspace now connects approved schedules, retained source documents, vendors, site evidence, contract reviews and separate What-If scenarios. Start by creating or loading a project with **Workspace** in the header, then upload its schedule, contract and DPR in Setup. See [the implementation guide](docs/architecture-implementation.md) for the four-stage workflow, verification commands and local prototype limits.

KARMA tracks construction risk factors, project history and timeline events. The Python PRI engine works without AI. Model output is advisory and can be wrong. Review extracted evidence before making decisions.

## Run locally on Windows

Use Python 3.11+ and Node.js with npm. From the project root run the following in PowerShell.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env, then start the API
.\.venv\Scripts\python.exe -m uvicorn main:app --port 8000
```

In another terminal run `cd frontend`, `npm.cmd ci` and `npm.cmd run dev`. Open http://localhost:5173. See http://127.0.0.1:8000/docs for route contracts. Run these checks from the project root.

```powershell
backend\.venv\Scripts\python.exe -m unittest discover -s backend -v
npm.cmd --prefix frontend run build
```

## Backend configuration

Use only backend/.env for credentials. Leave unused providers blank. Restart the API after changes. Example values follow. Select models actually available to your account and check provider quotas before enabling hosted calls.

```dotenv
LLM_PRIMARY_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
LLM_PRIMARY_MODEL=gemini-3.1-flash-lite
LLM_FALLBACK_BASE_URL=https://openrouter.ai/api/v1
LLM_FALLBACK_MODEL=openrouter/free
LLM_PRIMARY_API_KEY=
LLM_FALLBACK_API_KEY=
LLM_CLOUD_ONLY=true
DEMO_MODE=false
CACHE_ENABLED=true
```

Add either cloud key in backend/.env and restart FastAPI. Use a Gemini project eligible for the free tier with billing disabled. OpenRouter's free router rotates among free models. For comparable benchmark runs, pin a model and use the same provider for both methods. Direct PDF uses Gemini's native API or explicitly requests OpenRouter's native engine to avoid its billed OCR fallback. The OpenRouter model must support native PDF input. Send only documents approved for the selected provider.

See [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [Gemini PDF inputs](https://ai.google.dev/gemini-api/docs/document-processing) and the [OpenRouter PDF guide](https://openrouter.ai/docs/guides/overview/multimodal/pdfs).

## Architecture

```mermaid
flowchart TD
  UI[React + Vite + Chart.js] --> API[FastAPI]
  API --> PRI[pri.py weighted factors]
  API --> SQLite[(SQLite via SQLAlchemy)]
  API --> Docs[Hybrid or direct upload]
  API --> Tasks[Weights, factors, scenario, analyst and verifier]
  Docs --> Gateway
  Tasks --> Gateway[LLM gateway and Pydantic validation]
  Gateway --> Cache[(llm_cache)]
  Gateway --> Offline[Demo only: exact recorded responses]
  Gateway --> Primary --> Fallback --> Unavailable[AI analysis unavailable]
```

PRI uses fixed Python scoring for a given set of factors and weights. Optional AI weights are validated before scoring. If generation fails the initial calculation uses default weights. Users can adjust them manually. The timeline runs an analyst and a separate verifier for up to four rounds. Only validated verdicts can approve an analysis.

The gateway checks matching cached entries for configured models before making a live call. Each provider has two attempts with a 30-second timeout per request and short backoff. Invalid JSON triggers repair on the remaining attempt. The status badge shows the last response source across this API process. GET /api/ai/status exposes configuration availability, last sanitized error and cache hits divided by cache-enabled requests. Availability means configured, without a paid probe. The SQLite file backend/karma.db contains project data and cached responses. Protect it like the original documents.

## Upload methods

Create or load a project through Workspace. Setup is the only tab until the project has a published baseline. Import the schedule, collect the extraction drafts, review at least one activity, enter your reviewer name and approval note, then publish.

| Document or purpose | Before first publication | After publication |
| --- | --- | --- |
| Approved schedule or revision | Setup | Tracker, then review and publish in Setup |
| Signed contract or MCA | Setup | Contracts & Claims |
| Detailed project report (DPR) | Setup | Setup |
| Vendor progress or resource tracker | After publication | Vendors |
| Site report or inspection log for activity progress | After publication | Site Updates |
| Photos or proof for a site submission | After publication | Attach to the submission in Site Updates |
| Extension, variation or contract amendment | After publication | Contracts & Claims, amendment import |
| Report for the seven PRI risk factors and dated events | After publication | Dashboard, Project risk assessment |

Setup lists extraction jobs and retained extracted documents in the source register. Site proof is also linked from its submission. PRI document results are tracked in the risk history on Dashboard.

See [faculty verification and system design review](docs/FACULTY_QA_AND_DESIGN_REVIEW.md) for the tested document outcomes, browser coverage and production limitations.

For PRI extraction, select a method in the Dashboard risk assessment before dropping a file. The multipart POST /api/document/process accepts file and method. The default is hybrid. Both return the existing dashboard response shape and only supported factors should be populated. The dashboard applies returned values to untouched defaults and adds extracted events. Use the benchmark below for comparisons to avoid double updates.

* **hybrid** reads UTF-8 TXT/CSV, DOCX body paragraphs and tables, XLSX cells with saved values, and PDF text. Sparse PDF pages and pages with external objects also go to a vision model. Office drawings, embedded charts and formulas without saved results may be missed. Evidence summaries reduce text over 6,000 characters before final extraction. Limits are 8 MiB per file, 40 MiB expanded Office data, 72,000 extracted characters, 60 PDF pages and 12 vision pages. Split larger inputs.
* **direct** sends the original PDF, DOCX or XLSX bytes as a base64 file part to a hosted chat endpoint supporting that format. The documented Gemini and OpenRouter paths accept direct PDF only. For Word and Excel use hybrid or export to PDF. UTF-8 TXT/CSV goes directly as full text up to 6,000 characters. Direct mode bypasses local document parsing and summarization. For short text the two paths use essentially the same source, so a comparison on text cannot establish PDF or Office accuracy. Provider support for one file type does not imply support for others.

## Measure extraction accuracy

Prepare a held-out, representative set with human-reviewed labels before running either method. Put the original files and a labels.json manifest in the ignored private/ directory. Each path is relative to the manifest. Example label format only:

```json
[{"file":"report.pdf","expected":{"material_delay_days":7,"rfis_pending":3,"vendor_payment_pending":false,"weather_disruption_days":null}}]
```

Use integers for material_delay_days (0–20), rfis_pending (0–20), labour_strength_pct (40–120), weather_disruption_days (0–10), equipment_downtime_pct (0–100) and safety_incident_rate (0 low, 1 medium, 2 high). Use a boolean for vendor_payment_pending. Ask a reviewer to enter expected values from the source document before seeing model results. Explicit null means the reviewer confirmed absence. Omit unreviewed fields. Keep a page, row, or section reference alongside each reviewed value in your review notes.

```powershell
backend\.venv\Scripts\python.exe scripts/compare_extraction.py private/labels.json
```

The command runs both methods live without caching and writes private/labels.results.json plus a printable private/labels.results.html report. It includes file hashes, field-level expected and observed values, final model, failures and a paired subset limited to files completed by both methods. It does not modify project state. Store results privately and preserve each run before repeating.

* Field accuracy = (exact values + correctly absent fields) / reviewed fields on completed files.
* Present-value accuracy = exact values / reviewed fields with a stated value. Missing answers count as misses.
* Report both metrics with completed/attempted counts, paired sample size, unsupported fields and document types. No denominator means null, never a fabricated percentage. A failed run is reported separately and excluded from field denominators. Compare using the same provider and model where possible.

These checks cover seven dashboard values. They do not measure OCR character accuracy, event completeness, summary quality or future prediction accuracy. The model's confidence is self-reported. Do not use it as evidence of measured accuracy.

## Record and replay genuine demo responses

Create private/demo.json with exact request bodies from the demo workflow and original files beside it. Stored project history contains summaries, so the recorder needs the original documents.

```json
[
  {"route":"factors/infer","body":{"project_name":"Site","context_text":"Three RFIs pending."}},
  {"route":"project/compute","body":{"project_name":"Site","factors":{"rfis_pending":3},"use_ai_weights":true}},
  {"route":"simulation/analyse","body":{"project_name":"Site","factors":{"rfis_pending":3}}},
  {"route":"timeline/foreaction","body":{"project_name":"Site","pri":5,"events":[]}},
  {"route":"document/process","file":"report.pdf","method":"hybrid"}
]
```

Run `backend\.venv\Scripts\python.exe scripts/record_demo.py private/demo.json`. This explicitly enables live generation for the recorder and bypasses the cache. Each validated call, including summaries and timeline rounds, is saved under backend/demo_fixtures. Keep recordings private. Set DEMO_MODE=true and restart FastAPI to replay. No model network calls occur during replay. Set CACHE_ENABLED=false to use recordings exclusively. Exact task, messages and schema must match. Changed inputs need a new recording. Missing answers return an unavailable state. Set DEMO_MODE=false to resume live requests.
