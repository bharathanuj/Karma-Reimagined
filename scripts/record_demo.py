"""Record exact requests from a private JSON manifest using live providers."""
import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    os.environ.update(DEMO_MODE="false", CACHE_ENABLED="false", RECORD_DEMO="true")
    from fastapi.testclient import TestClient
    from main import app

    routes = {"project/compute", "simulation/analyse", "timeline/foreaction",
              "factors/infer", "document/analyse", "document/process"}
    requests = json.loads(args.manifest.read_text(encoding="utf8"))
    if not requests:
        raise SystemExit("Empty manifest")
    with TestClient(app) as client:
        for request in requests:
            route = request["route"]
            if route not in routes:
                raise SystemExit("Unknown demo route")
            if route == "document/process":
                path = args.manifest.parent / request["file"]
                with path.open("rb") as stream:
                    response = client.post("/api/" + route, files={"file": (path.name, stream)},
                                           data={"method":request.get("method", "hybrid")})
            else:
                response = client.post("/api/" + route, json=request["body"])
            if response.status_code != 200 or response.headers.get("X-Weights-Source") == "default":
                raise SystemExit(f"{route} failed. Check inputs and provider access.")
            print(route, "OK")


if __name__ == "__main__":
    run()
