# Evidence-led KARMA prototype

The source brief is retained in [Project_KARMA_Master_Architecture.md](Project_KARMA_Master_Architecture.md).

## Implemented local workflow

1. Open Workspace in the header. Create or load a saved project.
2. In Setup, upload the base schedule, contract or MCA, and DPR. Choose Hybrid for DOCX, XLSX or text, or Direct for PDF page vision. Originals remain in the project database. Each source has a stable file ID, extraction version, original text, language, English translation and page or section number.
3. Follow the saved extraction jobs. Failed jobs can retry the retained original. A server restart marks unfinished work as failed with a retry explanation. Re-uploading identical bytes reuses the original and identical extraction request.
4. Collect the draft records. Review activity codes, dates, dependencies, quantities, approved progress weights and clause excerpts in the forms. Resolve discrepancies and add an approval note. Publish the original baseline. Schedule revisions retain the original baseline and all approval snapshots. Contract dates change through the separate amendment form.
5. Import vendor suggestions through a vendor-source job, review them, and add or assign the vendor in Vendors. Assignment history remains visible.
6. In Site Updates, record a work date, cumulative progress, optional cumulative quantity and proof files. Choose daily, weekly or monthly reporting. Duplicate file bytes are reused and reuse across submissions is flagged. Quantity/progress inconsistencies are flagged.
7. A different named person reviews every attachment and records acceptance, confirmed delay or correction. A correction is a new submission linked to the earlier one. Unaccepted submissions do not count toward verified progress.
8. Tracker, Dashboard and Timeline read the same activity register. Green means accepted completion, blue means recent verified progress, amber means an expected update or review is pending, and red distinguishes missing overdue proof from a reviewer-confirmed delay. Reporting coverage is shown alongside weighted verified completion.
9. Reviewed clauses can link to activity codes or stand alone as guarantee, defects or other obligations. A passed reviewed deadline creates one potential exposure per clause. Its original source, vendor, activity and review history are available. Reviewers record owners, action dates, rationale and a status. The ZIP pack contains the chronology, original evidence, source clauses, source versions, audit history and open questions.
10. What-If saves a separate schedule scenario with a comparison against the approved schedule. It propagates finish-to-start dependencies using calendar days, zero lag and approved durations. Decision lists evidence gaps and claim actions. The analyst/verifier receives the approved register as well as explicitly labelled unverified user events.

## Local implementation choices

The existing SQLite tables remain in place. New tables retain operational state, original file bytes, extraction jobs and PRI snapshots. Operational records are versioned JSON collections within a project workspace. Stable IDs identify activities, schedules, assignments, source references, reviews, clauses, claims and scenarios. Optimistic revision checks reject concurrent stale writes. A process lock serializes local mutations. Run one API worker for this prototype.

Actor names identify recorded actions. This local prototype has no authenticated users or permission enforcement. Separate named submitters and reviewers demonstrate the review workflow. Shared deployment requires authenticated membership and project roles.

Contract arithmetic supports a reviewed fixed amount per calendar day, excluded qualifying days and a reviewed cap. The result remains an indicative exposure. Percentages, business calendars, disputed entitlement, exceptions and formal notice service require further domain-specific rules and reviewer input. Deadline checks run on workspace reads, including five-second polling while the interface is open, and after mutations. An always-on scheduled monitor is a deployment follow-up.

Source files are downloaded as attachments and remain inside SQLite. PDF Direct baseline extraction renders each retained page for model vision to retain page-level references. The existing document-risk Direct endpoint can still send an original PDF to Gemini. DOCX paragraph and table blocks are labelled as sections because Word pagination depends on rendering. Scanned source text is AI transcription and requires review against the retained original.

Uploads are limited to 8 MiB, extracted text to 72,000 characters, PDFs to 60 pages, and vision jobs to 12 pages. Office archives are limited to 40 MiB expanded content. Large documents should be divided into source sections for the local prototype.

PRI remains version pri-v1, including its original labour contribution and 5–98 clamp. Manual factor edits recalculate in Python with the selected weights. Saved calculations retain factors, weights, evidence notes and factor contributions in risk_snapshots. The API recomputes scores when saving, so stored results do not depend on a browser-supplied PRI.

Setup also lets a person link a factor value to a retained original, source page or section and exact excerpt. The backend validates that reference before saving. Editing the value clears the earlier evidence association. Saved snapshots preserve the reviewed source version.

## Verification

Run the backend regression suite from the root.

    backend\.venv\Scripts\python.exe -m unittest discover -s backend -v

The workflow suite uses isolated SQLite. It covers original publication, dependency cycles, assignments, duplicate files and submissions, independent review, corrections, late completion, claim deduplication, schedule/contract separation, amendments, stale writes, export content and restart recovery. Existing AI gateway and PRI tests also run.

Install optional browser-test dependencies with backend/requirements-dev.txt. The browser script uses installed Microsoft Edge and the Vite server at localhost:5173. It routes API requests into an isolated in-memory database and uses controlled evidence.

    backend\.venv\Scripts\python.exe scripts/verify_workspace_browser.py

Live multilingual checks send controlled English, Hindi and Marathi DOCX paragraphs and tables through the cloud gateway. They test preservation of embedded original text, table content, translation presence and extraction of known activity dates. They do not establish representative translation or extraction accuracy.

    backend\.venv\Scripts\python.exe scripts/verify_architecture.py --live

Artifacts go to ignored private/architecture-validation. The existing compare_extraction.py remains available for reviewed management benchmarks. Use representative approved documents and independently reviewed values before reporting operational accuracy.

## Remaining deployment and domain work

The four workflow stages are connected for local use. PostgreSQL migration, private object storage, authenticated role permissions, external connectors, richer scheduling calendars and relationship types, and legally reviewed claim rules remain separate implementation work. Future connector names were unspecified in the brief. They can submit originals through the same file/job/review APIs when defined.

The Architecture tab explains the operational workflow. The retained master brief and this document provide its implementation references.
