"""Retain a passing faculty audit as a clearly labelled project in the local app."""
import argparse
import json
import sys
from pathlib import Path

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run",type=Path)
    args=parser.parse_args()
    run=args.run.resolve()
    report=json.loads((run/"report.json").read_text(encoding="utf8"))
    if not report.get("black_box_browser_passed") or not report.get("passed") or not all(row["passed"] for row in report["checks"]):
        parser.error("Import requires a passing data and browser audit.")
    from db import Company, DocumentHistory, Event, Project, SessionLocal, init_db
    from workspace_models import ExtractionJob, OperationalWorkspace, ProjectFile, RiskSnapshot, EventSource
    init_db()
    source_engine=create_engine("sqlite:///"+str(run/"audit.sqlite"))
    try:
        with Session(source_engine) as source, SessionLocal.begin() as destination:
            for row in destination.scalars(select(OperationalWorkspace)):
                if json.loads(row.state_json).get("faculty_audit_source")==str(run):
                    print("Verified demo already retained as project",row.project_id)
                    return
            original=source.get(Project,report["project_id"])
            if original is None:
                parser.error("Audited project is absent.")
            company=destination.scalar(select(Company).where(Company.name=="KARMA faculty demo"))
            if company is None:
                company=Company(name="KARMA faculty demo")
                destination.add(company)
                destination.flush()
            fields={column.name:getattr(original,column.name) for column in Project.__table__.columns
                    if column.name not in ("id","company_id","name","description")}
            project=Project(company_id=company.id,name="Riverbend Bypass Package A · verified demo",
                description="Fictional faculty pack. Independently checked at reporting cut-off 18 January 2027.",**fields)
            destination.add(project)
            destination.flush()
            project_id=project.id
            event_ids={}
            for model in (ProjectFile,ExtractionJob,OperationalWorkspace,RiskSnapshot,Event,DocumentHistory,EventSource):
                for row in source.scalars(select(model).where(model.project_id==original.id)):
                    values={column.name:getattr(row,column.name) for column in model.__table__.columns}
                    values["project_id"]=project_id
                    if model is EventSource:
                        values["event_id"]=event_ids[row.event_id]
                    if model in (Event,DocumentHistory):
                        values.pop("id")
                    if model is OperationalWorkspace:
                        state=json.loads(values["state_json"])
                        state["faculty_audit_source"]=str(run)
                        values["state_json"]=json.dumps(state,ensure_ascii=False)
                    if "id" in values and destination.get(model,values["id"]) is not None:
                        raise RuntimeError("A recorded source ID already exists. Import stopped without partial records.")
                    copied=model(**values)
                    destination.add(copied)
                    if model is Event:
                        destination.flush()
                        event_ids[row.id]=copied.id
                destination.flush()
        print("Verified faculty demo retained as project",project_id)
        result=dict(project_id=project_id,company="KARMA faculty demo",
                    project="Riverbend Bypass Package A · verified demo")
        (run/"import-result.json").write_text(json.dumps(result,indent=2),encoding="utf8")
    finally:
        source_engine.dispose()


if __name__=="__main__":
    main()
