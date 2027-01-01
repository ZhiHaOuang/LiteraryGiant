import {baseRegistration,checkRegistrationItem} from './registration.js'
import {checkTiming} from '../../lg-books/src/story-data/report-time.js'
import {openStage,inferenceStage} from '../../lg-books/src/story-data/narrative-fields.js'
import {domainModules,domainLabel,domainFor,trackFor} from './narrative-items.js'
import Ajv from 'ajv'
import {createHash} from 'node:crypto'
import contract from './contract.json' with {type:'json'}

import {characterGroups,validateCharacterItem} from './character-core.js'

const validate = new Ajv().compile(contract)
export const sections = contract.$defs.section.enum
export const core = {id:'core', version:1, modules:{summary:sections,...domainModules,...Object.fromEntries(characterGroups.map(g=>[g.module.split('.')[1],['people']]))}}
const shortName = /^[a-z][a-z0-9-]{0,39}$/u

export function validatePack(pack) {
  if (!pack || !shortName.test(pack.id) || typeof pack.id !== 'string' || pack.id === 'core'
      || !Number.isInteger(pack.version) || pack.version < 1 || pack.version > 99999
      || !pack.modules || Object.getPrototypeOf(pack.modules) !== Object.prototype
      || Object.keys(pack).sort().join() !== 'id,modules,version') throw Error('扩展包声明无效')
  const entries = Object.entries(pack.modules)
  if (!entries.length || entries.length > 32) throw Error('每包需要 1–32 个模块')
  for (const [name, allowed] of entries) {
    if (!shortName.test(name) || !Array.isArray(allowed) || !allowed.length
        || new Set(allowed).size !== allowed.length || !allowed.every(section => sections.includes(section))) {
      throw Error('扩展模块需要明确适用板块')
    }
  }
}

export function validateChange(input,catalog=baseRegistration) {
  if (!validate(input)) throw Error('更新协议无效 ' + validate.errors[0].instancePath + ' ' + validate.errors[0].message)
  const typed=input.changes.some(c=>domainLabel(c.module))
  for(const item of input.changes){
    if(typed||item.fact){
      if(!domainFor(item.section,item.module)||!item.fact||item.entries||item.operations)
        throw Error('情节与环境的独立事项须按对应板块单独提议，不得混用摘要或人物条目')
      const track=trackFor(item.module)
      if(track)validateTrack(track,item)
      else validateFact(item)
    }
    else if(item.operations){
      if(item.section!=='people'||!item.module.startsWith('core@2.')||item.entries!==undefined)
        throw Error('事项变更只支持新版人物模块，不能混用 entries 与 operations')
    }
    else if(item.module.startsWith('core@2.'))checkRegistrationItem(item,catalog)
    else {
      if(item.entries?.some(e=>Object.hasOwn(e,'structured')))throw Error('结构值只适用于新版人物登记模块')
      validateCharacterItem(item)
    }
  }
}

function validateTrack(track,{fact,evidence,text,basis,section}){
  const {anchor,claim,stage,voice,by,speaker,scope,start,result}=fact
  if(!start||!track.stages.includes(stage)||!evidence[anchor-1]||!evidence[claim-1]||
      [start,result,by,scope].some(s=>s&&(s.trim()!==s||/[\p{Cc}\u2028\u2029]/u.test(s))))
    throw Error('事项字段、阶段或起点与判断的引文编号无效')
  if((section==='world')!==Boolean(scope))throw Error('仅环境事项必须注明适用范围')
  if(openStage(stage)?result!==undefined||claim!==anchor:!result)
    throw Error('待解或疑似铺垫不填 result 且 claim 指向起点，其余须填写结果和依据')
  if((voice==='分析推断'||inferenceStage(stage))&&basis!=='inference')
    throw Error('推测、伏笔或待核判断须标记为 inference')
  if(voice==='人物说法'){
    if(!by||!evidence[speaker-1]?.quote.includes(by)||!text.includes(by))
      throw Error('人物说法必须保留原引中的发言人、署名引文和正文归属')
  }else if(by!==undefined||speaker!==undefined)throw Error('其他来源不得代填发言人')
  checkTiming(fact,evidence)
  if(stage==='明确废止'&&(voice==='传闻'||voice==='分析推断'||basis!=='text'))
    throw Error('传闻或推断不能认定已有规则明确废止')
}

const ruleLimits=/一般|通常|原则上|往往|仅限|唯有|只有|只能/gu
const clauseBreak=/[，。！？；：,“”‘’「」『』…!?;:"]/u

// A valid substring can omit the very word that limits a power. Use the
// surrounding clause only to require a more precise citation, never as
// additional evidence or as metadata copied into the reviewed record.
export function checkRuleExcerpt(line,quote){
  const start=line.indexOf(quote)
  if(start<0||line.indexOf(quote,start+1)!==-1)throw Error('规则主张短引在该段缺失或重复，请延长引文以唯一定位')
  const left=line.slice(0,start).split(clauseBreak).at(-1)
  const right=line.slice(start+quote.length).split(clauseBreak,1)[0]
  const terms=(left+quote+right).match(ruleLimits)??[]
  if(terms.some(term=>!quote.includes(term)))throw Error('规则主张短引截去了同一分句的限定词，请补全原引及适用限定')
}

function validateFact({section,fact,evidence,text}){
  const {focus,voice,claim,speaker,action,holders,qualification}=fact
  const quote=evidence[claim-1]?.quote
  if(fact.start!==undefined||!quote||Boolean(focus)!==(section==='plot')||
      [focus,action,...holders??[],qualification].some(s=>s&&(s.trim()!==s||/[\p{Cc}\u2028\u2029]/u.test(s))))
    throw Error('事项类型、短标签或主张引文序号无效')
  if(section==='plot')return
  if((voice==='人物说法')!==Boolean(speaker)||speaker&&!evidence[speaker-1])
    throw Error('人物说法须另核署名引文，其他来源不能添加署名')
  if(![action,...holders,...qualification?[qualification]:[]].every(s=>quote.includes(s)&&text.includes(s)))
    throw Error('权责动作、适用主体和限定词须逐字出自主张引文并保留在本项文字中')
  const qualifiers=quote.match(ruleLimits)??[]
  if(qualifiers.some(word=>!qualification?.includes(word)))
    throw Error('规则原文包含限定，请保留适用限定词')
  if(/一般|通常|原则上|往往/u.test(quote)&&/仅限|唯有|只有|只能|唯一|一律|绝无例外/u.test(text)&&
     !/仅限|唯有|只有|只能|唯一|一律|绝无例外/u.test(quote))
    throw Error('不能把一般性规则改成排他结论')
}

// Fingerprints and comparisons must survive JSON object key reordering.
export function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key,stable(value[key])]))
  return value
}
export function digest(text) { return createHash('sha256').update(text).digest('hex') }
export function fingerprint(value) { return digest(JSON.stringify(stable(value))) }

export function identity(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 120) throw Error('需要调用方绑定的身份')
  return value.trim()
}

