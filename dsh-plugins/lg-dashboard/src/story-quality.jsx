import React from 'react'
import {number} from './charts.jsx'

export function StorySourceCount({data}){
 return data&&<span className="lgd-story-coverage">提取 {number(data.total)} 条资料 · 来源 {number(data.coverage.registered_chapters)} 章</span>
}
