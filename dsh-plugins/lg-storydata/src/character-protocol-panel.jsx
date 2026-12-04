import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {PanelHeader} from './usage-card.jsx'
import {ProtocolVocabulary} from './protocol-vocabulary.jsx'
import {protocolGroups} from './section-protocol.js'
import {ProtocolChat} from './registration-panel.jsx'

export function InformationProtocolPanel({registration,onApplied,metricsRef}){
  const [section,setSection]=useState('people')
  const [selectedGroups,setSelectedGroups]=useState({})
  const [selectedFacets,setSelectedFacets]=useState({})
  const workspace=useRef(null)
  const groups=useMemo(()=>protocolGroups(registration,section),[registration,section])
  const group=groups.find(g=>g.id===selectedGroups[section])??groups[0]
  const facet=group?.facets?.find(f=>f.id===selectedFacets[group.id])??group?.facets?.[0]

  useLayoutEffect(()=>{
    const metrics=metricsRef.current,pane=workspace.current
    const syncHeight=()=>pane.style.setProperty('--lg-protocol-height',metrics.getBoundingClientRect().height+'px')
    syncHeight()
    const observer=new ResizeObserver(syncHeight)
    observer.observe(metrics)
    return ()=>observer.disconnect()
  },[metricsRef])

  function reviewSelection(target){
    setSection(target.section)
    if(target.group)setSelectedGroups(prev=>({...prev,[target.section]:target.group}))
    if(target.facet)setSelectedFacets(prev=>({...prev,[target.group]:target.facet}))
  }

  return <div className="lg-protocol-workspace" ref={workspace}>
    <section className="lg-protocol lg-space-card" aria-label="Information Protocol">
      <PanelHeader title="Information Protocol"/>
      <ProtocolVocabulary section={section} groups={groups} group={group} facet={facet}
        onSection={setSection} onGroup={id=>setSelectedGroups(prev=>({...prev,[section]:id}))}
        onFacet={id=>setSelectedFacets(prev=>({...prev,[group.id]:id}))}/>
    </section>
    <ProtocolChat catalog={registration} onReviewSelection={reviewSelection} selection={{section,group:group?.id,...(facet&&{facet:facet.id})}} onApplied={onApplied}/>
  </div>
}
