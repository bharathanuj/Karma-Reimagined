# Project KARMA — Master Architecture

**KARMA connects what the contract requires, what the site can prove, and what the project team needs to act on.** The workflow starts with an approved project schedule and contract. KARMA links site updates to activities and vendors, tracks progress against the baseline, and flags potential contractual consequences for review.

**Navigation.** Keep Decision, What-If, Timeline, and the multi-agent capability. Remove the standalone Intelligence tab. Place uploads inside Setup, Site Updates, and the workflows that need them. The voice note’s future integration names were unclear, so this architecture leaves those connections open.

## 1. End-to-end architecture

```mermaid
flowchart TD
    A["Base schedule, contract or MCA, and DPR"] --> B["Extract and approve project baseline"]
    C["Progress trackers and resource sheets"] --> D["Review vendors and assign activities"]
    B --> E["Activity register"]
    D --> E
    F["Site reports, photos, and text updates"] --> G["Validate evidence"]
    G --> E
    E --> H["Dashboard and Timeline"]
    E --> I["Schedule and contract checks"]
    I --> J["Claims review and Decision"]
    E --> K["What-If simulation"]
```

The **activity register** is the shared record behind the Dashboard, Timeline, Tracker, Vendors, and Claims views. Each activity links to its schedule dates, responsible party, progress evidence, relevant clauses, and open alerts.

## 2. Establish the project baseline

In **Setup**, the user uploads the **base schedule**, the **contract or Model Concession Agreement (MCA)**, and the **Detailed Project Report (DPR)**. KARMA extracts draft records and presents discrepancies for review before the project baseline is approved.

| Source | What KARMA extracts |
|---|---|
| Base schedule | Activity IDs, planned dates, dependencies, work packages, and milestones |
| Contract or MCA | Delivery obligations, contractual milestone dates, performance requirements, liquidated damages, advance and performance bank guarantees, defect liability periods, and other cost or claims clauses |
| DPR | Scope, locations, work breakdown, planned quantities, and technical milestones |
| Progress tracker or monthly resource sheet | Vendors, subcontractors, assigned packages, and reported progress or resources where available |

Keep **original baseline dates, current approved schedule dates, contractual deadlines, and actual completion dates** in distinct fields. A planning update can move an activity in the current schedule. Changing a contractual deadline requires a reviewed contract record, such as an approved extension or amendment. Show both sources when dates conflict.

For **English, Hindi, and Marathi**, reuse Hybrid and Direct document processing. Extract usable embedded text and apply OCR or vision to scanned pages. Retain the original page, extracted text, and an English translation where needed. Each clause links to the source document, version, page, and excerpt. Fix the reported DOCX issue and test paragraphs and tables through the upload flow.

## 3. Make site evidence drive the Tracker and Dashboard

A site engineer or supervisor opens **Site Updates**, selects an activity, records progress or quantity, and attaches photos or documents. Configure daily, weekly, or monthly reporting by project or work package.

Every submission records the **work date, upload time, submitter, activity, attachment count, and review status**. A reviewer can open each proof, accept it, flag it, or request a correction. KARMA can suggest an activity match and flag duplicate attachments or inconsistencies. The supervisor’s report and reviewer’s verification remain visible as separate entries.

| What happened | What stakeholders see |
|---|---|
| Completion evidence was accepted | **Green** with actual completion date and proof links |
| Progress evidence was accepted and work is ongoing | **Blue** with verified progress and the next milestone |
| An expected update is missing or evidence is under review | **Amber** with the action needed |
| The due date passed and completion is still unverified | **Red · Overdue, evidence missing** |
| The reviewer confirms the activity is delayed | **Red · Confirmed delay** with evidence and contract review link |

The two red states show what has been established. A missing photo creates an evidence gap. A verified late activity can create a potential claim review.

- **Tracker.** Show one row per activity with baseline, forecast and actual dates, assigned vendor, latest evidence, and open issues. Flag **Vendor unassigned** and let authorised users assign or edit the vendor.
- **Vendors.** Group those activities by contractor and subcontractor so the main contractor can see who owns each work package.
- **Dashboard and Timeline.** Show the baseline, current position, completed and overdue blocks, and upcoming milestones. Each block opens the activity, photos, vendor, and linked clause. Roll up progress using approved weights or quantities within a consistent unit. Show verified percentage complete alongside reporting coverage.

## 4. Connect delays and obligations to Contracts & Claims

Run checks when a deadline passes, a reviewer accepts or corrects progress, or an approved schedule or contract version changes. The rules engine compares current records with reviewed clauses and opens or updates a single potential exposure item for the same event and clause.

| Question | What KARMA shows |
|---|---|
| What happened? | Activity, event, date, deviation, and downstream milestones |
| What does the contract say? | Exact clause excerpt, page, document version, and any amendment |
| Who may be affected? | Contractor, client, or other responsible party, with permission-based visibility |
| What action is time-sensitive? | Notice or response deadline, trigger date, and approved calendar basis where available |
| What supports the position? | Accepted reports, photos, correspondence, reviewer history, and missing evidence |
| What could the exposure be? | An indicative amount when the reviewed rate, base, cap, and qualifying period are available |

**Example.** If a bridge package misses its approved milestone, KARMA links the red block to its vendor, accepted site updates, and relevant delay and liquidated damages clauses. An extension request appears alongside the current contractual deadline. The authorised reviewer decides whether to pursue, respond to, or close the item. A claim pack exports the chronology, clauses, evidence register, and outstanding questions.

Apply the same workflow to obligations such as an upcoming performance guarantee expiry or a defects-period action. Each obligation can have its own trigger and evidence requirements.

## 5. Define AI, rules, and human approval

| Component | Responsibility |
|---|---|
| AI extraction | Propose activities, clause fields, vendor matches, and progress updates. Return structured fields with source references and flag ambiguity. |
| Deterministic engines | Calculate dates, schedule variance, progress roll-ups, alerts, and PRI. Apply reviewed contract rules to approved inputs. |
| Timeline analyst and verifier | Propose consequences and interventions, then check each claim against the supplied records. Keep unsupported claims flagged for review. |
| Human approval | Publish the baseline, confirm task-to-clause mappings, verify progress, approve contractual changes, and decide what action to take on claims. |

Keep **Decision** for next actions, owners, due dates, and evidence. Keep **What-If** as a separate scenario workspace where users compare vendor delays, recovery plans, or revised completion dates against the approved schedule. Save scenarios separately from the live project.

Retain **PRI** as a secondary risk indicator. Fix manual factor updates and test the calculation before using it in Decision or What-If. Version the formula and weights, show factor contributions, and link updated inputs to evidence. The current labour contribution can exceed its assigned weight below 50% staffing. If that rule changes, create a new scoring version so historical results stay reproducible.

## 6. Technical design and build order

Keep **React/Vite and FastAPI**. Build one application with modules for projects and documents, schedules and activities, vendors, site evidence, contract rules and claims, and scenarios. Reuse the cloud AI gateway for extraction and analysis. Run long uploads and OCR as persisted background jobs with progress, retries, and duplicate detection.

Keep SQLite for the local prototype. When shared access is needed, move operational records to PostgreSQL and store original documents and photos in private object storage. Scope access by project and role. Record approvals and corrections in an audit trail.

Core records are **Document Version**, **Source Reference**, **Schedule Version**, **Activity**, **Vendor Assignment**, **Site Update**, **Evidence Review**, **Clause Rule**, **Claim Review**, and **Scenario**. Stable IDs preserve the history of amendments, late uploads, and vendor reassignments.

| Build stage | What must work before moving on |
|---|---|
| **1. Contract to timeline** | Upload the schedule, MCA or contract, and DPR. Resolve dates and publish the baseline. Display current and upcoming milestones. Verify DOCX and manual risk-factor inputs. |
| **2. Site to dashboard** | Import vendors and assign activities. Submit a site update with photos, review individual attachments, and see the Tracker, Vendors, and Timeline update together. Test missing, rejected, and late evidence. |
| **3. Delay to claims review** | Map a milestone to a reviewed clause. Trigger one alert, show evidence and notice dates, and export a review pack. Confirm that a duplicate upload or rerun creates no duplicate claim item. |
| **4. Decision, What-If, and integrations** | Check that Decision cites records and scenario changes stay separate. Validate extraction on representative English, Hindi, and Marathi documents. Add external connectors through the same import and validation workflow. |

**First end-to-end release.** Prove the workflow on one project. Upload the schedule and contract, assign a vendor, submit and verify site proof, see the milestone change on the dashboard, and trace a delayed activity to a specific clause and a reviewable claim file. A stakeholder should be able to follow the entire chain back to the original evidence.
