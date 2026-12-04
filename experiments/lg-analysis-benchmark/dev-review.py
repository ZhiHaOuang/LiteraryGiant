"""Summarize one complete dev run and create anonymous review material."""
import argparse
import hashlib
import json
import random
import statistics
from pathlib import Path

def read(path):
    return json.loads(path.read_text())

def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def write_lines(path, records):
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), encoding="utf-8")

def resources(results):
    sent = [step for result in results for step in result["streams"] if step["sent"]]
    usage = [step["usage"] for step in sent if step.get("usage")]
    outputs = sum(bool(r.get("artifact")) for r in results)
    repaired = [r for r in results if len(r["attempts"]) == 3]
    known = lambda key: [u[key] for u in usage if isinstance(u.get(key), int)]
    complete_cache = [u for u in usage if all(isinstance(u.get(k), int) for k in ("inputTokens", "cacheReadTokens", "cacheWriteTokens"))]
    read_tokens = sum(u["cacheReadTokens"] for u in complete_cache)
    cache_denominator = sum(u["inputTokens"] + u["cacheReadTokens"] + u["cacheWriteTokens"] for u in complete_cache)
    return {
        "cells": len(results), "delivered": outputs, "firstSubmit": sum(
            bool(r.get("artifact")) and not any(e["name"] == "lg_analysis_submit" and e["error"] for e in r["events"])
            for r in results),
        "cellsWithRepair": len(repaired), "repairedDeliveries": sum(bool(r.get("artifact")) for r in repaired),
        "requests": len(sent), "receipts": len(usage), "cacheReceipts": len(complete_cache),
        "knownUsage": {k: {"sum": sum(known(k)), "n": len(known(k))} for k in
                       ("inputTokens", "cacheReadTokens", "cacheWriteTokens", "outputTokens", "totalTokens")},
        "cacheReadFraction": read_tokens / cache_denominator if cache_denominator else None,
        "medianCellMs": round(statistics.median(r["elapsedMs"] for r in results)),
        "totalCellMs": sum(r["elapsedMs"] for r in results),
        "requestsPerDelivered": len(sent) / outputs if outputs else None,
    }

def candidate_text(artifact):
    if not artifact:
        return "该份任务未交付。"
    lines = [artifact["summary"]]
    for f in artifact["findings"]:
        lines.extend(["", f"- {f['claim']}"])
        for e in f["evidence"]:
            lines.append(f"  - 第 {e['chapter']} 章第 {e['paragraph']} 段　{e['quote']}")
    if artifact["unknowns"]:
        lines.extend(["", "仍待确定：" + "／".join(artifact["unknowns"])])
    return "\n".join(lines)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for argument in ("packets", "run", "out"):
        parser.add_argument(argument, type=Path)
    args = parser.parse_args()
    data = (args.packets / "dev.inputs.jsonl").read_bytes()
    assert hashlib.sha256(data).hexdigest() == read(args.run / "run.json")["inputs"]
    cases = [json.loads(row) for row in data.splitlines()]
    groups = {arm: [read(args.run / (c["id"] + "-" + arm) / "result.json") for c in cases] for arm in ("A", "B")}
    products = args.out
    products.mkdir(parents=True, exist_ok=False)
    review = products / "review"
    review.mkdir()
    choices = list("ABABABABA")
    random.SystemRandom().shuffle(choices)
    side_map = {}
    cover = ["# 作者评阅", "", "请逐题阅读指定正文和两份候选，记录选择、最值得保留的一条反馈，以及需要删改的地方。留空表示尚未评阅。", "",
             "| 任务 | 选择（甲／乙／相当／均不采用） | 理由 |", "| --- | --- | --- |"]
    for i, (case, a, b) in enumerate(zip(cases, groups["A"], groups["B"]), 1):
        assert a["id"] == b["id"] == case["id"]
        for r in (a, b):
            assert len(r["attempts"]) == sum(step["sent"] for step in r["streams"]) <= 3
        if a.get("artifact") and b.get("artifact"):
            assert a["publicSourceHash"] == b["publicSourceHash"]
            for k in ("userHash", "toolsHash"):
                assert a["streams"][0][k] == b["streams"][0][k]
        sources = []
        for fact in case.get("facts", []):
            sources.append(f"{fact['title']}　{fact['content']}")
        for ch in case["chapters"]:
            sources.extend(["", f"## 第 {ch['number']} 章", ""])
            sources.extend(f"{n}. {text}\n" for n, text in enumerate(ch["paragraphs"], 1))
        (review / f"{i:02d}-source.md").write_text("\n".join(sources) + "\n", encoding="utf-8")
        first, second = (a, b) if choices[i-1] == "A" else (b, a)
        side_map[str(i)] = {"甲": first["arm"], "乙": second["arm"], "case": case["id"]}
        lines = [f"# 任务 {i}", "", case["task"], "", f"[查看编号正文与设定]({i:02d}-source.md)", "",
                 "## 候选甲", "", candidate_text(first.get("artifact")), "",
                 "## 候选乙", "", candidate_text(second.get("artifact")), ""]
        (review / f"{i:02d}.md").write_text("\n".join(lines), encoding="utf-8")
        cover.append(f"| [{i:02d}]({i:02d}.md) | | |")
    (review / "README.md").write_text("\n".join(cover) + "\n", encoding="utf-8")
    save(products / "blind-map.json", side_map)
    metrics = {}
    for arm, results in groups.items():
        write_lines(products / (arm + ".jsonl"), ({"id": r["id"], "artifact": r["artifact"]}
                                                   for r in results if r.get("artifact")))
        metrics[arm] = {"all": resources(results), "byFamily": {family: resources([r for r in results if r["family"] == family])
                                                               for family in ("style", "narrative", "clue")}}
    save(products / "usage.json", metrics)

if __name__ == "__main__":
    main()
