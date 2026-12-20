import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


def main():
    parser = argparse.ArgumentParser(description="Compare live extraction with reviewed labels")
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    os.environ.update(CACHE_ENABLED="false", RECORD_DEMO="false")
    from evaluation import evaluate
    from report import render
    from llm_gateway import _enabled, _providers
    if _enabled("DEMO_MODE"):
        parser.error("Disable DEMO_MODE for a live evaluation")
    if not list(_providers()):
        parser.error("Configure a live provider in backend/.env before running the benchmark")
    cases = json.loads(args.manifest.read_text(encoding="utf8"))
    if not cases:
        parser.error("Supply at least one document")
    report = evaluate([(args.manifest.parent / c["file"], c.get("expected", {})) for c in cases])
    target = args.manifest.with_suffix(".results.json")
    target.write_text(json.dumps(report, indent=2), encoding="utf8")
    target.with_suffix(".html").write_text(render(report), encoding="utf8")
    print(json.dumps(report["results"], indent=2))
    print("Paired results and field details saved to", target)


if __name__ == "__main__":
    main()
