import React from 'react'
import { createRoot } from 'react-dom/client'
import { ElasticPanelResize } from './ElasticPanelResize'

export default function App() {
  return <ElasticPanelResize/>
}

createRoot(document.getElementById('example')!).render(<App/>)
