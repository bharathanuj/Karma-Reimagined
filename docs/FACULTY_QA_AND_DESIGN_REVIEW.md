# Faculty pack verification and design review

Verified on 21 December 2026. This assessment covers a local prototype and the supplied fictional faculty pack, using a reporting cut-off of 18 January 2027.

## Results

- 46 automated unit/regression tests pass. Production frontend build passes. Python dependency check reports no broken requirements.
- Final isolated HTTP and Edge browser audit passes all 188 recorded checks. Ten pages, dedicated uploads, desktop, 390px mobile, 768px tablet, light/dark themes and browser runtime errors were checked.
- Original live Gemini responses were retained for browser regression replay. No fabricated model responses were substituted. The independent faculty runbook was used for assertions, excluded from model inputs.
- Retained originals were compared byte-for-byte with the supplied files. The claim export includes original schedule, scope report, contract and accepted site evidence.

Private reproducible artifacts are in `private/faculty-audit/20261221-032419/`. Its report identifies the earlier live run and includes field-level checks and screenshots. These artifacts and original documents are intentionally ignored by Git.

| Source | Verified result |
| --- | --- |
| 01 native site report | Seven risk factors; two explicitly dated diary events |
| 01A metrics text | Same seven factors; no invented dated events |
| 02 scanned site report | Hybrid transcription and direct PDF both recover the factors and two diary events |
| 03 approved schedule | Five activities, dates, dependencies and milestone mapping |
| 04 fictional contract | Delivery, notice, LD, extension, guarantees and defects terms with original citations |
| 05 detailed project report | Quantities, units and scope merged into schedule by activity code |
| 06 vendor tracker | Vendor identities, assignments and explicitly scaled progress |
| 07 site evidence log | Accepted completion/progress linked to retained original evidence |

Default PRI is **62, Elevated**. The controlled material/RFI/payment scenario produces **34, Moderate**, without changing the baseline. A030 is 4/8 units complete and incomplete for three evidenced calendar days. Its notice deadline is 18 January. LD is **INR 150,000 indicative**, subject to responsibility review and the contractual cap. The performance guarantee is INR 2,000,000 through 31 March 2027. The advance guarantee is INR 1,000,000 until recovery, with no invented expiry. Defects duration is 12 months after accepted completion, with no invented start date.

## Corrections verified

Main Setup and Dashboard content is visible directly. Tracker, Vendors, Site Updates and Contracts & Claims have labelled source-specific uploads. Contract/amendment imports are distinct. Review and approval remain explicit. Original links survive factor and diary-event saves, with project ownership checks.

The audit exercises stale writes, four concurrent writes with a shared revision, invalid uploads, unsupported citations, cross-project source rejection, failed extraction states, claim recalculation and source export. One concurrent write succeeds and three stale writes receive conflict responses.

Dates use the selected reporting cut-off. Future tasks are distinguished from evidenced delays. Amounts accrue only through accepted observation dates. Pending extension requests do not silently change contractual dates. OCR preserves dated diary details, and extraction avoids turning metric headings into fabricated events.

Twenty local reads of the five-activity dataset measured approximately 14ms median and 21ms p95 in the live audit. This is a small local measurement, not a capacity or scalability claim.

## Architecture assessment

The current React/Vite, FastAPI and SQLAlchemy/SQLite modular application is viable for this local prototype. Deterministic PRI, validated AI extraction, retained originals, explicit approvals and revision checks provide a useful foundation. Hybrid and direct cloud extraction remain selectable. No local model installation is required.

Architecture shows four current domains: Contracts, Schedule, Site Evidence and Vendors. A plugin layer describes SAP ERP, Primavera P6, BIM and IoT integration points. File/import workflows exist. Direct enterprise connectors are planned and require implementation and integration testing.

Before a shared production release, add authenticated users, enforced roles and project authorization. Named reviewers currently provide attribution only. Move extraction to a durable worker and independent scheduler for dependable background processing. For larger deployments, evaluate PostgreSQL with normalized domain records and external document storage. Current JSON workspace snapshots and SQLite document blobs suit the local demonstration but need measured multi-user and storage testing.

Separate the growing workflow module into domain services as functionality expands. Extend calendar, responsibility, extension and legal-review rules before contractual automation. Maintain backups, migration tests and operational monitoring. No public deployment was performed in this pass.

## Limits of accuracy claims

These are exact checks against a small fictional pack. They do not establish general extraction accuracy, OCR character accuracy, legal correctness or predictive accuracy. PRI v1 is an uncalibrated weighted index. AI confidence is self-reported and is not measured accuracy. The UI no longer presents uncalibrated economic heuristics as predictions.

For management claims, collect representative real documents with independently reviewed labels and source references. Use `scripts/compare_extraction.py` for paired hybrid/direct dashboard-factor evaluation, report failures and denominators, and extend reviewed labels to clauses, quantities, events and citations. Preserve the original live outputs and report disagreements.

## Reproduce

```powershell
backend\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
cd frontend
npm.cmd run build
```

Run `scripts/audit_faculty_pack.py` with the supplied Upload_Files directory for a fresh isolated live audit. Its `--resume-browser` option rechecks previously recorded live results without new AI requests. `scripts/import_audited_demo.py` imports only a passing audit as a clearly labelled faculty demo project and preserves existing projects.
