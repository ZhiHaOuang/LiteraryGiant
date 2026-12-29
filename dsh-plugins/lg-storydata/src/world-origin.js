// A reviewer can qualify one environment summary. The claim and speaker
// are 1-based references into that exact proposal, not copied prose or
// mutable chapter numbers. Neither the proposal nor its hash is amended.
export function splitWorldReview(proposal,input){
  if(!input||!Object.hasOwn(input,'worldOrigin'))return {decision:input}
  const {worldOrigin:origin,worldItem,...decision}=input
  const worlds=proposal.changes.filter(c=>c.section==='world'),[item]=worlds
  const valid=n=>Number.isSafeInteger(n)&&n>=1&&n<=item.evidence.length
  if(decision.decision!=='approved'||worlds.length!==1||
    (proposal.changes.length>1?worldItem!==item.id:worldItem!==undefined)||item.module!=='core@1.summary'||!origin||!['人物说法','传闻','叙述明示'].includes(origin.voice)||
    !valid(origin.claim)||Object.keys(origin).some(k=>!['voice','claim','speaker'].includes(k))||
    (origin.voice==='人物说法'?!valid(origin.speaker):Object.hasOwn(origin,'speaker')))
    throw Error('只能为单条已核实的环境摘要登记来源性质和有效引文编号')
  return {decision,origin}
}

export function saveWorldOrigin(db,token,origin){
  if(origin)db.prepare('INSERT INTO lg_outline_world_reviews(token,voice,claim,speaker) VALUES(?,?,?,?)')
    .run(token,origin.voice,origin.claim,origin.speaker??null)
}

// Existing books need no table or migration for read-only access.
function available(db){
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_world_reviews'").get()
}

export function readWorldOrigin(db,token){
  if(!available(db))return
  const row=db.prepare('SELECT voice,claim,speaker FROM lg_outline_world_reviews WHERE token=?').get(token)
  if(row)return {voice:row.voice,claim:row.claim,...row.speaker!==null&&{speaker:row.speaker}}
}

// Resolve only the exact revision. The service projects private citation
// indices into public paragraph roles after checking every source.
export function worldOrigins(db){
  if(!available(db))return ()=>undefined
  const get=db.prepare(`SELECT w.voice,w.claim,w.speaker FROM lg_outline_revisions r JOIN lg_outline_world_reviews w USING(token)
    WHERE r.id=? AND r.module='core@1.summary' AND r.section='world' AND r.revision=?`)
  return (id,revision)=>get.get(id,revision)
}
