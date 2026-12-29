// DSH reconstructs tool declarations from toolHistory on routes that support
// updates. A scoped call owns its complete schema, including eager loading.
export function scopedTools({toolHistory,...options},tools){
  return {...options,tools:tools.map(({deferLoading,...tool})=>tool)}
}

// Keep attempts local to this turn. A new page, review or explicit author
// continuation starts a new allowance. A changed step number is not progress.
export function allowPlanningCall(work,request){
  work.allowed=new Set(request.tools.map(t=>t.name))
  work.phaseKeys=null
  if(work.allowed.size===1&&work.allowed.has('lg_chat_update')){
    work.phaseKeys=Object.keys(request.tools[0].parameters.properties)
  }else if(!work.candidate)return true
  // Mixed-delivery requests can offer several tools. Rotating between read
  // and update, retrying a rejected call, or issuing another id for an
  // identical pending draft must not replenish the allowance.
  const proof=work.pending?.proof
  const cursor=JSON.stringify([request.purpose,work.phaseKeys,work.candidate?.task_id,
    work.staged?.rows.length,work.edit?.numbers,work.outline?.length,work.review?.id,
    !!work.pending,proof?.coverage?.length??0,proof?.answers?.length??0])
  const count=work.attempt?.cursor===cursor?work.attempt.count+1:1
  work.attempt={cursor,count}
  if(count>(work.review?2:3))return false
  if(count>1&&work.review){
    request.system+=' 上次没有收到有效核对。仅调用 lg_chat_update，顶层必须且只能填 revision、reviewId、judgments。'+
      '照抄本次 reviewId。judgments 每项填 index、chapter、passage、verdict、reason，passage 从对应 note 原样截取。禁止读取面板或提交 verification。'
  }
  return true
}

// A provider may emit several calls per response. After the first call the
// draft may advance, but later calls still belong to the original schema.
export function checkUpdateFields(work,input){
  const keys=work?.phaseKeys
  // Some providers put the optional page description beside the batch.
  // Only repair this exact envelope. No new operation or approval is valid
  // here. The complete batch still goes through stageBatch and a later audit.
  if(keys?.length===2&&keys.includes('revision')&&keys.includes('batch')&&
    Object.keys(input).length===3&&['check','revision','batch'].every(key=>Object.hasOwn(input,key))&&
    Number.isSafeInteger(input.revision)&&!Array.isArray(input.batch)&&
    typeof input.check==='string'&&input.check.length<=1000&&
    Array.isArray(input.batch?.chapters)&&!Object.hasOwn(input.batch,'check')){
    const {check,...rest}=input
    input={...rest,batch:{...rest.batch,check}}
  }
  if(keys&&Object.keys(input).some(key=>!keys.includes(key)))
    throw Error('当前步骤的参数仅限 '+keys.join('、')+'。请按当前要求提交。')
  return input
}

export function planningGuard(work,name){
  if(!work)return
  if((work.focus||work.review)&&name!=='lg_chat_update')return '当前步骤仅可提交指定章卡修正或本轮核对，不能调用其他工具。'
  if(work.allowed&&!work.allowed.has(name))return '只能使用当前规划步骤声明的工具。'
}
