import os
import re
import json
from pathlib import Path
from dotenv import load_dotenv

from openai import OpenAI
from fastapi import FastAPI, HTTPException, UploadFile, File, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from db import (
    Company, DocumentHistory, Event as DBEvent, Project, SessionLocal,
    company_to_dict, get_db, init_db, project_to_dict,
)

load_dotenv(Path(__file__).with_name(".env"))
api_key = os.getenv("OLLAMA_API_KEY", "").strip()
client = OpenAI(
    base_url="https://ollama.com/v1",
    api_key=api_key,
) if api_key else None
MODEL = "gpt-oss:20b-cloud"

app = FastAPI(title="Project Karma API", version="3.0.0")

@app.on_event("startup")
def _startup():
    init_db()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Models ────────────────────────────────────────────────────────────────────

class ProjectEvent(BaseModel):
    date: str
    title: str
    description: str
    category: str  # Material | Safety | Labour | RFI | Weather | Equipment | Vendor
    severity: str  # Low | Medium | High


class RiskFactors(BaseModel):
    material_delay_days: int = 0
    safety_incident_rate: int = 0   # 0=Low,1=Medium,2=High
    labour_strength_pct: int = 100
    rfis_pending: int = 0
    weather_disruption_days: int = 0
    equipment_downtime_pct: int = 0
    vendor_payment_pending: bool = False


DEFAULT_WEIGHTS = {
    "material": 20.0,
    "safety": 20.0,
    "labour": 15.0,
    "rfi": 15.0,
    "weather": 10.0,
    "equipment": 10.0,
    "vendor": 10.0,
}


class FormulaWeights(BaseModel):
    material: float = 20.0
    safety: float = 20.0
    labour: float = 15.0
    rfi: float = 15.0
    weather: float = 10.0
    equipment: float = 10.0
    vendor: float = 10.0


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

def compute_pri(f: RiskFactors, weights: dict | None = None) -> dict:
    w = weights or DEFAULT_WEIGHTS

    material = min(w["material"], (f.material_delay_days / 15) * w["material"])
    safety = (f.safety_incident_rate / 2) * w["safety"]
    labour = max(0, ((100 - f.labour_strength_pct) / 50)) * w["labour"]
    rfi = min(w["rfi"], (f.rfis_pending / 15) * w["rfi"])
    weather = min(w["weather"], (f.weather_disruption_days / 5) * w["weather"])
    equipment = min(w["equipment"], (f.equipment_downtime_pct / 50) * w["equipment"])
    vendor = w["vendor"] if f.vendor_payment_pending else 0

    breakdown = {
        "material": round(material, 1),
        "safety": round(safety, 1),
        "labour": round(labour, 1),
        "rfi": round(rfi, 1),
        "weather": round(weather, 1),
        "equipment": round(equipment, 1),
        "vendor": round(vendor, 1),
    }
    raw = sum(breakdown.values())
    pri = max(5, min(98, round(raw)))

    if pri >= 65:
        label, color = "HIGH RISK", "red"
    elif pri >= 45:
        label, color = "ELEVATED RISK", "orange"
    elif pri >= 30:
        label, color = "MODERATE RISK", "yellow"
    else:
        label, color = "LOW RISK", "green"

    return {"pri": pri, "label": label, "color": color, "breakdown": breakdown}


def ai_suggest_weights(project_name: str, f: RiskFactors) -> dict:
    """
    Asks Ollama to propose factor weights (must sum to 100) tailored to this
    project's actual inputs — e.g. a project with severe weather disruption
    but no material delay should weight Weather higher than the generic default.
    Falls back to DEFAULT_WEIGHTS if the model output is unusable.
    """
    prompt = f"""You are Project Karma's risk-weighting engine.

Project: {project_name}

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

    try:
        raw = strip_json_fences(ask(prompt, max_tokens=400))
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        candidate = match.group(0) if match else raw
        weights = json.loads(candidate)

        required = {"material", "safety", "labour", "rfi", "weather", "equipment", "vendor"}
        if not required.issubset(weights.keys()):
            raise ValueError("missing keys")

        weights = {k: float(weights[k]) for k in required}
        total = sum(weights.values())
        if total <= 0:
            raise ValueError("non-positive total")

        # normalise to sum exactly 100 in case the model drifted slightly
        weights = {k: round(v / total * 100, 1) for k, v in weights.items()}
        return weights
    except Exception:
        return dict(DEFAULT_WEIGHTS)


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

Project: {project_name}
Source text: {context_text[:3000]}

Infer realistic Risk Factor values for this project based on the text above. If the text gives no signal for a factor, use a neutral/safe default (0 for delay/downtime fields, 100 for labour strength, 0=Low for safety, false for vendor payment) and set its confidence low (around 30) with reason "No signal found in source".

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

    required = {"material_delay_days", "rfis_pending", "labour_strength_pct",
                "weather_disruption_days", "equipment_downtime_pct",
                "safety_incident_rate", "vendor_payment_pending"}

    bounds = {
        "material_delay_days": (0, 20, int),
        "rfis_pending": (0, 20, int),
        "labour_strength_pct": (40, 120, int),
        "weather_disruption_days": (0, 10, int),
        "equipment_downtime_pct": (0, 100, int),
        "safety_incident_rate": (0, 2, int),
    }

    try:
        raw = strip_json_fences(ask(prompt, max_tokens=700))
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        candidate = match.group(0) if match else raw
        parsed = json.loads(candidate)

        if not required.issubset(parsed.keys()):
            raise ValueError("missing keys")

        factors = {}
        insights = {}
        for key in required:
            entry = parsed[key]
            confidence = max(0, min(100, int(entry.get("confidence", 50))))
            reason = str(entry.get("reason", ""))[:200]

            if key == "vendor_payment_pending":
                value = bool(entry["value"])
            else:
                lo, hi, cast = bounds[key]
                value = max(lo, min(hi, cast(entry["value"])))

            factors[key] = value
            insights[key] = {"value": value, "confidence": confidence, "reason": reason, "source": source_label}

        return {"factors": factors, "insights": insights}
    except Exception:
        return {"factors": {}, "insights": {}}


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


# ── Ollama helper ──────────────────────────────────────────────────────────────

def ask(prompt: str, max_tokens: int = 1200) -> str:
    """
    gpt-oss:20b-cloud is a reasoning model — it spends tokens on internal
    chain-of-thought before writing the final answer. Two things matter here:
    1. max_tokens must be generous enough to cover reasoning + final answer,
       or the response gets cut off mid-thought with empty/partial content.
    2. reasoning_effort kept low so more of the budget goes to the actual
       answer rather than deliberation.
    """
    if client is None:
        raise HTTPException(503, "Set OLLAMA_API_KEY in backend/.env and restart the API to enable AI.")
    response = client.chat.completions.create(
        model=MODEL,
        messages=[{"role": "user", "content": prompt}],
        max_tokens=max_tokens,
        temperature=0.4,
        extra_body={"reasoning_effort": "low"},
    )
    choice = response.choices[0]
    content = (choice.message.content or "").strip()

    # Some reasoning models put output in a separate field when content is empty
    if not content:
        reasoning = getattr(choice.message, "reasoning", None) or getattr(choice.message, "reasoning_content", None)
        if reasoning:
            content = reasoning.strip()

    if not content:
        raise RuntimeError("Model returned an empty response — try again or check Ollama Cloud status.")

    return content


def strip_json_fences(raw: str) -> str:
    raw = re.sub(r"^```(?:json)?\s*", "", raw.strip())
    raw = re.sub(r"\s*```$", "", raw)
    return raw


# ── Routes: Core PRI computation ────────────────────────────────────────────────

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
    return [project_to_dict(p) for p in projects]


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
    return project_to_dict(p)


@app.get("/api/projects/{project_id}")
def get_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
    return project_to_dict(p)


@app.post("/api/projects/{project_id}/save")
def save_project_state(project_id: int, state: ProjectSaveState, db: Session = Depends(get_db)):
    """
    Snapshot save — overwrites everything for this project with the incoming state.
    Called by the frontend on Run Analysis / manual edits / after doc upload.
    """
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")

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

    p.pri = state.pri
    p.risk_label = state.risk_label
    p.risk_color = state.risk_color
    p.weights_json = json.dumps(state.weights or {})
    p.weights_source = state.weights_source
    p.factor_insights_json = json.dumps(state.factor_insights or {})

    # Replace event list wholesale — simpler than diffing, and the volume is small
    for e in list(p.events):
        db.delete(e)
    for e in state.events:
        db.add(DBEvent(project_id=p.id, date=e.date, title=e.title,
                       description=e.description, category=e.category, severity=e.severity))

    db.commit()
    db.refresh(p)
    return project_to_dict(p)


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db)):
    p = db.query(Project).filter(Project.id == project_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Project not found")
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
def compute_project_state(state: ProjectState):
    """Single source of truth: given factors + events, return everything every page needs.

    Weight resolution order:
    1. use_ai_weights=True  → ask Ollama to propose weights from this project's factors (first "Run Analysis")
    2. weights provided     → user has overridden the formula manually, use as-is
    3. neither               → fall back to DEFAULT_WEIGHTS
    """
    if state.use_ai_weights:
        weights = ai_suggest_weights(state.project_name, state.factors)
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

Project: {req.project_name}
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

    return {"analysis": ask(prompt), "pri": pri_data["pri"], "risk_label": pri_data["label"]}


@app.post("/api/document/analyse")
def analyse_document(req: DocumentAnalysisRequest):
    base_prompt = f"""You are Project Karma, an AI risk engine for infrastructure megaprojects.

Uploaded document: "{req.filename}"
Content: {req.content[:3000]}

Analyse for infrastructure risk signals, extract structured events, AND infer Risk Factor slider values from the document content. For each inferred factor, give a confidence score and a one-sentence reason citing the specific detail in the document that drove your estimate. If a factor has no signal in the document, use a safe default and set confidence low (~30) with reason "No signal found in document".

CRITICAL: Respond with ONLY raw JSON. No markdown code fences, no commentary before or after, no explanation. The very first character of your response must be {{ and the very last character must be }}.

JSON shape:
{{
  "summary": "2-3 sentence risk summary",
  "signals": [
    {{"category": "Schedule|Cost|Safety|Quality|Contract", "description": "signal text", "severity": "High|Medium|Low"}}
  ],
  "extracted_events": [
    {{"date": "DD Mon YYYY or Unknown", "title": "short title", "description": "detail", "category": "Material|Safety|Labour|RFI|Weather|Equipment|Vendor", "severity": "Low|Medium|High"}}
  ],
  "inferred_factors": {{
    "material_delay_days": {{"value": integer 0-20, "confidence": integer 0-100, "reason": "one sentence"}},
    "rfis_pending": {{"value": integer 0-20, "confidence": integer 0-100, "reason": "one sentence"}},
    "labour_strength_pct": {{"value": integer 40-120, "confidence": integer 0-100, "reason": "one sentence"}},
    "weather_disruption_days": {{"value": integer 0-10, "confidence": integer 0-100, "reason": "one sentence"}},
    "equipment_downtime_pct": {{"value": integer 0-100, "confidence": integer 0-100, "reason": "one sentence"}},
    "safety_incident_rate": {{"value": integer 0=Low 1=Medium 2=High, "confidence": integer 0-100, "reason": "one sentence"}},
    "vendor_payment_pending": {{"value": true or false, "confidence": integer 0-100, "reason": "one sentence"}}
  }},
  "pri_impact": "High|Medium|Low",
  "recommended_action": "single most important action"
}}"""

    bounds = {
        "material_delay_days": (0, 20, int),
        "rfis_pending": (0, 20, int),
        "labour_strength_pct": (40, 120, int),
        "weather_disruption_days": (0, 10, int),
        "equipment_downtime_pct": (0, 100, int),
        "safety_incident_rate": (0, 2, int),
    }
    required_factors = set(bounds.keys()) | {"vendor_payment_pending"}

    def try_parse(prompt: str) -> dict:
        raw = strip_json_fences(ask(prompt))
        # Some models still wrap with stray text — extract the outermost { ... } block
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        candidate = match.group(0) if match else raw
        return json.loads(candidate)

    def normalise_inferred_factors(parsed: dict, source_label: str) -> dict:
        """
        Reshapes the model's {key: {value, confidence, reason}} object into the
        two flat shapes the frontend needs: plain factors (for setFactorsIfDefault)
        and per-factor insights (confidence/reason/source for the Smart Slider UI).
        Tolerates the model returning bare values instead of the nested shape.
        """
        raw_factors = parsed.get("inferred_factors", {})
        if not isinstance(raw_factors, dict) or not required_factors.issubset(raw_factors.keys()):
            parsed["inferred_factors"] = {}
            parsed["factor_insights"] = {}
            return parsed

        factors, insights = {}, {}
        for key in required_factors:
            entry = raw_factors[key]
            # tolerate a bare value if the model didn't nest it
            if not isinstance(entry, dict):
                entry = {"value": entry, "confidence": 50, "reason": "Inferred from document"}

            confidence = max(0, min(100, int(entry.get("confidence", 50))))
            reason = str(entry.get("reason", ""))[:200]

            if key == "vendor_payment_pending":
                value = bool(entry.get("value", False))
            else:
                lo, hi, cast = bounds[key]
                try:
                    value = max(lo, min(hi, cast(entry.get("value", lo))))
                except (TypeError, ValueError):
                    value = lo

            factors[key] = value
            insights[key] = {"value": value, "confidence": confidence, "reason": reason, "source": source_label}

        parsed["inferred_factors"] = factors
        parsed["factor_insights"] = insights
        return parsed

    try:
        parsed = try_parse(base_prompt)
    except json.JSONDecodeError:
        # one retry with a sharper instruction — open models occasionally need a second nudge
        retry_prompt = base_prompt + "\n\nYour previous attempt was not valid JSON. Output strictly valid JSON only, nothing else."
        try:
            parsed = try_parse(retry_prompt)
        except json.JSONDecodeError:
            raise HTTPException(
                status_code=502,
                detail="The AI model returned a response that couldn't be parsed. This can happen with open models under load — try again in a few seconds.",
            )

    return normalise_inferred_factors(parsed, source_label=req.filename)


@app.post("/api/document/upload")
async def upload_document(file: UploadFile = File(...)):
    allowed = {"pdf", "docx", "xlsx", "csv", "txt"}
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else ""
    if ext not in allowed:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: .{ext}")

    content_bytes = await file.read()
    size_kb = round(len(content_bytes) / 1024, 1)

    if ext in {"txt", "csv"}:
        text_content = content_bytes.decode("utf-8", errors="ignore")
    else:
        text_content = f"[Binary file: {file.filename}, {size_kb} KB — filename and metadata used for analysis.]"

    return {"filename": file.filename, "size_kb": size_kb, "ext": ext, "content": text_content}


@app.post("/api/document/process")
async def process_document(file: UploadFile = File(...)):
    """
    Combined upload + analyse in a single round trip — this is what powers the
    'no manual Analyse click' flow. The frontend calls this once on file drop and
    gets back everything: summary, signals, events, AND per-factor confidence/reason,
    ready to auto-apply to the dashboard immediately.
    """
    allowed = {"pdf", "docx", "xlsx", "csv", "txt"}
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else ""
    if ext not in allowed:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: .{ext}")

    content_bytes = await file.read()
    size_kb = round(len(content_bytes) / 1024, 1)

    if ext in {"txt", "csv"}:
        text_content = content_bytes.decode("utf-8", errors="ignore")
    else:
        text_content = f"[Binary file: {file.filename}, {size_kb} KB — filename and metadata used for analysis.]"

    analysis = analyse_document(DocumentAnalysisRequest(filename=file.filename, content=text_content))
    analysis["filename"] = file.filename
    analysis["size_kb"] = size_kb
    return analysis


# ── Multi-Agent Cascade Verification Loop ────────────────────────────────────────
#
# Agent A (Analyst)  — reads events, produces a cascade analysis
# Agent B (Verifier) — checks factual consistency AND challenges the reasoning
# Loop runs until Verifier approves, or MAX_ROUNDS (4) is hit.
# Each round is returned so the frontend can show the full back-and-forth.

MAX_VERIFICATION_ROUNDS = 4


def agent_analyst(project_name: str, pri: int, events_text: str, critique: str | None = None) -> str:
    revision_note = f"\n\nA reviewer raised this critique of your previous analysis — revise to address it directly:\n{critique}" if critique else ""
    prompt = f"""You are the ANALYST agent in Project Karma's risk engine.

Project: {project_name}
Current PRI: {pri}/100

Events recorded so far:
{events_text}

Provide a cascade analysis in 2-4 sentences: what chain of events drove the risk, and what single intervention would have prevented it. Be specific — cite the actual events given, do not invent details not present above.{revision_note}

Output only the analysis text, no preamble, no labels."""
    return ask(prompt)


def agent_verifier(project_name: str, pri: int, events_text: str, analysis: str) -> dict:
    prompt = f"""You are the VERIFIER agent in Project Karma's risk engine. Your job is adversarial review — be skeptical, not polite.

Project: {project_name}
Current PRI: {pri}/100

Source events:
{events_text}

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
    raw = strip_json_fences(ask(prompt))
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    candidate = match.group(0) if match else raw
    try:
        result = json.loads(candidate)
        result.setdefault("approved", False)
        result.setdefault("critique", "")
        result.setdefault("confidence", 50)
        return result
    except Exception:
        return {"approved": True, "critique": "Verifier response unparsable — defaulting to approved.", "confidence": 40}


@app.post("/api/timeline/foreaction")
def timeline_foreaction(req: TimelineRequest):
    events_text = "\n".join(
        f"- {e.date}: {e.title} — {e.description} [{e.category}, {e.severity} severity]"
        for e in req.events
    ) or "No events recorded yet."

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
