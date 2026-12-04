"""Score ranked candidate IDs and literal short quotations against the visible cards."""
import hashlib
import json
import re
import sys
from pathlib import Path

inputs, run = map(Path, sys.argv[1:3])
def load(path):
    return json.loads(path.read_text())

results = []
for item in load(inputs / 'inputs.json'):
    q = item['id']
    target = load(inputs / 'key.json')[q]
    first = None
    for arm in ['G', 'S']:
        folder = run / (q + '-' + arm)
        trace = load(folder / 'trace.json')
        step = trace['steps'][0]
        if first:
            assert first['toolHash'] == step['toolHash'] and first['inputHash'] == step['inputHash']
        first = step
        text = (folder / 'answer.txt').read_text() if (folder / 'answer.txt').exists() else ''
        ids, supported = [], []
        for line in text.splitlines():
            match = re.match(r'^\s*(C[1-7])(?=[\s:：—-])', line)
            if not match or match[1] in ids:
                continue
            cid = match[1]
            ids.append(cid)
            quotes = [a or b for a,b in re.findall(r'“([^”\n]+)”|"([^"\n]+)"', line)]
            supported.append(any(quote in item['cards'][cid]['text'] and re.search('[A-Za-z]{2}',quote) for quote in quotes))
            if len(ids) == 3:
                break
        usage=trace['steps'][-1]['usage'] or {}
        results.append(dict(item=q,arm=arm,selected=ids,gold=target,rank=ids.index(target)+1 if target in ids else None,
                            exactQuoteInSelectedLine=supported,delivered=bool(text),requests=trace['attempts'],
                            toolCalls=trace['toolCalls'],usage=usage))
print(json.dumps(results,indent=2))
