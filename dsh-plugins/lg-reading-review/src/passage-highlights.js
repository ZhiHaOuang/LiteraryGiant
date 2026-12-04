// One background per stretch of a visual line. A live selection takes priority
// over the active note, which takes priority over other saved notes.
const tones = ['', 'note', 'active', 'selection', 'suggestion', 'active-suggestion','find']
const priority = [3,6,2,1,5,4]

export function highlightBands(fragments, fontSize, lineHeight) {
  const lines = []
  for (const fragment of [...fragments].sort((a,b) => a.middle - b.middle)) {
    let line = lines.at(-1)
    if (!line || fragment.middle - line.middle > lineHeight * .4) {
      line = { middle:fragment.middle, ends:[] }
      lines.push(line)
    }
    line.ends.push({x:fragment.left, tone:fragment.tone, delta:1}, {x:fragment.right, tone:fragment.tone, delta:-1})
  }

  const height = Math.min(fontSize * 1.2, lineHeight - 2)
  const bands = []
  for (const [index,line] of lines.entries()) {
    // A two-pixel gutter also separates adjacent paragraphs at the tightest spacing.
    const previous = lines[index-1], next = lines[index+1]
    const top = Math.ceil(Math.max(line.middle - height/2, previous ? (previous.middle + line.middle)/2 + 1 : -Infinity))
    const bottom = Math.floor(Math.min(line.middle + height/2, next ? (next.middle + line.middle)/2 - 1 : Infinity))
    const ends = line.ends.sort((a,b) => a.x - b.x)
    const counts = Array(tones.length).fill(0)
    let left = ends[0].x
    for (const end of ends) {
      if (left < end.x) {
        const tone = priority.find(tone=>counts[tone]>0)
        if (tone > 0) {
          const last = bands.at(-1)
          if (last && last.top === top && last.right === left && last.tone === tones[tone]) last.right = end.x
          else bands.push({left, right:end.x, top, height:bottom-top, tone:tones[tone]})
        }
      }
      counts[end.tone] += end.delta
      left = end.x
    }
  }
  return bands
}

function localRects(rects, origin) {
  const result = []
  for (const rect of rects) {
    const left = Math.max(0, Math.round(rect.left - origin.left))
    const right = Math.min(Math.round(origin.width), Math.round(rect.right - origin.left))
    if (left < right && rect.height > 0) result.push({left,right,middle:(rect.top + rect.bottom)/2 - origin.top})
  }
  return result
}

// Recover the draft's range after focus enters the note field. Keep the DOM text
// nodes untouched so an in-progress selection can cross an existing sticker.
export function rangeForPassage(prose,start,end) {
  if (!(end>start)) return null
  const doc=prose.ownerDocument, range=doc.createRange()
  let foundStart=false
  for(const paragraph of prose.children) {
    let offset=Number(paragraph.dataset.textStart)
    if(offset>end) break
    const walker=doc.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT)
    for(let node=walker.nextNode();node;node=walker.nextNode()) {
      const next=offset+node.length
      if(!foundStart && offset<=start && start<=next) {
        range.setStart(node,start-offset)
        foundStart=true
      }
      if(foundStart && offset<=end && end<=next) {
        range.setEnd(node,end-offset)
        return range
      }
      offset=next
    }
  }
  return null
}

function selectedRects(prose, origin, range) {
  const doc=prose.ownerDocument
  if(!range || range.collapsed) return []
  if (!range.intersectsNode(prose)) return []
  const common = range.commonAncestorContainer
  const root = prose.contains(common) ? common : prose
  const piece = doc.createRange(), result = []
  // A range around a whole paragraph includes its block box. Measure only the
  // selected characters (and enclosed stickers), never the blank end of a line.
  function measure(text) {
    if (!range.intersectsNode(text)) return
    const start = text === range.startContainer ? range.startOffset : 0
    const end = text === range.endContainer ? range.endOffset : text.length
    if (start >= end) return
    piece.setStart(text,start)
    piece.setEnd(text,end)
    result.push(...localRects(piece.getClientRects(),origin))
  }
  if (root.nodeType === Node.TEXT_NODE) measure(root)
  else {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) measure(node)
    for (const sticker of root.querySelectorAll('.lgrv-sticker')) {
      if (range.intersectsNode(sticker)) result.push(...localRects(sticker.getClientRects(),origin))
    }
  }
  // Paragraph breaks are selectable source text but have no glyph rectangle.
  if (!result.length && prose.contains(range.startContainer) && prose.contains(range.endContainer)) {
    piece.setStart(range.startContainer,range.startOffset)
    piece.collapse(true)
    const caret = piece.getClientRects()[0]
    if (caret?.height) {
      const left = Math.max(origin.left,Math.min(caret.left,origin.right - 3))
      result.push(...localRects([{left,right:left+3,top:caret.top,bottom:caret.bottom,height:caret.height}],origin))
    }
  }
  return result
}

function paintBands(layer, bands) {
  // Reuse the decorations during a drag. The selectable article is a sibling
  // and all of its text nodes and the native selection remain untouched.
  bands.forEach((band,index) => {
    const box = layer.children[index] ?? layer.appendChild(layer.ownerDocument.createElement('span'))
    box.dataset.tone = band.tone
    Object.assign(box.style, {
      left:band.left+'px', top:band.top+'px', width:(band.right-band.left)+'px', height:band.height+'px',
    })
  })
  while (layer.childElementCount > bands.length) layer.lastElementChild.remove()
}

export function trackPassageHighlights(prose, layer, draftStart, draftEnd, hit) {
  const doc = prose.ownerDocument, win = doc.defaultView
  let frame = 0, layoutChanged = true, marks = [], hitRects=[], draftRange, fontSize, lineHeight
  function draw() {
    frame = 0
    const origin = layer.getBoundingClientRect()
    if (!origin.width || !origin.height) return
    if (layoutChanged) {
      const style = win.getComputedStyle(prose)
      fontSize = parseFloat(style.fontSize)
      lineHeight = parseFloat(style.lineHeight) || fontSize * 1.5
      marks = Array.from(prose.querySelectorAll('mark'), node => ({node,rects:localRects(node.getClientRects(),origin)}))
      hitRects=hit ? selectedRects(prose,origin,rangeForPassage(prose,hit.start,hit.end)) : []
      draftRange=rangeForPassage(prose,draftStart,draftEnd)
      layoutChanged = false
    }
    const fragments = hitRects.map(rect=>({...rect,tone:6}))
    for (const {node,rects} of marks) {
      const active=node.matches('.active, :hover, :focus-within')
      const tone=node.hasAttribute('data-saved') ? (active?2:1) : (active?5:4)
      for (const rect of rects) fragments.push({...rect,tone})
    }
    const selection=doc.getSelection()
    const range=selection?.rangeCount && !selection.isCollapsed && prose.contains(selection.anchorNode)
      ? selection.getRangeAt(0) : draftRange
    for (const rect of selectedRects(prose,origin,range)) fragments.push({...rect,tone:3})
    paintBands(layer,highlightBands(fragments,fontSize,lineHeight))
    prose.dataset.lineHighlights = ''
  }
  function schedule() { if (!frame) frame = win.requestAnimationFrame(draw) }
  function reflow() { layoutChanged = true; schedule() }
  const observer = new win.ResizeObserver(reflow)
  observer.observe(prose)
  doc.fonts.addEventListener('loadingdone',reflow)
  doc.addEventListener('selectionchange',schedule)
  const events = ['pointerover','pointerout','focusin','focusout']
  for (const event of events) prose.addEventListener(event,schedule)
  draw()
  return () => {
    observer.disconnect()
    doc.fonts.removeEventListener('loadingdone',reflow)
    doc.removeEventListener('selectionchange',schedule)
    for (const event of events) prose.removeEventListener(event,schedule)
    win.cancelAnimationFrame(frame)
    delete prose.dataset.lineHighlights
  }
}
