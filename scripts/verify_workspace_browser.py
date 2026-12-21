"""Exercise the real React UI against an isolated in-memory FastAPI database."""
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


def main():
    from playwright.sync_api import sync_playwright, expect
    from test_workspace import WorkflowTests
    from pri import DEFAULT_WEIGHTS
    fixture = WorkflowTests()
    fixture.setUp()
    folder = Path(__file__).resolve().parents[1] / "private" / "architecture-validation"
    folder.mkdir(parents=True, exist_ok=True)
    try:
        response = fixture.client.post(f"/api/projects/{fixture.project_id}/save", json={
            "project_id":fixture.project_id, "factors":{}, "weights":DEFAULT_WEIGHTS,
        })
        assert response.status_code == 200, response.text
        errors = []
        with sync_playwright() as driver:
            browser = driver.chromium.launch(channel="msedge", headless=True)
            page = browser.new_page(viewport={"width":1440, "height":1000})
            page.add_init_script("sessionStorage.setItem('karma-actor', 'Browser reviewer')")
            page.on("pageerror", lambda error: errors.append(str(error)))

            def backend(route):
                request = route.request
                url = urlsplit(request.url)
                result = fixture.client.request(
                    request.method, url.path + ("?"+url.query if url.query else ""),
                    content=request.post_data_buffer,
                    headers={k:v for k,v in request.headers.items() if k.lower() not in ("host", "content-length")},
                )
                route.fulfill(status=result.status_code, body=result.content,
                              headers={k:v for k,v in result.headers.items() if k.lower() not in ("content-length","content-encoding")})

            page.route("**/api/**", backend)
            page.goto("http://localhost:5173", wait_until="networkidle")
            expect(page.locator(".nav-tabs button")).to_have_count(1)
            page.get_by_title("Toggle sidebar").click()
            page.locator("aside select").select_option(label="Controlled company (1)")
            page.get_by_role("button", name="Load", exact=True).click()
            expect(page.get_by_role("heading", name="Approve the project baseline")).to_be_visible()
            expect(page.locator(".nav-tabs button")).to_have_count(1)
            expect(page.get_by_role("button", name="Publish reviewed baseline")).to_be_disabled()
            fixture.baseline()
            expect(page.locator("nav").get_by_role("button", name="Dashboard", exact=True)).to_be_visible(timeout=12000)
            page.locator("nav").get_by_role("button", name="Dashboard", exact=True).click()
            expect(page.get_by_text("Verified completion", exact=True)).to_be_visible()
            page.locator(".schedule-row").first.click()
            expect(page.get_by_role("heading", name="Activity Tracker")).to_be_visible()
            expect(page.get_by_role("heading", name="A · Bridge", exact=True)).to_be_visible()
            expect(page.get_by_text("Overdue, evidence missing", exact=True)).to_be_visible()
            page.get_by_role("button", name="Vendors", exact=True).click()
            page.get_by_label("Vendor or subcontractor name").fill("Browser vendor")
            page.get_by_role("button", name="Add vendor", exact=True).click()
            page.get_by_label("Activity", exact=True).select_option(label="A · Bridge")
            page.get_by_label("Vendor", exact=True).select_option(label="Browser vendor")
            page.get_by_role("button", name="Record assignment", exact=True).click()
            expect(page.get_by_text("A · Bridge · 0% · Overdue, evidence missing", exact=True)).to_be_visible()
            page.get_by_role("button", name="Site Updates", exact=True).click()
            page.get_by_label("Person recording this action").fill("Browser engineer")
            page.get_by_label("Activity", exact=True).select_option(label="A · Bridge")
            from datetime import date
            page.get_by_label("Work date", exact=True).fill(date.today().isoformat())
            page.get_by_label("Reported cumulative completion %", exact=True).fill("50")
            page.get_by_label("Site report", exact=True).fill("Controlled browser proof")
            page.get_by_label("Proof files", exact=True).set_input_files({
                "name":"browser-proof.txt", "mimeType":"text/plain", "buffer":b"Controlled proof",
            })
            page.get_by_role("button", name="Submit evidence for review", exact=True).click()
            expect(page.get_by_role("heading", name="A · "+date.today().isoformat()+" · 50% reported")).to_be_visible()
            page.get_by_label("Person recording this action").fill("Browser reviewer")
            page.get_by_label("Submission decision").select_option("delay")
            page.get_by_label("Review rationale").fill("Reviewed controlled source")
            page.get_by_role("button", name="Record evidence review", exact=True).click()
            expect(page.get_by_text("Reviewed controlled source", exact=True)).to_be_visible()
            page.get_by_role("button", name="Dashboard", exact=True).click()
            expect(page.get_by_text("50%", exact=True).first).to_be_visible()
            page.screenshot(path=str(folder/"dashboard.png"), full_page=True)
            page.get_by_role("button", name="Setup", exact=True).click()
            expect(page.get_by_role("button", name="Publish reviewed baseline")).to_be_disabled()
            page.get_by_role("button", name="Dashboard", exact=True).click()
            expect(page.get_by_role("heading", name="Project risk assessment", exact=True)).to_be_visible()
            expect(page.get_by_text("Secondary risk factors and document analysis", exact=True)).to_have_count(0)
            slider = page.locator('input[type="range"]').first
            slider.fill("15")
            page.wait_for_timeout(1000)
            saved = fixture.client.get(f"/api/projects/{fixture.project_id}").json()
            assert saved["pri"] == 20, saved
            page.get_by_text("Link a risk factor to retained source evidence", exact=True).click()
            evidence = page.locator("details").filter(has=page.get_by_text("Link a risk factor to retained source evidence", exact=True))
            document = fixture.get()["documents"][0]
            evidence.get_by_label("Source document").select_option(document["id"])
            evidence.get_by_label("Exact supporting excerpt").fill(document["pages"][0]["original"])
            evidence.get_by_role("button", name="Link evidence to current factor value", exact=True).click()
            page.wait_for_timeout(1000)
            saved = fixture.client.get(f"/api/projects/{fixture.project_id}").json()
            assert saved["factor_insights"]["material_delay_days"]["source_reference"]["document_id"] == document["id"]
            page.get_by_role("button", name="Dashboard", exact=True).click()
            expect(page.get_by_test_id("pri-score")).to_have_text("20")
            page.get_by_role("button", name="What-If", exact=True).click()
            page.get_by_label("Person recording this action").fill("Browser reviewer")
            page.get_by_label("Scenario name").fill("Browser recovery")
            page.get_by_label("Activity", exact=True).select_option(label="A · Bridge")
            page.get_by_label("Scenario forecast finish").fill("2027-06-01")
            page.get_by_label("Recovery plan or vendor assumption").fill("Controlled revised forecast")
            page.get_by_role("button", name="Save separate scenario", exact=True).click()
            expect(page.get_by_role("heading", name="Browser recovery")).to_be_visible()
            page.get_by_role("button", name="Contracts & Claims", exact=True).click()
            expect(page.get_by_role("link", name="Download claim review pack")).to_be_visible()
            page.get_by_role("button", name="Architecture", exact=True).click()
            expect(page.get_by_role("button", name="Inspect Contracts silo")).to_be_visible()
            page.get_by_role("button", name="Hide Contracts", exact=True).click()
            expect(page.get_by_role("button", name="Inspect Contracts silo")).to_have_count(0)
            page.get_by_role("button", name="Show all four silos", exact=True).click()
            expect(page.locator(".silo-card")).to_have_count(4)
            page.get_by_role("button", name="SAP ERP", exact=True).click()
            expect(page.locator(".plugin-detail")).to_contain_text("SAP ERP")
            if errors:
                raise AssertionError(errors)
            (folder/"browser-results.json").write_text(json.dumps({
                "passed":True, "checks":["activity register", "vendor assignment", "site evidence",
                "review", "dashboard", "manual PRI", "factor evidence", "separate scenario", "claim export"],
                "runtime_errors":errors,
            }, indent=2))
            print("Browser workflow PASS", flush=True)
            browser.close()
    finally:
        fixture.doCleanups()


if __name__ == "__main__":
    main()
