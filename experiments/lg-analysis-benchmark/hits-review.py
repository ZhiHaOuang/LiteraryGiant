"""Evaluate a completed closed-retrieval experiment with the frozen scorer, without network access."""
import argparse
import hashlib
import json
import re
import runpy
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
FAMILIES = ("style", "narrative")
original = runpy.run_path(str(HERE / "dev-review.py"))
read, save = original["read"], original["save"]
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()


def group(packets, cases, source, arm, split, out, node):
    spec = read(source / "run.json")
    assert spec["inputs"] == digest(packets / f"{split}.inputs.jsonl")
    assert spec["mode"] == "live", "offline fixtures are not literary results"
    results = []
    checks = []
    for case in cases:
        path = source / (case["id"] + "-" + arm) / "result.json"
        result = read(path)
        assert (result["id"], result["arm"]) == (case["id"], arm)
        assert len(result["attempts"]) == sum(s["sent"] for s in result["streams"]) <= 3
        for n, receipt in enumerate(result["attempts"], 1):
            assert receipt == read(path.with_name(f"request-{n}.json")) and not receipt["mock"]
        if len(result["attempts"]) == 3:
            assert any(e["name"] == "lg_analysis_submit" and e["error"] for e in result["events"])
        if result.get("artifact"):
            assert result["state"] == "completed" and result["publicSourceHash"]
            assert any(s["sourceDelivered"] and s["sent"] for s in result["streams"])
        results.append(result)
        artifact = result.get("artifact") or {}
        summary = artifact.get("summary", "").strip()
        matches = re.match(r"^命中\s*(\d+)\s*处", summary)
        items = artifact.get("findings", [])
        zero = summary == "无命中"
        checks.append({"id": case["id"], "family": result["family"], "resultSha256": digest(path),
                       "zero": zero, "items": len(items), "countInPrefix": int(matches[1]) if matches else None,
                       "countFormat": (zero and len(items) == 1) or bool(matches and int(matches[1]) == len(items) > 0),
                       "firstCitations": [[f["evidence"][0]["chapter"], f["evidence"][0]["paragraph"]] for f in items]})
    pred = out / f"{arm}.jsonl"
    original["write_lines"](pred, ({"id": r["id"], "artifact": r["artifact"]} for r in results if r.get("artifact")))
    scoring = json.loads(subprocess.check_output([node, HERE / "score.mjs", packets, split, pred], text=True))
    assert sum(scoring["reports"][f]["cases"] for f in FAMILIES) == len(cases)
    return results, {"spec": spec, "predictionSha256": digest(pred),
                     "localization": {family: scoring["reports"][family] for family in FAMILIES},
                     "invalid": scoring["failures"], "cells": checks, "usage": original["resources"](results)}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("split", choices=["dev", "reserve"])
    for name in ("packets", "baseline", "treatment", "output"):
        p.add_argument(name, type=Path)
    p.add_argument("--node", default="node")
    args = p.parse_args()
    inputs = args.packets / f"{args.split}.inputs.jsonl"
    keys = args.packets / f"{args.split}.keys.jsonl"
    frozen = read(HERE / "freeze.json")["files"]
    for path in (inputs, keys):
        assert digest(path) == frozen[path.name]["sha256"]
    targets = {r["id"]: r for r in map(json.loads, keys.read_text().splitlines())}
    cases = [r for r in map(json.loads, inputs.read_text().splitlines()) if targets[r["id"]]["family"] in FAMILIES]
    args.output.mkdir(parents=True, exist_ok=False)
    report = {"split": args.split, "protocolSha256": digest(HERE / "hits-protocol.json"),
              "scorerSha256": digest(HERE / "score.mjs"), "arms": {}}
    groups = {}
    for arm, directory in (("A", args.baseline), ("C", args.treatment)):
        groups[arm], report["arms"][arm] = group(args.packets, cases, directory, arm, args.split, args.output, args.node)
    a_spec, c_spec = (report["arms"][arm]["spec"] for arm in ("A", "C"))
    assert a_spec["base"] == c_spec["base"] and a_spec["protocol"] == c_spec["protocol"]
    assert c_spec["policy"] == report["protocolSha256"]
    for a, c in zip(groups["A"], groups["C"]):
        assert a["id"] == c["id"] and a["family"] == c["family"]
        for field in ("userHash", "toolsHash"):
            assert a["streams"][0][field] == c["streams"][0][field]
        if args.split == "reserve" and a.get("artifact") and c.get("artifact"):
            assert a["publicSourceHash"] == c["publicSourceHash"]
    (args.output / "review.txt").write_text("\n\n".join(
        f"{n}. {a['id']}  {a['family']}\n" +
        "\n".join(f"{arm}\n" + original["candidate_text"](res.get("artifact")) for arm, res in (("A", a), ("C", c)))
        for n, (a, c) in enumerate(zip(groups["A"], groups["C"]), 1)), encoding="utf-8")
    save(args.output / "metrics.json", report)
    for arm, data in report["arms"].items():
        print(arm, data["localization"], "requests", data["usage"]["requests"])


if __name__ == "__main__":
    main()
