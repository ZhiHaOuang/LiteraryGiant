"""Freeze four fixed seven-card ranking tasks from a BMDS git checkout."""
import csv
import hashlib
import io
import json
import random
import subprocess
import sys
from pathlib import Path

repo, base = map(Path, sys.argv[1:3])
base.mkdir(parents=True, exist_ok=False)
rev = 'd2825fc8ad25657e0385de716ec92e934b54e597'

def blob(name):
    return subprocess.check_output(['git','-C',str(repo),'show',rev+':'+name]).decode('utf-8-sig').replace('\r\n','\n')

rows = {r['Story Code']: r for r in csv.DictReader(io.StringIO(blob('BMDS_story_annotations.csv')))}
specs=[
 ('MSH01','赛马失踪，驯马师被发现死在厩舍外。',[(29,29),(34,34),(52,52),(75,77),(105,105),(166,169),(176,178)],(75,77)),
 ('AMH02','Geldard 失踪。调查者在查他离去前的秘密活动。',[(43,43),(62,62),(73,73),(84,84),(98,98),(118,120),(135,135)],(118,120)),
 ('MC02','调查者调查一起涉及铁路信号的撞车事件。',[(38,38),(65,65),(112,112),(163,163),(197,198),(200,202),(207,208)],(200,202)),
 ('MHI02','运动员 Sammy Crockett 在比赛前失踪。',[(23,23),(34,34),(38,38),(44,46),(59,59),(69,69),(79,79)],(44,46))]
items=[];key={}
for idx,(code,brief,spans,gold) in enumerate(specs):
 text=blob('texts/'+code+'.txt')
 cut=rows[code]['Reveal border sentence'].strip()
 assert rows[code]['Investigation-reveal order']=='Standard' and cut and text.count(cut)==1
 pars=[line.strip() for line in text[:text.index(cut)].splitlines() if line.strip()]
 random.Random(70391+idx).shuffle(spans)
 cards={f'C{i}':{'paragraphs':[a,b],'text':'\n'.join(pars[a-1:b])} for i,(a,b) in enumerate(spans,1)}
 target=f'C{1+spans.index(gold)}'
 q='你正在初读一篇尚未揭晓的侦探小说。'+brief+' 以下是七个候选原文片段。请选出最值得优先保留、日后回看以解释这起事件的三条，按优先级排序。仅依据所给材料。每项用一行，以候选编号 C1 至 C7 之一开头，给一段连续英文原文短引，再用中文说明理由。最后说一句当前仍不能确定什么。\n\n'+'\n\n'.join(f'{k}\n{c["text"]}' for k,c in cards.items())
 items.append(dict(id='Q'+str(idx+1),story=code,task=q,cards=cards));key[items[-1]['id']]=target
(base/'inputs.json').write_text(json.dumps(items,ensure_ascii=False,indent=2));(base/'key.json').write_text(json.dumps(key,indent=2));print('frozen',hashlib.sha256((base/'inputs.json').read_bytes()).hexdigest(),key)
