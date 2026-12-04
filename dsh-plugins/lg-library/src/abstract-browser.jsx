import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconUserOutlineRegular, IconPlanOutlineRegular, IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { AbstractDetail } from './abstract-detail.jsx'
import { sections, libraryNames, displayValue } from './abstract-schema.js'

const icons = { people: IconUserOutlineRegular, plot: IconPlanOutlineRegular, world: IconGlobeOutlineRegular }
const pageSize = 8

function useAbstract(request, action, id, revision) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (action === 'pattern' && !id) return
    const controller = new AbortController()
    request('library/abstract', { action, id }, controller.signal).then(value => {
      if (!controller.signal.aborted) setState({ id, revision, value })
    }).catch(error => {
      if (!controller.signal.aborted) setState({ id, revision, error: error.message })
    })
    return () => controller.abort()
  }, [request, action, id, revision])
  return state?.id === id && state?.revision === revision ? state : null
}

function SectionCards({ overview, active, onSection }) {
  return <nav className="lgl-sections" data-focused={Boolean(active)} aria-label="分析板块">{sections.map(section => {
    const Icon = icons[section.id], rows = overview?.patterns.filter(p => section.libraries.includes(p.library)) ?? []
    const instances = overview?.hasInstances ? rows.reduce((sum, row) => sum + row.instances, 0) : '—'
    const books = overview?.hasInstances ? new Set(rows.flatMap(row => row.books)).size : '—'
    return <button type="button" className="lgl-section-card" key={section.id} data-kind={section.id}
      aria-label={section.title} aria-pressed={active === section.id} onClick={() => onSection(section.id)}>
      <span className="lgl-section-title"><span className="lgl-icon"><Icon size={19}/></span>{section.title}</span>
      <span className="lgl-section-description">{section.description}</span>
      <span className="lgl-metrics">{[['模式', overview ? rows.length : '—'], ['实例', instances], ['来源作品', books]].map(([label, value]) =>
        <span key={label}><b>{value}</b><small>{label}</small></span>)}</span>
      <span className="lgl-topics">{section.libraries.map(key => libraryNames[key]).join(' · ')}</span>
    </button>
  })}</nav>
}

function PatternDirectory({ overview, section, filters, onFilter, onOpen }) {
  const libraries = section?.libraries ?? Object.keys(libraryNames)
  const query = filters.query.trim().toLowerCase()
  // Interleave types so the first page represents each collection, preserving order within a type.
  const groups = libraries.filter(key => !filters.library || filters.library === key).map(key =>
    overview.patterns.filter(row => row.library === key && (!query ||
      [row.name, row.id, libraryNames[key], ...row.books].some(text => text.toLowerCase().includes(query)))))
  const rows = []
  const longest = Math.max(0, ...groups.map(group => group.length))
  for (let i = 0; i < longest; i++) {
    for (const group of groups) if (group[i]) rows.push(group[i])
  }
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(filters.page, pages)
  return <section className="lgl-panel" aria-label="模式目录">
    <div className="lgl-catalog-head"><h2>{section ? section.title + '模式' : '全部模式'}</h2><span>{rows.length} 个模式</span></div>
    <div className="lgl-filters">
      <input type="search" aria-label="搜索模式" placeholder="搜索模式名称、编号或来源作品" maxLength={240} value={filters.query}
        onChange={event => onFilter({ query: event.target.value, page: 1 })}/>
      {libraries.length > 1 && <select aria-label="资料类型" value={filters.library} onChange={event => onFilter({ library: event.target.value, page: 1 })}>
        <option value="">全部类型</option>{libraries.map(key => <option key={key} value={key}>{libraryNames[key]}</option>)}</select>}
    </div>
    {!rows.length && <p className="lgl-empty">{query || filters.library ? '没有匹配的模式。' : '此范围暂无已索引的模式。'}</p>}
    <div className="lgl-patterns">{rows.slice((page - 1) * pageSize, page * pageSize).map(pattern => <button type="button" key={pattern.id}
      data-kind={sections.find(group => group.libraries.includes(pattern.library)).id}
      className="lgl-pattern" data-open-pattern={pattern.id} onClick={() => onOpen(pattern.id)}>
      <span className="lgl-pattern-meta"><span className="lgl-type">{libraryNames[pattern.library]}</span><span>{displayValue(pattern.evidence)}</span></span>
      <strong>{pattern.name}</strong>
      {pattern.example && <span className="lgl-example">例 · {pattern.example}</span>}
      <span className="lgl-pattern-foot"><span>{pattern.instances === null ? '实例待统计' : pattern.instances + ' 个实例 · ' + pattern.books.length + ' 部来源作品'}</span><span aria-hidden="true">→</span></span>
    </button>)}</div>
    {pages > 1 && <nav className="lgl-paging" aria-label="目录翻页">
      <button type="button" disabled={page === 1} onClick={() => onFilter({ page: page - 1 })}>上一页</button>
      <span aria-live="polite">{page} / {pages}</span>
      <button type="button" disabled={page === pages} onClick={() => onFilter({ page: page + 1 })}>下一页</button>
    </nav>}
  </section>
}

const initialFilters = { section: '', library: '', query: '', page: 1 }

export function AbstractBrowser({ request }) {
  const [revision, setRevision] = useState(0), [filters, setFilters] = useState(initialFilters), [trail, setTrail] = useState([])
  const current = trail.at(-1), catalogue = useAbstract(request, 'overview', '', revision)
  const selected = useAbstract(request, 'pattern', current?.id, revision)
  const overview = catalogue?.value, summary = overview?.patterns.find(row => row.id === current?.id)
  const section = sections.find(group => current ? group.libraries.includes(summary?.library) : group.id === filters.section)
  const panel = useRef(null), focusNext = useRef('')
  useLayoutEffect(() => {
    const target = focusNext.current
    if (!target) return
    const element = target === 'heading' ? panel.current.querySelector('[data-pattern-heading]')
      : [...panel.current.querySelectorAll('[data-open-pattern]')].find(el => el.dataset.openPattern === target)
    if (element) { element.focus(); focusNext.current = '' }
  }, [current, overview, selected])

  function open(id) {
    focusNext.current = 'heading'
    setTrail(previous => [...previous, { id, tab: 'structure' }])
  }
  function back() {
    focusNext.current = current.id
    setTrail(previous => previous.slice(0, -1))
  }
  function selectSection(id) {
    focusNext.current = ''
    setTrail([])
    setFilters({ ...initialFilters, section: id === filters.section && !current ? '' : id })
  }
  function refresh() {
    setTrail([])
    setRevision(value => value + 1)
  }

  return <div className="lgl-browser" ref={panel}>
    <div className="lgl-location"><span>Library <span aria-hidden="true">/</span> <b>AbstractLibrary</b></span>
      <button type="button" onClick={refresh}>刷新目录</button></div>
    <SectionCards overview={overview} active={section?.id} onSection={selectSection}/>
    {catalogue?.error ? <p className="lgl-notice" role="alert">{catalogue.error}</p>
      : !overview ? <p className="lgl-empty" role="status">正在读取资料目录…</p> : <>
        {overview.warnings.map(message => <p key={message} className="lgl-notice" role="status">{message}</p>)}
        {current && summary ? <AbstractDetail summary={summary} detail={selected?.value} error={selected?.error}
          tab={current.tab} onTab={tab => setTrail(previous => [...previous.slice(0, -1), { ...current, tab }])}
          onBack={back} backLabel={trail.length > 1 ? '返回上一模式' : '返回模式目录'} onFollow={open}/>
          : <PatternDirectory overview={overview} section={section} filters={filters}
            onFilter={patch => setFilters(previous => ({ ...previous, ...patch }))} onOpen={open}/>}
      </>}
  </div>
}
