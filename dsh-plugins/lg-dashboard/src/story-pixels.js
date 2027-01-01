import {shapes} from './story-pixel-shapes.js'

// Small corner marks distinguish terms on the same silhouette. Key by the actual term,
// so inserting or reordering vocabulary in StoryData never changes an existing symbol.
const marks={
  target:['01110 10001 10101 10001 01110','眼前目标 阶段目标 目标 视点 仅有意向'],
  person:['00100 01110 00100 01110 11011','受益者 执行者 行动者 信息提供者 适用对象 视角人物 权责主体'],
  minus:['00000 00000 11111 00000 00000','失败代价 短缺 消耗 省略 阻力 约束'],
  fork:['10001 01010 00100 00100 00100','备选行动 支线 群体差异 类别 线索类别 要求类别 分析维度 个案偏离'],
  balance:['00100 11111 10101 10101 00100','取舍 分工 强度 选择状态'],
  cross:['10001 01010 00100 01010 10001','禁忌 失效 终止 盲区 局限 放弃的机会 原归因被推翻 关联被否定 例外被否定 明确废止'],
  bolt:['00111 01100 11110 00100 01000','触发 关键行动 行动 现场改变 异常天气'],
  key:['01110 01010 01110 00100 00111','必要条件 成立条件 通行条件 使用门槛 准入 有条件适用 失效条件'],
  check:['00001 00011 10110 11100 01000','直接结果 正文回收 局部兑现 现行用途 结果 实际回收 生效 实际对应事件 已发生 已解决 已回收 通常适用'],
  clock:['01110 10101 10111 10001 01110','延迟后果 耗时 持续时间 已搁置 暂时中止'],
  left:['00100 01000 11111 01000 00100','先于 倒叙 旧用途 入场局面 入场状态 开场状态'],
  right:['00100 00010 11111 00010 00100','晚于 顺叙 后章承接 离场局面 运输'],
  equal:['00000 11111 00000 11111 00000','同时 停顿 局部位置'],
  query:['01110 10001 00010 00100 00100','顺序未定 未决结果 人物未知 未决问题 尚无定论 推测关联 待解 疑似铺垫 条件待核'],
  star:['00100 10101 01110 10101 00100','预叙 读者预期 首次露面 准备揭示 场景作用'],
  plus:['00100 00100 11111 00100 00100','补叙 改建 维护 例外条件 例外 特定例外'],
  frame:['11111 10001 10101 10001 11111','场景 区域 所属场景 设施 辖区 作用范围 适用领域 适用限定'],
  lines:['11111 00000 11100 00000 11111','概述 一次概括多次 叙述者 信息内容 规则内容 描述 要求内容 消息来源'],
  steps:['00011 00010 01110 01000 11000','逐次叙述 进展 步骤 路程 部分解决 部分回收'],
  echo:['11100 00100 00111 00001 00111','一事多述 再次提示 反复意象 遗存 别名'],
  gap:['11011 10001 00000 10001 11011','缺失前因 遮挡 边界 局部失效'],
  eye:['00000 01110 10101 01110 00000','读者已知 可见效果 感官线索'],
  wedge:['00001 00011 00111 01111 11111','有限视角 规划层次 铺垫'],
  loop:['01111 10000 10110 10010 01110','解释修正 申诉 替代 重新打开 恢复适用'],
  flag:['11110 11111 11110 10000 10000','计划回收 预期回收 来源 权属 指令已下达'],
  chain:['01100 10010 01110 01001 00110','汇合点 相关记录 相关对象 信用 参与者 明示因果'],
  bars:['10000 10100 10101 10101 10101','连带影响 预期变化 分析意见 可听范围'],
  trail:['10000 11000 00100 00011 00001','离场痕迹 结束状态'],
  leaf:['00011 01111 11110 11100 10000','物候 动机 人物感受'],
  sun:['10101 01110 11011 01110 10101','季节 仪式'],
  wave:['00000 01001 10110 01001 10110','水文'],
  gate:['11111 10001 10001 10001 11011','出入口 继续隐藏'],
  pin:['01110 10101 01110 01110 00100','场所 地点'],
  coin:['01110 11101 10101 10111 01110','报酬'],
  tool:['10001 10001 01110 00100 00100','工具'],
  book:['11011 10101 10101 10101 11011','习俗 呈现方式 名称'],
  up:['00100 01110 10101 00100 00100','上级规划 主线'],
}

const termMarks=new Map()
for(const [name,[,terms]] of Object.entries(marks)){
  for(const term of terms.split(' '))termMarks.set(term,name)
}

export function pixelSpec(facet,term){
  return {shape:shapes[facet]?facet:'entity',mark:termMarks.get(term)}
}

// Compile just the visible motifs once; each shade is one path, not one node per pixel.
const compiled=new Map()
function paintRuns(rows,paint){
  let path=''
  for(const [y,row] of rows.entries()){
    for(let x=0;x<row.length;){
      const start=x,ink=row[x++]
      while(x<row.length&&row[x]===ink)x++
      if(ink===paint)path+='M'+start+' '+y+'h'+(x-start)+'v1h-'+(x-start)+'z'
    }
  }
  return path
}
export function shapePaths(id){
  if(!compiled.has(id)){
    const rows=shapes[id].trim().split(/\s+/u)
    compiled.set(id,['x','o','+','*'].map(paint=>paintRuns(rows,paint)))
  }
  return compiled.get(id)
}
export function markPath(id){
  if(!compiled.has(id+'!'))compiled.set(id+'!',paintRuns(marks[id][0].split(' '),'1'))
  return compiled.get(id+'!')
}
