import { useState } from 'react'
import { House, Plus, ChartNoAxesColumn, UserRound, Settings, Trash2, ScrollText, ChevronLeft, ChevronRight } from 'lucide-react'
import { useStore } from '../store'
import MemoryPanel, { Editor } from './MemoryPanel'
import StatsPanel from './StatsPanel'
import MemoryActivity from './MemoryActivity'
import SettingsPanel from './SettingsPanel'
import TrashPanel from './TrashPanel'
import EventsPanel from './EventsPanel'
import { ToastHost } from './Toast'
import { TimelineIcon } from './PlumeIcons'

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
    {panel === 'stats' && <StatsPanel key={refresh}><MemoryActivity onDate={date => navigate('timeline', { date })} /></StatsPanel>}
    {panel === 'mine' && <section className="panel plume-personal"><header className="topbar"><h1>我的</h1></header><p>整理馆藏，也照顾自己的阅读习惯。</p>{[
      ['settings', '设置', '主题、连接与访问密码', Settings], ['trash', '回收站', '找回暂时收起的记忆', Trash2], ['events', '事件卷', '查看与整理事件', ScrollText],
    ].map(([id, label, detail, Icon]) => <button className="plume-personal-row" key={id} onClick={() => navigate(id)}><Icon size={25} strokeWidth={1.5} /><span>{label}<small>{detail}</small></span><ChevronRight size={18} /></button>)}</section>}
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
