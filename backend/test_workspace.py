"""Workflow regression checks using isolated SQLite and controlled source documents."""
import json
import unittest
from datetime import date, timedelta
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import patch
from zipfile import ZipFile

from docx import Document
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
import workspace as w
from db import Base, Company, Project, get_db
from workspace_models import ExtractionJob


class WorkflowTests(unittest.TestCase):
    def test_event_original_survives_save_and_rejects_foreign_source(self):
        original=self.file("diary.txt",b"Dated original diary")
        payload=dict(project_id=self.project_id,factors={},events=[dict(date="2027-01-18",
            title="Receiving log",description="Incomplete installation",category="Material",
            severity="High",source_file_id=original["id"])])
        saved=self.client.post(f"/api/projects/{self.project_id}/save",json=payload)
        self.assertEqual(saved.status_code,200,saved.text)
        loaded=self.client.get(f"/api/projects/{self.project_id}").json()
        self.assertEqual(loaded["events"][0]["source_file_id"],original["id"])
        payload["events"][0]["source_file_id"]="missing-source"
        self.assertEqual(self.client.post(f"/api/projects/{self.project_id}/save",json=payload).status_code,422)
        payload["events"][0].pop("source_file_id")
        self.assertEqual(self.client.post(f"/api/projects/{self.project_id}/save",json=payload).status_code,200)

    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(self.engine, expire_on_commit=False)
        with self.sessions.begin() as db:
            company = Company(name="Controlled company")
            db.add(company)
            db.flush()
            project = Project(company_id=company.id, name="Controlled project")
            db.add(project)
            db.flush()
            self.project_id = project.id
        def database():
            with self.sessions() as db:
                yield db
        main.app.dependency_overrides[get_db] = database
        self.client = TestClient(main.app)
        self.base = f"/api/projects/{self.project_id}/workspace"
        self.enterContext(patch.object(w, "SessionLocal", self.sessions))
        self.addCleanup(main.app.dependency_overrides.clear)
        self.addCleanup(self.client.close)
        self.addCleanup(self.engine.dispose)

    def get(self):
        response = self.client.get(self.base)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def command(self, action, payload, actor="Reviewer", status=200, revision=None):
        current = self.get()
        response = self.client.post(self.base+"/commands", json=dict(
            action=action, payload=payload, actor=actor,
            revision=current["revision"] if revision is None else revision))
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def file(self, name, data):
        response = self.client.post(self.base+"/files", files={"file":(name, data)})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def source(self, purpose, text):
        file = self.file(purpose+".txt", text.encode())
        with self.sessions() as db:
            state, revision = w.read_state(db, self.project_id)
            state["documents"].append(dict(id=file["id"], filename=purpose+".txt",
                purpose=purpose, version="controlled-v1", pages=[
                    dict(page=1, original=text, english=text, language="English")]))
            w.write_state(db, self.project_id, revision, state)
        return dict(document_id=file["id"], page=1, excerpt=text)

    def baseline(self):
        past = (date.today()-timedelta(days=4)).isoformat()
        schedule_source = self.source("schedule", "Bridge A due "+past)
        clause_source = self.source("contract", "Bridge A due "+past+". Daily amount 10 with cap 100.")
        self.source("dpr", "Build bridge A.")
        activity = dict(code="A", name="Bridge", planned_start=past, planned_finish=past,
                        dependencies=[], milestone=True, weight=1.0, quantity=None, unit="", location="",
                        source=schedule_source)
        clause = dict(title="Bridge deadline", activity_code="A", deadline=past, obligation="milestone",
                      notice_days=2, calendar_basis="calendar_days", daily_rate=10.0, cap=100.0,
                      qualifying_days=0, currency="INR", source=clause_source)
        return self.command("baseline", dict(name="Original", kind="original",
            activities=[activity], clauses=[clause], note="Checked original source dates."))

    def test_first_release_chain_and_export(self):
        state = self.baseline()
        activity = state["activities"][0]
        original = activity["original_finish"]
        self.assertEqual(activity["status"], "Overdue, evidence missing")
        self.assertEqual(len(state["claims"]), 1)
        self.assertIsNone(state["claims"][0]["indicative_amount"])
        self.command("vendor", {"name":"Bridge vendor"})
        state = self.get()
        self.command("assign", dict(activity_id=activity["id"], vendor_id=state["vendors"][0]["id"]))
        proof = self.file("proof.txt", b"Controlled proof of 50 percent completion")
        duplicate = self.file("duplicate.txt", b"Controlled proof of 50 percent completion")
        self.assertTrue(duplicate["duplicate"])
        submission = dict(activity_id=activity["id"], work_date=date.today().isoformat(), progress=50,
                          note="Site progress evidence", file_ids=[proof["id"]])
        state = self.command("site_update", submission, actor="Engineer")
        self.assertEqual(state["activities"][0]["progress"], 0)
        state = self.command("site_update", submission, actor="Engineer")
        self.assertEqual(len(state["updates"]), 1)
        review = dict(update_id=state["updates"][0]["id"], decision="delay", note="Delay confirmed against proof",
                      attachments=[dict(file_id=proof["id"], decision="accept", note="Checked")])
        self.command("review", review, actor="Engineer", status=422)
        state = self.command("review", review)
        self.assertEqual(state["activities"][0]["status"], "Confirmed delay")
        self.assertEqual(state["claims"][0]["indicative_amount"], 40)
        self.assertEqual(state["summary"]["verified_percent"], 50)
        self.command("review", review, status=409)
        self.assertEqual(len(self.get()["claims"]), 1)
        self.command("scenario", dict(name="Recovery plan", activity_id=activity["id"],
            forecast_finish=(date.today()+timedelta(days=7)).isoformat(), note="Alternative vendor"))
        state = self.get()
        self.assertEqual(state["activities"][0]["current_finish"], original)
        self.assertEqual(len(state["scenarios"]), 1)
        claim = state["claims"][0]
        self.command("claim", dict(id=claim["id"], status="respond", owner="Manager",
                     action_due=date.today().isoformat(), note="Review extension evidence."))
        exported = self.client.get(self.base+"/claims/"+claim["id"]+"/export")
        self.assertEqual(exported.status_code, 200)
        with ZipFile(BytesIO(exported.content)) as archive:
            data = json.loads(archive.read("review.json"))
            self.assertEqual(data["claim"]["status"], "respond")
            self.assertEqual(len(data["reviews"]), 1)
            self.assertEqual(len(data["evidence_register"]), 3)
        state = self.get()
        schedule = state["schedules"][0]["activities"]
        for item in schedule:
            item.pop("id")
        schedule[0]["planned_finish"] = (date.today()+timedelta(days=14)).isoformat()
        state = self.command("baseline", dict(name="Revision", kind="schedule_revision", activities=schedule,
                                 clauses=[], note="Planning change only."))
        self.assertEqual(state["activities"][0]["original_finish"], original)
        self.assertEqual(state["clauses"][0]["deadline"], original)
        amendment = self.source("amendment", "Approved extension to "+schedule[0]["planned_finish"])
        state = self.command("amendment", dict(id=state["clauses"][0]["id"], deadline=schedule[0]["planned_finish"],
                                             source=amendment, note="Approved signed extension."))
        self.assertTrue(state["claims"][0]["trigger_resolved"])
        self.assertEqual(len(state["clauses"][0]["history"]), 1)
        self.command("reporting", {"days":1}, revision=0, status=409)
        self.assertEqual(len(self.get()["claims"]), 1)

    def test_docx_paragraphs_tables_and_source_validation(self):
        doc = Document()
        doc.add_paragraph("Contract milestone")
        doc.add_table(rows=1, cols=2).rows[0].cells[0].text = "Bridge A"
        doc.tables[0].rows[0].cells[1].text = "2027-01-12"
        stream = BytesIO()
        doc.save(stream)
        source = SimpleNamespace(filename="contract.docx", content=stream.getvalue())
        def transcribe(task, messages, schema):
            text = messages[0]["content"][1]["text"]
            return dict(original=text, english=text, language="English")
        with patch.object(w, "generate", side_effect=transcribe):
            pages = w.extract_pages(source, "hybrid")
        self.assertEqual(len(pages), 2)
        self.assertIn("Bridge A | 2027-01-12", pages[1]["original"])
        state = self.baseline()
        invalid = dict(state["clauses"][0])
        for key in ("id","revision","reviewed","reviewer","approved_at","history"):
            invalid.pop(key)
        invalid["source"]["excerpt"] = "Invented clause"
        self.command("clause", invalid, status=422)

    def test_missing_rejected_and_late_evidence(self):
        state = self.baseline()
        activity = state["activities"][0]
        proof = self.file("proof.txt", b"Progress proof")
        update = dict(activity_id=activity["id"], work_date=date.today().isoformat(), progress=25,
                      note="Needs correction", file_ids=[proof["id"]])
        state = self.command("site_update", update, actor="Engineer")
        state = self.command("review", dict(update_id=state["updates"][0]["id"], decision="correction",
                    note="Unclear proof", attachments=[dict(file_id=proof["id"],decision="flag")]))
        self.assertEqual(state["activities"][0]["progress"], 0)
        self.assertEqual(state["activities"][0]["status"], "Overdue, evidence missing")
        old_id = state["updates"][0]["id"]
        update.update(note="Corrected proof", progress=100, corrects_update_id=old_id)
        state = self.command("site_update", update, actor="Engineer")
        state = self.command("review", dict(update_id=state["updates"][-1]["id"],decision="accept",
            note="Completed late, verified", attachments=[dict(file_id=proof["id"], decision="accept")]))
        self.assertEqual(state["activities"][0]["color"], "green")
        self.assertEqual(state["activities"][0]["actual_finish"], date.today().isoformat())
        self.assertEqual(len(state["claims"]), 1)

    def test_persisted_jobs_and_restart_recovery(self):
        file = self.file("schedule.txt", b"Bridge A")
        with patch.object(w._worker, "submit"):
            job = self.client.post(self.base+"/jobs", json=dict(file_id=file["id"], purpose="schedule")).json()
            duplicate = self.client.post(self.base+"/jobs", json=dict(file_id=file["id"], purpose="schedule")).json()
            self.assertEqual(job["id"], duplicate["id"])
        w.recover_jobs()
        failed = self.client.get(self.base+"/jobs").json()[0]
        self.assertEqual(failed["status"], "failed")
        with patch.object(w._worker, "submit"):
            self.assertEqual(self.client.post(self.base+"/jobs/"+job["id"]+"/retry").status_code, 200)
        with patch.object(w, "extract_pages", return_value=[
            dict(page=1,original="Bridge A",english="Bridge A",language="English")]), patch.object(
            w, "generate", return_value=dict(activities=[],clauses=[],vendors=[],ambiguities=["Dates missing"])):
            w.run_job(job["id"])
        completed = self.client.get(self.base+"/jobs").json()[0]
        self.assertEqual(completed["status"], "completed")
        self.assertEqual(len(self.get()["documents"]), 1)
        with self.sessions() as db:
            record = db.get(ExtractionJob, job["id"])
            self.assertEqual(record.attempts, 1)

    def test_dependency_cycle_rejected(self):
        state = self.baseline()
        activities = state["schedules"][0]["activities"]
        for item in activities:
            item.pop("id")
        activities[0]["dependencies"] = ["A"]
        self.command("baseline", dict(name="Cycle",kind="schedule_revision",activities=activities,
                                     clauses=[],note="Bad cycle"), status=422)

    def test_docx_upload_job_uses_paragraphs_and_tables(self):
        doc = Document()
        doc.add_paragraph("Bridge foundation")
        doc.add_table(rows=1, cols=1).cell(0, 0).text = "ACT-01"
        stream = BytesIO()
        doc.save(stream)
        file = self.file("baseline.docx", stream.getvalue())
        with patch.object(w._worker, "submit"):
            response = self.client.post(self.base+"/jobs", json=dict(file_id=file["id"], purpose="schedule"))
            self.assertEqual(response.status_code, 200)
            job = response.json()
        def extract(task, messages, schema):
            if task == "baseline_transcription":
                text = messages[0]["content"][1]["text"]
                return dict(original=text, english=text, language="English")
            return dict(activities=[],clauses=[],vendors=[],ambiguities=["Missing dates for review."])
        with patch.object(w, "generate", side_effect=extract):
            w.run_job(job["id"])
        state = self.get()
        self.assertEqual(state["documents"][0]["pages"][0]["original"], "Bridge foundation")
        self.assertEqual(state["documents"][0]["pages"][1]["original"], "ACT-01")
        self.assertEqual(self.client.get(self.base+"/jobs").json()[0]["status"], "completed")
        self.assertEqual(self.client.get(self.base+"/files/"+file["id"]).content, stream.getvalue())

    def test_server_recomputes_and_versions_saved_pri(self):
        response = self.client.post(f"/api/projects/{self.project_id}/save", json={
            "project_id":self.project_id, "factors":{"material_delay_days":15},
            "weights":main.DEFAULT_WEIGHTS, "pri":99, "risk_label":"Incorrect client value",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["pri"], 20)
        history = self.client.get(self.base+"/risk-history").json()
        self.assertEqual(history[0]["formula_version"], "pri-v1")
        self.assertEqual(history[0]["snapshot"]["breakdown"]["material"], 20)

    def test_risk_upload_retains_the_original_and_factor_provenance(self):
        analysis=dict(summary="Controlled source",inferred_factors={"rfis_pending":3},
            factor_insights={"rfis_pending":dict(value=3,confidence=90,reason="Three RFIs.",source="risk.pdf")})
        with patch.object(main.documents,"process",return_value=analysis):
            response=self.client.post("/api/document/process",data={"project_id":str(self.project_id)},
                                      files={"file":("risk.pdf",b"controlled PDF input")})
        self.assertEqual(response.status_code,200,response.text)
        file_id=response.json()["source_file_id"]
        self.assertEqual(response.json()["factor_insights"]["rfis_pending"]["source_file_id"],file_id)
        self.assertEqual(self.client.get(self.base+"/files/"+file_id).content,b"controlled PDF input")
        with patch.object(main.documents,"process") as model:
            invalid=self.client.post("/api/document/process",data={"project_id":"99999"},
                                      files={"file":("risk.pdf",b"controlled input")})
            self.assertEqual(invalid.status_code,404)
            model.assert_not_called()

    def test_reporting_date_is_audited_and_controls_future_submissions(self):
        state=self.baseline()
        state=self.command("status_date",{"date":"2027-01-18","note":"Controlled reporting snapshot."})
        self.assertEqual(state["as_of_date"],"2027-01-18")
        self.assertEqual(state["audit"][-1]["action"],"status_date")
        state=self.command("status_date",{"date":None,"note":"Return to live date."})
        self.assertIsNone(state["status_date"])

    def test_invalid_factors_and_weights_are_rejected(self):
        for body in ({"factors":{"material_delay_days":True}},
                     {"factors":{"safety_incident_rate":3}},
                     {"weights":{"material":-1}}):
            response=self.client.post("/api/project/compute",json=body)
            self.assertEqual(response.status_code,422,response.text)
        invalid=self.client.post(f"/api/projects/{self.project_id}/save",json={
            "project_id":self.project_id,"factors":{},"weights":{"unexpected":1},
        })
        self.assertEqual(invalid.status_code,422,invalid.text)

    def test_same_original_can_have_multiple_document_roles(self):
        original=self.file("combined.txt",b"Combined source")
        with patch.object(w._worker,"submit"):
            schedule=self.client.post(self.base+"/jobs",json={"file_id":original["id"],"purpose":"schedule"}).json()
            contract=self.client.post(self.base+"/jobs",json={"file_id":original["id"],"purpose":"contract"}).json()
        with patch.object(w,"extract_pages",return_value=[
            dict(page=1,original="Combined source",english="Combined source",language="English")]), patch.object(
            w,"generate",return_value=dict(activities=[],clauses=[],ambiguities=[])):
            w.run_job(schedule["id"])
            w.run_job(contract["id"])
        doc=self.get()["documents"][0]
        self.assertEqual(set(doc["purposes"]),{"schedule","contract"})
        self.assertEqual(doc["previous_versions"][0]["version"],schedule["id"])

    def test_scenario_propagates_dependencies_without_mutating_baseline(self):
        state = self.baseline()
        first = {k:v for k,v in state["schedules"][0]["activities"][0].items() if k != "id"}
        # Add a controlled successor to isolate propagation from extraction.
        with self.sessions() as db:
            record = db.get(w.OperationalWorkspace, self.project_id)
            data = json.loads(record.state_json)
            second = dict(data["activities"][0], id=w.uid(), code="B", name="Deck", dependencies=["A"])
            second["current_start"] = first["planned_finish"]
            second["current_finish"] = (date.fromisoformat(first["planned_finish"])+timedelta(days=2)).isoformat()
            data["activities"].append(second)
            record.state_json = json.dumps(data)
            db.commit()
        activity = self.get()["activities"][0]
        state = self.command("scenario", dict(name="Delay",activity_id=activity["id"],
            forecast_finish=(date.fromisoformat(activity["current_finish"])+timedelta(days=3)).isoformat()))
        comparison = state["scenarios"][0]["comparison"]
        self.assertEqual(next(a for a in comparison if a["code"] == "B")["variance_days"], 3)
        self.assertEqual(state["activities"][0]["current_finish"], activity["current_finish"])

    def test_current_progress_and_correction_preserve_verified_value(self):
        state = self.baseline()
        activity = {k:v for k,v in state["schedules"][0]["activities"][0].items() if k != "id"}
        activity["planned_finish"] = (date.today()+timedelta(days=7)).isoformat()
        state = self.command("baseline", dict(name="Future",kind="schedule_revision",activities=[activity],
                                              clauses=[],note="Reviewed schedule update."))
        self.assertEqual(state["activities"][0]["color"], "amber")
        proof = self.file("current.txt", b"Current proof")
        submission = dict(activity_id=state["activities"][0]["id"], work_date=date.today().isoformat(),
                          progress=40, note="Current progress", file_ids=[proof["id"]])
        state = self.command("site_update", submission, actor="Engineer")
        state = self.command("review", dict(update_id=state["updates"][-1]["id"],decision="accept",
            note="Verified current",attachments=[dict(file_id=proof["id"],decision="accept")]))
        self.assertEqual(state["activities"][0]["color"], "blue")
        submission.update(progress=70,note="Unclear new report")
        state = self.command("site_update", submission, actor="Engineer")
        state = self.command("review", dict(update_id=state["updates"][-1]["id"],decision="correction",
            note="Needs correction",attachments=[dict(file_id=proof["id"],decision="flag")]))
        self.assertEqual(state["activities"][0]["color"], "amber")
        self.assertEqual(state["activities"][0]["progress"], 40)


if __name__ == "__main__":
    unittest.main()
