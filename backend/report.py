"""Build a standalone, printable evaluation report without document contents."""
from html import escape


def render(report):
    def pct(value):
        return "Unscored" if value is None else f"{value:.1%}"

    def table(scope):
        rows = []
        for method, item in report[scope].items():
            counts = item["counts"]
            rows.append(f"""<tr><td>{escape(method.title())}</td>
              <td>{item['completed']} / {item['documents']}</td>
              <td>{item['reviewed_fields']}</td>
              <td>{pct(item['field_accuracy'])}</td>
              <td>{pct(item['present_value_accuracy'])}</td>
              <td>{counts['missing']}</td><td>{counts['incorrect']}</td>
              <td>{counts['unsupported']}</td></tr>""")
        return """<table><thead><tr><th>Method</th><th>Completed</th><th>Reviewed fields</th>
        <th>All fields</th><th>Stated values</th><th>Missing</th><th>Wrong</th>
        <th>Unsupported</th></tr></thead><tbody>""" + "".join(rows) + "</tbody></table>"

    documents = []
    for pair in report["documents"]:
        blocks = []
        for name in ("hybrid", "direct"):
            entry = pair[name]
            if "error" in entry:
                blocks.append(f"<p>{name.title()} failed. {escape(entry['error'])}</p>")
                continue
            source = escape(f"{entry['provider']} / {entry['model']}")
            fields = "".join(
                f"<tr><td>{escape(k)}</td><td>{v['expected']}</td>"
                f"<td>{v['observed']}</td><td>{escape(v['outcome'])}</td></tr>"
                for k, v in entry["fields"].items())
            blocks.append(f"""<h3>{name.title()} · {source}</h3>
              <table><tr><th>Field</th><th>Reviewed</th><th>Extracted</th><th>Result</th></tr>
              {fields}</table>""")
        documents.append(f"""<details><summary>{escape(pair['file'])} · {pair['reviewed_fields']} labels</summary>
           <small>{escape(pair['sha256'])}</small>{''.join(blocks)}</details>""")

    return f"""<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>KARMA extraction comparison</title>
    <style>
    body{{margin:4% auto;width:92%;max-width:1020px;font:16px/1.5 system-ui;color:#182635}}
    header{{border-top:5px solid #961b32;padding-top:1em;color:#961b32}}
    h1,h2{{letter-spacing:-.035em;line-height:1.1}} h2{{margin-top:1.6em}}
    table{{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}}
    th,td{{padding:10px;text-align:left;border-bottom:1px solid #d3dce0}}th{{background:#eef3f6}}
    details{{padding:12px 0;border-bottom:1px solid #d3dce0}}summary{{cursor:pointer}}
    section{{overflow:auto}}small{{overflow-wrap:anywhere}}@media print{{table{{break-inside:avoid}}}}
    </style><header>KARMA &nbsp; / &nbsp; {escape(report['created_at'][:10])}</header>
    <h1>Document extraction comparison</h1>
    <p>{len(documents)} input documents. Accuracy covers the seven dashboard factors only.
    Use representative, independently reviewed documents before drawing operational conclusions.</p>
    <h2>All attempts</h2><section>{table('results')}</section>
    <p>Failed requests reduce completion and are excluded from accuracy. A returned value without
    evidence counts as unsupported when a reviewer marked the field absent.</p>
    <h2>Documents completed by both methods</h2><section>{table('paired')}</section>
    <p>All fields includes correctly omitted values. Stated values measures exact matches only
    where reviewers supplied a value. Missing answers count as misses. Unreviewed fields are excluded.</p>
    <h2>Review by document</h2>{''.join(documents)}</html>"""
