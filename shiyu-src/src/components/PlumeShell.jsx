import { useState } from 'react'
import { House, Plus, ChartNoAxesColumn, UserRound, ChevronLeft } from 'lucide-react'
import { useStore } from '../store'
import MemoryPanel, { Editor } from './MemoryPanel'
import StatsPanel from './StatsPanel'
import SettingsPanel from './SettingsPanel'
import TrashPanel from './TrashPanel'
import EventsPanel from './EventsPanel'
import { ToastHost } from './Toast'
import { TimelineIcon } from './PlumeIcons'
import PlumeMine from './PlumeMine'

export default function PlumeShell() {
  const panel = useStore(state => state.panel), setPanel = useStore(state => state.setPanel)
  const [request, setRequest] = useState({ view: 'cover' }), [memoryView, setMemoryView] = useState('cover')
  const [editor, setEditor] = useState(false), [refresh, setRefresh] = useState(0)
  function navigate(target, options = {}) {
    if (target === 'home' || target === 'timeline') {
      const view = target === 'home' ? 'cover' : 'list'
      setRequest({ ...options, view }); setMemoryView(view); setPanel('memory')
    } else setPanel(target)
    window.scrollTo(0, 0)
  }
  const personal = ['mine', 'settings', 'trash', 'events'].includes(panel)
  return <div className="app plume-app">
    {panel === 'memory' && <MemoryPanel request={request} onViewChange={setMemoryView} refreshKey={refresh} />}
    {panel === 'stats' && <StatsPanel key={refresh} onDate={date => navigate('timeline', { date })} />}
    {panel === 'mine' && <PlumeMine onNavigate={navigate} />}
    {personal && panel !== 'mine' && <><button className="plume-personal-back" onClick={() => navigate('mine')}><ChevronLeft size={18} />我的</button>{panel === 'settings' ? <SettingsPanel /> : panel === 'trash' ? <TrashPanel /> : <EventsPanel />}</>}
    <nav className="plume-nav" aria-label="主导航">
      <button aria-current={panel === 'memory' && memoryView === 'cover' ? 'page' : undefined} onClick={() => navigate('home')}><House size={25} strokeWidth={1.5} /><span>首页</span></button>
      <button aria-current={panel === 'memory' && memoryView === 'list' ? 'page' : undefined} onClick={() => navigate('timeline')}><TimelineIcon size={25} /><span>时间轴</span></button>
      <button className="plume-add" aria-label="新建记忆" onClick={() => setEditor(true)}><Plus size={29} strokeWidth={1.5} /></button>
      <button aria-current={panel === 'stats' ? 'page' : undefined} onClick={() => navigate('stats')}><ChartNoAxesColumn size={25} strokeWidth={1.5} /><span>统计</span></button>
      <button aria-current={personal ? 'page' : undefined} onClick={() => navigate('mine')}><UserRound size={25} strokeWidth={1.5} /><span>我的</span></button>
    </nav>
    {editor && <Editor onClose={() => setEditor(false)} onSaved={() => { setEditor(false); setRefresh(value => value + 1) }} />}
    <ToastHost />
  </div>
}
