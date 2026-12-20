"""Controlled cloud extraction checks. Writes results under ignored private/."""
import argparse
import json
import os
import sys
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Send controlled source samples to configured cloud AI")
    args = parser.parse_args()
    if not args.live:
        parser.error("Use --live to run this controlled cloud check")
    os.environ.update(CACHE_ENABLED="false", DEMO_MODE="false", LLM_CLOUD_ONLY="true")
    from docx import Document
    from workspace import DraftExtraction, extract_pages
    from llm_gateway import _providers, generate
    if not list(_providers()):
        parser.error("Configure a cloud API key first")
    folder = Path(__file__).resolve().parents[1] / "private" / "architecture-validation"
    folder.mkdir(parents=True, exist_ok=True)
    samples = {
        "English": "Bridge foundation activity ACT-01 starts 2027-01-01 and finishes 2027-01-15.",
        "Hindi": "पुल की नींव का कार्य ACT-01 दिनांक 2027-01-01 को शुरू होगा और 2027-01-15 को पूरा होगा।",
        "Marathi": "पुलाच्या पायाचे काम ACT-01 दिनांक 2027-01-01 रोजी सुरू होईल आणि 2027-01-15 रोजी पूर्ण होईल.",
    }
    results = []
    for language, text in samples.items():
        doc = Document()
        doc.add_paragraph(text)
        table = doc.add_table(rows=1, cols=2)
        table.cell(0, 0).text = "ACT-01"
        table.cell(0, 1).text = "2027-01-15"
        stream = BytesIO()
        doc.save(stream)
        filename = "controlled-"+language.lower()+".docx"
        (folder / filename).write_bytes(stream.getvalue())
        entry = {"language": language, "source": filename, "controlled_sample": True}
        try:
            pages = extract_pages(SimpleNamespace(filename=filename, content=stream.getvalue()), "hybrid")
            result = generate("baseline_schedule", [{"role":"user", "content":
                "Extract the explicitly dated activity ACT-01 from this controlled source. "
                "Return source document_id=controlled, page=1, excerpt verbatim. No clauses or vendors. "
                "Use only dates explicitly found in the source. Source:\n"+pages[0]["original"]}], DraftExtraction)
            entry.update(pages=pages, extraction=result,
                         original_preserved=pages[0]["original"] == text,
                         table_preserved="ACT-01 | 2027-01-15" in pages[1]["original"])
            entry["passed"] = bool(entry["original_preserved"] and entry["table_preserved"] and
                pages[0]["english"].strip() and any(
                    a["code"] == "ACT-01" and a["planned_start"] == "2027-01-01" and a["planned_finish"] == "2027-01-15"
                    and a["source"]["excerpt"] in text for a in result["activities"]))
        except Exception as exc:
            entry.update(passed=False, error=str(getattr(exc, "detail", type(exc).__name__)))
        results.append(entry)
        print(language, "PASS" if entry["passed"] else "FAILED", flush=True)
        (folder / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf8")
    from PIL import Image, ImageDraw, ImageFont
    image = Image.new("RGB", (1500, 700), "white")
    ImageDraw.Draw(image).multiline_text((50, 60),
        "CONTROLLED SCHEDULE SAMPLE\nActivity ACT-01: Bridge foundation\n"
        "Planned start: 2027-01-01\nPlanned finish: 2027-01-15",
        font=ImageFont.truetype("arial.ttf", 36), fill="black", spacing=25)
    pdf = BytesIO()
    image.save(pdf, format="PDF")
    (folder / "controlled-direct.pdf").write_bytes(pdf.getvalue())
    entry = {"language":"English", "method":"direct", "source":"controlled-direct.pdf", "controlled_sample":True}
    try:
        pages = extract_pages(SimpleNamespace(filename="controlled-direct.pdf", content=pdf.getvalue()), "direct")
        result = generate("baseline_schedule", [{"role":"user", "content":
            "Extract explicitly dated activities from this source. document_id=controlled, page=1. "
            "Use verbatim source excerpts. No clauses or vendors. Source:\n"+pages[0]["original"]}], DraftExtraction)
        entry.update(pages=pages, extraction=result, passed=any(
            a["code"] == "ACT-01" and a["planned_start"] == "2027-01-01" and a["planned_finish"] == "2027-01-15"
            for a in result["activities"]))
    except Exception as exc:
        entry.update(passed=False, error=str(getattr(exc, "detail", type(exc).__name__)))
    results.append(entry)
    print("Direct PDF", "PASS" if entry["passed"] else "FAILED", flush=True)
    (folder / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf8")
    if not all(row["passed"] for row in results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
