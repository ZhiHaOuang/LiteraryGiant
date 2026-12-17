// One SVG follows an ordered trail of anchors in the surrounding content.
import React, {useLayoutEffect, useRef, useState} from 'react'
import {flushSync} from 'react-dom'

export function TrailStop({id, state, level = 'plot'}) {
  return <span className="lgc-flow-stop" aria-hidden="true"
    data-flow-stop={id} data-flow-state={state} data-flow-level={level}/>
}

function readStops(content) {
  const origin = content.getBoundingClientRect()
  if (!origin.width || !origin.height) return []
  return Array.from(content.querySelectorAll('[data-flow-stop]'), anchor => {
    const box = anchor.getBoundingClientRect()
    const {flowStop: id, flowState: state, flowLevel: level} = anchor.dataset
    return {id, state, level, x: box.left - origin.left + box.width / 2, y: box.top - origin.top + box.height / 2}
  })
}

// Chapter branches leave their own plot with a smooth bend.
function segment(from, to) {
  if (from.x === to.x) return 'V ' + to.y
  const bend = Math.min(38, to.y - from.y)
  const middle = from.y + bend / 2
  return 'C ' + from.x + ' ' + middle + ', ' + to.x + ' ' + middle + ', ' + to.x + ' ' + (from.y + bend) + ' V ' + to.y
}

function Node({stop}) {
  const {state, level} = stop
  const radius = level === 'chapter' ? 5.5 : 7.5
  return <g transform={'translate(' + stop.x + ' ' + stop.y + ')'}
    className="lgc-flow-node" data-state={state} data-level={level} data-node={stop.id}>
    <circle className="lgc-flow-disc" r={radius}/>
    {state === 'completed' && <path className="lgc-flow-check" d={level==='chapter' ? 'M -2.6 0 l 1.75 1.8 3.6 -3.9' : 'M -3.4 0 l 2.35 2.4 4.5 -5'}/>}
    {state === 'current' && <circle className="lgc-flow-core" r={radius / 2.4}/>}
    {state === 'needs_author' && <path className="lgc-flow-pause" d="M -1.6 -2.3 v4.6 M 1.6 -2.3 v4.6"/>}
  </g>
}

function Track({points, level, owner, active}) {
  const move = point => 'M ' + point.x + ' ' + point.y
  const reached = point => point.state === 'completed' || point.state === 'current'
  let route = move(points[0])
  let ink = ''
  let signal = ''
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i]
    const edge = segment(from, to)
    route += ' ' + edge
    if (reached(from) && reached(to)) ink += move(from) + ' ' + edge + ' '
    if (to === active) signal = level === 'plot' ? move(from) + ' ' + edge : route
  }
  return <g data-track={level} data-owner={owner}>
    <path className="lgc-flow-track" d={route}/>
    {ink && <path className="lgc-flow-ink" d={ink}/>}
    {signal && <path key={active.id} className="lgc-flow-signal" d={signal} pathLength="100"/>}
  </g>
}

function Rail({outline, stops, running}) {
  // The outline defines membership and order. DOM measurements supply coordinates only.
  const positions = new Map(stops.map(stop => [stop.level + ':' + stop.id, stop]))
  const plots = []
  const branches = []
  let active
  for (const beat of outline) {
    const plot = positions.get('plot:' + beat.id)
    if (!plot) continue
    plots.push(plot)
    const chapters = beat.chapters.map(chapter => positions.get('chapter:' + chapter.id)).filter(Boolean)
    if (chapters.length) branches.push([plot, ...chapters])
    if (beat.status === 'current') active = chapters.find(chapter => chapter.state === 'current') ?? plot
  }
  if (!plots.length) return null
  return <svg className="lgc-flow-svg" aria-hidden="true" focusable="false" data-running={running || undefined}>
    <Track points={plots} level="plot" active={active}/>
    {branches.map(points => <Track key={points[0].id} points={points} level="chapter" owner={points[0].id} active={active}/>)}
    {active && <circle key={'halo:' + active.level + active.id} className="lgc-flow-halo" cx={active.x} cy={active.y} r={active.level === 'plot' ? 8 : 6}/>}
    {stops.map(stop => <Node key={stop.level + ':' + stop.id} stop={stop}/>)}
  </svg>
}

export function PlotTrailFlow({children, outline, running = false}) {
  const content = useRef(null)
  const [stops, setStops] = useState([])
  useLayoutEffect(() => {
    const root = content.current
    let frame = 0, last = []
    function measure() {
      cancelAnimationFrame(frame)
      frame = 0
      const next = readStops(root)
      if (last.length === next.length && next.every((n,i) => {
        const p = last[i]
        return p.id === n.id && p.state === n.state && p.level === n.level && p.x === n.x && p.y === n.y
      })) return
      last = next
      // The SVG is outside the measured tree. Commit its new coordinates
      // before this resize paints, without waiting for another frame.
      flushSync(() => setStops(next))
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const sizes = new ResizeObserver(measure)
    let rows = new Set()
    function observeRows() {
      const next = new Set([root])
      for (const anchor of root.querySelectorAll('[data-flow-stop]')) {
        next.add(anchor.parentElement)
        const item = anchor.closest('li')
        if (item) next.add(item)
      }
      for (const row of rows) if (!next.has(row)) sizes.unobserve(row)
      for (const row of next) if (!rows.has(row)) sizes.observe(row)
      rows = next
    }
    const hasStop = node => node.nodeType===1 && (node.hasAttribute('data-flow-stop') || node.querySelector('[data-flow-stop]'))
    const changes = new MutationObserver(records => {
      const structure = records.some(r => r.attributeName==='data-flow-stop' ||
        (r.type==='childList' && [...r.addedNodes,...r.removedNodes].some(hasStop)))
      if (structure) observeRows()
      if (structure || records.some(r => r.type==='attributes')) schedule()
    })
    observeRows()
    changes.observe(root, {subtree:true, childList:true, attributes:true, attributeFilter:['open','data-flow-state','data-flow-stop','data-flow-level']})
    last = readStops(root)
    setStops(last)
    return () => {
      sizes.disconnect()
      changes.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  return <div className="lgc-trail-flow">
    <div ref={content}>{children}</div>
    <Rail outline={outline} stops={stops} running={running}/>
  </div>
}
