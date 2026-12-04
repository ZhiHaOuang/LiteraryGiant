import React,{memo} from 'react'
import {colorFor} from '../../lg-storydata/src/protocol-colors.js'
import {markPath,shapePaths} from './story-pixels.js'

export const StoryPixelIcon=memo(function StoryPixelIcon({shape,mark,group,accent='#be7856',small=false}){
 const color=colorFor({id:group})
 // Work with local SVG paint only. Light and dark themes share the illustrated swatch.
 const paint=['#493d3a',color,'#fff1ce',accent]
 return <svg viewBox="0 0 20 20" shapeRendering="crispEdges" aria-hidden="true" focusable="false"
  className={small?'lgd-pixel-small':'lgd-person-avatar lgd-story-pixel'} data-glyph={shape} data-mark={mark}>
  <g transform="translate(4 4)">{shapePaths(shape).map((path,i)=>path&&<path key={i} fill={paint[i]} d={path}/>)}</g>
  {mark&&<g transform="translate(12 12)"><rect x="-1" y="-1" width="7" height="7" fill="#fbf3df"/><path fill="#684b3f" d={markPath(mark)}/></g>}
 </svg>
})
