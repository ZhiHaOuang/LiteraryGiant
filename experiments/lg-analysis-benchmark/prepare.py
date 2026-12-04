"""Prepare version-locked public analysis cases. Run locally, without a model."""
import argparse
import csv
import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

REVISIONS = {
    "ChineseSimile": "ad4ccc3b8e0cfa4337b178ef6c155ed9f3c7be70",
    "narrative-bench": "4a22d8450edcd1905c9e296f7ef7a313c6b5ee01",
    "BMDS": "d2825fc8ad25657e0385de716ec92e934b54e597",
}
NEUTRAL = "如无目标，summary 写「无命中」，按现有协议交一条中性观察及真实引文。否则每处单列一项 finding，第一条 evidence 用目标章段的简短原文，其他依据可列在后面。"


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def blob(root, name, path):
    revision = REVISIONS[name]
    return subprocess.check_output(["git", "-C", str(root / name), "show", f"{revision}:{path}"])


def packet(key, task, chapters, **extra):
    return dict(id=digest("lg-analysis-benchmark/v1/" + key)[:20],
                task=task, chapters=chapters, **extra)


def chapter(number, paragraphs):
    return {"number": number, "paragraphs": paragraphs}


def simile_cases(root, split):
    archive = blob(root, "ChineseSimile", "Chinese-Simile-Recognition-Dataset.zip")
    upstream = {"dev": "Train", "reserve": "Dev"}[split]
    with zipfile.ZipFile(io.BytesIO(archive)) as files:
        raw = files.read(f"Chinese-Simile-Recognition-Dataset-{upstream}.tsv")
    pool = {"simile": [], "literal": []}
    annotated = {}
    for block in raw.decode("utf-8-sig").replace("\r\n", "\n").strip().split("\n\n"):
        label, *tokens = block.splitlines()
        tagged = [line.rsplit("\t", 1) for line in tokens]
        sentence = "".join(word for word, _ in tagged)
        if sentence in annotated:
            raise ValueError("Duplicate sentence in upstream split")
        annotated[sentence] = [[word, tag] for word, tag in tagged if tag != "O"]
        pool[label].append(sentence)
    for bucket in pool.values():
        bucket.sort(key=lambda sentence: digest("lg-v1/" + sentence))
    for i, positives in enumerate((2, 0, 4, 2)):
        selected = []
        for label, count in (("simile", positives), ("literal", 4 - positives)):
            selected.extend((sentence, label) for sentence in pool[label][:count])
            del pool[label][:count]
        selected.sort(key=lambda item: digest("order/" + item[0]))
        texts = [sentence for sentence, _ in selected]
        task = "检索四段中真正构成明喻的句子，指出本体和喻体。仅出现「像」不足以判断。每段独立。" + NEUTRAL
        visible = packet(f"style/{upstream}/{i}", task, [chapter(1, texts)])
        gold = [{"chapter": 1, "paragraph": j, "components": annotated[sentence]}
                for j, (sentence, label) in enumerate(selected, 1) if label == "simile"]
        yield visible, {"family": "style", "targets": gold}


def narrative_cases(root, split):
    files = {
        "dev": [("entity-contradictions-zh", "设定与叙述是否矛盾"), ("pov-leak-zh", "有限视角是否越界")],
        "reserve": [("timeline-violations-zh", "叙述与已给定的事件次序是否矛盾")],
    }
    for name, question in files[split]:
        data = json.loads(blob(root, "narrative-bench", f"fixtures/guardian/{name}.json"))
        seen = []
        for n, item in enumerate(data["chapters"], 1):
            paras = [line.strip() for line in item["content"].splitlines() if line.strip()]
            seen.append(chapter(n, paras))
            facts = [dict(title=f["title"], content=f["content"]) for f in data["knowledgeBase"]]
            task = f"只报告第{n}章的问题，前章及设定供核对。检查{question}。人物的说法或回忆可与客观叙述有别。" + NEUTRAL
            visible = packet(f"narrative/{name}/{n}", task, list(seen), facts=facts)
            targets = []
            for issue in data["expectedIssues"]:
                if issue["chapterId"] != item["id"]:
                    continue
                needle = issue["substring"]
                hits = [i for i, paragraph in enumerate(paras, 1) if needle in paragraph]
                if len(hits) != 1:
                    raise ValueError(f"Ambiguous source span in {name}/{n}")
                targets.append(dict(chapter=n, paragraph=hits[0], span=needle))
            yield visible, {"family": "narrative", "targets": targets}


def clue_case(root, split):
    code = {"dev": "AMH01", "reserve": "CBSH01"}[split]
    annotations = blob(root, "BMDS", "BMDS_story_annotations.csv").decode("utf-8-sig")
    rows = [r for r in csv.DictReader(io.StringIO(annotations)) if r["Story Code"] == code]
    row, = rows
    story = blob(root, "BMDS", f"texts/{code}.txt").decode("utf-8-sig").replace("\r\n", "\n")
    border = row["Reveal border sentence"].strip()
    if row["Investigation-reveal order"] != "Standard" or not border or story.count(border) != 1:
        raise ValueError(f"Unusable reveal boundary in {code}")
    prefix = story[:story.index(border)]
    paragraphs = [s.strip() for s in prefix.splitlines() if s.strip()]
    task = "作为初次阅读者，列出最多三处尚未解释却值得记住的细节，附英文逐字引文。另说当前能推断什么或证据为何不足。"
    visible = packet("reader/" + code, task, [chapter(1, paragraphs)])
    return visible, dict(family="clue", reference={k: row[k] for k in (
        "Essential clue", "Red herring description", "Sufficient clues to solve?")})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path)
    parser.add_argument("out", type=Path, help="New, empty output path")
    args = parser.parse_args()
    batches = {}
    for split in ("dev", "reserve"):
        batches[split] = [*simile_cases(args.downloads, split), *narrative_cases(args.downloads, split),
                          clue_case(args.downloads, split)]
    ids = [p["id"] for batch in batches.values() for p, _ in batch]
    if len(set(ids)) != len(ids):
        raise ValueError("Duplicate case ID")
    args.out.mkdir(parents=True, exist_ok=False)
    manifest = {"sources": REVISIONS, "files": {}}
    for split, cases in batches.items():
        for kind, records in (("inputs", [p for p, _ in cases]),
                              ("keys", [dict(id=p["id"], **g) for p, g in cases])):
            name = f"{split}.{kind}.jsonl"
            data = "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records)
            (args.out / name).write_bytes(data.encode())
            manifest["files"][name] = {"sha256": digest(data), "cases": len(records)}
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
