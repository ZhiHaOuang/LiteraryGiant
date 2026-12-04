import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {join, resolve} from 'node:path'
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {applyRankingPolicy,rankInstruction} from './rank-policy.mjs'
const mode=process.argv[2]
assert(['offline','live'].includes(mode))
process.umask(0o077)
const kit=import.meta.dirname, src=resolve(process.env.LG_PROJECT_ROOT ?? process.cwd(),'dsh')
const anchor=join(src,'apps/cli/package.json'), req=createRequire(anchor)
const {boot,initProfile,createRuntimeResolution,loadOverlayPatches,bundlePatchPaths,PluginPackages}=req('@deepseek-ai/dsh-app-boot')
const {provideCmdline}=req('@deepseek-ai/dsh-cmdline')
const {LlmAdapter,createUserMessage}=req('@deepseek-ai/dsh-llm')
const kitInput=process.env.LG_RANK_INPUT_DIR ?? kit
const protocol=JSON.parse(readFileSync(join(kit,'protocol.json'),'utf8'))
const contents=readFileSync(join(kitInput,'inputs.json'),'utf8')
const hash=x=>createHash('sha256').update(x).digest('hex')
assert.equal(hash(contents),protocol.inputSHA256)
const items=JSON.parse(contents)
const output=resolve(process.argv[3]);mkdirSync(output,{mode:0o700})
const home=join(output,'home'), work=join(output,'workspace'), dir=join(home,'profiles','spec'), web=join(src,'packages/bundle/web-app')
for(const p of [dir,work]) mkdirSync(p,{recursive:true})
const credFile=join(homedir(),'.literarygiant-dsh','.credentials.yaml')
process.env.DSH_HOME=home;process.env.DSH_AGENTS_HOME=join(home,'agents');process.env.DSH_TELEMETRY_DISABLED='1'
process.chdir(work)
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const save=(p,o)=>writeFileSync(p,JSON.stringify(o,null,2)+'\n',{mode:0o600})
const bin='lg-rank-experiment', packages=['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']
initProfile(dir,packages)
const patchPath=join(dir,'cordis.patch.yml')
const profile={name:'spec',dir,layers:[],skippedBundles:[],patches:[],patchPath}
const resolution=await createRuntimeResolution({installAnchor:anchor,home,profile})
const root=join(dir,'cordis.yml');writeFileSync(root,'[]\n')
const disables=['webserver','hmr','web-runtime','session-telemetry-otel','desktop-product-telemetry','product-analytics','modules','connection','session-log-download','open-in-app','client-hmr','directory-picker','session-title-llm','deepseek-account']
const patches=[join(src,'packages/bundle/base/cordis.patch.yml'),...bundlePatchPaths(web,read(join(web,'package.json')).dsh.bundle)].flatMap(f=>loadOverlayPatches(bin,f))
patches.push(...disables.map(id=>({id,disabled:true})),{id:'agent-preset-registry',config:{default:'standard'}},{id:'llm-deepseek-account',config:{maxTokens:protocol.maxOutput,retryPolicy:{mode:'normal',maxRetries:0}}},{insert:[{id:'directory-picker-browse',name:'@deepseek-ai/dsh-host-directory-picker-browse'}]})
const model='deepseek-flash', provider=mode==='live'?'deepseek-account':'rank-offline'
let current, count=0
const original=globalThis.fetch
globalThis.fetch=async (url,init={})=>{
  const target=new URL(typeof url==='string'||url instanceof URL?url:url.url)
  assert.equal(target.origin,'https://api.deepseek.com');assert.equal(mode,'live')
  if(target.pathname==='/models' && (init.method??'GET')==='GET')return original(url,{...init,redirect:'error'})
  assert.equal(init.method,'POST');assert(target.pathname.endsWith('/messages'))
  assert(current && count<protocol.maxRequests && current.n<protocol.maxRequestsPerCell)
  const wire=JSON.parse(init.body);assert.equal(wire.model,model);assert.equal(wire.thinking?.type,'disabled')
  assert.equal(wire.max_tokens,protocol.maxOutput);assert(JSON.stringify(wire.messages).includes(current.item.task.slice(0,40)))
  const n=++current.n;count++
  const stamp=join(current.folder,'http-'+n+'.json')
  writeFileSync(stamp,JSON.stringify({attempt:count}),{flag:'wx'});save(join(current.folder,'wire-'+n+'.json'),wire)
  const r=await original(url,{...init,redirect:'error'});save(stamp,{attempt:count,http:r.status});return r
}
function token(){
 const requireYaml=createRequire(join(src,'packages/credentials/credentials-local/package.json'))
 const grant=requireYaml('yaml').parse(readFileSync(credFile,'utf8')).records['deepseek-account-platform/default']
 assert.equal(grant.kind,'grant');assert.equal(grant.payload.issuer.replace(/\/$/,''),'https://platform.deepseek.com')
 return grant.payload.token
}
const ctx=await boot(bin,root,patches,async c=>{
 c.provide('profileContext',{name:'spec',dir,patchPath,installAnchor:anchor,home,cwd:work,startedBundles:packages,overlays:[],telemetryDisabledEnv:'1'})
 await c.plugin(PluginPackages,{resolution});provideCmdline(c,{args:[],exit:()=>{}})
 c.provide('connection',{fetch:{register:()=>()=>{}},rpc:{intercept:()=>()=>{}}})
 c.provide('deepseekAccount',{async resolveToken(endpoint){assert.equal(new URL(endpoint).origin,'https://api.deepseek.com');return mode==='live'?token():undefined},async rejectToken(){}})
})
try{
 if(mode==='offline'){
  class Replay extends LlmAdapter{
   async resolveModel(p,id){return {provider:p,id,name:id,reasoning:{defaultEffort:'off',efforts:[{id:'off',name:'Off'}]}}}
   async *stream(){ const block={type:'text',text:'fixture'}
    yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:block.text};yield {type:'block-end',index:0,block};yield {type:'finish',reason:{kind:'stop'}} }
  }
  ctx.llm.registerAdapter([provider],new Replay())
 }
 ctx.on('tools/execute',async (exec)=>{current?.calls.push(exec.name);return {isError:true,content:[{type:'text',text:'本题只使用随题提供的候选原文。'}]}})
 ctx.on('llm/stream',async function*(o,next){
  assert(current && o.sessionId===current.id && o.provider===provider && o.model===model)
  assert(current.steps.length<protocol.maxRequestsPerCell)
  const system=o.messages.filter(m=>m.role==='system').flatMap(m=>m.content.map(x=>x.text)).join('\n')
  assert(system.includes('You are a coding agent powered by'))
  assert.equal(system.includes(rankInstruction),current.arm==='S')
  const tools=o.tools.map(t=>t.name).sort();assert(tools.includes('bash')&&tools.includes('read'));assert(!tools.some(t=>t.startsWith('lg_')))
  assert(o.messages.some(m=>m.role==='user' && m.content.some(x=>x.text?.includes(current.item.task))))
  const step={tools,system,toolHash:hash(JSON.stringify(o.tools)),inputHash:hash(current.item.task),text:'',usage:null}
  current.steps.push(step)
  for await(const c of next()){
   if(c.type==='block-end' && c.block.type==='text')step.text+=c.block.text
   if(c.type==='usage')step.usage=c.usage
   if(c.type==='finish')step.finish=c.reason?.kind
   yield c
  }
 })
 for(const [idx,item] of items.entries()){
  for(const arm of idx%2===0?['G','S']:['S','G']){
   const id=item.id+'-'+arm, folder=join(output,id);mkdirSync(folder)
   current={id,folder,item,arm,n:0,calls:[],steps:[]}
   const h=await ctx.agents.create({sessionId:id,meta:{cwd:work,agentPreset:'standard'},agentOptions:{provider,model,reasoningEffort:'off'},setup:async c=>{
    await ctx.agentPresets.mount(c,'standard')
    if(arm==='S')applyRankingPolicy(c)
   }})
   const timer=setTimeout(()=>h.agent.cancel({kind:'user'}),90000)
   try{
    h.agent.followup(createUserMessage({source:{kind:'user'},content:[{type:'text',text:item.task}]}));await h.agent.whenIdle()
    const s=current.steps.at(-1)
    if(s?.finish==='stop' && s.text)writeFileSync(join(folder,'answer.txt'),s.text)
    save(join(folder,'trace.json'),{steps:current.steps,toolCalls:current.calls,attempts:current.n,header:h.agent.session.header.agentPreset,ends:h.agent.session.snapshotEvents().filter(e=>e.type==='turn/end')})
    console.log(id,s?.finish,current.n,current.calls.length)
    if(mode==='offline')assert(s?.text==='fixture')
   }finally{clearTimeout(timer);await h.dispose();current=null}
  }
 }
}finally{await ctx.fiber.dispose();globalThis.fetch=original}
