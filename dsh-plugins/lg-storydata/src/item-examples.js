// UI samples only. Each point shows a complete example of the affected field
// at that point. Earlier points must never inherit members from the last one.
const point=(at,op,summary,values)=>({at,op,summary,values})
const worker=period=>({name:'船工',period})
const practice={name:'控火',level:'初步掌握',performance:'能让火焰从掌心移向指尖并停留。'}
const uses=['持续供热','水泥煅烧']
const alive={target:'安娜',topic:'生死',conclusion:'安娜还活着。',stance:'相信',method:'亲见'}
const substitute={target:'安娜',topic:'行刑对象',conclusion:'当时被绞死的是替身。',stance:'相信',method:'推断'}

const samples={
  profile:{field:'identity',points:[
    point('任职前','create','沈枝在渡口做船工。',[worker('当前')]),
    point('转任时','update','将船工改为过去身份，称谓和年龄不动。',[worker('过去')]),
    point('同一情节','create','另记当前身份“渡口医师”。',[{name:'渡口医师',period:'当前'},worker('过去')])
  ]},
  ability:{field:'skill',points:[
    point('第 7 章','create','安娜能在掌心生火，移向指尖时仍会失控。',[{name:'控火',performance:'掌心能生火，移动火苗时仍会失控。'}]),
    point('第 9 章','update','火焰能移到指尖并停留，尚未证实熟练。',[practice]),
    point('第 12 章','extend','补入水泥煅烧的用途，保留原有控火表现。',[{...practice,uses}]),
    point('第 15 章','update','多指控火已熟练，训练时不再误燃衣物。')
  ]},
  personality:{field:'trait',points:[
    point('初次核实',null,'沈枝向当事人求证，先记一次行为。',[]),
    point('多次核实','create','出现稳定倾向，登记“谨慎”并附具体表现。'),
    point('再次核实','support','补充出处，沿用原判断。')
  ]},
  state:{field:'knowledge',points:[
    point('第 10 章','create','卡尔目睹行刑，相信安娜已死。',[{...alive,conclusion:'安娜已被绞死。',method:'亲历'}]),
    point('第 13 章 · 重逢','update','亲眼认出安娜，将生死判断改为存活。',[alive]),
    point('第 13 章 · 随后','create','卡尔推断死者是替身，另记“行刑对象”。',[alive,substitute])
  ]},
  experience:{field:'event',points:[
    point('独自靠岸','create','记录沈枝的选择和结果。',[{summary:'沈枝首次独自带船靠岸。',detail:'雾散时师父仍未醒来，她认出旧水线，自己决定转舵，让船靠上北岸。'}]),
    point('再次出航','extend','补入师父允许她独自掌舵的后续影响。')
  ]},
  relation:{field:'bond',points:[
    point('拜师','create','沈枝拜陈舟为师，约定出船前报备。',[{target:'陈舟',kind:'师徒',obligation:'每次出船前须向师父报备。'}]),
    point('托付渡船','update','补充她对陈舟的信任范围，师徒关系不变。')
  ]}
}

export function itemExample(group){
  const sample=group.main&&samples[group.id]
  const field=sample&&group.fields.find(f=>f.id===sample.field)
  // An older local addition may occupy the new knowledge field's id.
  if(!field||!field.shape.members||group.id==='state'&&field.kind!=='belief')return null
  return {field,points:sample.points}
}
