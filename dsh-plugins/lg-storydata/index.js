import {createOutline} from './src/service.js'
import {overview,bookInventory,chapterInventory,earlierInventory,studyInventory} from './src/inventory.js'
import {reviewPassages} from './src/review-passages.js'
import {mainQuotes} from './src/main-quotes.js'
import {summaryChange} from './src/summary-revision.js'
import {retiredBeliefs} from './src/retired-beliefs.js'
import {nameQuotes,nameSources} from './src/name-sources.js'
import {extractionComparisons,extractionPassages,extractionQuotes,passageRecords,summaryReferences} from './src/summary-references.js'
import {extractedInventory} from './src/extraction-index.js'
import {createSpaceReader} from './src/space-history.js'
import {createProtocolEditor,requestOperation} from './src/protocol-editor.js'
export const inject = ['literaryBooks']

export function apply(ctx) {
  const books=ctx.literaryBooks
  const space=createSpaceReader(books,{profile:ctx.get('profileContext')?.dir,segments:()=>ctx.get('literaryPlotSegments')})
  ctx.effect(()=>()=>space.close(),'lg-storydata: storage measurements')
  const editor=createProtocolEditor(ctx.get('profileContext')?.dir,(request,mode)=>requestOperation(ctx,request,mode))
  const reviewKeys=scope=>{
    const teams=ctx.get('literaryTeams')
    if(scope.skill)return teams?.skillReview?.(scope)
    return teams?.beliefReview?.(scope)??teams?.beliefReviewKeys?.(scope)
  }
  const service={...createOutline(books,editor.read,reviewKeys),storage:space.read,overview:(_path,options)=>({...overview(books,options),registration:editor.read()}),
    book:(path,options)=>{
      const result=bookInventory(books,path,options,reviewKeys)
      result.packs?.push({id:'core',version:2,modules:Object.fromEntries(editor.read().categories.map(c=>[c.id,['people']]))})
      return result
    },chapters:(path,options)=>chapterInventory(books,path,options),
    references:(path,options)=>summaryReferences(books,path,options),
    earlier:(path,options)=>earlierInventory(books,path,options,reviewKeys),
    study:path=>studyInventory(books,path),extracted:(path,options)=>extractedInventory(books,path,options)}
  ctx.effect(()=>ctx.provide('literaryStoryData',service),'lg-storydata: story data')
  ctx.effect(()=>ctx.provide('literaryOutline',service),'lg-outline: Main dossiers')
  for(const route of ['outline','storydata']) ctx.inject(['connection'],scope=>scope.effect(()=>scope.connection.fetch.register({
    path:'/api/lg/'+route, methods:['POST'], requestBody:'buffered',
    async fetch(request) {
      const headers = {'cache-control':'no-store'}
      try {
        const {action,path,options} = await request.json()
        if(route==='storydata'&&['protocolChat','protocolExplain','protocolPropose','protocolApply'].includes(action)){
          if(path!==undefined)throw Error('协议编辑仅接受协议操作')
          const method={protocolChat:'chat',protocolExplain:'explain',protocolPropose:'propose',protocolApply:'apply'}[action]
          const value=await editor[method](options)
          return Response.json({ok:true,value},{headers})
        }
        if(route==='storydata'&&action==='reviewPassages')
          return Response.json({ok:true,value:reviewPassages(books,path,options,reviewKeys)},{headers})
        if(route==='storydata'&&action==='extractionQuotes')
          return Response.json({ok:true,value:extractionQuotes(books,path,options)},{headers})
        if(route==='storydata'&&action==='extractionComparisons')
          return Response.json({ok:true,value:extractionComparisons(books,path,options,reviewKeys)},{headers})
        if(route==='storydata'&&action==='extractionPassages')
          return Response.json({ok:true,value:extractionPassages(books,path,options,reviewKeys)},{headers})
        if(route==='storydata'&&action==='passageRecords')
          return Response.json({ok:true,value:passageRecords(books,path,options,reviewKeys)},{headers})
        if(route==='storydata'&&action==='retiredBeliefs')
          return Response.json({ok:true,value:retiredBeliefs(books,path,options)},{headers})
        if(route==='storydata'&&action==='summaryChange')
          return Response.json({ok:true,value:summaryChange(books,path,options)},{headers})
        if(route==='storydata'&&action==='mainQuotes')
          return Response.json({ok:true,value:mainQuotes(books,path,options)},{headers})
        if(route==='storydata'&&action==='nameQuotes')
          return Response.json({ok:true,value:nameQuotes(books,path,options)},{headers})
        if(route==='storydata'&&action==='nameSources')
          return Response.json({ok:true,value:nameSources(books,path,options)},{headers})
        const allowed=route==='outline'?['main','character']:['overview','book','chapters','earlier','study','references','extracted','storage','main','character','registration','registeredCharacter','entrySources']
        if (!allowed.includes(action)) throw Error('未知资料读取操作')
        return Response.json({ok:true,value:await service[action](path,options)},{headers})
      } catch (error) {
        return Response.json({ok:false,error:error.message},{status:400,headers})
      }
    }
  }),'lg-storydata: '+route))
}

