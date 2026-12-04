import React from 'react'
import { displayValue, fieldNames, libraryNames } from './abstract-schema.js'

const orderedFields = new Set(['event_action_sequence', 'causal_chain', 'arc_nodes', 'delay_beats', 'emotion_beats'])
function Value({ value, name }) {
  if (Array.isArray(value)) {
    const List = orderedFields.has(name) ? 'ol' : 'ul'
    return <List className="lgl-values">{value.map((item, index) => <li key={index}><Value value={item}/></li>)}</List>
  }
  if (value && typeof value === 'object') return <Fields fields={value}/>
  return <>{displayValue(value)}</>
}

function Fields({ fields }) {
  return <dl className="lgl-fields">{Object.entries(fields).map(([key, value]) => <div key={key}>
    <dt>{fieldNames[key] ?? key}</dt><dd><Value value={value} name={key}/></dd>
  </div>)}</dl>
}

const diagrams = {
  CharacterArc: ['人物弧线', ['initial_state', 'external_pressure', 'turning_choice', 'final_state']],
  EventsLibrary: ['事件链', ['event_trigger', 'event_action_sequence', 'event_consequence', 'state_change']],
  PayoffAngst: ['压力与回报', ['pressure_setup', 'delay_mechanism', 'release_or_damage_action', 'reader_reward_or_pain']],
  EmotionRhythm: ['情绪节奏', ['emotion_start', 'tension_accumulation', 'delay_method', 'release_position', 'post_release_hook']],
  Worldview: ['规则与约束', ['stable_rule', 'resource_or_permission', 'constraint', 'cost']],
}

function Structure({ detail }) {
  const [title, keys] = diagrams[detail.library]
  const visualFields = keys.filter(key => Object.hasOwn(detail.fields, key))
  const remaining = Object.fromEntries(Object.entries(detail.fields).filter(([key]) => !keys.includes(key)))
  const fieldText = Object.values(detail.fields)
  const world = detail.library === 'Worldview'
  const Nodes = world ? 'ul' : 'ol'
  return <>
    {detail.definition && !fieldText.includes(detail.definition) && <p className="lgl-definition">{detail.definition}</p>}
    {detail.mechanism && detail.mechanism !== detail.definition && !fieldText.includes(detail.mechanism)
      && <div className="lgl-mechanism"><h4>核心机制</h4><p>{detail.mechanism}</p></div>}
    {visualFields.length > 0 && <section className="lgl-diagram" aria-label={title}>
      <h3>{title}</h3>
      <Nodes className={world ? 'lgl-rule-grid' : 'lgl-sequence'}>{visualFields.map(key => <li key={key}>
        <h4>{fieldNames[key]}</h4><div><Value value={detail.fields[key]} name={key}/></div>
      </li>)}</Nodes>
    </section>}
    {Object.keys(remaining).length > 0 && <Fields fields={remaining}/>}
    {!detail.definition && !detail.mechanism && !Object.keys(detail.fields).length && <p className="lgl-empty">暂无结构说明。</p>}
    {[[detail.conditions, '适用条件'], [detail.risks, '失效风险']].map(([items, title]) =>
      items.length > 0 && <section className="lgl-notes" key={title}><h4>{title}</h4>
        <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul></section>)}
  </>
}

function Cases({ items }) {
  if (!items.length) return <p className="lgl-empty">此模式暂无来源实例。</p>
  return <div className="lgl-cases">{items.map(item => <details key={item.id}>
    <summary><strong>{item.name || item.id}</strong><small>{[item.book, ...item.plots].filter(Boolean).join(' · ')}</small></summary>
    {Object.keys(item.fields).length ? <Fields fields={item.fields}/> : <p className="lgl-empty">该实例仅有来源索引。</p>}
  </details>)}</div>
}

function Relations({ items, onFollow }) {
  if (!items.length) return <p className="lgl-empty">此模式暂无已索引的跨库关联。</p>
  return <div className="lgl-relations">{items.map((item, index) => <article key={item.target + '/' + index}>
    <small>{libraryNames[item.library]} · {item.outgoing ? '当前模式 → 关联模式' : '关联模式 → 当前模式'}{item.status && ' · ' + displayValue(item.status)}</small>
    <button type="button" data-open-pattern={item.target} onClick={() => onFollow(item.target)}>{item.name}<span aria-hidden="true"> ↗</span></button>
    {item.reason && <p>{item.reason}</p>}{item.caveat && item.caveat !== item.reason && <p className="lgl-muted">复核说明　{item.caveat}</p>}
  </article>)}</div>
}

export function AbstractDetail({ summary, detail, error, tab, onTab, onBack, backLabel, onFollow }) {
  return <section className="lgl-panel lgl-detail" data-kind={summary.library === 'Worldview' ? 'world' : summary.library === 'CharacterArc' ? 'people' : 'plot'} aria-label="模式详情">
    <button className="lgl-back" type="button" onClick={onBack}>← {backLabel}</button>
    <div className="lgl-detail-meta"><span>{libraryNames[summary.library]}</span>
      {[summary.status, summary.evidence, summary.review].filter((v, i, all) => v && all.indexOf(v) === i)
        .map(value => <span key={value}>{displayValue(value)}</span>)}</div>
    <h2 tabIndex={-1} data-pattern-heading="">{summary.name}</h2>
    {error ? <p role="alert">{error}</p> : !detail ? <p role="status">正在读取模式…</p> : <>
      {detail.warnings.map(item => <p key={item} className="lgl-notice" role="status">{item}</p>)}
      <nav className="lgl-tabs lgl-detail-tabs" aria-label="模式详情视图">
        {[['structure', '模式结构'], ['cases', '来源实例', detail.cases.length], ['relations', '跨库关联', detail.relations.length]]
          .map(([id, title, count]) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => onTab(id)}>
            {title}{count !== undefined && <small>{count}</small>}
          </button>)}
      </nav>
      {tab === 'structure' ? <Structure detail={detail}/> : tab === 'cases'
        ? <Cases items={detail.cases}/> : <Relations items={detail.relations} onFollow={onFollow}/>}
      <footer>来源文件 <code>{detail.file}</code></footer>
    </>}
  </section>
}
