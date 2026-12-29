// The independent reader identifies the particular action being checked,
// not the status of the whole story line. Claim indexes the original,
// ordered proposal evidence (one based), never the current chapter order.
export function splitPlotReview(proposal,input){
  if(!input||!Object.hasOwn(input,'plotReview'))return {decision:input}
  const {plotReview,plotItem,...decision}=input
  const plots=proposal.changes.filter(c=>c.section==='plot'),[item]=plots
  const {focus,stage,claim}=plotReview??{}
  if(decision.decision!=='approved'||plots.length!==1||
    (proposal.changes.length>1?plotItem!==item.id:plotItem!==undefined)||item.module!=='core@1.summary'||
    typeof focus!=='string'||!focus.trim()||focus.length>80||/[\p{Cc}\u2028\u2029]/u.test(focus)||
    !['意图或指令','已发生','尚无定论'].includes(stage)||
    !Number.isSafeInteger(claim)||claim<1||claim>item.evidence.length||
    Object.keys(plotReview).some(k=>!['focus','stage','claim'].includes(k)))
    throw Error('只能为单条已审情节摘要登记核对动作、进度和有效引文编号')
  return {decision,plotReview:{focus:focus.trim(),stage,claim}}
}

export function savePlotReview(db,token,check){
  if(check)db.prepare('INSERT INTO lg_outline_plot_reviews(token,focus,stage,claim) VALUES(?,?,?,?)')
    .run(token,check.focus,check.stage,check.claim)
}

function available(db){
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lg_outline_plot_reviews'").get()
}

export function readPlotReview(db,token){
  if(!available(db))return
  const row=db.prepare('SELECT focus,stage,claim FROM lg_outline_plot_reviews WHERE token=?').get(token)
  if(row)return {...row}
}

export function plotReviews(db){
  if(!available(db))return ()=>undefined
  const get=db.prepare(`SELECT p.focus,p.stage,p.claim FROM lg_outline_revisions r JOIN lg_outline_plot_reviews p USING(token)
    WHERE r.id=? AND r.module='core@1.summary' AND r.section='plot' AND r.revision=?`)
  return (id,revision)=>get.get(id,revision)
}
