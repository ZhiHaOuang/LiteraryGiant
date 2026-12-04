export function passageMatches(text,query,offset=0,limit=41) {
  const hits=[]
  if(!query) return hits
  // Use the original string for offsets, even when Unicode case folding changes length.
  const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu')
  pattern.lastIndex=offset
  let match
  while(hits.length<limit && (match=pattern.exec(text))) {
    const start=match.index,end=pattern.lastIndex
    hits.push({start,end,before:text.slice(Math.max(0,start-24),start),quote:match[0],after:text.slice(end,end+36)})
  }
  return hits
}

// Only the open chapter uses its inspected revision. Other entries refer to the active manuscript.
export function findInBook(books,{path,document,version,query,cursor}) {
  if(typeof query!=='string' || !query.trim() || query.length>160) throw Error('Enter up to 160 characters.')
  if(![document,version].every(n=>Number.isSafeInteger(n)&&n>0)) throw Error('Choose a chapter and version.')
  const after=cursor?.document ?? 0,offset=cursor?.offset ?? 0
  if(![after,offset].every(n=>Number.isSafeInteger(n)&&n>=0)) throw Error('Invalid search position.')
  return books.readState(path,db=>{
    const rows=db.prepare(`SELECT d.id AS document,d.title,v.id AS version,v.content FROM documents d
      JOIN document_versions v ON v.document_id=d.id AND v.id=CASE WHEN d.id=? THEN ? ELSE d.active_version_id END
      WHERE d.kind IN ('chapter','scene') AND d.state NOT IN ('archived','candidate','rejected')
      AND (d.id=? OR v.state NOT IN ('archived','candidate','rejected'))
      AND (d.kind='chapter' OR d.id=? OR EXISTS (
        SELECT 1 FROM documents parent JOIN document_versions pv ON pv.document_id=parent.id
          AND pv.id=CASE WHEN parent.id=? THEN ? ELSE parent.active_version_id END
        WHERE parent.id=d.parent_id AND parent.kind='chapter' AND parent.state NOT IN ('archived','candidate','rejected')
          AND pv.state NOT IN ('archived','rejected') AND trim(pv.content)=''))
      ORDER BY d.sequence IS NULL,d.sequence,d.id`).iterate(document,version,document,document,document,version)
    const items=[]
    let started=!after
    for(const row of rows) {
      if(row.document===after) started=true
      if(!started || row.content.length>400000) continue
      const {content,...location}=row
      for(const hit of passageMatches(content,query,row.document===after?offset:0,41-items.length)) {
        if(items.length===40) return {items,next:{document:row.document,offset:hit.start}}
        items.push({...location,...hit})
      }
    }
    return {items,next:null}
  })
}

