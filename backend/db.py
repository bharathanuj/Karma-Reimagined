"""
SQLite persistence layer for Project Karma.

Design choices:
- SQLite chosen because it needs zero infra — single karma.db file next to main.py.
- SQLAlchemy 2.x declarative style — swappable to Postgres later with only the
  create_engine URL changing.
- Schema is company → projects → (factors, weights, events, insights, docs).
  Everything scoped to company_id so a future multi-tenant deploy is straightforward.
- JSON columns store dict-shaped state (factor breakdown, insights) as-is to avoid
  a table explosion for what's essentially structured metadata.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import (
    Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text,
    create_engine, select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

DB_PATH = Path(os.environ.get("KARMA_DB_PATH", Path(__file__).parent / "karma.db"))
engine = create_engine(f"sqlite:///{DB_PATH}", echo=False, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


class Company(Base):
    __tablename__ = "companies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    projects: Mapped[list["Project"]] = relationship(back_populates="company", cascade="all, delete-orphan")


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Slider values
    material_delay_days: Mapped[int] = mapped_column(Integer, default=0)
    safety_incident_rate: Mapped[int] = mapped_column(Integer, default=0)
    labour_strength_pct: Mapped[int] = mapped_column(Integer, default=100)
    rfis_pending: Mapped[int] = mapped_column(Integer, default=0)
    weather_disruption_days: Mapped[int] = mapped_column(Integer, default=0)
    equipment_downtime_pct: Mapped[int] = mapped_column(Integer, default=0)
    vendor_payment_pending: Mapped[bool] = mapped_column(Boolean, default=False)

    # Latest computed snapshot — cached for fast reloads without recomputing
    pri: Mapped[int | None] = mapped_column(Integer, nullable=True)
    risk_label: Mapped[str | None] = mapped_column(String(50), nullable=True)
    risk_color: Mapped[str | None] = mapped_column(String(20), nullable=True)

    # JSON-encoded structured state
    weights_json: Mapped[str] = mapped_column(Text, default="{}")
    weights_source: Mapped[str] = mapped_column(String(20), default="default")
    factor_insights_json: Mapped[str] = mapped_column(Text, default="{}")

    company: Mapped[Company] = relationship(back_populates="projects")
    events: Mapped[list["Event"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    documents: Mapped[list["DocumentHistory"]] = relationship(back_populates="project", cascade="all, delete-orphan")


class Event(Base):
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), nullable=False)
    date: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(50))
    severity: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    project: Mapped[Project] = relationship(back_populates="events")


class DocumentHistory(Base):
    """Audit log — every uploaded doc, so users can see what fed the analysis."""
    __tablename__ = "documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), nullable=False)
    filename: Mapped[str] = mapped_column(String(300))
    size_kb: Mapped[float] = mapped_column(Float, default=0)
    summary: Mapped[str] = mapped_column(Text, default="")
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    project: Mapped[Project] = relationship(back_populates="documents")


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db():
    """FastAPI dependency — yields a session, closes it on request completion."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ── Serialization helpers ──────────────────────────────────────────────────────

def project_to_dict(p: Project) -> dict:
    return {
        "id": p.id,
        "company_id": p.company_id,
        "name": p.name,
        "description": p.description,
        "created_at": p.created_at.isoformat(),
        "updated_at": p.updated_at.isoformat(),
        "factors": {
            "material_delay_days": p.material_delay_days,
            "safety_incident_rate": p.safety_incident_rate,
            "labour_strength_pct": p.labour_strength_pct,
            "rfis_pending": p.rfis_pending,
            "weather_disruption_days": p.weather_disruption_days,
            "equipment_downtime_pct": p.equipment_downtime_pct,
            "vendor_payment_pending": p.vendor_payment_pending,
        },
        "pri": p.pri,
        "risk_label": p.risk_label,
        "risk_color": p.risk_color,
        "weights": json.loads(p.weights_json or "{}"),
        "weights_source": p.weights_source,
        "factor_insights": json.loads(p.factor_insights_json or "{}"),
        "events": [
            {"id": e.id, "date": e.date, "title": e.title, "description": e.description,
             "category": e.category, "severity": e.severity}
            for e in p.events
        ],
        "documents": [
            {"id": d.id, "filename": d.filename, "size_kb": d.size_kb, "summary": d.summary,
             "uploaded_at": d.uploaded_at.isoformat()}
            for d in p.documents
        ],
    }


def company_to_dict(c: Company) -> dict:
    return {
        "id": c.id,
        "name": c.name,
        "created_at": c.created_at.isoformat(),
        "project_count": len(c.projects),
    }


class LLMCache(Base):
    __tablename__ = "llm_cache"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    response_json: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc))
