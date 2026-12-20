from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

Level = Literal["Low", "Medium", "High"]
Text = Annotated[str, Field(min_length=1, max_length=2000)]
Confidence = Annotated[int, Field(ge=0, le=100)]
Weight = Annotated[float, Field(ge=5, le=35)]


class Result(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class Weights(Result):
    material: Weight
    safety: Weight
    labour: Weight
    rfi: Weight
    weather: Weight
    equipment: Weight
    vendor: Weight

    @model_validator(mode="after")
    def check_total(self):
        if abs(sum(self.model_dump().values()) - 100) > 0.01:
            raise ValueError("Weights must sum to 100")
        return self


class Insight(Result):
    value: int | bool
    confidence: Confidence
    reason: Text


BOUNDS = {"material_delay_days": (0,20), "rfis_pending": (0,20),
          "labour_strength_pct": (40,120), "weather_disruption_days": (0,10),
          "equipment_downtime_pct": (0,100), "safety_incident_rate": (0,2),
          "vendor_payment_pending": None}


def validate_value(name, value):
    bounds = BOUNDS[name]
    if bounds is None:
        valid = type(value) is bool
    else:
        valid = type(value) is int and bounds[0] <= value <= bounds[1]
    if not valid:
        raise ValueError(f"Invalid {name}, expected {bounds or 'boolean'}")


class RiskAssessmentResult(Result):
    material_delay_days: Insight | None = None
    rfis_pending: Insight | None = None
    labour_strength_pct: Insight | None = None
    weather_disruption_days: Insight | None = None
    equipment_downtime_pct: Insight | None = None
    safety_incident_rate: Insight | None = None
    vendor_payment_pending: Insight | None = None

    @model_validator(mode="after")
    def check_values(self):
        for key in BOUNDS:
            entry = getattr(self, key)
            if entry is not None:
                validate_value(key, entry.value)
        return self


class ScenarioResult(Result):
    analysis: Text


class TimelineAnalysis(Result):
    analysis: Text


class TimelineVerification(Result):
    approved: bool
    critique: Text
    confidence: Confidence


class Signal(Result):
    category: Literal["Schedule", "Cost", "Safety", "Quality", "Contract"]
    description: Text
    severity: Level


class Event(Result):
    date: Text
    title: Text
    description: Text
    category: Literal["Material", "Safety", "Labour", "RFI", "Weather", "Equipment", "Vendor"]
    severity: Level


class DocumentRiskExtraction(Result):
    summary: Text
    signals: list[Signal]
    extracted_events: list[Event] = Field(description=(
        "One event per explicitly recorded dated diary entry. Keep related observations from that entry together "
        "in its description. Standing risk metrics, safety incident rates, staffing levels and a report cut-off "
        "are not occurrences and must not become events. A metrics-only report has an empty event list."
    ))
    inferred_factors: RiskAssessmentResult
    pri_impact: Level
    recommended_action: Text
