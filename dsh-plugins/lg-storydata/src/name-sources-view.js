// The dossier carries a proof per key. Book Records flattens the same
// fields into one row. Keep warnings inline unless the entire visible group
// shares the same unbound spelling, holder and revision.
export function sameNameGroup(rows){
  let group
  for(const row of rows){
    const item=row.item??row,entry=row.entry??row
    const target=entry.structured?.target
    const status=item.entryProof?.[entry.key]?.freshness??item.freshness
    if(item.module!=='core@2.state'||entry.facet!=='knowledge'||entry.suspended||entry.target_id||
      status!=='current'||!(entry.target_ambiguous??entry.targetAmbiguous)||typeof target!=='string'||!target||
      !item.id||!Number.isSafeInteger(item.revision)||!entry.key)return null
    if(!group)group={id:item.id,revision:item.revision,key:entry.key,target}
    if(group.target!==target||group.id!==item.id||group.revision!==item.revision)return null
  }
  return group??null
}
