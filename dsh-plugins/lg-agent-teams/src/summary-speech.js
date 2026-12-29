import {chapterPoint} from './manuscript.js'

// A dialogue can span several paragraphs of one scene. Inspect it in
// context, then project only the intersecting text back onto the cited
// paragraph. Do not import a preceding scene's unfinished quotation.
const quoted=/“[^”]+”|「[^」]+」|『[^』]+』|"[^"]+"/gu
const intro=/(?:^|[\n：，。！？:,]|说|答道|问道|喊道|说道|解释道|低声道|补充道)[ \t]*$/u
// Strong, sentence-local signals of indirect speech. The verifier still
// decides the speaker and the reliability of a report.
const report=/(?:^|[，。！？,!?；;])\s*(?:(?:据说|相传|听说|传闻|传言)(?![里中的])[，,：:]?|据[\p{Script=Han}·]{1,16}(?:所说|所言|所述|透露)[，,：:]?|[\p{Script=Han}·]{1,24}(?:(?<![小假学])说|说道|答道|声称|宣称|解释道|补充道|转述)[，,：:])/gu

// Test only a short, adjacent speech tag. A name elsewhere in the same
// paragraph is neither a speaker nor an addressee by default.
const tagEnd=/(?:[说答问喊讲道称]|解释|转述|表示|回答|补充|所述|所言|透露)$/u
function speechTag(text,start,end){
  const first=text.slice(Math.max(0,start-64),start).replace(/[，,:：\s]+$/u,'').split(/[，,。！？；;!?“”「」『』"\n]/u).at(-1)
  if(first&&tagEnd.test(first))return first
  if(end==null)return
  const tail=text.slice(end,end+64)
  const last=tail.split(/[，,。！？；;!?：:“”「」『』"\n]/u)[0].trim()
  if(tagEnd.test(last)&&!tail.trimStart().slice(last.length).match(/^\s*[：:]\s*[“「『"]/u))return last
}

// Decline to infer a name from a pronoun, an action or a delivery cue.
// Only challenge short, local signatures. Never choose another speaker.
const signature=/^(?:据|这时|随后|只听)?([\p{Script=Han}·]{2,4}?)(?:(?:朝|对|向|冲|跟)(?:着)?[\p{Script=Han}·]{1,8})?(?:又|才|便|开口|抢着|接着|轻声|低声|大声|小声|缓缓)*(?:所说|所述|透露|所言|说道|答道|问道|喊道|解释道?|补充道?|回答说?|转述|声称|宣称|表示|说|答|问|喊|讲|道)$/u
function competingSignature(tag,speaker){
  if(tag.includes(speaker))return false
  const name=signature.exec(tag)?.[1]
  if(!name||/[他她它我你您谁着了地的又才再]/u.test(name))return false
  if(/^(?:[对向朝冲跟这那]|有人|一人|众人|两人|来人|大家|自己|继续|据说|听说|不知|没有|随口|接着|然后|忽然|突然|点头|摇头|低声|轻声|大声|小声)/u.test(name))return false
  return !/(?:[来去过道后前然完接声话口便还]|片刻|半晌|良久|一会儿?|许久|一阵)$/u.test(name)
}

// Only flag a literal, single-sentence claim if the selected marker
// belongs elsewhere. Leave paraphrases and linked introductions to
// the independent reader. An actor's name does not by itself report speech.
function separateClaim(text,quote,marker,speaker){
  if(!marker||!text?.includes(marker))return false
  const claim=quote.trim().replace(/^[“「『"]|[。！？!?」』”"]+$/gu,'')
  if(claim.length<4||!text.includes(claim)||/[。！？!?\n]/u.test(claim))return false
  const words=speaker?marker.replace(speaker,''):marker
  if(tagEnd.test(words)||/[：:]|说法|传闻|相传|传言|听闻|谣言|据传|所述|看法|证词|转告|声称|消息|版本/u.test(words))return false
  return !text.split(/[。！？!?\n]/u).some(line=>line.includes(marker)&&line.includes(claim))
}

export function speechObjection(lines,{voice,at,quote,marker,speaker},text){
  if(voice==='人物说法'&&speaker?.trim()&&marker?.includes(speaker)&&
    !/[\p{L}：:]/u.test(marker.replace(speaker,'')))
    return '只有姓名不能说明后文出自此人。请保留完整归属短语或直接引语的署名，核实后再审。'
  if(voice!=='叙述明示'&&separateClaim(text,quote,marker,speaker))
    return '摘要把原话和归属标记分成了不相连的两句。请核实来源，并在这句话中写明谁的说法或传闻性质。'
  if(voice==='传闻'&&marker&&quote.includes(marker.trim())&&!/[传闻说谣据听称]/u.test(marker))
    return '这段标记只是主张中的文字。请标出摘要中说明传闻性质的原词。'
  for(const span of lines){
    if(span.at!==at||!span.tag)continue
    if(!overlapsSpeech(span,quote)){
      if(span.tag.includes(quote.trim()))return '署名不能单独作为规则的依据。请引用主张本身，只有另有直接叙述才能认定为叙述明示。'
      continue
    }
    if(voice!=='人物说法'||!speaker)continue
    if(competingSignature(span.tag,speaker))
      return '该引文紧邻的发言署名与所选人物不一致。请核实本句的发言人，必要时补引含署名的完整话语，不能借用另一句话的署名。'
    const pos=span.tag.lastIndexOf(speaker)
    if(pos<1)continue
    const left=span.tag.slice(0,pos),right=span.tag.slice(pos+speaker.length)
    if(/(?:朝|对|向|冲|跟)(?:着)?$/u.test(left)&&/^(?:轻声|低声|大声|小声)?(?:说|答|问|喊|讲|解释|补充|回答)(?:道)?$/u.test(right))
      return '署名指向句中听者。请核对这句话实际由谁说出，无法确定时退回。'
  }
}

export function speechContext(source,point){
  const chapter=source.chapters.find(c=>c.number===point.chapter)
  const i=point.paragraph-1,line=chapter?.paragraphs[i]
  if(!line)return
  const scene=chapter.scenes?.find(s=>s.offset<=i&&i<s.offset+s.count)
  const startAt=scene?.offset??0,endAt=scene?startAt+scene.count:chapter.paragraphs.length
  const text=chapter.paragraphs.slice(startAt,endAt).join('\n')
  let left=0
  for(let n=startAt;n<i;n++)left+=chapter.paragraphs[n].length+1
  const spans=[]
  let outside=line
  for(const match of text.matchAll(quoted)){
    const first=match.index,last=first+match[0].length-1
    if(first>=left+line.length)break
    if(last<left)continue
    const a=Math.max(0,first-left),b=Math.min(line.length,last+1-left)
    outside=outside.slice(0,a)+' '.repeat(b-a)+outside.slice(b)
    if(!intro.test(text.slice(Math.max(0,first-16),first)))continue
    if(!/[。！？，,：:\n]/u.test(match[0])&&/^(?:是|指的是|这个名字|一词|的)/u.test(text.slice(last+1)))continue
    spans.push({start:Math.max(0,first+1-left),end:Math.min(line.length,last-left),tag:speechTag(text,first,last+1)})
  }
  for(const match of outside.matchAll(report)){
    const start=match.index+match[0].length
    // A direct quotation already has an explicit end. Masking it must
    // not make the following narration look like the verb's object.
    if(/^[ \t]*[“「『"]/.test(line.slice(start)))continue
    const stop=outside.slice(start).search(/[。！？；;!?]/u)
    const end=stop<0?line.length:start+stop
    if(outside.slice(start,end).trim())spans.push({start,end,tag:speechTag(line,start)})
  }
  return {line,outside,spans}
}

// A short citation may start in the attribution and end mid-speech.
export function overlapsSpeech({line,start,end},quote){
  if(!quote)return false
  let pos=line.indexOf(quote,Math.max(0,start-quote.length+1))
  while(pos>=0&&pos<end){
    if(/[\p{L}\p{N}]/u.test(line.slice(Math.max(start,pos),Math.min(end,pos+quote.length))))return true
    pos=line.indexOf(quote,pos+1)
  }
  return false
}

export function reportedLines(source,target){
  if(source.summary_target.section!=='world'||target?.status!=='pending')return []
  const lines=[]
  for(const [index,e] of target.changes[0].after.evidence.entries()){
    const p=chapterPoint(source,e)
    const context=p&&speechContext(source,p)
    if(!context)continue
    const {line,spans}=context
    for(const {start,end,tag} of spans){
      if(overlapsSpeech({line,start,end},e.quote))
        lines.push({reference:index+1,at:'c'+p.chapter+'p'+p.paragraph,line,start,end,tag,speech:line.slice(start,end)})
    }
  }
  return lines
}
