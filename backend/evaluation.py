"""Paired evaluation of the seven dashboard factors against independent labels."""
from datetime import datetime, timezone
from hashlib import sha256

from fastapi import HTTPException
from schemas import BOUNDS, validate_value
import documents
import llm_gateway


def compare(expected, actual):
    counts = dict(correct=0, missing=0, incorrect=0, unsupported=0, absent=0)
    fields = {}
    for name, value in expected.items():
        if name not in BOUNDS:
            raise ValueError(f"Unknown field {name}")
        if value is not None:
            validate_value(name, value)
        if name not in actual:
            outcome = "absent" if value is None else "missing"
        elif value is None:
            outcome = "unsupported"
        elif value == actual[name] and type(value) is type(actual[name]):
            outcome = "correct"
        else:
            outcome = "incorrect"
        counts[outcome] += 1
        fields[name] = dict(expected=value, observed=actual.get(name), outcome=outcome)
    return dict(counts=counts, fields=fields)


def summarize(rows):
    complete = [r for r in rows if "counts" in r]
    reviewed = sum(len(r["fields"]) for r in complete)
    counts = {k:sum(r["counts"][k] for r in complete)
              for k in ("correct","missing","incorrect","unsupported","absent")}
    exact = counts["correct"] + counts["absent"]
    positives = counts["correct"] + counts["missing"] + counts["incorrect"]
    return dict(documents=len(rows), completed=len(complete), failed=len(rows)-len(complete),
                reviewed_fields=reviewed, counts=counts,
                field_accuracy=exact/reviewed if reviewed else None,
                present_value_accuracy=counts["correct"]/positives if positives else None)


def evaluate(cases):
    methods = ("hybrid", "direct")
    rows = []
    seen = set()
    for path, labels in cases:
        data = path.read_bytes()
        digest = sha256(data).hexdigest()
        if digest in seen:
            raise ValueError("Duplicate document in benchmark")
        seen.add(digest)
        compare(labels, {})  # validate labels before sending this document
        pair = dict(file=path.name, sha256=digest, reviewed_fields=len(labels))
        for method in methods:
            try:
                result = documents.process(path.name, data, method)
                role = llm_gateway._status()["active_provider"]
                models = {p:m for p,_,_,m in llm_gateway._providers()}
                pair[method] = dict(provider=role, model=models.get(role),
                                    **compare(labels, result["inferred_factors"]))
            except HTTPException as exc:
                pair[method] = dict(error=exc.detail, status=exc.status_code)
        rows.append(pair)
    paired = [r for r in rows if all("counts" in r[m] for m in methods)]
    return dict(created_at=datetime.now(timezone.utc).isoformat(),
                scope="Exact field matches on reviewed dashboard factors only",
                results={m:summarize([r[m] for r in rows]) for m in methods},
                paired={m:summarize([r[m] for r in paired]) for m in methods},
                documents=rows)
