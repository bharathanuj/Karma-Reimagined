from pydantic import BaseModel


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


