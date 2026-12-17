import { registerPanel } from '../../shared/register-panel.jsx'
import {panelTitle,StoryDataConsole} from './console.jsx'

export const inject=['slots']
export function apply(ctx){
  registerPanel(ctx, {id: 'lg-storydata', order: 16, title: panelTitle, icon: '▦'}, StoryDataConsole)
}
