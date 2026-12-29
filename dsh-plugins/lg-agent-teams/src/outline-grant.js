import {checkNamedWrite} from './belief-scope.js'
import {checkSkillTarget} from './skill-scope.js'
import {authorRequest,dossierNumber,checkReadingLimit,matchesDestination,writeScope} from './outline-request.js'
import {locateOutline} from './outline-locator.js'
import {documentsOf} from './manuscript.js'
import {checkHolderEvidence} from './outline-passages.js'
import {aliasConflict,hasStandalone,standalone,summaryDirectory} from './summary-locator.js'
import {checkManualSummary,summaryConflict} from './summary-lookup.js'
import {checkLinks,summaryModule} from './outline.js'

// Manual selection can still produce previews. Before it becomes Main, match
// the accepted changes (not the model's briefing) against the author's words.
const sections={people:/人物|角色/u,plot:/情节|剧情|事件|伏笔/u,world:/环境|世界设定|世界观/u}
const names={identity:['职业','职务'],names:['姓名','别名'],condition:['当前处境','身心状态'],
  knowledge:['人物认知','认知变化'],skill:['技能','能力'],bond:['关系']}
const fail=()=>{throw Error('本轮作者没有明确指定这些档案或字段，仅可保留候选。请按原话定位唯一事项')}
const titleMentioned=(text,title)=>{
  if(!title)return false
  for(const [index,before] of text.split(title).slice(0,-1).entries()){
    const tail=text.split(title)[index+1]
    if(/(?:^|[\s，、,。:：]|把|将|及|和|与|为|给|对|请|核对|梳理|登记|更新|记入|写入|补充|处理)$/u.test(before)&&
      /^(?:$|[\s，、,。；;：:的和与]|在|当前|人物|情节|环境|状态|档案|模块|登记|更新)/u.test(tail))return true
  }
  return false
}

// A generic "人物档案" summary must not swallow a field-level request.
// Separate names written as "甲的人物档案和乙的情节档案" retain their domains.
function grantsSummary(section,title,text){
  return text.split(/和|以及|、/u).some(chunk=>{
    const item=chunk.replace(/^(?:帮我|请|把|将|至|到|入|给|对|为|已有|当前|新增|本书|\s)+/u,'')
    if(!item.startsWith(title))return false
    const label=item.slice(title.length).replace(/^的/u,'')
    return sections[section]?.test(label)&&!label.replace(/(?:人物|角色|情节|剧情|事件|伏笔|环境|世界设定|世界观|档案|摘要|资料|的|到|入|里|中|Main|\s)/giu,'')
  })
}

function manualTarget(text,title,module,section){
  const action=writeScope(text)
  if(!action||section==='people'&&!matchesDestination(action,title))fail()
  const back=/^(?:并|再|请|把|将|核实的|已经核实的|结果|内容|到|人物|档案|里|中|Main|\s)*$/iu.test(action.before+action.after)
  const destination=/^(?:到|给|进|入|在|至|该|他的|她的|其|人物|角色|情节|剧情|环境|世界设定|档案|里|中|Main|\s)*$/iu.test(action.after)
  const focus=back?action.parts[action.index-1]??'':destination?action.before:action.after
  if(module!==summaryModule&&/正文|稿件|情节|剧情|环境|世界观|世界设定/u.test(focus+action.after))fail()
  if(destination&&Object.entries(sections).some(([key,pattern])=>key!==section&&pattern.test(action.after)))fail()
  if(!titleMentioned(focus,title))fail()
  if(module===summaryModule){
    if(!grantsSummary(section,title,focus))fail()
    return focus
  }
  // Permit multiple fields of one person, never a Cartesian product of
  // names and labels from separate requests.
  const at=focus.indexOf(title),tail=focus.slice(at+title.length)
  const fields=tail.replace(/(?:到|进|入)(?:人物|角色)(?:档案|资料|Main)(?:里|中)?$/iu,'')
  if(focus.slice(0,at).replace(/(?:给|把|为|对|将|请|替|帮我|据原文|核实|核对|后|只|仅|本书|\s)/gu,'')||
    module!=='core@2.relation'&&/(?:和|与|、|以及|及)[^，。]{1,24}(?:的|人物|角色)/u.test(fields))fail()
  return tail
}

// Repeating fields need a second key. For a named skill or relationship
// compare both sides: a rename, replacement, or retirement cannot borrow
// permission granted for another row inside the same facet.
function matchesItem(entry,tail){
  if(!['skill','bond'].includes(entry.facet))return true
  const skill=entry.facet==='skill'
  const focus=tail.replace(/\s+/gu,'').replace(/^的/u,'')
    .replace(/(?:到|进|入)?(?:人物|角色)?(?:档案|Main)(?:里|中)?$/iu,'')
    .replace(/(?:的)?(?:变化|变动|进展|更新)$/u,'')
  const qualifier=(skill?focus.replace(/(?:技能|能力)$/u,'').replace(/^(?:技能|能力)/u,''):
    focus.replace(/^(?:和|与|对)/u,'').replace(/(?:人物)?关系$/u,'')).replace(/的$/u,'')
  if(['','全部','所有'].includes(qualifier))return true
  const {name,target,kind}=entry.structured??{}
  return skill?qualifier===name:qualifier===target||Boolean(target&&kind&&qualifier===target+'的'+kind)
}

function assertFields(outline,after,before,approved,text){
  // Fields end at a destination or another action, even when the verb comes
  // last. Intersect with the original grant to avoid opening a whole module.
  const primary=text.split(/(?:到|进|入)(?:人物|角色)?(?:档案|资料|Main\b)|并|同时|接着|另外|顺便|然后|再|对比|比较|比对/iu,1)[0]
  if(!after.module.startsWith('core@2.')){
    const group=outline.characterProtocol().groups.find(g=>g.module===after.module)
    if(!group||!primary.includes(group.label))fail()
    return
  }
  const category=outline.registration().categories.find(c=>'core@2.'+c.id===after.module)
  if(!category)fail()
  const mentions=(field,part)=>[field.label,...names[field.id]??[]].some(label=>part.includes(label))
  const fields=category.fields.filter(f=>mentions(f,text))
  if(!fields.length&&!primary.includes(category.label))fail()
  const visible=new Set(fields.filter(f=>mentions(f,primary)).map(f=>f.id))
  const entries=[...after.entries??[],...before?.entries??[]]
  const keys=after.operations?.filter(o=>!approved||approved.has(o.key)).map(o=>o.key)
  const changed=keys?entries.filter(e=>keys.includes(e.key)):entries
  if(keys?.some(key=>!changed.some(e=>e.key===key)))fail()
  if(after.module==='core@2.profile'&&changed.some(e=>e.facet==='names')){
    // A field list such as “称谓、年龄” is fine. Leftover literal values
    // cannot silently widen into permission for the entire name record.
    const parts=primary.replace(/^的?(?:人物|角色)?/u,'').trim().split(/和|与|、|以及/u)
    const labels=new Set([category.label,'主称谓',...category.fields.flatMap(f=>[f.label,...names[f.id]??[]])])
    if(!parts.every(p=>labels.has(p.trim())))fail()
    const old=before?.entries.find(e=>e.facet==='names')?.structured
    const next=after.entries.find(e=>e.facet==='names')?.structured
    if(!parts.includes('称谓')&&!parts.includes(category.label)){
      if(!parts.includes('别名')&&JSON.stringify(next?.aliases??[])!==JSON.stringify(old?.aliases??[]))fail()
      if(!parts.some(p=>p==='主称谓'||p==='姓名')&&next?.primary!==(old?.primary??after.title))fail()
    }
  }
  // A whole-module replacement can remove omitted entries. Never authorize a
  // partial field request by inspecting just the replacement's visible rows.
  if(!changed.length||changed.some(e=>!e||e.facet==='knowledge'||fields.length&&!visible.has(e.facet)||!matchesItem(e,text)))fail()
}

// Only new spellings need fresh support. A quotation about a different
// character cannot justify manufacturing a name that does not occur in it.
function checkSpelling(after,before,approved){
  const next=after.entries.find(e=>e.facet==='names'&&(!approved||approved.has(e.key)))
  if(!next?.structured)return
  const old=before?.entries.find(e=>e.key===next.key)?.structured
  const action=after.operations?.find(o=>o.key===next.key)
  const spell=s=>s.normalize('NFKC').replace(/[·・]/gu,'.')
  function verify(field,name){
    const refs=action?.field_sources?.[field]??action?.sources??next.sources
    if(!refs?.some(n=>spell(after.evidence[n-1]?.quote??'').includes(spell(name))))
      throw Error('本次称谓登记缺少直接写明该称呼的原引，仅保留提议。')
  }
  if(next.structured.primary!==old?.primary)verify('primary',next.structured.primary)
  for(const alias of next.structured.aliases??[])if(!old?.aliases?.includes(alias))verify('aliases',alias)
}

// A literal call name may create the first name record under the existing
// title or append to it. Replacing the list discards older field evidence.
function checkCallName(addition,source,diff){
  const {title,alias}=addition
  const target=source.outline_target
  if(!source.author_request?.name_only||target?.title!==title||target.module!=='core@2.profile'||
    diff.changes.length!==1||diff.approved?.length!==1)fail()
  const [{before,after}]=diff.changes
  const unit=diff.review_items.find(u=>u.ref===diff.approved[0])
  if(after.id!==target.id||after.title!==title||after.module!==target.module||after.section!=='people'||
    unit?.id!==target.id||unit.module!==target.module)fail()
  const action=after.operations?.find(o=>o.key===unit.key)
  const old=before?.entries.find(e=>e.facet==='names')
  const next=after.entries.find(e=>e.key===unit.key)
  const previous=old?.structured.aliases??[]
  if(!action||action.op!==(old?'extend':'create')||old&&old.key!==action.key||next?.facet!=='names'||
    next.structured.primary!==(old?.structured.primary??title)||action.structured?.aliases?.length!==1||
    action.structured.aliases[0]!==alias||previous.includes(alias)||
    JSON.stringify(next.structured.aliases)!==JSON.stringify([...previous,alias]))fail()
}

// The extraction identifies both participants, even when the proposed
// change contains just a name. A new Main-only alias also needs its own
// source before the reading limit and a citation on this relationship.
function matchesPartner(outline,source,index,id,entry,quotes){
  const name=entry?.structured?.target
  if(!id||!name||entry.target_id&&entry.target_id!==id)return false
  const person=index.get(id)
  if(person&&[person.name,...person.aliases??[]].includes(name))return true
  if(!quotes.some(q=>q.quote.includes(name)))return false
  const module='core@2.profile'
  const profile=outline.registeredCharacter(source.path,{id}).items.find(r=>r.module===module)
  const names=profile?.entries.find(e=>e.facet==='names'&&!e.suspended)
  const proof=names&&profile.entryProof?.[names.key]
  if(proof?.freshness!=='current')return false
  const member=names.structured.primary===name?'primary':'aliases'
  if(member==='aliases'&&!names.structured.aliases?.includes(name))return false
  const positions=proof.fields[member]??proof.chapters
  if(!positions.length||positions.some(n=>n>source.through_chapter))return false
  return outline.entrySources(source.path,{id,module,revision:profile.revision,key:names.key,member})
    .some(e=>e.current&&e.quote.includes(name))
}

// A name collision requires a positive anchor as well as the absence of
// contradictory attributions. A matching extraction only locates a person
// in the same quoted passage; it never supplies the proposed relationship.
function checkRelationshipHolder(books,outline,source,diff){
  const {bond_holder,holder_alias,holder_group,holder_conflicts}=source.author_request
  const {id,title,module}=source.outline_target
  if(module!=='core@2.relation'||diff.changes.length!==1||!diff.approved?.length)fail()
  const [{before,after}]=diff.changes
  if(after.id!==id||after.module!==module||after.title!==title)fail()
  checkHolderEvidence(source,diff,holder_conflicts)
  if(!holder_group)return bond_holder
  let records,index
  const same=(a,b)=>a.document_id===b.document_id&&a.version_id===b.version_id&&
    a.paragraph===b.paragraph&&a.quote===b.quote
  for(const ref of diff.approved){
    const unit=diff.review_items.find(u=>u.ref===ref)
    if(unit?.id!==id||unit.module!==module||!unit.sources?.length)fail()
    const quotes=unit.sources.map(n=>after.evidence[n-1])
    if(quotes.some(e=>e.quote.includes(bond_holder)||e.quote.includes(holder_alias+title)))continue
    records??=books.chapterRecordsAt?.(source.path,source.through_chapter,
      source.chapters.flatMap(documentsOf).map(d=>d.document_id))??[]
    index??=new Map((books.characterIndexAt?.(source.path,source.through_chapter)??[])
      .filter(r=>r.freshness==='current'&&!r.related_changed?.length&&['candidate','confirmed'].includes(r.approval))
      .map(r=>[r.id,r.payload]))
    const entry=after.entries.find(e=>e.key===unit.key)??before?.entries.find(e=>e.key===unit.key)
    const anchored=records.some(r=>{
      if(r.type!=='relation'||r.freshness!=='current'||r.related_changed?.length||
        !['candidate','confirmed'].includes(r.approval)||
        !r.evidence.some(e=>e.quote.includes(title)&&quotes.some(q=>same(q,e))))return false
      const {subject,object}=r.payload
      const partner=subject===id?object:object===id?subject:undefined
      return partner!==id&&matchesPartner(outline,source,index,partner,entry,quotes)
    })
    if(!anchored)throw Error('同名人物的引文无法定位关系双方，请核实当事人称谓和出处，仅保留提议。')
  }
  return bond_holder
}

export function checkManualGrant(books,outline,agent,source,diff){
  checkLinks(diff.changes)
  checkNamedWrite(source,diff)
  if(!source.summary_target)checkManualSummary(agent)
  if(source.outline_target?.skill){
    if(!source.author_request?.selection_id||diff.changes.length!==1||diff.approved.length!==1)fail()
    const [{before,after}]=diff.changes
    const row=diff.review_items.find(r=>r.ref===diff.approved[0])
    if(!row||!checkSkillTarget(source.outline_target,before,after,[row.key],source.author_request.skill_member))fail()
    return
  }
  if(source.outline_target?.subject||source.summary_target)return
  const {brief,text,addition}=authorRequest(agent)
  const number=dossierNumber(text)
  if(source.brief!==brief)fail()
  if(addition)checkCallName(addition,source,diff)
  const holder=source.author_request?.bond_holder&&checkRelationshipHolder(books,outline,source,diff)
  checkReadingLimit(brief,source.through_chapter,source.chapters)
  const indexed=books.readState(source.path,db=>db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_story_data_records'").get())
  const seen=new Map()
  for(const {after,before} of diff.changes){
    const {id,section,title,module}=after
    const units=diff.review_items?.filter(u=>u.id===id&&u.module===module)??[]
    const approved=units.filter(u=>diff.approved.includes(u.ref))
    if(units.length&&!approved.length)continue
    if(number!==undefined&&number!==id)fail()
    if(standalone(id)||seen.has(title)&&seen.get(title)!==id)fail()
    const focus=addition?null:manualTarget(text,holder||title,module,section)
    seen.set(title,id)
    const keys=units.length?new Set(approved.map(r=>r.key)):null
    if(module==='core@2.profile')checkSpelling(after,before,keys)
    if(module===summaryModule){
      if(!indexed&&section!=='people'&&books.readState(source.path,db=>hasStandalone(db,section,title)))fail()
      if(indexed&&section!=='people'){
        const found=summaryDirectory(books,source.path,{section,name:title,through_chapter:source.through_chapter})
        const exact=found.directory.filter(m=>m.title===title||m.aliases.includes(title))
        if(exact.length!==1||exact[0].id!==id||exact[0].title!==title||
           aliasConflict(found.directory,id,title)||summaryConflict(found.reserved,id,title))fail()
      }
    }else if(!addition){
      if(section!=='people')fail()
      if(module==='core@2.profile'&&brief!==text&&[...after.entries,...before?.entries??[]].some(e=>
        e.facet==='names'&&(!units.length||approved.some(u=>u.key===e.key))))fail()
      assertFields(outline,after,before,keys,focus)
    }
    if(indexed&&section==='people'&&!holder){
      const match=locateOutline(books,source.path,{name:title,through_chapter:source.through_chapter})
      if(match.status!=='resolved'||match.id!==id)fail()
    }
  }
}
