import {sourceVoices,trackDraftLimit} from '../../lg-books/src/story-data/narrative-fields.js'
import {tracks,trackFor,progressModule,ruleModule,domainLabel} from './narrative-items.js'
import contract from './contract.json' with {type:'json'}

// Display the persisted change contract, not the creative guide's example
// limits. A drafting tool may impose a smaller first-write budget.
export function reviewedField(module,id){
  const change=contract.$defs.change.properties
  const track=trackFor(module)
  const key=module===progressModule?'focus':module===ruleModule?'holders':track?'start':null
  if(!key)return
  const field=id==='text'?change.text:change.fact.oneOf.find(v=>v.required.includes(key)).properties[id]
  if(track&&id==='text')return {hint:'入库 ≤'+field.maxLength,rule:
    'Agent 每项摘要限 '+trackDraftLimit+' 字。资料库单项上限 '+field.maxLength+' 字。原文证据另存，不计入摘要。'}
  if(track&&id==='timing')return {hint:'转述时分列',rule:'所述事项须有发言原引。事发、报告人得知、发言场景分别引用时间短语，未交代的时点留空。'}
  if(track&&['start','scope'].includes(id))return {hint:(id==='start'?'短句':'范围')+' ≤'+field.maxLength}
  if(track&&id==='stage')return {hint:'单选 · '+track.stages.length+' 项',rule:track.stages.join(' / ')}
  if(track&&id==='result')return {hint:'≤'+field.maxLength,rule:
    track.stages.some(s=>s==='待解'||s==='疑似铺垫')?'待解或疑似铺垫时留空，判断引文同起点。其余阶段须注明结果和依据。':'写明判断与依据，不省略限定条件。'}
  if(field.enum)return {hint:'单选 · '+field.enum.length+' 项',
    rule:field.enum.join(' / ')+(id==='voice'?'。人物说法须另标署名引文序号，可与主张同段。':'')+
      (track&&id==='voice'?reviewedField(module,'timing').rule:'')}
  if(field.items)return {hint:field.minItems+'–'+field.maxItems+' 项',
    rule:'每项最多 '+field.items.maxLength+' 个字符，按原文顺序，不重复。'}
  if(field.type==='integer')return {hint:field.minimum+'–'+field.maximum,
    rule:'在本次登记的引文中从 1 编号，指向直接依据，不得超过实际引文数。'}
  return {hint:(id==='text'?'入库':id==='qualification'?'选填':'短词')+' ≤'+field.maxLength,
    ...id==='qualification'&&{rule:'原文有适用限定时须保留原词，无明示限定才可省略。'}}
}

// Literary reading and writing guides. The Books record catalog is listed separately.
const part=(id,label,example,shape='label')=>({id,label,shape,example})
const options=(...choices)=>({choices})
function facet(id,label,terms,purpose,...parts){
  // Terms are guide vocabulary. Only explicit members describe the example record.
  const members=parts.map(({id,label,shape})=>({id,label,shape}))
  const example=Object.fromEntries(parts.map(({id,example})=>[id,example]))
  return {id,label,terms,purpose,shape:{members},example}
}

// Read-only examples of the host-owned review slots. Their citation
// numbers are local to the example, never transferable to a book.
const changes={
  '因果关系':['明示因果','潮水冲毁栈桥','末班船停航','栈桥被潮水冲毁，末班船因此停航。'],
  '未决事项':['部分解决','药箱能否送达北岸','已装船，尚未确认签收','药箱已装船，北岸是否收到仍待核实。'],
  '伏笔':['已回收','窗台上残留半枚铜钱','船工拿出另半枚相认','船工用半枚铜钱验明身份，呼应窗台上的半枚铜钱。','分析推断'],
  '适用条件':['有条件适用','渡船夜航须持通行令','汛期且日落后','南渡口汛期日落后凭令通行。','叙述明示','南渡口'],
  '规则例外':['特定例外','封航期间船只不得过河','持救援旗的医船获准通行','南渡口封航令明确豁免持救援旗的医船。','叙述明示','南渡口封航期间'],
  '失效机制':['暂时中止','夜航须持通行令','救援期间暂停查验，结束后恢复','南渡口在救援期间暂停夜航查令。','叙述明示','南渡口救援期']
}

export function trackGuides(section){
  return tracks.filter(t=>t.section===section).map(({module:id,label,first,last,stages,guide})=>{
    const [stage,start,result,text,voice='叙述明示',scope]=changes[label]
    return {id,label,reviewed:true,facets:[
      facet(id.slice(7),label,stages,guide+' 有转述时，分记事发、报告人得知与发言的时间和原引，未交代的时间保留未知。',
        part('text','事项',text,'sentence'),
        part('start',first,start,'sentence'),
        part('result',last,result,'sentence'),
        ...scope?[part('scope','适用范围',scope,'sentence')]:[],
        part('stage','当前判断',stage,options(...stages)),
        part('voice','消息来源',voice,options(...sourceVoices)),
        part('anchor','起点引文序号',1,'integer'),
        part('claim','判断引文序号',2,'integer'))
    ]}
  })
}

export const progressGuide={id:progressModule,label:domainLabel(progressModule),reviewed:true,facets:[
  facet('progress','事件进度',['仅有意向','指令已下达','已发生','尚无定论'],
    '每个事件单独更新。指令已下达只说明交办，执行与结果仍须另核。主张序号指本版引文，旧版保留原依据。',
    part('text','事项','总管已命船工送药，是否送达尚未核实。','sentence'),
    part('focus','核对动作','总管命船工送药'),
    part('stage','进度','指令已下达',options('仅有意向','指令已下达','已发生','尚无定论')),
    part('claim','主张引文序号',2,'integer'))
]}
export const ruleGuide={id:ruleModule,label:domainLabel(ruleModule),reviewed:true,facets:[
  facet('attribution','规则归属',['权责主体','适用限定','消息来源'],
    '规则主体与消息来源分开。无明示限定可省略，人物说法另引署名，独立审查后保留各版依据。',
    part('text','事项','通行令通常由渡头或巡检签发。','sentence'),
    part('action','权责动作','签发'),
    part('holders','适用主体',['渡头','巡检'],'labels'),
    part('qualification','适用限定','通常'),
    part('voice','消息来源','叙述明示',options('叙述明示','人物说法','传闻')),
    part('claim','主张引文序号',1,'integer'))
]}

export const plotGroups=[
  {id:'plot.causality',label:'行动与因果',facets:[
    facet('stakes','目标与利害',['眼前目标','受益者','失败代价'],
      '写清这一段行动要改变什么，以及失败会让谁失去什么。',
      part('goal','眼前目标','末班船离岸前送出药箱','sentence'),
      part('beneficiaries','受益者',['北岸药铺','候诊病人'],'labels'),
      part('risk','失败代价','药铺今夜就会断药。','sentence')),
    facet('choice','阻碍与取舍',['阻力','备选行动','取舍','放弃的机会'],
      '找出让人物必须作选择的障碍，并记下选定一路所放弃的可能。',
      part('barrier','阻力','仅余一个船位'),
      part('options','可选行动',['亲自押船','托人送药'],'labels'),
      part('decision','取舍','把药箱托给船工'),
      part('cost','放弃的机会','当面核对签收人')),
    facet('consequence','因果与余波',['触发','必要条件','直接结果','延迟后果'],
      '指出前一件事怎样使后一件事成为可能，并区分立即出现和后来显现的后果。',
      part('trigger','触发','药箱抵达北岸'),
      part('effect','直接结果','陌生人按指印签收。','sentence'),
      part('later','后续影响','沈枝次日过河查账。','sentence')),
  ]},
  {id:'plot.time',label:'时序与节奏',facets:[
    facet('chronology','事件先后与并行',['先于','同时','晚于','顺序未定'],
      '排列故事中有文本依据的先后与重叠，保留尚无法排序的事件。',
      part('event','事件','渡船靠岸'),
      part('order','顺序','先于',options('先于','同时','晚于','顺序未定')),
      part('reference','参照事件','药箱签收')),
    facet('order','讲述顺序',['顺叙','倒叙','预叙','补叙'],
      '比较事件发生的位置和正文第一次讲出它的位置。',
      part('event','事件','托付药箱'),
      part('time','发生时间','前一晚'),
      part('mode','讲述方式','倒叙',options('顺叙','倒叙','预叙','补叙'))),
    facet('duration','展开与省略',['场景','概述','省略','停顿'],
      '比较故事经过的时间和正文给它的篇幅，辨认被放慢或略过的部分。',
      part('span','经过时间','半个时辰'),
      part('subject','内容','渡船过河'),
      part('mode','篇幅处理','概述',options('场景','概述','省略','停顿'))),
    facet('frequency','重复与复述',['逐次叙述','一次概括多次','一事多述'],
      '区分事情反复发生与同一件事被多次讲述，避免重复计入经历。',
      part('event','事件','药箱交接'),
      part('occurrences','发生次数',1,'integer'),
      part('accounts','讲述次数',2,'integer'),
      part('speakers','讲述人',['船工','徒弟'],'labels')),
  ]},
  {id:'plot.disclosure',label:'线索与揭示',facets:[
    facet('question','悬念与疑问',['未决结果','缺失前因','读者预期'],
      '写出读者此刻等待哪个结果，或正试图解释哪件已经发生的事。',
      part('clue','现有线索','签收簿上的指印'),
      part('unknown','待解问题','当晚是谁接走了药箱？','sentence'),
      part('status','进展','未解',options('未解','部分解开','已解'))),
    facet('knowledge','知情差与误导',['读者已知','人物未知','有限视角','解释修正'],
      '在特定章节比较读者与人物各自能见的证据，定位误判何时有了修正依据。',
      part('holder','视角人物','沈枝'),
      part('seen','读者已见','接箱人的拇指缠着药布。','sentence'),
      part('unknown','人物未知','伤者的身份')),
    facet('payoff','铺垫与回收',['首次露面','再次提示','计划回收','正文回收'],
      '将前文细节连到后来的作用，分别记录预想的兑现和正文已经写出的兑现。',
      part('clue','线索','徒弟拇指受伤'),
      part('setup','铺垫章节',2,'integer'),
      part('payoff','回收章节',9,'integer'),
      part('status','回收状态','正文回收',options('计划回收','正文回收'))),
  ]},
  {id:'plot.arcs',label:'篇章与线索推进',facets:[
    facet('turn','场景转折',['入场局面','关键行动','离场局面'],
      '对照场景首尾，指出哪次行动改变了人物接下来可以做的事。',
      part('before','入场','沈枝准备亲自押船。','sentence'),
      part('action','关键行动','托船工送药'),
      part('after','离场','交接的凭据只剩签收簿。','sentence')),
    facet('braid','主支线交汇',['主线','支线','汇合点','连带影响'],
      '找到两条行动线共享的人、物或决定，说明一条线何时改变另一条线。',
      part('main','主线','追查签收人'),
      part('side','支线','徒弟讨工钱'),
      part('join','交汇点','当夜的值班簿'),
      part('impact','影响','沈枝拿到了值班名单。','sentence')),
    facet('handoff','阶段兑现与章际承接',['阶段目标','局部兑现','未决问题','后章承接'],
      '指出本章回答了什么、留下了什么，以及后章靠哪件具体的事接续。',
      part('goal','阶段目标','送药到北岸'),
      part('resolved','本章兑现','药铺来信报平安。','sentence'),
      part('next','后章承接','核对信中夹回的签收页。','sentence')),
  ]},
]

export const environmentGroups=[
  {id:'world.space',label:'地点与通行',facets:[
    facet('layout','空间层级与边界',['区域','场所','局部位置','边界'],
      '从较大区域定位到动作真正发生的地点，说明门槛或边界在哪里。',
      part('region','区域','北岸'),
      part('place','场所','旧盐埠'),
      part('position','具体位置','上层石阶'),
      part('boundary','边界','临水石栏')),
    facet('route','路线与可达性',['出入口','路程','耗时','通行条件'],
      '记录从一地到另一地可走的路，以及它在当前条件下需要多久。',
      part('from','起点','南岸渡口'),
      part('to','终点','旧盐埠下层'),
      part('via','交通方式','渡船'),
      part('duration','耗时','半个时辰'),
      part('condition','通行条件','落潮前')),
    facet('history','地点沿革',['旧用途','遗存','改建','现行用途'],
      '保留旧格局在当前场景仍然起作用的痕迹。',
      part('site','地点','旧盐仓'),
      part('past','原用途','卸盐'),
      part('present','现用途','药铺'),
      part('remains','遗存',['下层卸货门','石阶'],'labels')),
  ]},
  {id:'world.material',label:'自然与物质条件',facets:[
    facet('cycles','季候与生态',['季节','水文','物候','异常天气'],
      '区分反复出现的自然条件和一次异常，写出它对行动的具体影响。',
      part('season','季节','入秋'),
      part('usual','常态','下层石阶露出三级。','sentence'),
      part('deviation','异常','河水未退'),
      part('impact','影响','渡船只能靠上层。','sentence')),
    facet('supply','资源与供应',['来源','运输','短缺','替代'],
      '沿着人物要用的一样东西追到来源和瓶颈，说明断供后还有什么选择。',
      part('resource','物资','灯油'),
      part('delivery','运输','南岸渡船'),
      part('shortage','断供条件','停渡三日'),
      part('alternative','替代','向祠堂借蜡烛')),
    facet('infrastructure','设施与技术',['工具','设施','维护','使用门槛'],
      '说明现有设施能完成什么、由谁维护，以及谁能用得上。',
      part('tool','设施','旧绞盘'),
      part('purpose','用途','吊运药箱'),
      part('keeper','管理人','值班船工'),
      part('access','使用条件','先到船行取摇柄。','sentence')),
  ]},
  {id:'world.society',label:'制度与日常',facets:[
    facet('power','权力与管辖',['权属','辖区','执行者','申诉'],
      '标出谁有权定规、谁实际执行，以及争议应由谁处理。',
      part('authority','权属','县衙'),
      part('area','辖区','旧盐埠'),
      part('operator','执行者','船行'),
      part('appeal','申诉途径','向县衙申请减税。','sentence')),
    facet('custom','礼俗与禁忌',['习俗','仪式','禁忌','群体差异'],
      '记录特定群体在具体场合的惯例，以及当地人如何理解破例。',
      part('group','群体','旧盐埠船户'),
      part('occasion','场合','新船首航'),
      part('rule','惯例','空出船头位祭河。','sentence'),
      part('response','破例处理','请乘客换座')),
    facet('livelihood','生计与交换',['分工','报酬','信用','准入'],
      '说明人靠什么生活、凭什么交易，钱以外还有哪些取得资源的条件。',
      part('service','交易','药材运输'),
      part('client','交易对象','熟客'),
      part('proof','凭据','药铺账签'),
      part('settlement','结算','月底结清')),
  ]},
  {id:'world.rules',label:'世界规则与边界',facets:[
    facet('trigger','机制与触发',['成立条件','触发','可见效果'],
      '把一条规则写成能在场景里检验的条件与结果。',
      part('mechanism','机制','潮镜传字'),
      part('conditions','条件',['同一河系','两镜同时浸水'],'labels'),
      part('effect','效果','镜面显出对岸写下的药名。','sentence')),
    facet('limits','上限与代价',['作用范围','持续时间','消耗','失效'],
      '写清机制的极限和每次使用付出的代价，便于复核后续解法。',
      part('scope','能力范围','只传文字'),
      part('unit','计量单位','每页'),
      part('cost','消耗','一层盐晶'),
      part('failure','失效条件','盐晶耗尽')),
    facet('exception','例外与有效期',['例外条件','适用对象','生效','终止'],
      '记下规则在哪个时期、对谁有效，并给已证实的破例划定范围。',
      part('subject','适用对象','旧盐埠支渠'),
      part('start','生效条件','潮水漫过石堰'),
      part('end','终止条件','水位低于石堰'),
      part('exception','例外','支渠内也能收到对岸的字。','sentence')),
  ]},
  {id:'world.perception',label:'场景与感知',facets:[
    facet('sightline','观察位置与盲区',['视点','遮挡','可听范围','盲区'],
      '从在场人物的位置检验可以看见或听见的细节。',
      part('observer','观察者','徒弟'),
      part('position','位置','上层石阶'),
      part('visible','可见','伸出船棚的手'),
      part('audible','可闻','药箱落地声'),
      part('hidden','盲区','接箱人的脸')),
    facet('atmosphere','感官与氛围',['感官线索','反复意象','人物感受'],
      '挑出支撑当下气氛的具体细节，并区分场所本身和人物赋予它的意味。',
      part('sense','感官','听觉',options('视觉','听觉','嗅觉','味觉','触觉','其他')),
      part('cues','线索',['更鼓声','绳结擦过石阶'],'labels'),
      part('feeling','人物感受','徒弟担心赶不上交接。','sentence')),
    facet('scene-change','现场变化与遗留',['入场状态','现场改变','离场痕迹'],
      '记下人物离开后仍然存在、下次回到这里可以核对的变化。',
      part('before','入场','封蜡完整'),
      part('change','变化','药箱磕上石阶，封蜡崩落。','sentence'),
      part('trace','遗留','石缝里的一角红蜡')),
  ]},
]
