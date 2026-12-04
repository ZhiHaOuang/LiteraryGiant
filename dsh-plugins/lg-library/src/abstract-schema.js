import contracts from './contracts.json' with { type: 'json' }

export const sections = [
  { id: 'people', title: '人物', libraries: ['CharacterArc'], description: '角色在压力下作出的选择，以及选择留下的改变。' },
  { id: 'plot', title: '情节', libraries: ['EventsLibrary', 'PayoffAngst', 'EmotionRhythm'], description: '事件的因果、情绪的累积，以及回报落下的位置。' },
  { id: 'world', title: '环境', libraries: ['Worldview'], description: '约束人物行动的规则、资源与代价。' },
]

export const libraryNames = {
  CharacterArc: '人物弧', EventsLibrary: '事件机制', PayoffAngst: '爽虐点',
  EmotionRhythm: '情绪节奏', Worldview: '世界观',
}

export const fieldNames = {
  arc_scope: '弧线范围', initial_state: '初始状态', external_pressure: '外部压力', turning_choice: '转折选择',
  final_state: '最终状态', arc_function: '叙事作用', relationship_consequence: '关系变化',
  event_trigger: '触发条件', event_action_sequence: '行动顺序', event_consequence: '事件后果', state_change: '局势变化',
  pressure_setup: '压力铺垫', delay_mechanism: '延迟机制', release_or_damage_action: '释放或伤害',
  reader_reward_or_pain: '读者感受', required_emotional_setup: '情绪前提',
  rhythm_scope: '节奏范围', emotion_start: '起始情绪', tension_accumulation: '张力累积', delay_method: '延迟手法',
  release_position: '释放位置', post_release_hook: '后续悬念', reader_state_change: '读者状态变化',
  stable_rule: '稳定规则', rule_scope: '适用范围', resource_or_permission: '资源与权限', constraint: '约束',
  enforcement_mechanism: '执行机制', cost: '代价', affected_choices: '受影响的选择', repeatability: '重复适用条件',
  resource_distribution_logic: '资源分配', cost_model: '代价机制', who_benefits: '受益方',
  who_is_constrained: '受限方', story_conflicts_enabled: '催生的冲突',
  scene_context: '场景处境', before_state: '起始局面', immediate_goal: '当前目标', active_obstacle: '阻碍',
  stakes: '利害', available_resources: '可用资源', causal_chain: '因果链', step: '步骤', action: '行动',
  cause: '起因', effect: '影响', decision_owner: '决策者', turning_point: '转折点', event: '事件',
  why_it_changes_direction: '转向原因', new_information_or_resource: '新增信息或资源', after_state: '事后局面',
  overall_change: '整体变化', relationship_change: '关系变化', power_change: '力量变化', goal_change: '目标变化', new_hook: '新悬念',
  emotional_setup: '情绪铺设', pressure_evidence: '压力表现', reader_expectation: '读者预期',
  character_awareness: '知情范围', avoidability: '可避免性', delay_beats: '延迟节拍', release_beat: '释放时刻',
  payoff_visibility: '回报可见范围', residual_emotion: '余留情绪', failure_conditions: '失效条件',
  arc_path: '人物历程', initial_belief: '起始信念', initial_behavior: '起始行为', arc_nodes: '弧线节点',
  phase: '阶段', pressure: '压力', choice: '选择', consequence: '后果', failed_choices: '失效的选择',
  new_behavior: '新的行为', relationship_confirmation: '关系印证', regression_risk: '回退风险',
  emotion_beats: '情绪节拍', beat_index: '节拍', reader_emotion: '读者情绪', intensity: '强度',
  information_state: '信息状态', tension_delta: '张力变化', release_delta: '释放变化', hook_type: '悬念类型',
  rule_application: '规则运作', rule_statement: '规则表述', enforcement: '执行方式', exception: '例外',
  exploit: '利用方式', affected_groups: '受影响群体', event_examples: '事件实例', chunk_id: '来源片段', application: '实际作用',
  portable_core: '可迁移要点', fusion_hooks: '组合线索',
}

export const focusFields = library => contracts.libraries[library].focus_fields
export const instanceShape = library => ({
  ...contracts.INSTANCE_CARD_PROMPT_SCHEMAS[library], portable_core: [], fusion_hooks: [],
})

const labels = {
  emerging_pattern: '萌芽模式', universal_pattern: '通用模式', book_evidence: '作品内证据',
  cross_book_candidate: '跨书候选', multi_book_candidate: '多书候选', needs_cross_book_support: '待跨书复核',
  weak: '弱关联', candidate: '候选关联', strong: '强关联', supported: '有支持', confirmed: '已确认',
  protagonist_arc: '主角弧', supporting_arc: '配角弧', relationship_arc: '关系弧',
  leadership_arc: '领导者弧线', ability_growth_arc: '能力成长弧', plot_cycle: '情节周期',
  stage_curve: '阶段曲线', book_curve: '全书曲线', individual_body: '个体身体',
  society_system: '社会体系', cosmic_cycle: '世界运行周期', institution: '制度',
  public: '公开', private: '私下', relational: '关系层面', systemic: '体系层面',
  reader_only: '仅读者知情', character_only: '仅人物知情', shared: '双方知情', uncertain: '未确定',
}
export const displayValue = value => Object.hasOwn(labels, value) ? labels[value] : value
