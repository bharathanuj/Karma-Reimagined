import documents
from typing import Literal
from fastapi import Form
from pri import RiskFactors, DEFAULT_WEIGHTS, compute_pri
import schemas
import json
import llm_gateway
from llm_gateway import generate
from workspace import router as workspace_router, recover_jobs
from workspace_models import RiskSnapshot, ProjectFile, EventSource
from fastapi import FastAPI, Response, HTTPException, UploadFile, File, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy.orm import Session

from db import (
    Company, DocumentHistory, Event as DBEvent, Project, SessionLocal,
    company_to_dict, get_db, init_db, project_to_dict,
)

app = FastAPI(title="Project Karma API", version="3.0.0")
app.include_router(workspace_router)

@app.on_event("startup")
def _startup():
    init_db()
    recover_jobs()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Models ────────────────────────────────────────────────────────────────────

class ProjectEvent(BaseModel):
    source_file_id: str | None = None
    date: str
    title: str
    description: str
    category: str  # Material | Safety | Labour | RFI | Weather | Equipment | Vendor
    severity: str  # Low | Medium | High


class FormulaWeights(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)
    material: float = Field(default=20, ge=0, le=100)
    safety: float = Field(default=20, ge=0, le=100)
    labour: float = Field(default=15, ge=0, le=100)
    rfi: float = Field(default=15, ge=0, le=100)
    weather: float = Field(default=10, ge=0, le=100)
    equipment: float = Field(default=10, ge=0, le=100)
    vendor: float = Field(default=10, ge=0, le=100)


class ProjectState(BaseModel):
    project_name: str = "Untitled Project"
    events: list[ProjectEvent] = Field(default_factory=list)
    factors: RiskFactors = Field(default_factory=RiskFactors)
    weights: FormulaWeights | None = None       # None = use AI-suggested or default
    use_ai_weights: bool = False                # True only on first "Run Analysis" call


class SimulationRequest(BaseModel):
    factors: RiskFactors
    project_name: str = "Project"


class DocumentAnalysisRequest(BaseModel):
    filename: str
    content: str


class TimelineRequest(BaseModel):
    project_id: int | None = None
    project_name: str = "Project"
    events: list[ProjectEvent]
    pri: int


class FactorInferenceRequest(BaseModel):
    project_name: str = "Project"
    context_text: str


class FactorInsight(BaseModel):
    """Per-factor metadata so the UI can show *why* AI set a slider, not just the value."""
    value: int | bool
    confidence: int = 70          # 0-100
    reason: str = ""
    source: str = "Manual"        # filename, "Project Description", or "Manual"


# ── PRI Scoring Engine ──────────────────────────────────────────────────────────

def ai_suggest_weights(project_name: str, f: RiskFactors) -> dict:
    """
    Asks the gateway to propose factor weights (must sum to 100) tailored to this
    project's actual inputs — e.g. a project with severe weather disruption
    but no material delay should weight Weather higher than the generic default.
    Falls back to DEFAULT_WEIGHTS if the model output is unusable.
    """
    prompt = f"""You are Project Karma's risk-weighting engine.

Project: {project_name[:200]}

Current factor readings:
- Material delivery delay: {f.material_delay_days} days
- RFIs pending approval: {f.rfis_pending}
- Labour strength: {f.labour_strength_pct}% of plan
- Weather disruption: {f.weather_disruption_days} days
- Equipment downtime: {f.equipment_downtime_pct}%
- Safety incident rate: {["Low","Medium","High"][f.safety_incident_rate]}
- Vendor payment: {"Pending" if f.vendor_payment_pending else "Released"}

Decide how much each risk category should weigh in this project's overall Project Risk Index (PRI), based on which factors are most severe/active right now. Categories that show real signal (e.g. high weather disruption, many pending RFIs) should get more weight than categories with no activity.

Rules:
- The 7 weights MUST sum to exactly 100.
- Each weight must be between 5 and 35.
- Base your weighting on the actual severity of each factor above, not a generic template.

Respond with ONLY raw JSON, first character {{ and last character }}, no markdown fences, no commentary:
{{"material": number, "safety": number, "labour": number, "rfi": number, "weather": number, "equipment": number, "vendor": number}}"""

    return ask("weights", prompt, schemas.Weights)


def ai_infer_factors(project_name: str, context_text: str, source_label: str = "Project Description") -> dict:
    """
    Infers Risk Factor slider values from a project description or document text,
    along with a confidence score and one-line reason per factor so the UI can
    show *why* a slider moved, not just the new value.

    Called from two triggers:
    1. Setup page — user types a project name/description, clicks "Infer from description"
    2. Upload page — fires automatically the moment a document is uploaded (no button click)

    Returns {"factors": {...plain values...}, "insights": {...per-factor confidence/reason/source...}}
    Frontend only applies factors still at their default (enforced client-side).
    """
    prompt = f"""You are Project Karma's risk-extraction engine.

Project: {project_name[:200]}
Source text: {context_text[:3000]}

Infer realistic Risk Factor values for this project based on the text above. Omit unsupported factors. Never infer safe defaults.

For factors WITH signal in the text, set confidence higher (60-95) and give a one-sentence reason citing the specific detail from the text that drove your estimate.

Respond with ONLY raw JSON, first character {{ and last character }}, no markdown fences, no commentary:
{{
  "material_delay_days": {{"value": integer 0-20, "confidence": integer 0-100, "reason": "one sentence"}},
  "rfis_pending": {{"value": integer 0-20, "confidence": integer 0-100, "reason": "one sentence"}},
  "labour_strength_pct": {{"value": integer 40-120, "confidence": integer 0-100, "reason": "one sentence"}},
  "weather_disruption_days": {{"value": integer 0-10, "confidence": integer 0-100, "reason": "one sentence"}},
  "equipment_downtime_pct": {{"value": integer 0-100, "confidence": integer 0-100, "reason": "one sentence"}},
  "safety_incident_rate": {{"value": integer 0=Low 1=Medium 2=High, "confidence": integer 0-100, "reason": "one sentence"}},
  "vendor_payment_pending": {{"value": true or false, "confidence": integer 0-100, "reason": "one sentence"}}
}}"""

    entries = ask("risk", prompt, schemas.RiskAssessmentResult)
    factors, insights = split_factors(entries, source_label)
    return {"factors": factors, "insights": insights}


def split_factors(entries, source):
    return ({k: entry["value"] for k, entry in entries.items()},
            {k: dict(entry, source=source) for k, entry in entries.items()})


def derive_risk_bars(f: RiskFactors) -> dict:
    """Schedule / Cost / Safety / Quality / Contract bars shown on Dashboard"""
    schedule = min(100, round((f.material_delay_days / 15) * 60 + (f.rfis_pending / 15) * 40))
    cost = min(100, round((50 if f.vendor_payment_pending else 0) + (f.equipment_downtime_pct / 50) * 50))
    safety = min(100, round((f.safety_incident_rate / 2) * 100))
    quality = min(100, round((f.rfis_pending / 15) * 60 + (f.equipment_downtime_pct / 50) * 40))
    contract = min(100, round((30 if f.vendor_payment_pending else 0) + (f.rfis_pending / 15) * 70))
    return {"schedule": schedule, "cost": cost, "safety": safety, "quality": quality, "contract": contract}


def derive_impact(pri: int) -> dict:
    base_delay = 16
    base_cost = 1.35
    return {
        "basis": "Uncalibrated legacy heuristic",
        "calibrated": False,
        "delay_days_low": max(1, round(base_delay * (pri / 72) * 0.85)),
        "delay_days_high": max(2, round(base_delay * (pri / 72))),
        "cost_cr": round(base_cost * (pri / 72), 2),
        "probability_pct": min(95, max(10, round(pri * 1.1))),
    }


def derive_decision_reasons(f: RiskFactors, events: list[ProjectEvent]) -> list[dict]:
    reasons = []
    if f.material_delay_days > 0:
        reasons.append({"icon": "🏗", "color": "red" if f.material_delay_days >= 8 else "orange",
                         "title": f"Material delivery delayed — {f.material_delay_days} days overdue",
                         "sub": "Flagged from current project signals."})
    if f.rfis_pending > 0:
        reasons.append({"icon": "📦", "color": "orange",
                         "title": f"{f.rfis_pending} RFIs pending consultant approval",
                         "sub": "Open items blocking downstream work."})
    if f.labour_strength_pct < 100:
        reasons.append({"icon": "👷", "color": "orange" if f.labour_strength_pct >= 70 else "red",
                         "title": f"Labour shortage — {100 - f.labour_strength_pct}% below requirement",
                         "sub": f"Current strength: {f.labour_strength_pct}% of plan."})
    if f.safety_incident_rate > 0:
        sev = ["", "moderate", "elevated"][f.safety_incident_rate]
        reasons.append({"icon": "⚠", "color": "red" if f.safety_incident_rate == 2 else "yellow",
                         "title": f"Safety trend {sev}",
                         "sub": "Incident rate above baseline."})
    if f.vendor_payment_pending:
        reasons.append({"icon": "🚧", "color": "yellow",
                         "title": "Vendor payment release pending",
                         "sub": "Supplier has flagged potential delivery hold."})
    if f.weather_disruption_days > 0:
        reasons.append({"icon": "🌧️", "color": "yellow",
                         "title": f"Weather disruption — {f.weather_disruption_days} days lost",
                         "sub": "Schedule buffer consumed."})
    if f.equipment_downtime_pct > 0:
        reasons.append({"icon": "🔧", "color": "orange",
                         "title": f"Equipment downtime at {f.equipment_downtime_pct}%",
                         "sub": "Productivity directly impacted."})
    return reasons or [{"icon": "✓", "color": "green", "title": "No active risk drivers", "sub": "All factors within baseline."}]


def derive_recommendations(f: RiskFactors) -> list[dict]:
    recs = []
    if f.vendor_payment_pending:
        recs.append({"text": "Release pending vendor payment to unblock supply chain", "priority": "Immediate · Finance"})
    if f.rfis_pending > 3:
        recs.append({"text": f"Escalate {f.rfis_pending} pending RFIs to project director", "priority": "Today · Engineering"})
    if f.labour_strength_pct < 90:
        recs.append({"text": "Mobilise additional labour via sub-contractor to close gap", "priority": "Within 48 hrs · HR/PMO"})
    if f.material_delay_days > 3:
        recs.append({"text": "Re-sequence critical path activities around material delay", "priority": "This week · Planning"})
    if f.safety_incident_rate >= 1:
        recs.append({"text": "Conduct focused safety intervention and toolbox talk", "priority": "Tomorrow AM · HSE"})
    if f.weather_disruption_days > 0:
        recs.append({"text": "Build weather contingency buffer into revised schedule", "priority": "This week · Planning"})
    return recs or [{"text": "Continue standard monitoring cadence", "priority": "Ongoing · PMO"}]


def ask(task, prompt, schema):
    return generate(task, [{"role": "user", "content": prompt}], schema)


@app.get("/api/ai/status")
def ai_status():
    return llm_gateway._status()


@app.get("/health")
@app.get("/api/health")
def health():
    return {"status": "ok"}


# ── Routes: Persistence (Companies → Projects) ─────────────────────────────────
#
# All persistence is scoped by company. A single user (like your judge demo)
# still works fine — they just use one company. Multi-tenant deploy later
# means adding auth in front of these routes, nothing schema-level.

class CompanyCreate(BaseModel):
    name: str


class ProjectCreate(BaseModel):
    company_id: int
    name: str
    description: str = ""


class ProjectSaveState(BaseModel):
    """
    Full snapshot save — called from the frontend whenever it wants to persist
    the current in-memory state (factors, computed PRI, insights, events).
    Overwrites everything for the given project_id.
    """
    project_id: int
    name: str | None = None
    description: str | None = None
    factors: RiskFactors
    weights: dict | None = None
    weights_source: str = "default"
    factor_insights: dict = Field(default_factory=dict)
    events: list[ProjectEvent] = Field(default_factory=list)
    pri: int | None = None
    risk_label: str | None = None
    risk_color: str | None = None

    @field_validator("weights")
    @classmethod
    def valid_weights(cls, value):
        return FormulaWeights.model_validate(value).model_dump() if value is not None else None


def project_with_sources(project, db):
    result = project_to_dict(project)
    sources = {row.event_id:row.file_id for row in db.query(EventSource).filter(EventSource.project_id==project.id)}
    for event in result["events"]:
        event["source_file_id"] = sources.get(event["id"])
    return result


@app.get("/api/companies")
def list_companies(db: Session = Depends(get_db)):
    companies = db.execute(Company.__table__.select()).mappings().all()
    # Re-fetch as ORM to use company_to_dict cleanly
    rows = db.query(Company).all()
    return [company_to_dict(c) for c in rows]


@app.post("/api/companies")
def create_company(req: CompanyCreate, db: Session = Depends(get_db)):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Company name required")

    existing = db.query(Company).filter(Company.name == name).first()
    if existing:
        return company_to_dict(existing)

    c = Company(name=name)
    db.add(c)
    db.commit()
    db.refresh(c)
    return company_to_dict(c)


@app.get("/api/companies/{company_id}/projects")
def list_projects(company_id: int, db: Session = Depends(get_db)):
    projects = db.query(Project).filter(Project.company_id == company_id).all()
    return [project_with_sources(p, db) for p in projects]


@app.post("/api/projects")
def create_project(req: ProjectCreate, db: Session = Depends(get_db)):
    company = db.query(Company).filter(Company.id == req.company_id).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")

    p = Project(company_id=req.company_id, name=req.name.strip() or "Untitled Project",
                description=req.description or "")
    db.add(p)
    db.commit()
    db.refresh(p)
    return project_with_sources(p, db)


@app.get("/api/projects/{project_id}")
def get_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return project_with_sources(p, db)


@app.post("/api/projects/{project_id}/save")
def save_project_state(project_id: int, state: ProjectSaveState, db: Session = Depends(get_db)):
    """
    Snapshot save — overwrites everything for this project with the incoming state.
    Called by the frontend on Run Analysis / manual edits / after doc upload.
    """
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    for event in state.events:
        if event.source_file_id:
            source_file = db.get(ProjectFile, event.source_file_id)
            if source_file is None or source_file.project_id != project_id:
                raise HTTPException(422, "Event source file does not belong to this project.")
    for insight in state.factor_insights.values():
        if not isinstance(insight, dict):
            raise HTTPException(422, "Factor evidence must be a structured record.")
        if insight.get("source_file_id"):
            source_file = db.get(ProjectFile, insight["source_file_id"])
            if source_file is None or source_file.project_id != project_id:
                raise HTTPException(422, "Factor source file does not belong to this project.")
        if insight.get("source_reference"):
            from workspace import Source, read_state, source_valid, uid
            try:
                reference = Source.model_validate(insight["source_reference"]).model_dump()
            except ValidationError:
                raise HTTPException(422, "Invalid factor source reference.") from None
            operational, _ = read_state(db, project_id)
            source_document = source_valid(operational, reference)
            reference["document_version"] = source_document["version"]
            reference["reference_id"] = reference["reference_id"] or uid()
            insight["source_reference"] = reference

    if state.name is not None:
        p.name = state.name
    if state.description is not None:
        p.description = state.description

    p.material_delay_days = state.factors.material_delay_days
    p.safety_incident_rate = state.factors.safety_incident_rate
    p.labour_strength_pct = state.factors.labour_strength_pct
    p.rfis_pending = state.factors.rfis_pending
    p.weather_disruption_days = state.factors.weather_disruption_days
    p.equipment_downtime_pct = state.factors.equipment_downtime_pct
    p.vendor_payment_pending = state.factors.vendor_payment_pending

    score = compute_pri(state.factors, state.weights)
    p.pri = score["pri"]
    p.risk_label = score["label"]
    p.risk_color = score["color"]
    from uuid import uuid4
    db.add(RiskSnapshot(id=str(uuid4()), project_id=project_id,
        formula_version=score["formula_version"],
        snapshot_json=json.dumps(dict(score, factors=state.factors.model_dump(),
            weights=state.weights or DEFAULT_WEIGHTS, weights_source=state.weights_source,
            factor_insights=state.factor_insights, events=[event.model_dump() for event in state.events]), ensure_ascii=False)))
    p.weights_json = json.dumps(state.weights or {})
    p.weights_source = state.weights_source
    p.factor_insights_json = json.dumps(state.factor_insights or {})

    # Replace event list wholesale — simpler than diffing, and the volume is small
    db.query(EventSource).filter(EventSource.project_id==project_id).delete(synchronize_session=False)
    for e in list(p.events):
        db.delete(e)
    for e in state.events:
        record = DBEvent(project_id=p.id, date=e.date, title=e.title,
                         description=e.description, category=e.category, severity=e.severity)
        db.add(record)
        db.flush()
        if e.source_file_id:
            db.add(EventSource(event_id=record.id,project_id=p.id,file_id=e.source_file_id))

    db.commit()
    db.refresh(p)
    return project_with_sources(p, db)


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    from workspace_models import ExtractionJob, OperationalWorkspace, ProjectFile
    for model in (ExtractionJob, OperationalWorkspace, RiskSnapshot, EventSource, ProjectFile):
        db.query(model).filter(model.project_id == project_id).delete(synchronize_session=False)
    db.delete(p)
    db.commit()
    return {"deleted": project_id}


@app.post("/api/projects/{project_id}/documents")
def log_document(project_id: int, filename: str, size_kb: float = 0, summary: str = "",
                 db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")

    doc = DocumentHistory(project_id=project_id, filename=filename, size_kb=size_kb, summary=summary)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return {"id": doc.id, "filename": doc.filename, "size_kb": doc.size_kb,
            "summary": doc.summary, "uploaded_at": doc.uploaded_at.isoformat()}


@app.post("/api/project/compute")
def compute_project_state(state: ProjectState, response: Response):
    """Single source of truth: given factors + events, return everything every page needs.

    Weight resolution order:
    1. use_ai_weights=True  → ask the gateway to propose weights from this project's factors (first "Run Analysis")
    2. weights provided     → user has overridden the formula manually, use as-is
    3. neither               → fall back to DEFAULT_WEIGHTS
    """
    if state.use_ai_weights:
        try:
            weights = ai_suggest_weights(state.project_name, state.factors)
            response.headers["X-Weights-Source"] = "ai"
        except HTTPException:
            weights = dict(DEFAULT_WEIGHTS)
            response.headers["X-Weights-Source"] = "default"
    elif state.weights is not None:
        weights = state.weights.model_dump()
    else:
        weights = dict(DEFAULT_WEIGHTS)

    pri_data = compute_pri(state.factors, weights)
    return {
        "project_name": state.project_name,
        "pri": pri_data["pri"],
        "risk_label": pri_data["label"],
        "risk_color": pri_data["color"],
        "factor_breakdown": pri_data["breakdown"],
        "formula_version": pri_data["formula_version"],
        "weights": weights,
        "risk_bars": derive_risk_bars(state.factors),
        "impact": derive_impact(pri_data["pri"]),
        "decision_reasons": derive_decision_reasons(state.factors, state.events),
        "recommendations": derive_recommendations(state.factors),
        "events": [e.model_dump() for e in state.events],
    }


@app.post("/api/factors/infer")
def infer_factors(req: FactorInferenceRequest):
    """
    Used by Setup's 'Infer from description' button, and automatically by
    Upload the moment a document finishes uploading — no manual click needed there.
    """
    result = ai_infer_factors(req.project_name, req.context_text, source_label="Project Description")
    if not result["factors"]:
        raise HTTPException(status_code=502, detail="Could not infer factors from the given text — try again.")
    return result


# ── Routes: AI single-shot endpoints ─────────────────────────────────────────────

@app.post("/api/simulation/analyse")
def analyse_simulation(req: SimulationRequest):
    pri_data = compute_pri(req.factors)
    f = req.factors
    prompt = f"""You are Project Karma, an AI risk engine for infrastructure megaprojects.

Project: {req.project_name[:200]}
Computed PRI: {pri_data['pri']}/100 ({pri_data['label']})
Factor breakdown: {pri_data['breakdown']}

Current inputs:
- Material delay: {f.material_delay_days} days
- RFIs pending: {f.rfis_pending}
- Labour strength: {f.labour_strength_pct}%
- Vendor payment: {"Pending" if f.vendor_payment_pending else "Released"}
- Safety incident rate: {["Low","Medium","High"][f.safety_incident_rate]}
- Weather disruption: {f.weather_disruption_days} days
- Equipment downtime: {f.equipment_downtime_pct}%

Give a sharp 3-sentence foreaction: what this scenario tells us, the most critical risk driver, and the single most important action in the next 48 hours. Direct, specific, infrastructure domain language. No preamble."""

    return {"analysis": ask("scenario", prompt, schemas.ScenarioResult)["analysis"], "pri": pri_data["pri"], "risk_label": pri_data["label"]}


@app.post("/api/document/analyse")
def analyse_document(req: DocumentAnalysisRequest):
    return documents.analyse(req.filename, text=req.content)


@app.post("/api/document/upload")
def upload_document(file: UploadFile = File(...)):
    data = file.file.read(documents.MAX_SIZE + 1)
    name = file.filename or ""
    return {"filename": name, "size_kb": round(len(data)/1024, 1),
            "ext": documents.check_file(name, data), "content": documents.read_text(name, data)}


@app.post("/api/document/process")
def process_document(file: UploadFile = File(...), method: Literal["hybrid", "direct"] = Form("hybrid"),
                     project_id: int | None = Form(None), db: Session = Depends(get_db)):
    if project_id is not None:
        from workspace import require_project
        require_project(db, project_id)
    data = file.file.read(documents.MAX_SIZE + 1)
    name = file.filename or ""
    result = documents.process(name, data, method)
    if project_id is not None:
        from workspace import upload_file
        file.file.seek(0)
        retained = upload_file(project_id, file, db)
        result["source_file_id"] = retained["id"]
        for insight in result["factor_insights"].values():
            insight["source_file_id"] = retained["id"]
        for event in result.get("extracted_events", []):
            event["source_file_id"] = retained["id"]
        if not retained["duplicate"]:
            db.add(DocumentHistory(project_id=project_id, filename=name,
                size_kb=round(len(data)/1024, 1), summary=result["summary"]))
            db.commit()
    return dict(result, filename=name, size_kb=round(len(data)/1024, 1))


# ── Multi-Agent Cascade Verification Loop ────────────────────────────────────────
#
# Agent A (Analyst)  — reads events, produces a cascade analysis
# Agent B (Verifier) — checks factual consistency AND challenges the reasoning
# Loop runs until Verifier approves, or MAX_ROUNDS (4) is hit.
# Each round is returned so the frontend can show the full back-and-forth.

MAX_VERIFICATION_ROUNDS = 4


def agent_analyst(project_name: str, pri: int, events_text: str, critique: str | None = None) -> str:
    revision_note = f"\n\nA reviewer raised this critique of your previous analysis — revise to address it directly:\n{critique[:1200]}" if critique else ""
    prompt = f"""You are the ANALYST agent in Project Karma's risk engine.

Project: {project_name[:200]}
Current PRI: {pri}/100

Events recorded so far:
{events_text[-5000:]}

Provide a cascade analysis in 2-4 sentences: what consequences might follow, what chain of events drove the risk, and what single intervention would have prevented it. Be specific — cite the actual events given, do not invent details not present above.{revision_note}

Return the analysis in the JSON analysis field."""
    return ask("analyst", prompt, schemas.TimelineAnalysis)["analysis"]


def agent_verifier(project_name: str, pri: int, events_text: str, analysis: str) -> dict:
    prompt = f"""You are the VERIFIER agent in Project Karma's risk engine. Your job is adversarial review — be skeptical, not polite.

Project: {project_name[:200]}
Current PRI: {pri}/100

Source events:
{events_text[-5000:]}

Analyst's cascade analysis to review:
"{analysis}"

Check for:
1. FACTUAL CONSISTENCY — does every claim trace back to an actual event listed above? Flag any invented or unsupported detail.
2. REASONING QUALITY — is the causal chain logical? Does the recommended intervention actually address the root cause, or just a symptom?

Return ONLY this JSON, no markdown fences. First character must be {{ and last must be }}:
{{
  "approved": true or false,
  "critique": "if not approved, specific actionable critique the analyst must address. If approved, brief note on why it passes.",
  "confidence": 0-100
}}"""
    return ask("verifier", prompt, schemas.TimelineVerification)


@app.post("/api/timeline/foreaction")
def timeline_foreaction(req: TimelineRequest):
    events_text = "\n".join(
        f"- {e.date}: {e.title} — {e.description} [{e.category}, {e.severity} severity]"
        for e in req.events
    ) or "No events recorded yet."
    if req.project_id is not None:
        from workspace import get_workspace
        with SessionLocal() as db:
            operational = get_workspace(req.project_id, db)
        records = [
            {key: activity[key] for key in (
                "id", "code", "name", "original_finish", "current_finish",
                "actual_finish", "status", "progress", "vendor_id", "source",
            )} for activity in operational["activities"]
        ]
        events_text = "Reporting date: " + operational["as_of_date"] + "\nUser-entered events (unverified):\n" + events_text[:1500] + "\nApproved activity register:\n" + json.dumps(records, ensure_ascii=False)[:3200]

    rounds = []
    critique = None
    final_analysis = ""
    approved = False

    for round_num in range(1, MAX_VERIFICATION_ROUNDS + 1):
        analysis = agent_analyst(req.project_name, req.pri, events_text, critique)
        verdict = agent_verifier(req.project_name, req.pri, events_text, analysis)

        rounds.append({
            "round": round_num,
            "analyst_output": analysis,
            "verifier_approved": verdict["approved"],
            "verifier_critique": verdict["critique"],
            "verifier_confidence": verdict["confidence"],
        })

        final_analysis = analysis
        if verdict["approved"]:
            approved = True
            break
        critique = verdict["critique"]

    return {
        "foreaction": final_analysis,
        "approved": approved,
        "rounds_used": len(rounds),
        "max_rounds": MAX_VERIFICATION_ROUNDS,
        "verification_trail": rounds,
    }
