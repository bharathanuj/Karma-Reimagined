"""Black-box audit of the supplied faculty PDFs against their independent answer key."""
import argparse
import copy
import hashlib
import json
import os
import socket
import sqlite3
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import httpx

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_FACTORS = dict(material_delay_days=15, safety_incident_rate=1, labour_strength_pct=80,
                       rfis_pending=10, weather_disruption_days=2, equipment_downtime_pct=10,
                       vendor_payment_pending=True)
WEIGHTS = dict(material=20,safety=20,labour=15,rfi=15,weather=10,equipment=10,vendor=10)
DATES = {
    "A010":("2027-01-03","2027-01-05",[]), "A020":("2027-01-06","2027-01-10",["A010"]),
    "A030":("2027-01-11","2027-01-15",["A020"]), "A040":("2027-01-19","2027-01-24",["A030"]),
    "A050":("2027-01-25","2027-01-25",["A040"]),
}
QUANTITIES = dict(A010=1,A020=4,A030=8,A040=12,A050=1)


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        return sock.getsockname()[1]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    parser.add_argument("--existing-api",help="Use an existing local API to retain the validated demo project")
    parser.add_argument("--reuse-extraction-run",type=Path,help="Reuse recorded live source extractions from a run that stopped before approval")
    parser.add_argument("--resume-browser",type=Path,help="Retest the browser against recorded audited data without new AI requests")
    args=parser.parse_args()
    if args.existing_api and (args.reuse_extraction_run or args.resume_browser):
        parser.error("A resumed audit must use its isolated database.")
    folder=args.folder.resolve()
    output=ROOT/"private"/"faculty-audit"/datetime.now().strftime("%Y%m%d-%H%M%S")
    output.mkdir(parents=True)
    report=dict(dataset=str(folder), controlled_fictional_pack=True, checks=[], jobs={}, screenshots=[])
    processes=[]
    handles=[]
    flags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
    api=args.existing_api or "http://127.0.0.1:"+str(port())
    ui="http://127.0.0.1:"+str(port())
    environment=os.environ.copy()
    environment.update(KARMA_DB_PATH=str(output/"audit.sqlite"),DEMO_MODE="false",CACHE_ENABLED="false",LLM_CLOUD_ONLY="true")
    reused_report = None
    if args.reuse_extraction_run:
        reused_report = json.loads((args.reuse_extraction_run/"report.json").read_text(encoding="utf8"))
        with sqlite3.connect(args.reuse_extraction_run/"audit.sqlite") as source, sqlite3.connect(output/"audit.sqlite") as destination:
            source.backup(destination)
        report["reused_extractions_from"] = str(args.reuse_extraction_run)

    if args.resume_browser:
        previous=json.loads((args.resume_browser/"report.json").read_text(encoding="utf8"))
        if not previous.get("checks") or not all(row["passed"] for row in previous["checks"]):
            raise RuntimeError("Resume requires a completed passing data audit.")
        with sqlite3.connect(args.resume_browser/"audit.sqlite") as source, sqlite3.connect(output/"audit.sqlite") as destination:
            source.backup(destination)
        report=previous
        report.pop("error",None)
        report["screenshots"]=[]
        report["reused_browser_data_from"]=str(args.resume_browser)
        report["black_box_browser_passed"]=False

    def save():
        (output/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf8")

    def check(name, actual, expected):
        passed=actual==expected
        report["checks"].append(dict(name=name,actual=actual,expected=expected,passed=passed))
        save()
        if not passed:
            print("MISMATCH",name,repr(actual),"expected",repr(expected),flush=True)
        return passed

    def start(command, cwd, env, name):
        handle=(output/(name+".log")).open("w",encoding="utf8")
        handles.append(handle)
        process=subprocess.Popen(command,cwd=cwd,env=env,stdout=handle,stderr=subprocess.STDOUT,creationflags=flags)
        processes.append(process)
        return process

    def wait_url(url):
        for _ in range(80):
            try:
                if httpx.get(url,timeout=2).status_code==200:
                    return
            except httpx.HTTPError:
                pass
            time.sleep(.25)
        raise RuntimeError("Test service did not start: "+url)

    def browser_audit(company, project_name):
        base=f"/api/projects/{report['project_id']}/workspace"
        with httpx.Client(base_url=api,timeout=30) as proof_client:
            for filename,job in report["jobs"].items():
                original=proof_client.get(base+"/files/"+job["file_id"])
                check(filename+" original byte integrity",hashlib.sha256(original.content).hexdigest(),
                      hashlib.sha256((folder/filename).read_bytes()).hexdigest())
            for risk in report.get("risk_extractions",[]):
                original=proof_client.get(base+"/files/"+risk["response"]["source_file_id"])
                check(risk["file"]+" "+risk["method"]+" retained byte integrity",
                      hashlib.sha256(original.content).hexdigest(),
                      hashlib.sha256((folder/risk["file"]).read_bytes()).hexdigest())
            control=proof_client.post("/api/projects",json={"company_id":company["id"],"name":"Negative request checks"}).json()
            control_base=f"/api/projects/{control['id']}/workspace"
            try:
                file_id=next(iter(report["jobs"].values()))["file_id"]
                check("Cross-project file ID rejected",proof_client.get(control_base+"/files/"+file_id).status_code,404)
                check("Empty upload rejected",proof_client.post(control_base+"/files",files={"file":("empty.pdf",b"")}).status_code,422)
                check("Executable upload rejected",proof_client.post(control_base+"/files",files={"file":("test.exe",b"test")}).status_code,422)
                malformed=proof_client.post(control_base+"/files",files={"file":("broken.pdf",b"not a PDF")}).json()
                broken=proof_client.post(control_base+"/jobs",json={"file_id":malformed["id"],"purpose":"schedule"}).json()
                for _ in range(30):
                    broken=next(j for j in proof_client.get(control_base+"/jobs").json() if j["id"]==broken["id"])
                    if broken["status"]=="failed":
                        break
                    time.sleep(.2)
                check("Malformed PDF import fails explicitly",broken["status"],"failed")
                check("Malformed PDF has no fabricated records",broken["result"],{})
            finally:
                with ThreadPoolExecutor(max_workers=4) as pool:
                    replies=list(pool.map(lambda number: proof_client.post(control_base+"/commands",json={
                        "revision":0,"actor":"Parallel QA","action":"vendor","payload":{"name":"Concurrent vendor "+str(number)},
                    }).status_code,range(4)))
                check("Concurrent stale writes have one winner",sorted(replies),[200,409,409,409])
                proof_client.delete("/api/projects/"+str(control["id"])).raise_for_status()
            timings=[]
            for _ in range(20):
                started=time.perf_counter()
                proof_client.get(base).raise_for_status()
                timings.append((time.perf_counter()-started)*1000)
            report["local_read_latency_ms"]={"samples":len(timings),"p50":round(sorted(timings)[10],2),
                                             "p95":round(sorted(timings)[18],2),"scope":"five-activity faculty project"}
        environment["KARMA_API_PROXY_TARGET"]=api
        start(["node",str(ROOT/"frontend/node_modules/vite/bin/vite.js"),"--host","127.0.0.1",
               "--port",ui.rsplit(":",1)[1],"--strictPort"],ROOT/"frontend",environment,"ui")
        wait_url(ui)
        from playwright.sync_api import sync_playwright,expect
        with sync_playwright() as driver:
            browser=driver.chromium.launch(channel="msedge",headless=True)
            page=browser.new_page(viewport={"width":1440,"height":1000})
            errors=[]
            page.on("pageerror",lambda error: errors.append(str(error)))
            page.add_init_script("sessionStorage.setItem('karma-actor','Faculty browser reviewer')")
            page.goto(ui,wait_until="networkidle")
            page.get_by_title("Toggle sidebar").click()
            page.locator("aside select").select_option(str(company["id"]))
            page.locator("aside").get_by_text(project_name,exact=True).locator("../..").get_by_role("button",name="Load",exact=True).click()
            expect(page.get_by_test_id("pri-score")).to_have_text("62")
            for name in ("Setup","Dashboard","Tracker","Vendors","Site Updates","Contracts & Claims","Decision","Timeline","What-If","Architecture"):
                page.locator("nav").get_by_role("button",name=name,exact=True).click()
                page.wait_for_function("scrollY === 0")
                expect(page.locator("main")).not_to_be_empty()
                expect(page.get_by_text("Secondary PRI dashboard",exact=True)).to_have_count(0)
                expect(page.get_by_text("Secondary risk factors and document analysis",exact=True)).to_have_count(0)
                if name=="Dashboard":
                    expect(page.get_by_role("heading",name="Project risk assessment",exact=True)).to_be_visible()
                    expect(page.get_by_label("Material delivery delay",exact=True)).to_be_visible()
                if name=="Setup":
                    expect(page.get_by_label("Detailed project report file",exact=True)).to_be_visible()
                if name=="Tracker":
                    expect(page.get_by_label("Schedule & tracker import file",exact=True)).to_be_visible()
                if name=="Vendors":
                    expect(page.get_by_label("Vendor & progress tracker file",exact=True)).to_be_visible()
                if name=="Site Updates":
                    expect(page.get_by_label("Site report & evidence log file",exact=True)).to_be_visible()
                if name=="Contracts & Claims":
                    expect(page.get_by_label("Contract or MCA file",exact=True)).to_be_visible()
                    expect(page.get_by_label("Extension or contract amendment file",exact=True)).to_be_visible()
                    card=page.get_by_role("heading",name="Contract or MCA",exact=True).locator("..")
                    card.get_by_label("Contract or MCA file",exact=True).set_input_files(str(folder/"04_Fictional_Project_Contract.pdf"))
                    card.get_by_role("button",name="Import source document",exact=True).click()
                    expect(card.locator('[role="status"]')).to_contain_text("completed")
                    expect(page.locator('[data-indicative-amount="150000"]')).to_be_visible()
                    expect(page.locator("main")).to_contain_text("2027-01-18")
                if name=="Architecture":
                    expect(page.locator(".silo-card")).to_have_count(4)
                    page.get_by_role("button",name="SAP ERP",exact=True).click()
                    expect(page.locator(".plugin-detail")).to_contain_text("SAP ERP")
                image=name.lower().replace(" ","-").replace("&","and")+".png"
                page.screenshot(path=str(output/image),full_page=True)
                page.screenshot(path=str(output/(image.replace(".png","-viewport.png"))),full_page=False)
                report["screenshots"].append(image)
            page.locator("nav").get_by_role("button",name="What-If",exact=True).click()
            page.get_by_label("Material delay",exact=True).fill("6")
            page.get_by_label("RFIs pending",exact=True).fill("4")
            page.get_by_label("Vendor payment",exact=True).fill("0")
            page.get_by_role("button",name="Recalculate Risk",exact=False).click()
            expect(page.get_by_test_id("scenario-pri")).to_have_text("34")
            for width in (390,768):
                page.set_viewport_size({"width":width,"height":900})
                for name in ("Setup","Dashboard","Architecture"):
                    page.locator("nav").get_by_role("button",name=name,exact=True).click()
                    page.wait_for_function("scrollY === 0")
                    expect(page.locator("main")).not_to_be_empty()
                    check(name+" horizontal viewport "+str(width),page.evaluate("document.documentElement.scrollWidth <= innerWidth"),True)
                    image=name.lower()+"-"+str(width)+".png"
                    page.screenshot(path=str(output/image),full_page=True)
                    report["screenshots"].append(image)
            page.set_viewport_size({"width":1440,"height":1000})
            page.locator("nav").get_by_role("button",name="Dashboard",exact=True).click()
            page.get_by_title("Switch to light theme").click()
            expect(page.locator("html")).to_have_attribute("data-theme","light")
            page.screenshot(path=str(output/"dashboard-light.png"),full_page=True)
            report["screenshots"].append("dashboard-light.png")
            page.get_by_title("Switch to dark theme").click()
            check("Browser runtime errors",errors,[])
            report["black_box_browser_passed"]=True
            save()
            browser.close()
        print("Real HTTP browser audit PASS",flush=True)

    try:
        if not args.existing_api:
            start([sys.executable,"-m","uvicorn","main:app","--host","127.0.0.1","--port",api.rsplit(":",1)[1]],
                  ROOT/"backend",environment,"api")
        wait_url(api+"/api/health")
        with httpx.Client(base_url=api,timeout=180) as client:
            if args.resume_browser:
                response=client.get("/api/projects/"+str(report["project_id"]))
                response.raise_for_status()
                project=response.json()
                extraction=report["risk_extractions"][0]["response"]
                events=[dict(event,source_file_id=extraction["source_file_id"]) for event in extraction["extracted_events"]]
                saved=client.post(f"/api/projects/{project['id']}/save",json=dict(
                    project_id=project["id"],factors=EXPECTED_FACTORS,weights=WEIGHTS,events=events,
                    factor_insights=extraction.get("factor_insights",{})))
                saved.raise_for_status()
                check("Diary original source retained through save",[event.get("source_file_id") for event in saved.json()["events"]],
                      [extraction["source_file_id"]]*len(events))
                browser_audit({"id":project["company_id"]},project["name"])
                report["passed"]=all(row["passed"] for row in report["checks"])
                save()
                return

            def request(method, path, **kwargs):
                response=client.request(method,path,**kwargs)
                if response.is_error:
                    raise RuntimeError(f"{method} {path}: {response.status_code} {response.text[:1000]}")
                return response.json()

            if reused_report:
                project=request("GET","/api/projects/"+str(reused_report["project_id"]))
                company={"id":project["company_id"]}
                project_name=project["name"]
            else:
                company=request("POST","/api/companies",json={"name":"KARMA faculty validation"})
                project_name="Riverbend Bypass Package A Â· audit "+output.name
                project=request("POST","/api/projects",json={"company_id":company["id"],"name":project_name})
            project_id=project["id"]
            base=f"/api/projects/{project_id}/workspace"
            report["project_id"]=project_id

            def state():
                return request("GET",base)
            if reused_report and state()["activities"]:
                raise RuntimeError("Reuse is supported for extraction runs that stopped before baseline approval.")

            def command(action,payload,actor="Controlled demo reviewer"):
                return request("POST",base+"/commands",json=dict(
                    revision=state()["revision"],action=action,payload=payload,actor=actor))

            def upload(path):
                return request("POST",base+"/files",files={"file":(path.name,path.read_bytes())})

            def extract(filename,purpose):
                file=upload(folder/filename)
                job=request("POST",base+"/jobs",json=dict(file_id=file["id"],purpose=purpose,method="hybrid"))
                for _ in range(240):
                    current=next(j for j in request("GET",base+"/jobs") if j["id"]==job["id"])
                    if current["status"] in ("completed","failed"):
                        report["jobs"][filename]=current
                        save()
                        if current["status"]=="failed":
                            raise RuntimeError(filename+": "+current["error"])
                        print("Extracted",filename,flush=True)
                        return current
                    time.sleep(1)
                raise RuntimeError("Extraction timed out: "+filename)

            schedule=extract("03_Approved_Base_Schedule.pdf","schedule")
            contract=extract("04_Fictional_Project_Contract.pdf","contract")
            dpr=extract("05_Detailed_Project_Report.pdf","dpr")
            vendors=extract("06_Vendor_Progress_Tracker.pdf","vendors")
            evidence=extract("07_Site_Evidence_Log.pdf","site")
            activities=copy.deepcopy(schedule["result"]["activities"])
            by_code={a["code"]:a for a in activities}
            check("Schedule activity count",len(activities),5)
            for code,(start_date,finish_date,dependencies) in DATES.items():
                item=by_code.get(code,{})
                check(code+" start",item.get("planned_start"),start_date)
                check(code+" finish",item.get("planned_finish"),finish_date)
                check(code+" dependencies",item.get("dependencies"),dependencies)
            check("A030 milestone identity",by_code.get("A030",{}).get("milestone_code"),"M1")
            for code,quantity in QUANTITIES.items():
                scope=next((x for x in dpr["result"].get("scope_items",[]) if x["code"]==code),{})
                check(code+" DPR quantity",scope.get("quantity"),quantity)
                if code in by_code and scope:
                    by_code[code].update(quantity=scope["quantity"],unit=scope["unit"],location=scope["location"],
                                         scope_sources=[scope["source"]])
            clauses=contract["result"]["clauses"]
            clauses_by_code={c.get("clause_code","").replace("Clause","").strip():c for c in clauses}
            for code in ("4.1","4.2","4.3","5.1","6.1","6.2","7.1"):
                check("Clause "+code+" retained",code in clauses_by_code,True)
            notice=clauses_by_code.get("4.2",{})
            ld=clauses_by_code.get("4.3",{})
            for field,expected in dict(activity_code="A030",deadline="2027-01-15",notice_days=3,calendar_basis="calendar_days").items():
                check("Notice "+field,notice.get(field),expected)
            for field,expected in dict(activity_code="A030",deadline="2027-01-15",daily_rate=50000,cap=500000,calendar_basis="calendar_days").items():
                check("LD "+field,ld.get(field),expected)
            check("PBG face value",clauses_by_code.get("6.1",{}).get("face_value"),2000000)
            check("PBG expiry",clauses_by_code.get("6.1",{}).get("deadline"),"2027-03-31")
            check("ABG face value",clauses_by_code.get("6.2",{}).get("face_value"),1000000)
            check("ABG contingent date",clauses_by_code.get("6.2",{}).get("deadline"),None)
            check("Defects months",clauses_by_code.get("7.1",{}).get("duration_months"),12)
            check("Defects contingent date",clauses_by_code.get("7.1",{}).get("deadline"),None)
            if any(not row["passed"] for row in report["checks"]):
                raise RuntimeError("Raw extraction mismatches require correction before baseline approval.")
            command("status_date",{"date":"2027-01-18","note":"Faculty pack cut-off from the independent runbook."})
            command("baseline",dict(name="B01 Â· reviewed faculty pack",kind="original",activities=activities,
                clauses=clauses,note="Controlled fictional pack. Extracted fields checked against its answer key."))
            for vendor in vendors["result"].get("vendor_records",[]):
                command("vendor",vendor)
            current=state()
            approved_vendors={v.get("code"):v["id"] for v in current["vendors"]}
            for code in ("V01","V02","V03"):
                check(code+" retained",code in approved_vendors,True)
            for assignment in vendors["result"].get("assignments",[]):
                if assignment["vendor_code"] not in approved_vendors:
                    continue
                activity=next(a for a in current["activities"] if a["code"]==assignment["activity_code"])
                command("assign",dict(activity_id=activity["id"],vendor_id=approved_vendors[assignment["vendor_code"]],source=assignment["source"]))
            records=evidence["result"].get("progress_records",[])
            for code,percent,quantity,work_date in (
                ("A010",100,1,"2027-01-05"),("A020",100,4,"2027-01-10"),("A030",50,4,"2027-01-18")):
                record=next((r for r in records if r["activity_code"]==code),{})
                check(code+" extracted progress",record.get("progress"),percent)
                check(code+" evidence date",record.get("work_date"),work_date)
                # The log gives explicit completion or counts for these three activities.
                check(code+" evidence quantity",record.get("quantity"),quantity)
                if not record or record.get("progress") is None or not record.get("work_date"):
                    raise RuntimeError("Missing source progress record")
                activity=next(a for a in state()["activities"] if a["code"]==code)
                current=command("site_update",dict(activity_id=activity["id"],work_date=record["work_date"],
                    progress=record["progress"],quantity=record.get("quantity"),note=record["reported_status"],
                    file_ids=[evidence["file_id"]],source_reference=record["source"]),"Controlled demo site engineer")
                submission=current["updates"][-1]
                command("review",dict(update_id=submission["id"],decision="accept",
                    note="Controlled validation of the fictional source record; responsibility remains under review.",
                    attachments=[dict(file_id=evidence["file_id"],decision="accept",note="Source excerpt checked against retained PDF.")]))
            current=state()
            mapped={a["code"]:a for a in current["activities"]}
            for code,vendor_code in (("A010","V01"),("A020","V02"),("A030","V03"),("A050","V02")):
                check(code+" assigned vendor",mapped[code]["vendor_id"],approved_vendors.get(vendor_code))
            check("A010 completed",mapped["A010"]["status"],"Completed")
            check("A020 completed",mapped["A020"]["status"],"Completed")
            check("A030 confirmed incomplete",mapped["A030"]["status"],"Confirmed delay")
            check("A030 verified percent",mapped["A030"]["progress"],50)
            check("A040 upcoming",mapped["A040"]["status"].startswith("Upcoming"),True)
            check("A040 blocked",mapped["A040"]["blocked_by"],["A030"])
            check("A040 unassigned",mapped["A040"]["vendor_id"],None)
            check("A050 upcoming",mapped["A050"]["status"].startswith("Upcoming"),True)
            notice_record=next(c for c in current["clauses"] if c.get("clause_code")=="4.2")
            ld_record=next(c for c in current["clauses"] if c.get("clause_code")=="4.3")
            notice_claim=next(c for c in current["claims"] if c["clause_id"]==notice_record["id"])
            ld_claim=next(c for c in current["claims"] if c["clause_id"]==ld_record["id"])
            check("Notice due",notice_claim["notice_due"],"2027-01-18")
            check("LD qualifying days",ld_claim["deviation_days"],3)
            check("LD indicative amount",ld_claim["indicative_amount"],150000)
            ids=[c["id"] for c in current["claims"]]
            for _ in range(5):
                check("Repeated read keeps claim IDs",[c["id"] for c in state()["claims"]],ids)
            for filename,method in (("01_Daily_Site_Report.pdf","hybrid"),("01_Daily_Site_Report.pdf","direct"),
                                    ("02_Scanned_Site_Report.pdf","hybrid"),("02_Scanned_Site_Report.pdf","direct"),
                                    ("01A_Daily_Site_Report_Text.txt","hybrid")):
                result=request("POST","/api/document/process",files={"file":(filename,(folder/filename).read_bytes())},
                               data={"method":method,"project_id":str(project_id)})
                report.setdefault("risk_extractions",[]).append(dict(file=filename,method=method,response=result))
                check(filename+" retained original",bool(result.get("source_file_id")),True)
                for key,value in EXPECTED_FACTORS.items():
                    check(filename+" "+method+" "+key,result.get("inferred_factors",{}).get(key),value)
                if filename.endswith(".pdf"):
                    occurrences=result.get("extracted_events",[])
                    check(filename+" "+method+" explicit event count",len(occurrences),2)
                    check(filename+" "+method+" A030 completion observation retained",
                          any("A030" in event["description"] and "incomplete" in event["description"].lower() for event in occurrences),True)
                    for category,expected_date in (("Weather","2027-01-17"),("Material","2027-01-18")):
                        event=next((e for e in occurrences if e["category"]==category),{})
                        parsed=None
                        for pattern in ("%d %B %Y","%d %b %Y","%Y-%m-%d"):
                            try:
                                parsed=datetime.strptime(event.get("date",""),pattern).date().isoformat()
                                break
                            except ValueError:
                                pass
                        check(filename+" "+method+" "+category+" occurrence",parsed,expected_date)
                print("Checked risk factors",filename,method,flush=True)
            score=request("POST","/api/project/compute",json=dict(factors=EXPECTED_FACTORS,weights=WEIGHTS,use_ai_weights=False))
            check("Baseline PRI",score["pri"],62)
            scenario=request("POST","/api/project/compute",json=dict(
                factors=dict(EXPECTED_FACTORS,material_delay_days=6,rfis_pending=4,vendor_payment_pending=False),
                weights=WEIGHTS,use_ai_weights=False))
            check("Risk What-If PRI",scenario["pri"],34)
            request("POST",f"/api/projects/{project_id}/save",json=dict(project_id=project_id,
                factors=EXPECTED_FACTORS,weights=WEIGHTS,weights_source="default",
                factor_insights=report["risk_extractions"][0]["response"]["factor_insights"],
                events=report["risk_extractions"][0]["response"]["extracted_events"]))
            before=[(a["id"],a["current_finish"]) for a in state()["activities"]]
            command("scenario",dict(name="Bearing recovery option",activity_id=mapped["A030"]["id"],
                forecast_finish="2027-01-20",note="Controlled comparison; approved baseline remains in force."))
            check("Scenario isolation",[(a["id"],a["current_finish"]) for a in state()["activities"]],before)
            export=client.get(base+"/claims/"+ld_claim["id"]+"/export")
            export.raise_for_status()
            (output/"claim-review.zip").write_bytes(export.content)
            with ZipFile(BytesIO(export.content)) as archive:
                pack=json.loads(archive.read("review.json"))
                check("Export amount",pack["claim"]["indicative_amount"],150000)
                check("Export clause",pack["clause"]["clause_code"],"4.3")
                check("Export review count",len(pack["reviews"]),1)
                check("Export includes schedule, DPR, contract and proof",len(pack["evidence_register"]),4)
            stale=client.post(base+"/commands",json=dict(revision=0,action="reporting",actor="Test",payload={"days":1}))
            check("Stale write rejected",stale.status_code,409)
            bad=copy.deepcopy(ld_record)
            for key in ("id","revision","reviewed","reviewer","approved_at","history"):
                bad.pop(key,None)
            bad["source"]["excerpt"]="A clause that is absent from the source."
            invalid=client.post(base+"/commands",json=dict(revision=state()["revision"],action="clause",actor="Test",payload=bad))
            check("Unsupported citation rejected",invalid.status_code,422)
            report["state"]=state()
            report["passed"]=all(c["passed"] for c in report["checks"])
            save()
            print("Data audit", "PASS" if report["passed"] else "FAILED", len(report["checks"]),"checks",flush=True)
            if not report["passed"]:
                raise RuntimeError("Some data checks failed. Review report.json.")
            browser_audit(company,project_name)
    except Exception as exc:
        report["error"]=str(exc)
        report["passed"]=False
        save()
        raise
    finally:
        for process in reversed(processes):
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
        for handle in handles:
            handle.close()
        print("Audit artifacts",output,flush=True)


if __name__=="__main__":
    main()
