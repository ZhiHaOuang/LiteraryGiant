// Fictional payloads only. These never enter a book. Field order and limits come from Books.
export const recordExamples={
  event:{actors:['shen-zhi','boatman'],location:'south-pier',action:'沈枝把药箱交给船工。',outcome:'药箱随末班船离岸。',motivation:'北岸的退热药只够用到今夜。',scene:'departure'},
  thread:{question:'谁在签收簿上按了指印？',thread_kind:'mystery',progress:'open',setup_records:['receipt'],planned_payoff:'沈枝认出指印上的缺口。',actual_payoff:[]},
  revelation:{proposition:'接箱人的拇指缠着药布。',presentation:'hint',speaker:null,about_record:'receipt'},
  plan:{level:'chapter',parent:null,objective:'沈枝认出指印。',steps:['取回签收簿。','比对旧伤。'],expected_changes:['缩小嫌疑范围。'],constraints:['不切换视角。'],reveal:['指印有缺口。'],withhold:['接箱人的动机。'],selection:'option',realized_events:[]},
  analysis:{dimension:'logic',assessment:'药箱已经送到，签收人却仍待核实。',limitations:['只有船工一人的证词。'],about:['receipt']},
  requirement:{category:'viewpoint',instruction:'本章只写沈枝亲眼所见。',strength:'must',targets:['departure']},
  world_rule:{statement:'封渡时只有持红签的药船可以通行。',domain:'旧盐埠',conditions:['渡口封航。'],exceptions:[]},
  entity:{entity_kind:'place',name:'旧盐埠',aliases:['北埠'],description:'药铺后街的两层石码头。'},
  scene:{pov:'apprentice',narrator:'第三人称',location:'old-pier',participants:['boatman','apprentice'],purpose:'留下接箱人的线索。',opening:'船刚靠埠。',ending:'阶缝里落下一角红蜡。'}
}

// Chinese labels apply only to enum values. Free text, including English names, is preserved.
const terms={
  character:'人物',group:'组织',place:'地点',object:'物品',concept:'概念',
  believes:'相信',doubts:'怀疑',denies:'否认',uncertain:'不确定',experience:'亲历',told:'听说',read:'阅读',inference:'推断',unknown:'未知',
  narration:'旁白',statement:'陈述',hint:'暗示',correction:'纠正',reveal:'揭晓',
  conflict:'冲突',mystery:'悬念',foreshadowing:'伏笔',relationship:'关系',goal:'目标',
  possible:'可能',open:'未解决',resolved:'已回收',abandoned:'已放弃',
  book:'全书',arc:'阶段',chapter:'章节',scene:'场景',option:'备选',selected:'选定',cancelled:'取消',
  desire:'欲望',value:'价值观',fear:'恐惧',behavior:'行为',voice:'表达',contradiction:'矛盾',growth:'成长',
  summary:'概括',rhythm:'节奏',emotion:'情绪',style:'文风',theme:'主题',logic:'逻辑',
  viewpoint:'视角',constraint:'约束',preference:'偏好',must:'必须',prefer:'倾向',
  core:'核心',major:'主要',supporting:'配角',minor:'次要',protagonist:'主角',antagonist:'对抗者',mentor:'导师',ally:'伙伴',other:'其他'
}
export const term=value=>Object.hasOwn(terms,value)?terms[value]:value

// Only captions understood by both author panels can label a passage.
const citationLabels={origin:'起点依据',finding:'判断依据',milestone:'进度依据',speaker:'说话人',reported:'转述',event:'事发时间',learned:'得知时间',spoken:'发言场景',claim:'说法',report:'传闻',narration:'叙述依据'}
export const citationRole=roles=>Array.isArray(roles)?
  Object.keys(citationLabels).filter(key=>roles.includes(key)).map(key=>citationLabels[key]).join('、'):''

export function summaryCitations({freshness,sourcePositions}){
  if(freshness!=='current'||!Array.isArray(sourcePositions))return []
  const chapters=new Map()
  for(const position of sourcePositions){
    const {chapter,scene,paragraph,sceneParagraph}=position??{}
    const local=scene!==undefined
    if(local?paragraph!==undefined:sceneParagraph!==undefined)return []
    const coordinates=local?[chapter,scene,sceneParagraph]:[chapter,paragraph]
    if(!coordinates.every(n=>Number.isSafeInteger(n)&&n>0))return []
    const role=citationRole(position.roles)
    const label=(role?role+' · ':'')+'第 '+chapter+' 章'+(local?' · 场景 '+scene:'')
    if(!chapters.has(label))chapters.set(label,new Set())
    chapters.get(label).add(local?sceneParagraph:paragraph)
  }
  return [...chapters].map(([label,positions])=>label+' · 第 '+[...positions].join('、')+' 段')
}
